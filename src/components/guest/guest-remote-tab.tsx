"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { signInWithCustomToken, signOut } from "firebase/auth";
import { collection, doc, onSnapshot, type Timestamp } from "firebase/firestore";
import { httpsCallable } from "firebase/functions";
import {
  AlertTriangle,
  ArrowLeft,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  Clock,
  Droplets,
  Fan,
  Flame,
  Home,
  LayoutDashboard,
  Loader2,
  Lock,
  Menu,
  Minus,
  Moon,
  Plus,
  Power,
  RefreshCw,
  Snowflake,
  Sparkles,
  Timer,
  Tv,
  Tv2,
  Volume1,
  Volume2,
  VolumeX,
  Wind,
} from "lucide-react";
import { toast } from "sonner";
import type { Hotel, Language } from "@/lib/types";
import {
  getPurelyRemoteGuestAuth,
  getPurelyRemoteGuestDb,
  getPurelyRemoteGuestFunctions,
  isPurelyRemoteConfigured,
} from "@/lib/purely-remote-firebase";

interface GuestRemoteTabProps {
  hotel: Hotel;
  roomNumber: string;
  lang: Language;
}

type HvacMode = "off" | "cool" | "heat" | "auto" | "dry" | "fan";
type HvacFanSpeed = "auto" | "min" | "low" | "medium" | "high" | "max";
type RemoteView = "overview" | "tv" | "ac";
type TimerMinutes = 0 | 15 | 30 | 45 | 60 | 90;

const TIMER_OPTIONS: TimerMinutes[] = [0, 15, 30, 45, 60, 90];

interface GuestUnitDoc {
  name: string;
  roomNumber: string;
  hubMac: string | null;
  hvacConfig: {
    vendor: string;
    minTempC: number;
    maxTempC: number;
    allowedModes: HvacMode[];
    maxFanSpeed: HvacFanSpeed;
    allowTurbo: boolean;
    power: boolean;
    targetTempC: number;
    mode: HvacMode;
    fanSpeed: HvacFanSpeed;
  };
  tvConfig?: {
    brand?: string;
    power?: boolean;
    learnedButtons?: string[];
  };
  autonomy: {
    doorOpenAutoOffEnabled: boolean;
    doorOpenDelaySec: number;
  };
  pwaConfig?: {
    hotelTitle?: string;
    roomSubtitle?: string | null;
    showWeather?: boolean;
    cityName?: string;
    latitude?: number;
    longitude?: number;
    showClimateCard?: boolean;
    showCheckoutCard?: boolean;
    enableTvTab?: boolean;
    enableAcTab?: boolean;
    showSwingToggle?: boolean;
    showSleepToggle?: boolean;
    visibleTvButtons?: string[];
    welcomeNote?: string | null;
  };
  climateState?: {
    temperature: number | null;
    humidity: number | null;
  };
  doorSummary?: {
    anyOpen: boolean;
  };
  guestAccess?: {
    active: boolean;
    checkInAt?: Timestamp | null;
    checkOutAt?: Timestamp | null;
  };
  autoOffTimers?: {
    acOffAt?: Timestamp | null;
    acMinutes?: number | null;
    tvOffAt?: Timestamp | null;
    tvMinutes?: number | null;
  };
}

interface LearnedButton {
  id: string;
  label: string;
  category: "tv" | "ac" | "other";
}

interface WeatherState {
  temp: string;
  desc: string;
  icon: string;
  extra: string;
}

const WEATHER_CODES: Record<number, [string, string]> = {
  0: ["Açık", "☀️"],
  1: ["Az bulutlu", "🌤️"],
  2: ["Parçalı bulutlu", "⛅"],
  3: ["Kapalı", "☁️"],
  45: ["Sisli", "🌫️"],
  48: ["Sisli", "🌫️"],
  51: ["Çisenti", "🌦️"],
  61: ["Yağmurlu", "🌧️"],
  63: ["Yağmurlu", "🌧️"],
  65: ["Sağanak", "🌧️"],
  71: ["Karlı", "🌨️"],
  80: ["Sağanak", "🌦️"],
  95: ["Fırtına", "⛈️"],
};

const FAN_ORDER: HvacFanSpeed[] = ["auto", "min", "low", "medium", "high", "max"];
const STANDARD_TV_IDS = new Set([
  "tv_power",
  "tv_up",
  "tv_down",
  "tv_left",
  "tv_right",
  "tv_ok",
  "tv_back",
  "tv_home",
  "tv_menu",
  "tv_vol_up",
  "tv_vol_down",
  "tv_ch_up",
  "tv_ch_down",
  "tv_mute",
  "tv_source",
  "tv_netflix",
  "tv_youtube",
]);

function normalizeRoomKey(raw: string): string {
  return raw
    .trim()
    .toLowerCase()
    .replace(/^(oda|room|suite|suit|birim|unit)[\s\-_#:]*/i, "")
    .trim();
}

function parseSessionFromUrl(rawUrl: string): { sessionId: string; token: string } | null {
  try {
    const parsed = new URL(rawUrl.trim());
    const pathMatch = parsed.pathname.match(/^\/(?:embed\/)?r\/([A-Za-z0-9_-]{8,128})$/);
    const sessionId = pathMatch?.[1] || parsed.searchParams.get("s") || "";
    const token = parsed.searchParams.get("t") || "";
    if (!sessionId || !token) return null;
    return { sessionId, token };
  } catch {
    return null;
  }
}

function remainingMinutes(ts: Timestamp | null | undefined, nowMs: number): number | null {
  if (!ts || typeof ts.toMillis !== "function") return null;
  const diffMs = ts.toMillis() - nowMs;
  if (diffMs <= 0) return null;
  return Math.max(1, Math.ceil(diffMs / 60000));
}

export function GuestRemoteTab({ hotel, roomNumber, lang }: GuestRemoteTabProps) {
  const isTr = lang === "tr";
  const [view, setView] = useState<RemoteView>("overview");
  const [phase, setPhase] = useState<
    | { kind: "loading" }
    | { kind: "locked"; title: string; message: string }
    | { kind: "active"; propertyId: string; unitId: string; hubMac: string; validUntilMs: number }
  >({ kind: "loading" });

  const [unit, setUnit] = useState<GuestUnitDoc | null>(null);
  const [learnedButtons, setLearnedButtons] = useState<LearnedButton[]>([]);
  const [busy, setBusy] = useState(false);
  const [swingOn, setSwingOn] = useState(false);
  const [sleepOn, setSleepOn] = useState(false);
  const [nowMs, setNowMs] = useState(() => Date.now());
  const [weather, setWeather] = useState<WeatherState>({
    temp: "--°",
    desc: isTr ? "Yükleniyor…" : "Loading…",
    icon: "☁️",
    extra: "",
  });

  useEffect(() => {
    const id = window.setInterval(() => setNowMs(Date.now()), 30000);
    return () => window.clearInterval(id);
  }, []);

  const matchedRoom = useMemo(() => {
    const exact = (roomNumber || "").trim().toLowerCase();
    const norm = normalizeRoomKey(roomNumber || "");
    return hotel.rooms?.find((r) => {
      const rNum = (r.number || "").trim().toLowerCase();
      const rId = (r.id || "").trim().toLowerCase();
      return (
        rNum === exact ||
        rId === exact ||
        (norm.length > 0 &&
          (normalizeRoomKey(rNum) === norm || normalizeRoomKey(rId) === norm))
      );
    });
  }, [hotel.rooms, roomNumber]);

  const connectRoomSession = useCallback(async () => {
    if (!isPurelyRemoteConfigured) {
      setPhase({
        kind: "locked",
        title: isTr ? "Bağlantı Yapılandırılmadı" : "Remote Not Configured",
        message: isTr
          ? "Akıllı kumanda servisi şu an yapılandırılmamış."
          : "Smart remote service is not configured.",
      });
      return;
    }

    const hotelId = (hotel?.id || "").trim();
    const roomKey = (roomNumber || "").trim();
    if (!hotelId || !roomKey) {
      setPhase({
        kind: "locked",
        title: isTr ? "Oda Bulunamadı" : "Room Not Found",
        message: isTr
          ? "Lütfen odanızdaki QR kodu tekrar okutun."
          : "Please scan your room QR code again.",
      });
      return;
    }

    setPhase({ kind: "loading" });

    let activeQrUrl: string | null = null;
    try {
      const res = await fetch(
        `/api/remote-hub/room-session?hotelId=${encodeURIComponent(hotelId)}&roomId=${encodeURIComponent(roomKey)}`,
        { cache: "no-store" }
      );
      if (res.ok) {
        const data = (await res.json()) as { active?: boolean; qrUrl?: string | null };
        activeQrUrl = data.active && data.qrUrl ? data.qrUrl : null;
      } else if (matchedRoom?.remoteHub?.enabled && matchedRoom.remoteHub.activeQrUrl) {
        activeQrUrl = matchedRoom.remoteHub.activeQrUrl;
      }
    } catch {
      if (matchedRoom?.remoteHub?.enabled && matchedRoom.remoteHub.activeQrUrl) {
        activeQrUrl = matchedRoom.remoteHub.activeQrUrl;
      }
    }

    if (!activeQrUrl) {
      setPhase({
        kind: "locked",
        title: isTr ? "Akıllı Kumanda Aktif Değil" : "Smart Remote Unavailable",
        message: isTr
          ? "Bu birim için akıllı TV/Klima kumandası henüz aktif edilmemiş veya check-out saatiniz dolmuş."
          : "Smart TV & AC remote is not active for this unit or your check-out time has passed.",
      });
      return;
    }

    const parsed = parseSessionFromUrl(activeQrUrl);
    if (!parsed) {
      setPhase({
        kind: "locked",
        title: isTr ? "Geçersiz Oda Bağlantısı" : "Invalid Room Link",
        message: isTr
          ? "Oda kumanda oturumu geçersiz. Lütfen resepsiyonla iletişime geçin."
          : "Room remote session is invalid. Please contact reception.",
      });
      return;
    }

    try {
      const exchange = httpsCallable<
        { sessionId: string; token: string },
        {
          customToken: string;
          propertyId: string;
          unitId: string;
          hubMac: string;
          validUntilIso: string;
        }
      >(getPurelyRemoteGuestFunctions(), "exchangeGuestQrToken");

      const { data } = await exchange(parsed);
      await signInWithCustomToken(getPurelyRemoteGuestAuth(), data.customToken);

      setPhase({
        kind: "active",
        propertyId: data.propertyId,
        unitId: data.unitId,
        hubMac: data.hubMac,
        validUntilMs: new Date(data.validUntilIso).getTime(),
      });
    } catch (err: unknown) {
      const rawMsg = err instanceof Error ? err.message : "";
      let message = isTr
        ? "Kumanda oturumu doğrulanamadı. Lütfen tekrar deneyin."
        : "Unable to verify remote session. Please try again.";
      if (rawMsg.includes("check-in")) {
        message = isTr
          ? "Oda kumandası check-in saatiniz başladığında otomatik açılacaktır."
          : "Remote access activates at your scheduled check-in time.";
      } else if (rawMsg.includes("ended") || rawMsg.includes("closed")) {
        message = isTr
          ? "Check-out saatiniz dolduğu için oda kumandasına erişim kapatılmıştır."
          : "Remote access has closed after check-out.";
      }
      setPhase({
        kind: "locked",
        title: isTr ? "Erişim Kilitli" : "Access Locked",
        message,
      });
    }
  }, [hotel?.id, roomNumber, matchedRoom, isTr]);

  useEffect(() => {
    void connectRoomSession();
  }, [connectRoomSession]);

  // Live Firestore subscriptions on isolated Guest Firebase App
  useEffect(() => {
    if (phase.kind !== "active") return;
    const guestDb = getPurelyRemoteGuestDb();
    const guestAuth = getPurelyRemoteGuestAuth();

    const unitRef = doc(guestDb, "properties", phase.propertyId, "units", phase.unitId);
    const unsubUnit = onSnapshot(
      unitRef,
      (snap) => {
        if (!snap.exists()) {
          setPhase({
            kind: "locked",
            title: isTr ? "Oda Bulunamadı" : "Unit Not Found",
            message: isTr ? "Bu oda artık aktif değil." : "This unit is no longer active.",
          });
          return;
        }
        const data = snap.data() as GuestUnitDoc;
        if (!data.guestAccess?.active) {
          void signOut(guestAuth);
          setPhase({
            kind: "locked",
            title: isTr ? "Check-Out Tamamlandı" : "Check-Out Completed",
            message: isTr
              ? "Konaklamanız sona erdiği için kumanda erişimi kapatıldı."
              : "Your stay has ended and remote control has been locked.",
          });
          return;
        }
        setUnit(data);
      },
      () => {
        setPhase({
          kind: "locked",
          title: isTr ? "Oturum Süresi Doldu" : "Session Expired",
          message: isTr
            ? "Kumanda erişim süreniz doldu veya yönetici tarafından kapatıldı."
            : "Your remote session has expired or been closed.",
        });
      }
    );

    const learnedRef = collection(guestDb, "devices", phase.hubMac, "learned");
    const unsubLearned = onSnapshot(learnedRef, (snap) => {
      setLearnedButtons(
        snap.docs.map((d) => {
          const raw = d.data();
          return {
            id: d.id,
            label: typeof raw.label === "string" && raw.label ? raw.label : d.id,
            category: raw.category === "tv" || raw.category === "ac" ? raw.category : "other",
          };
        })
      );
    });

    const msLeft = Math.max(0, phase.validUntilMs - Date.now());
    const expiryTimer = window.setTimeout(() => {
      void signOut(guestAuth);
      setPhase({
        kind: "locked",
        title: isTr ? "Check-Out Saati Doldu" : "Check-Out Reached",
        message: isTr
          ? "Check-out saatiniz dolduğu için kumanda erişimi kilitlendi."
          : "Remote access is locked after check-out.",
      });
    }, msLeft + 500);

    return () => {
      unsubUnit();
      unsubLearned();
      window.clearTimeout(expiryTimer);
    };
  }, [phase, isTr]);

  const pwaCfg = unit?.pwaConfig;
  const showWeather = pwaCfg?.showWeather ?? true;
  const weatherCity = pwaCfg?.cityName || "İstanbul";
  const weatherLat = pwaCfg?.latitude ?? 41.01;
  const weatherLon = pwaCfg?.longitude ?? 28.98;
  const showClimateCard = pwaCfg?.showClimateCard ?? true;
  const showCheckoutCard = pwaCfg?.showCheckoutCard ?? true;
  const enableTvTab = pwaCfg?.enableTvTab ?? true;
  const enableAcTab = pwaCfg?.enableAcTab ?? true;

  // Live Open-Meteo weather (rendered ONLY on Overview view)
  useEffect(() => {
    if (!showWeather || phase.kind !== "active") return;
    let cancelled = false;
    const loadWeather = async () => {
      try {
        const res = await fetch(
          `https://api.open-meteo.com/v1/forecast?latitude=${weatherLat}&longitude=${weatherLon}&current=temperature_2m,weather_code,wind_speed_10m&daily=temperature_2m_max,temperature_2m_min&timezone=auto`
        );
        if (!res.ok) throw new Error("weather");
        const data = await res.json();
        if (cancelled) return;
        const c = data.current;
        const code = typeof c?.weather_code === "number" ? c.weather_code : -1;
        const [label, emoji] = WEATHER_CODES[code] || ["—", "🌡️"];
        setWeather({
          temp: `${Math.round(c.temperature_2m)}°`,
          desc: `${weatherCity} · ${label}`,
          icon: emoji,
          extra: `En yüksek ${Math.round(data.daily.temperature_2m_max[0])}° · En düşük ${Math.round(data.daily.temperature_2m_min[0])}° · Rüzgar ${Math.round(c.wind_speed_10m)} km/s`,
        });
      } catch {
        if (!cancelled) {
          setWeather((prev) => ({ ...prev, desc: isTr ? "Hava verisi alınamadı" : "Weather unavailable" }));
        }
      }
    };
    void loadWeather();
    const t = window.setInterval(() => void loadWeather(), 900000);
    return () => {
      cancelled = true;
      window.clearInterval(t);
    };
  }, [showWeather, weatherCity, weatherLat, weatherLon, phase.kind, isTr]);

  const sendCommand = useCallback(
    async (payload: Record<string, unknown>, feedbackText?: string) => {
      setBusy(true);
      try {
        const fn = httpsCallable<
          Record<string, unknown>,
          { wasClamped?: boolean; clampReasons?: string[] }
        >(getPurelyRemoteGuestFunctions(), "sendGuestRemoteCommand");
        const { data } = await fn(payload);
        if (typeof navigator !== "undefined" && "vibrate" in navigator) {
          navigator.vibrate(14);
        }
        if (data?.wasClamped && data.clampReasons?.length) {
          toast.info(data.clampReasons[0]);
        } else if (feedbackText) {
          toast.success(feedbackText);
        }
      } catch (err: unknown) {
        const msg = err instanceof Error ? err.message : "Komut gönderilemedi.";
        toast.error(msg);
      } finally {
        setBusy(false);
      }
    },
    []
  );

  // Checkout countdown
  const checkoutInfo = useMemo(() => {
    const checkOutMs =
      unit?.guestAccess?.checkOutAt?.toMillis() ??
      (phase.kind === "active" ? phase.validUntilMs : null);
    if (!checkOutMs) return null;
    const checkInMs =
      unit?.guestAccess?.checkInAt?.toMillis() ?? checkOutMs - 24 * 60 * 60 * 1000;
    const totalMs = Math.max(1, checkOutMs - checkInMs);
    const remainMs = Math.max(0, checkOutMs - nowMs);
    const pct = Math.min(100, Math.max(0, ((nowMs - checkInMs) / totalMs) * 100));
    const hours = Math.floor(remainMs / 3600000);
    const mins = Math.floor((remainMs % 3600000) / 60000);
    const timeStr = new Date(checkOutMs).toLocaleTimeString("tr-TR", {
      hour: "2-digit",
      minute: "2-digit",
    });
    return {
      timeStr,
      remainLabel:
        hours > 0
          ? `${hours} sa ${mins} dk kaldı`
          : mins > 0
            ? `${mins} dk kaldı`
            : "Süre doluyor",
      pct,
    };
  }, [unit, phase, nowMs]);

  const acTimerMins = remainingMinutes(unit?.autoOffTimers?.acOffAt, nowMs);
  const tvTimerMins = remainingMinutes(unit?.autoOffTimers?.tvOffAt, nowMs);

  // Loading / Locked states
  if (phase.kind === "loading" || (phase.kind === "active" && !unit)) {
    return (
      <section className="w-full max-w-full pb-28">
        <div className="rounded-[24px] border border-[#DDD8CC] bg-[#F4F1EA] p-10 text-center shadow-[0_10px_28px_rgba(32,26,18,0.08)]">
          <Loader2 className="mx-auto h-6 w-6 animate-spin text-[#1F4A2E]" />
          <p className="mt-3 font-luxury-sans text-xs font-medium text-[#5C4938]">
            {isTr ? "Akıllı oda kumandası bağlanıyor…" : "Connecting smart room remote…"}
          </p>
        </div>
      </section>
    );
  }

  if (phase.kind === "locked" || !unit) {
    return (
      <section className="w-full max-w-full pb-28">
        <div className="luxury-service-card rounded-[24px] p-6 text-center space-y-3">
          <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-[#F3E3D8] text-[#9C4E24]">
            <Lock className="h-5 w-5" aria-hidden="true" />
          </div>
          <h3 className="font-luxury-serif text-lg font-semibold text-[#141414]">
            {phase.kind === "locked" ? phase.title : "Erişim Kilitli"}
          </h3>
          <p className="font-luxury-sans text-xs leading-relaxed text-[#5C4938]">
            {phase.kind === "locked" ? phase.message : "Oda kumandası şu an kullanılamıyor."}
          </p>
          <button
            type="button"
            onClick={() => void connectRoomSession()}
            className="mx-auto inline-flex min-h-[44px] items-center gap-2 rounded-full bg-[#1F4A2E] px-5 text-xs font-semibold text-white shadow-sm active:scale-95"
          >
            <RefreshCw className="h-3.5 w-3.5" />
            <span>{isTr ? "Tekrar Dene" : "Retry"}</span>
          </button>
        </div>
      </section>
    );
  }

  const hvac = unit.hvacConfig;
  const doorOpen = Boolean(unit.doorSummary?.anyOpen);
  const doorBlocksAc = Boolean(unit.autonomy?.doorOpenAutoOffEnabled && doorOpen);
  const maxFanIdx = FAN_ORDER.indexOf(hvac.maxFanSpeed);
  const fanChoices: { id: HvacFanSpeed; label: string }[] = [
    { id: "auto", label: "Oto" },
    { id: "low", label: "Düşük" },
    { id: "medium", label: "Orta" },
    { id: "high", label: "Yüksek" },
  ];
  const modeChoices: { id: Exclude<HvacMode, "off">; label: string; icon: typeof Snowflake }[] = [
    { id: "cool", label: "Soğut", icon: Snowflake },
    { id: "heat", label: "Isıt", icon: Flame },
    { id: "auto", label: "Oto", icon: Sparkles },
    { id: "dry", label: "Nem", icon: Droplets },
    { id: "fan", label: "Fan", icon: Fan },
  ];

  const visibleSet =
    pwaCfg?.visibleTvButtons && pwaCfg.visibleTvButtons.length > 0
      ? new Set(pwaCfg.visibleTvButtons)
      : null;
  const isBtnVisible = (id: string) => !visibleSet || visibleSet.has(id);
  const extraTvButtons = learnedButtons.filter(
    (b) => b.category === "tv" && !STANDARD_TV_IDS.has(b.id)
  );

  const sendHvac = (next: Partial<typeof hvac>, label?: string) => {
    const power = next.power ?? hvac.power;
    const mode = power
      ? next.mode && next.mode !== "off"
        ? next.mode
        : hvac.mode === "off"
          ? hvac.allowedModes.find((m) => m !== "off") || "cool"
          : hvac.mode
      : "off";
    const tempC = Math.min(
      Math.max(next.targetTempC ?? hvac.targetTempC, hvac.minTempC),
      hvac.maxTempC
    );
    const fanSpeed = next.fanSpeed ?? hvac.fanSpeed;
    void sendCommand(
      { target: "hvac", power, mode, tempC, fanSpeed, turbo: false },
      label
    );
  };

  return (
    <section className="w-full max-w-full overflow-x-hidden pb-28">
      <div className="mx-auto w-full max-w-[440px] rounded-[26px] border border-[rgba(230,185,75,0.42)] bg-[#F4F1EA] p-4 text-[#20201C] shadow-[0_12px_32px_rgba(32,26,18,0.12)]">
        {/* Top Segmented Switcher: Özet | TV | Klima */}
        <div
          role="tablist"
          aria-label="Kumanda görünümü"
          className="mb-4 grid grid-cols-3 gap-1.5 rounded-[18px] bg-[#E8E4DA] p-1 shadow-[inset_2px_2px_5px_#D6D1C4,inset_-2px_-2px_5px_#FFFFFF]"
        >
          <button
            type="button"
            role="tab"
            aria-selected={view === "overview"}
            onClick={() => setView("overview")}
            className={`flex min-h-[44px] items-center justify-center gap-1.5 rounded-[14px] text-xs font-semibold transition-all ${
              view === "overview"
                ? "bg-[#1F4A2E] text-white shadow-[0_4px_12px_rgba(31,74,46,0.28)]"
                : "text-[#58584F] hover:text-[#20201C]"
            }`}
          >
            <LayoutDashboard className="h-3.5 w-3.5" />
            <span>{isTr ? "Oda Özeti" : "Overview"}</span>
          </button>

          {enableTvTab && (
            <button
              type="button"
              role="tab"
              aria-selected={view === "tv"}
              onClick={() => setView("tv")}
              className={`flex min-h-[44px] items-center justify-center gap-1.5 rounded-[14px] text-xs font-semibold transition-all ${
                view === "tv"
                  ? "bg-[#1F4A2E] text-white shadow-[0_4px_12px_rgba(31,74,46,0.28)]"
                  : "text-[#58584F] hover:text-[#20201C]"
              }`}
            >
              <Tv className="h-3.5 w-3.5" />
              <span>TV</span>
            </button>
          )}

          {enableAcTab && (
            <button
              type="button"
              role="tab"
              aria-selected={view === "ac"}
              onClick={() => setView("ac")}
              className={`flex min-h-[44px] items-center justify-center gap-1.5 rounded-[14px] text-xs font-semibold transition-all ${
                view === "ac"
                  ? "bg-[#1F4A2E] text-white shadow-[0_4px_12px_rgba(31,74,46,0.28)]"
                  : "text-[#58584F] hover:text-[#20201C]"
              }`}
            >
              <Snowflake className="h-3.5 w-3.5" />
              <span>{isTr ? "Klima" : "AC"}</span>
            </button>
          )}
        </div>

        {/* ================================================================ */}
        {/* VIEW 1: ODA ÖZETİ (Hava Durumu, Ortam, Check-Out + Hızlı Geçiş) */}
        {/* ================================================================ */}
        {view === "overview" && (
          <div className="space-y-3.5">
            <div className="px-0.5">
              <div className="text-[22px] font-black tracking-tight text-[#1F4A2E] leading-none">
                {pwaCfg?.hotelTitle || "PURELY / REMOTE"}
              </div>
              <div className="mt-1 text-[11px] font-semibold uppercase tracking-[0.16em] text-[#686860]">
                {pwaCfg?.roomSubtitle || `${unit.name} · ODA ${unit.roomNumber}`}
              </div>
            </div>

            {pwaCfg?.welcomeNote && (
              <div className="rounded-[18px] bg-[#ECE8DF] px-4 py-3 text-xs text-[#20201C] shadow-[4px_4px_10px_#DDD8CC,-4px_-4px_10px_#FFFFFF]">
                {pwaCfg.welcomeNote}
              </div>
            )}

            {/* Hava Durumu Kartı */}
            {showWeather && (
              <div className="rounded-[22px] bg-[#F7F4EE] p-4 shadow-[6px_6px_14px_#DDD8CC,-6px_-6px_14px_#FFFFFF]">
                <div className="text-[10px] font-bold uppercase tracking-[0.14em] text-[#686860]">
                  {isTr ? "HAVA DURUMU" : "WEATHER"}
                </div>
                <div className="mt-1 flex items-center justify-between gap-3">
                  <div className="min-w-0">
                    <div className="text-[38px] font-extrabold leading-none tracking-tight text-[#1F4A2E]">
                      {weather.temp}
                    </div>
                    <div className="mt-1.5 text-sm font-medium text-[#20201C] truncate">
                      {weather.desc}
                    </div>
                  </div>
                  <div className="text-[44px] leading-none select-none" aria-hidden="true">
                    {weather.icon}
                  </div>
                </div>
                {weather.extra && (
                  <div className="mt-2.5 text-[11.5px] text-[#686860] leading-snug">
                    {weather.extra}
                  </div>
                )}
              </div>
            )}

            {/* 2'li Grid: ORTAM & CHECK-OUT */}
            {(showClimateCard || showCheckoutCard) && (
              <div className="grid grid-cols-2 gap-3">
                {showClimateCard && (
                  <div className="rounded-[22px] bg-[#F7F4EE] p-4 shadow-[6px_6px_14px_#DDD8CC,-6px_-6px_14px_#FFFFFF]">
                    <div className="text-[10px] font-bold uppercase tracking-[0.14em] text-[#686860]">
                      {isTr ? "ORTAM" : "ROOM CLIMATE"}
                    </div>
                    <div className="mt-2 text-[28px] font-extrabold leading-none text-[#1F4A2E]">
                      {typeof unit.climateState?.temperature === "number"
                        ? `${unit.climateState.temperature.toFixed(1)}°`
                        : "—"}
                    </div>
                    <div className="mt-0.5 text-[11px] text-[#686860]">
                      {isTr ? "Sıcaklık" : "Temperature"}
                    </div>

                    <div className="mt-3 text-[22px] font-extrabold leading-none text-[#1F4A2E]">
                      {typeof unit.climateState?.humidity === "number"
                        ? `${Math.round(unit.climateState.humidity)}%`
                        : "—"}
                    </div>
                    <div className="mt-0.5 text-[11px] text-[#686860]">
                      {isTr ? "Nem" : "Humidity"}
                    </div>

                    {doorOpen && (
                      <div className="mt-2.5 inline-flex items-center gap-1 rounded-full bg-[#FDECEC] px-2 py-0.5 text-[10px] font-semibold text-[#9E2A2B]">
                        <AlertTriangle className="h-3 w-3" />
                        <span>{isTr ? "Kapı Açık" : "Door Open"}</span>
                      </div>
                    )}
                  </div>
                )}

                {showCheckoutCard && (
                  <div className="rounded-[22px] bg-[#F7F4EE] p-4 shadow-[6px_6px_14px_#DDD8CC,-6px_-6px_14px_#FFFFFF] flex flex-col justify-between">
                    <div>
                      <div className="text-[10px] font-bold uppercase tracking-[0.14em] text-[#686860]">
                        CHECK-OUT
                      </div>
                      <div className="mt-2 text-[28px] font-extrabold leading-none text-[#1F4A2E]">
                        {checkoutInfo ? checkoutInfo.timeStr : "—"}
                      </div>
                      <div className="mt-1.5 text-[11.5px] font-medium text-[#58584F]">
                        {checkoutInfo ? checkoutInfo.remainLabel : "—"}
                      </div>
                    </div>

                    {checkoutInfo && (
                      <div className="mt-4 h-2 w-full overflow-hidden rounded-full bg-[#E4DFD3]">
                        <div
                          className="h-full rounded-full bg-[#1F4A2E] transition-all"
                          style={{ width: `${Math.max(4, checkoutInfo.pct)}%` }}
                        />
                      </div>
                    )}
                  </div>
                )}
              </div>
            )}

            {/* Aktif Otomatik Kapatma Zamanlayıcı Özeti */}
            {(acTimerMins || tvTimerMins) && (
              <div className="flex flex-wrap items-center gap-2 rounded-[18px] bg-[#EAF3DE] border border-[#C0DD97] px-3.5 py-2.5 text-xs font-medium text-[#1F4A2E]">
                <Timer className="h-4 w-4 shrink-0" />
                {acTimerMins && (
                  <span>
                    {isTr ? `Klima ${acTimerMins} dk sonra kapanacak` : `AC off in ${acTimerMins}m`}
                  </span>
                )}
                {acTimerMins && tvTimerMins && <span>·</span>}
                {tvTimerMins && (
                  <span>
                    {isTr ? `TV ${tvTimerMins} dk sonra kapanacak` : `TV off in ${tvTimerMins}m`}
                  </span>
                )}
              </div>
            )}

            {/* Hızlı Kumanda Geçiş Butonları */}
            <div className="grid grid-cols-2 gap-3 pt-1">
              {enableTvTab && (
                <button
                  type="button"
                  onClick={() => setView("tv")}
                  className="flex min-h-[64px] items-center justify-between rounded-[20px] bg-[#1F4A2E] px-4 py-3 text-left text-white shadow-[0_8px_18px_rgba(31,74,46,0.25)] transition active:scale-[0.98]"
                >
                  <div>
                    <div className="text-[10px] font-semibold uppercase tracking-wider text-[#C6DEC9]">
                      {isTr ? "KUMANDA" : "REMOTE"}
                    </div>
                    <div className="text-sm font-bold">{isTr ? "TV Kumandası" : "TV Remote"}</div>
                  </div>
                  <Tv className="h-5 w-5 shrink-0 text-[#D8ECD9]" />
                </button>
              )}

              {enableAcTab && (
                <button
                  type="button"
                  onClick={() => setView("ac")}
                  className="flex min-h-[64px] items-center justify-between rounded-[20px] bg-[#F7F4EE] border border-[#D4CEBE] px-4 py-3 text-left text-[#1F4A2E] shadow-[6px_6px_14px_#DDD8CC,-6px_-6px_14px_#FFFFFF] transition active:scale-[0.98]"
                >
                  <div>
                    <div className="text-[10px] font-semibold uppercase tracking-wider text-[#686860]">
                      {hvac.power ? `${hvac.targetTempC}°C · AÇIK` : "KAPALI"}
                    </div>
                    <div className="text-sm font-bold">{isTr ? "Klima" : "AC Remote"}</div>
                  </div>
                  <Snowflake className="h-5 w-5 shrink-0 text-[#1F4A2E]" />
                </button>
              )}
            </div>
          </div>
        )}

        {/* ================================================================ */}
        {/* VIEW 2: TV KUMANDASI (Yalnızca İşlevsel Tuşlar + Oto Kapatma)   */}
        {/* ================================================================ */}
        {view === "tv" && (
          <div className="space-y-4">
            {/* Üst Satır: Güç · Sessiz · Kaynak */}
            <div className="grid grid-cols-3 gap-2.5">
              {isBtnVisible("tv_power") && (
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void sendCommand({ target: "tv", buttonName: "tv_power" }, "TV güç sinyali gönderildi")}
                  className="flex min-h-[52px] items-center justify-center gap-1.5 rounded-[18px] bg-[#9E2A2B] text-white text-xs font-bold shadow-[0_6px_14px_rgba(158,42,43,0.28)] active:scale-95 disabled:opacity-50"
                >
                  <Power className="h-4 w-4" />
                  <span>Güç</span>
                </button>
              )}
              {isBtnVisible("tv_mute") && (
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void sendCommand({ target: "tv", buttonName: "tv_mute" })}
                  className="flex min-h-[52px] items-center justify-center gap-1.5 rounded-[18px] bg-[#F7F4EE] text-xs font-semibold text-[#20201C] shadow-[5px_5px_12px_#DDD8CC,-5px_-5px_12px_#FFFFFF] active:scale-95 disabled:opacity-50"
                >
                  <VolumeX className="h-4 w-4 text-[#1F4A2E]" />
                  <span>Sessiz</span>
                </button>
              )}
              {isBtnVisible("tv_source") && (
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void sendCommand({ target: "tv", buttonName: "tv_source" })}
                  className="flex min-h-[52px] items-center justify-center gap-1.5 rounded-[18px] bg-[#F7F4EE] text-xs font-semibold text-[#20201C] shadow-[5px_5px_12px_#DDD8CC,-5px_-5px_12px_#FFFFFF] active:scale-95 disabled:opacity-50"
                >
                  <Tv2 className="h-4 w-4 text-[#1F4A2E]" />
                  <span>Kaynak</span>
                </button>
              )}
            </div>

            {/* Tactile D-Pad */}
            <div className="mx-auto grid w-[228px] grid-cols-3 grid-rows-3 gap-2 rounded-[36px] bg-[#ECE8DF] p-3 shadow-[inset_4px_4px_10px_#D8D2C5,inset_-4px_-4px_10px_#FFFFFF]">
              <div />
              <button
                type="button"
                aria-label="Yukarı"
                disabled={busy}
                onClick={() => void sendCommand({ target: "tv", buttonName: "tv_up" })}
                className="flex h-[58px] items-center justify-center rounded-2xl bg-[#F7F4EE] text-[#1F4A2E] shadow-[4px_4px_8px_#D6D1C4,-4px_-4px_8px_#FFFFFF] active:scale-95"
              >
                <ChevronUp className="h-6 w-6" />
              </button>
              <div />

              <button
                type="button"
                aria-label="Sol"
                disabled={busy}
                onClick={() => void sendCommand({ target: "tv", buttonName: "tv_left" })}
                className="flex h-[58px] items-center justify-center rounded-2xl bg-[#F7F4EE] text-[#1F4A2E] shadow-[4px_4px_8px_#D6D1C4,-4px_-4px_8px_#FFFFFF] active:scale-95"
              >
                <ChevronLeft className="h-6 w-6" />
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={() => void sendCommand({ target: "tv", buttonName: "tv_ok" })}
                className="flex h-[58px] items-center justify-center rounded-full bg-[#1F4A2E] text-xs font-bold tracking-wider text-white shadow-[0_6px_14px_rgba(31,74,46,0.3)] active:scale-95"
              >
                OK
              </button>
              <button
                type="button"
                aria-label="Sağ"
                disabled={busy}
                onClick={() => void sendCommand({ target: "tv", buttonName: "tv_right" })}
                className="flex h-[58px] items-center justify-center rounded-2xl bg-[#F7F4EE] text-[#1F4A2E] shadow-[4px_4px_8px_#D6D1C4,-4px_-4px_8px_#FFFFFF] active:scale-95"
              >
                <ChevronRight className="h-6 w-6" />
              </button>

              <div />
              <button
                type="button"
                aria-label="Aşağı"
                disabled={busy}
                onClick={() => void sendCommand({ target: "tv", buttonName: "tv_down" })}
                className="flex h-[58px] items-center justify-center rounded-2xl bg-[#F7F4EE] text-[#1F4A2E] shadow-[4px_4px_8px_#D6D1C4,-4px_-4px_8px_#FFFFFF] active:scale-95"
              >
                <ChevronDown className="h-6 w-6" />
              </button>
              <div />
            </div>

            {/* Navigasyon Satırı: Geri · Ana · Menü */}
            <div className="grid grid-cols-3 gap-2.5">
              {isBtnVisible("tv_back") && (
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void sendCommand({ target: "tv", buttonName: "tv_back" })}
                  className="flex min-h-[46px] items-center justify-center gap-1.5 rounded-[16px] bg-[#F7F4EE] text-xs font-semibold text-[#20201C] shadow-[4px_4px_10px_#DDD8CC,-4px_-4px_10px_#FFFFFF] active:scale-95"
                >
                  <ArrowLeft className="h-4 w-4 text-[#1F4A2E]" />
                  <span>Geri</span>
                </button>
              )}
              {isBtnVisible("tv_home") && (
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void sendCommand({ target: "tv", buttonName: "tv_home" })}
                  className="flex min-h-[46px] items-center justify-center gap-1.5 rounded-[16px] bg-[#F7F4EE] text-xs font-semibold text-[#20201C] shadow-[4px_4px_10px_#DDD8CC,-4px_-4px_10px_#FFFFFF] active:scale-95"
                >
                  <Home className="h-4 w-4 text-[#1F4A2E]" />
                  <span>Ana</span>
                </button>
              )}
              {isBtnVisible("tv_menu") && (
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void sendCommand({ target: "tv", buttonName: "tv_menu" })}
                  className="flex min-h-[46px] items-center justify-center gap-1.5 rounded-[16px] bg-[#F7F4EE] text-xs font-semibold text-[#20201C] shadow-[4px_4px_10px_#DDD8CC,-4px_-4px_10px_#FFFFFF] active:scale-95"
                >
                  <Menu className="h-4 w-4 text-[#1F4A2E]" />
                  <span>Menü</span>
                </button>
              )}
            </div>

            {/* Ses & Kanal Sütunları */}
            <div className="grid grid-cols-2 gap-3">
              <div className="flex flex-col items-center gap-2 rounded-[22px] bg-[#ECE8DF] p-2.5 shadow-[inset_3px_3px_7px_#D8D2C5,inset_-3px_-3px_7px_#FFFFFF]">
                <button
                  type="button"
                  aria-label="Ses Artır"
                  disabled={busy}
                  onClick={() => void sendCommand({ target: "tv", buttonName: "tv_vol_up" })}
                  className="flex min-h-[46px] w-full items-center justify-center rounded-[15px] bg-[#F7F4EE] text-[#1F4A2E] shadow-[4px_4px_8px_#D6D1C4,-4px_-4px_8px_#FFFFFF] active:scale-95"
                >
                  <Volume2 className="h-5 w-5" />
                </button>
                <span className="text-[10px] font-bold uppercase tracking-[0.16em] text-[#686860]">
                  SES
                </span>
                <button
                  type="button"
                  aria-label="Ses Azalt"
                  disabled={busy}
                  onClick={() => void sendCommand({ target: "tv", buttonName: "tv_vol_down" })}
                  className="flex min-h-[46px] w-full items-center justify-center rounded-[15px] bg-[#F7F4EE] text-[#1F4A2E] shadow-[4px_4px_8px_#D6D1C4,-4px_-4px_8px_#FFFFFF] active:scale-95"
                >
                  <Volume1 className="h-5 w-5" />
                </button>
              </div>

              <div className="flex flex-col items-center gap-2 rounded-[22px] bg-[#ECE8DF] p-2.5 shadow-[inset_3px_3px_7px_#D8D2C5,inset_-3px_-3px_7px_#FFFFFF]">
                <button
                  type="button"
                  aria-label="Sonraki Kanal"
                  disabled={busy}
                  onClick={() => void sendCommand({ target: "tv", buttonName: "tv_ch_up" })}
                  className="flex min-h-[46px] w-full items-center justify-center rounded-[15px] bg-[#F7F4EE] text-[#1F4A2E] shadow-[4px_4px_8px_#D6D1C4,-4px_-4px_8px_#FFFFFF] active:scale-95"
                >
                  <ChevronUp className="h-5 w-5" />
                </button>
                <span className="text-[10px] font-bold uppercase tracking-[0.16em] text-[#686860]">
                  KANAL
                </span>
                <button
                  type="button"
                  aria-label="Önceki Kanal"
                  disabled={busy}
                  onClick={() => void sendCommand({ target: "tv", buttonName: "tv_ch_down" })}
                  className="flex min-h-[46px] w-full items-center justify-center rounded-[15px] bg-[#F7F4EE] text-[#1F4A2E] shadow-[4px_4px_8px_#D6D1C4,-4px_-4px_8px_#FFFFFF] active:scale-95"
                >
                  <ChevronDown className="h-5 w-5" />
                </button>
              </div>
            </div>

            {/* Uygulama Kısayolları */}
            {(isBtnVisible("tv_netflix") || isBtnVisible("tv_youtube")) && (
              <div className="grid grid-cols-2 gap-2.5">
                {isBtnVisible("tv_netflix") && (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void sendCommand({ target: "tv", buttonName: "tv_netflix" })}
                    className="min-h-[46px] rounded-[16px] bg-[#F7F4EE] text-xs font-extrabold tracking-wider text-[#B81D24] shadow-[4px_4px_10px_#DDD8CC,-4px_-4px_10px_#FFFFFF] active:scale-95"
                  >
                    NETFLIX
                  </button>
                )}
                {isBtnVisible("tv_youtube") && (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void sendCommand({ target: "tv", buttonName: "tv_youtube" })}
                    className="min-h-[46px] rounded-[16px] bg-[#F7F4EE] text-xs font-extrabold tracking-wider text-[#20201C] shadow-[4px_4px_10px_#DDD8CC,-4px_-4px_10px_#FFFFFF] active:scale-95"
                  >
                    YouTube
                  </button>
                )}
              </div>
            )}

            {/* Öğretilmiş Ekstra Özel TV Tuşları */}
            {extraTvButtons.length > 0 && (
              <div className="flex flex-wrap gap-2">
                {extraTvButtons.map((btn) => (
                  <button
                    key={btn.id}
                    type="button"
                    disabled={busy}
                    onClick={() => void sendCommand({ target: "tv", buttonName: btn.id }, `${btn.label} gönderildi`)}
                    className="min-h-[44px] rounded-[14px] bg-[#F7F4EE] px-3.5 text-xs font-semibold text-[#1F4A2E] shadow-[4px_4px_8px_#DDD8CC,-4px_-4px_8px_#FFFFFF] active:scale-95"
                  >
                    {btn.label}
                  </button>
                ))}
              </div>
            )}

            {/* TV Otomatik Kapatma (15/30/45/60/90 dk) */}
            <AutoOffTimerBar
              title={isTr ? "TV Otomatik Kapatma" : "TV Auto-Off Timer"}
              activeMinutes={tvTimerMins}
              selectedPreset={unit.autoOffTimers?.tvMinutes ?? 0}
              busy={busy}
              onSelect={(minutes) =>
                void sendCommand(
                  { target: "tv_timer", minutes },
                  minutes === 0
                    ? "TV otomatik kapatma iptal edildi."
                    : `TV ${minutes} dk sonra otomatik kapanacak.`
                )
              }
            />
          </div>
        )}

        {/* ================================================================ */}
        {/* VIEW 3: KLİMA KUMANDASI (Yalnızca İşlevsel Tuşlar + Oto Kapatma)*/}
        {/* ================================================================ */}
        {view === "ac" && (
          <div className="space-y-4">
            {doorBlocksAc && (
              <div className="flex items-center gap-2 rounded-[16px] bg-[#FDECEC] border border-[#E5B8B8] px-3.5 py-2.5 text-xs font-medium text-[#9E2A2B]">
                <AlertTriangle className="h-4 w-4 shrink-0" />
                <span>
                  {isTr
                    ? "Kapı/pencere açık — klimayı açmak için kapatın."
                    : "Door/window open — close to turn AC on."}
                </span>
              </div>
            )}

            {/* Dijital Derece Kadranı + Güç */}
            <div className="rounded-[24px] bg-[#F7F4EE] p-5 shadow-[6px_6px_14px_#DDD8CC,-6px_-6px_14px_#FFFFFF]">
              <div className="flex items-center justify-between gap-2">
                <span className="rounded-full bg-[#EAF3DE] px-2.5 py-1 text-[10.5px] font-bold uppercase tracking-wider text-[#1F4A2E]">
                  {hvac.power ? `${hvac.mode.toUpperCase()} · AÇIK` : "KAPALI"}
                </span>
                <span className="text-[11px] font-semibold text-[#686860]">
                  {hvac.minTempC}° – {hvac.maxTempC}°C
                </span>
              </div>

              <div className="my-5 flex items-center justify-between gap-3">
                <button
                  type="button"
                  aria-label="Sıcaklığı Düşür"
                  disabled={busy || !hvac.power || hvac.targetTempC <= hvac.minTempC}
                  onClick={() => sendHvac({ targetTempC: hvac.targetTempC - 1 })}
                  className="flex h-14 w-14 shrink-0 items-center justify-center rounded-full bg-[#ECE8DF] text-[#1F4A2E] shadow-[5px_5px_10px_#D6D1C4,-5px_-5px_10px_#FFFFFF] active:scale-95 disabled:opacity-40"
                >
                  <Minus className="h-6 w-6" />
                </button>

                <div className="text-center">
                  <div className="text-[52px] font-black leading-none tracking-tight text-[#1F4A2E]">
                    {hvac.targetTempC}°
                  </div>
                  <div className="mt-1 text-[11px] font-medium text-[#686860]">
                    {isTr ? "Hedef Sıcaklık" : "Target Temp"}
                  </div>
                </div>

                <button
                  type="button"
                  aria-label="Sıcaklığı Artır"
                  disabled={busy || !hvac.power || hvac.targetTempC >= hvac.maxTempC}
                  onClick={() => sendHvac({ targetTempC: hvac.targetTempC + 1 })}
                  className="flex h-14 w-14 shrink-0 items-center justify-center rounded-full bg-[#ECE8DF] text-[#1F4A2E] shadow-[5px_5px_10px_#D6D1C4,-5px_-5px_10px_#FFFFFF] active:scale-95 disabled:opacity-40"
                >
                  <Plus className="h-6 w-6" />
                </button>
              </div>

              <button
                type="button"
                disabled={busy || (!hvac.power && doorBlocksAc)}
                onClick={() =>
                  sendHvac(
                    { power: !hvac.power },
                    hvac.power ? "Klima kapatıldı." : "Klima açıldı."
                  )
                }
                className={`flex min-h-[50px] w-full items-center justify-center gap-2 rounded-[18px] text-sm font-bold transition active:scale-[0.98] disabled:opacity-45 ${
                  hvac.power
                    ? "bg-[#9E2A2B] text-white shadow-[0_6px_14px_rgba(158,42,43,0.28)]"
                    : "bg-[#1F4A2E] text-white shadow-[0_6px_14px_rgba(31,74,46,0.28)]"
                }`}
              >
                <Power className="h-4 w-4" />
                <span>{hvac.power ? (isTr ? "Klimayı Kapat" : "Turn AC Off") : (isTr ? "Klimayı Aç" : "Turn AC On")}</span>
              </button>
            </div>

            {/* Mod Seçici */}
            <div className="grid grid-cols-5 gap-1.5">
              {modeChoices.map(({ id, label, icon: Icon }) => {
                const allowed = hvac.allowedModes.includes(id);
                const active = hvac.power && hvac.mode === id;
                return (
                  <button
                    key={id}
                    type="button"
                    disabled={busy || !allowed || doorBlocksAc}
                    onClick={() => sendHvac({ power: true, mode: id })}
                    className={`flex min-h-[54px] flex-col items-center justify-center gap-1 rounded-[16px] text-[10.5px] font-semibold transition active:scale-95 disabled:opacity-35 ${
                      active
                        ? "bg-[#1F4A2E] text-white shadow-[0_4px_12px_rgba(31,74,46,0.25)]"
                        : "bg-[#F7F4EE] text-[#20201C] shadow-[4px_4px_8px_#DDD8CC,-4px_-4px_8px_#FFFFFF]"
                    }`}
                  >
                    <Icon className="h-4 w-4" />
                    <span>{label}</span>
                  </button>
                );
              })}
            </div>

            {/* Fan Hızı Seçici */}
            <div className="rounded-[20px] bg-[#ECE8DF] p-3 shadow-[inset_3px_3px_7px_#D8D2C5,inset_-3px_-3px_7px_#FFFFFF]">
              <div className="mb-2 flex items-center justify-between px-1 text-[10px] font-bold uppercase tracking-[0.14em] text-[#686860]">
                <span>{isTr ? "FAN HIZI" : "FAN SPEED"}</span>
                <span>Maks: {hvac.maxFanSpeed}</span>
              </div>
              <div className="grid grid-cols-4 gap-1.5">
                {fanChoices.map((fc) => {
                  const fcIdx = FAN_ORDER.indexOf(fc.id);
                  const allowed = fc.id === "auto" || (maxFanIdx >= 0 && fcIdx <= maxFanIdx);
                  const active = hvac.fanSpeed === fc.id;
                  return (
                    <button
                      key={fc.id}
                      type="button"
                      disabled={busy || !hvac.power || !allowed}
                      onClick={() => sendHvac({ fanSpeed: fc.id })}
                      className={`min-h-[44px] rounded-[13px] text-xs font-semibold transition active:scale-95 disabled:opacity-35 ${
                        active
                          ? "bg-[#1F4A2E] text-white shadow-sm"
                          : "bg-[#F7F4EE] text-[#20201C]"
                      }`}
                    >
                      {fc.label}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Salınım & Uyku */}
            {((pwaCfg?.showSwingToggle ?? true) || (pwaCfg?.showSleepToggle ?? true)) && (
              <div className="grid grid-cols-2 gap-2.5">
                {(pwaCfg?.showSwingToggle ?? true) && (
                  <button
                    type="button"
                    disabled={busy || !hvac.power}
                    onClick={() => {
                      const next = !swingOn;
                      setSwingOn(next);
                      sendHvac({}, next ? "Salınım açıldı" : "Salınım kapatıldı");
                    }}
                    className={`flex min-h-[46px] items-center justify-center gap-1.5 rounded-[16px] text-xs font-semibold transition active:scale-95 disabled:opacity-40 ${
                      swingOn
                        ? "bg-[#1F4A2E] text-white"
                        : "bg-[#F7F4EE] text-[#20201C] shadow-[4px_4px_8px_#DDD8CC,-4px_-4px_8px_#FFFFFF]"
                    }`}
                  >
                    <Wind className="h-4 w-4" />
                    <span>Salınım</span>
                  </button>
                )}
                {(pwaCfg?.showSleepToggle ?? true) && (
                  <button
                    type="button"
                    disabled={busy || !hvac.power}
                    onClick={() => {
                      const next = !sleepOn;
                      setSleepOn(next);
                      sendHvac(
                        { fanSpeed: next ? "low" : "auto" },
                        next ? "Sessiz uyku modu" : "Normal mod"
                      );
                    }}
                    className={`flex min-h-[46px] items-center justify-center gap-1.5 rounded-[16px] text-xs font-semibold transition active:scale-95 disabled:opacity-40 ${
                      sleepOn
                        ? "bg-[#1F4A2E] text-white"
                        : "bg-[#F7F4EE] text-[#20201C] shadow-[4px_4px_8px_#DDD8CC,-4px_-4px_8px_#FFFFFF]"
                    }`}
                  >
                    <Moon className="h-4 w-4" />
                    <span>Uyku</span>
                  </button>
                )}
              </div>
            )}

            {/* Klima Otomatik Kapatma (15/30/45/60/90 dk) */}
            <AutoOffTimerBar
              title={isTr ? "Klima Otomatik Kapatma" : "AC Auto-Off Timer"}
              activeMinutes={acTimerMins}
              selectedPreset={unit.autoOffTimers?.acMinutes ?? 0}
              busy={busy}
              onSelect={(minutes) =>
                void sendCommand(
                  { target: "ac_timer", minutes },
                  minutes === 0
                    ? "Klima otomatik kapatma iptal edildi."
                    : `Klima ${minutes} dk sonra otomatik kapanacak.`
                )
              }
            />
          </div>
        )}
      </div>
    </section>
  );
}

function AutoOffTimerBar({
  title,
  activeMinutes,
  selectedPreset,
  busy,
  onSelect,
}: {
  title: string;
  activeMinutes: number | null;
  selectedPreset: number;
  busy: boolean;
  onSelect: (minutes: TimerMinutes) => void;
}) {
  return (
    <div className="rounded-[20px] bg-[#F7F4EE] p-3.5 shadow-[5px_5px_12px_#DDD8CC,-5px_-5px_12px_#FFFFFF]">
      <div className="mb-2.5 flex items-center justify-between gap-2">
        <div className="flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-[0.12em] text-[#1F4A2E]">
          <Clock className="h-3.5 w-3.5" />
          <span>{title}</span>
        </div>
        {activeMinutes ? (
          <span className="rounded-full bg-[#EAF3DE] border border-[#C0DD97] px-2 py-0.5 text-[10.5px] font-bold text-[#1F4A2E]">
            {activeMinutes} dk kaldı
          </span>
        ) : (
          <span className="text-[10.5px] font-medium text-[#686860]">Kapalı</span>
        )}
      </div>
      <div className="grid grid-cols-3 gap-1.5 sm:grid-cols-6">
        {TIMER_OPTIONS.map((m) => {
          const isSelected =
            m === 0 ? !activeMinutes : Boolean(activeMinutes && selectedPreset === m);
          return (
            <button
              key={m}
              type="button"
              disabled={busy}
              onClick={() => onSelect(m)}
              className={`min-h-[44px] rounded-[13px] text-xs font-semibold transition active:scale-95 disabled:opacity-45 ${
                isSelected
                  ? "bg-[#1F4A2E] text-white shadow-sm"
                  : "bg-[#ECE8DF] text-[#20201C] hover:bg-[#E2DDD0]"
              }`}
            >
              {m === 0 ? "Kapalı" : `${m} dk`}
            </button>
          );
        })}
      </div>
    </div>
  );
}
