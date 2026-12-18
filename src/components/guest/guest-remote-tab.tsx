"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { signInWithCustomToken, signOut } from "firebase/auth";
import { collection, doc, onSnapshot, type Timestamp } from "firebase/firestore";
import { httpsCallable } from "firebase/functions";
import {
  AlertTriangle,
  ArrowLeft,
  Blinds,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  Clock,
  Droplets,
  Fan,
  Flame,
  Home,
  Lightbulb,
  Loader2,
  Lock,
  Menu,
  Minus,
  Moon,
  Plus,
  Power,
  RefreshCw,
  Sliders,
  Snowflake,
  Sparkles,
  Sun,
  Sunset,
  Thermometer,
  Tv,
  Tv2,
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
type RemoteView = "tv" | "ac" | "devices";
type TimerMinutes = 0 | 15 | 30 | 45 | 60 | 90;
type CustomDeviceType =
  | "tv"
  | "ac"
  | "lighting"
  | "fan"
  | "fireplace"
  | "shutter"
  | "awning"
  | "other";

interface CustomDeviceAutomation {
  sunsetOnEnabled: boolean;
  sunsetOffTime?: string | null;
  sensorLightAutoEnabled: boolean;
  scheduleEnabled: boolean;
  scheduleStartTime?: string | null;
  scheduleEndTime?: string | null;
  lastAutoState?: boolean | null;
  lastAutoReason?: string | null;
  lastAutoAt?: string | null;
}

interface CustomIrDevice {
  id: string;
  type: CustomDeviceType;
  name: string;
  singleButton?: boolean;
  onButtonId: string;
  offButtonId: string;
  hasOnSignal: boolean;
  hasOffSignal: boolean;
  lastPowerState?: boolean | null;
  automation?: CustomDeviceAutomation | null;
}

function estimateLocalSunsetHHMM(lat = 41.0082, lon = 28.9784): string {
  const now = new Date();
  const start = new Date(now.getFullYear(), 0, 0);
  const doy = Math.floor((now.getTime() - start.getTime()) / 86_400_000);
  const rad = Math.PI / 180;
  const deg = 180 / Math.PI;
  const lngHour = lon / 15;
  const t = doy + (18 - lngHour) / 24;
  const M = 0.9856 * t - 3.289;
  const L = (((M + 1.916 * Math.sin(M * rad) + 0.02 * Math.sin(2 * M * rad) + 282.634) % 360) + 360) % 360;
  let RA = ((deg * Math.atan(0.91764 * Math.tan(L * rad))) % 360 + 360) % 360;
  RA = (RA + (Math.floor(L / 90) * 90 - Math.floor(RA / 90) * 90)) / 15;
  const sinDec = 0.39782 * Math.sin(L * rad);
  const cosDec = Math.cos(Math.asin(sinDec));
  const cosH = (Math.cos(90.833 * rad) - sinDec * Math.sin(lat * rad)) / (cosDec * Math.cos(lat * rad));
  if (cosH > 1 || cosH < -1) return "18:00";
  const H = (deg * Math.acos(cosH)) / 15;
  const UT = (((H + RA - 0.06571 * t - 6.622 - lngHour) % 24) + 24) % 24;
  const localMins = ((Math.round(UT * 60 - now.getTimezoneOffset()) % 1440) + 1440) % 1440;
  return `${String(Math.floor(localMins / 60)).padStart(2, "0")}:${String(localMins % 60).padStart(2, "0")}`;
}

const CUSTOM_TYPE_LABELS: Record<CustomDeviceType, { tr: string; en: string }> = {
  tv: { tr: "TV", en: "TV" },
  ac: { tr: "Klima", en: "AC" },
  lighting: { tr: "Aydınlatma", en: "Lighting" },
  fan: { tr: "Vantilatör", en: "Fan" },
  fireplace: { tr: "Şömine", en: "Fireplace" },
  shutter: { tr: "Panjur", en: "Shutter" },
  awning: { tr: "Gölgelik", en: "Awning" },
  other: { tr: "Cihaz", en: "Device" },
};

function GuestCustomDeviceIcon({
  type,
  className = "h-5 w-5",
}: {
  type: CustomDeviceType;
  className?: string;
}) {
  switch (type) {
    case "tv":
      return <Tv className={className} />;
    case "ac":
      return <Snowflake className={className} />;
    case "lighting":
      return <Lightbulb className={className} />;
    case "fan":
      return <Fan className={className} />;
    case "fireplace":
      return <Flame className={className} />;
    case "shutter":
      return <Blinds className={className} />;
    case "awning":
      return <Sun className={className} />;
    default:
      return <Power className={className} />;
  }
}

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
  customDevices?: CustomIrDevice[];
  autonomy: {
    doorOpenAutoOffEnabled: boolean;
    doorOpenDelaySec: number;
  };
  pwaConfig?: {
    showWeather?: boolean;
    cityName?: string;
    latitude?: number;
    longitude?: number;
    showClimateCard?: boolean;
    enableTvTab?: boolean;
    enableAcTab?: boolean;
    showSwingToggle?: boolean;
    showSleepToggle?: boolean;
    visibleTvButtons?: string[];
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
  signature?: string;
}

interface WeatherChip {
  temp: string;
  label: string;
  icon: string;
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
  const [view, setView] = useState<RemoteView>("tv");
  const [phase, setPhase] = useState<
    | { kind: "loading" }
    | { kind: "locked"; title: string; message: string }
    | { kind: "active"; propertyId: string; unitId: string; hubMac: string; validUntilMs: number }
  >({ kind: "loading" });

  const [unit, setUnit] = useState<GuestUnitDoc | null>(null);
  const [learnedButtons, setLearnedButtons] = useState<LearnedButton[]>([]);
  const [inFlightCount, setInFlightCount] = useState(0);
  const [statusBanner, setStatusBanner] = useState<{ text: string; isError?: boolean } | null>(null);
  const statusTimeoutRef = useRef<number | null>(null);
  const [swingOn, setSwingOn] = useState(false);
  const [sleepOn, setSleepOn] = useState(false);
  const [nowMs, setNowMs] = useState(() => Date.now());
  const [weather, setWeather] = useState<WeatherChip>({
    temp: "--°",
    label: "İstanbul",
    icon: "☁️",
  });

  const showBanner = useCallback((text: string, isError = false) => {
    setStatusBanner({ text, isError });
    if (statusTimeoutRef.current) window.clearTimeout(statusTimeoutRef.current);
    statusTimeoutRef.current = window.setTimeout(() => setStatusBanner(null), 2200);
  }, []);

  useEffect(() => {
    return () => {
      if (statusTimeoutRef.current) window.clearTimeout(statusTimeoutRef.current);
    };
  }, []);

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

  const fallbackQrRef = useRef<string | null>(null);
  fallbackQrRef.current =
    matchedRoom?.remoteHub?.enabled && matchedRoom.remoteHub.activeQrUrl
      ? matchedRoom.remoteHub.activeQrUrl
      : null;

  const isTrRef = useRef(isTr);
  isTrRef.current = isTr;
  const optimisticCustomPowerRef = useRef<Map<string, { state: boolean; untilMs: number }>>(new Map());

  const hotelId = (hotel?.id || "").trim();
  const roomKey = (roomNumber || "").trim();

  const connectRoomSession = useCallback(async () => {
    const tr = isTrRef.current;
    if (!isPurelyRemoteConfigured) {
      setPhase({
        kind: "locked",
        title: tr ? "Bağlantı Yapılandırılmadı" : "Remote Not Configured",
        message: tr
          ? "Akıllı kumanda servisi şu an yapılandırılmamış."
          : "Smart remote service is not configured.",
      });
      return;
    }

    if (!hotelId || !roomKey) {
      setPhase({
        kind: "locked",
        title: tr ? "Oda Bulunamadı" : "Room Not Found",
        message: tr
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
      } else if (fallbackQrRef.current) {
        activeQrUrl = fallbackQrRef.current;
      }
    } catch {
      if (fallbackQrRef.current) {
        activeQrUrl = fallbackQrRef.current;
      }
    }

    if (!activeQrUrl) {
      setPhase({
        kind: "locked",
        title: tr ? "Akıllı Kumanda Aktif Değil" : "Smart Remote Unavailable",
        message: tr
          ? "Bu birim için akıllı TV/Klima kumandası henüz aktif edilmemiş veya check-out saatiniz dolmuş."
          : "Smart TV & AC remote is not active for this unit or your check-out time has passed.",
      });
      return;
    }

    const parsed = parseSessionFromUrl(activeQrUrl);
    if (!parsed) {
      setPhase({
        kind: "locked",
        title: tr ? "Geçersiz Oda Bağlantısı" : "Invalid Room Link",
        message: tr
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
      let message = tr
        ? "Kumanda oturumu doğrulanamadı. Lütfen tekrar deneyin."
        : "Unable to verify remote session. Please try again.";
      if (rawMsg.includes("check-in")) {
        message = tr
          ? "Oda kumandası check-in saatiniz başladığında otomatik açılacaktır."
          : "Remote access activates at your scheduled check-in time.";
      } else if (rawMsg.includes("ended") || rawMsg.includes("closed")) {
        message = tr
          ? "Check-out saatiniz dolduğu için oda kumandasına erişim kapatılmıştır."
          : "Remote access has closed after check-out.";
      }
      setPhase({
        kind: "locked",
        title: tr ? "Erişim Kilitli" : "Access Locked",
        message,
      });
    }
  }, [hotelId, roomKey]);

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
            title: isTrRef.current ? "Oda Bulunamadı" : "Unit Not Found",
            message: isTrRef.current ? "Bu oda artık aktif değil." : "This unit is no longer active.",
          });
          return;
        }
        const data = snap.data() as GuestUnitDoc;
        if (!data.guestAccess?.active) {
          void signOut(guestAuth);
          setPhase({
            kind: "locked",
            title: isTrRef.current ? "Check-Out Tamamlandı" : "Check-Out Completed",
            message: isTrRef.current
              ? "Konaklamanız sona erdiği için kumanda erişimi kapatıldı."
              : "Your stay has ended and remote control has been locked.",
          });
          return;
        }
        const nowSnapMs = Date.now();
        if (Array.isArray(data.customDevices) && optimisticCustomPowerRef.current.size > 0) {
          data.customDevices = data.customDevices.map((c) => {
            const pending = optimisticCustomPowerRef.current.get(c.id);
            if (!pending) return c;
            if (nowSnapMs > pending.untilMs || c.lastPowerState === pending.state) {
              optimisticCustomPowerRef.current.delete(c.id);
              return c;
            }
            return { ...c, lastPowerState: pending.state };
          });
        }
        setUnit(data);
      },
      () => {
        setPhase({
          kind: "locked",
          title: isTrRef.current ? "Oturum Süresi Doldu" : "Session Expired",
          message: isTrRef.current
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
          const sig =
            typeof raw.data === "string" && raw.data.trim()
              ? `${String(raw.protocol || "").toUpperCase()}:${raw.data.trim().toUpperCase()}`
              : typeof raw.rawString === "string" && raw.rawString.trim()
                ? `RAW:${raw.rawString.trim()}`
                : "";
          return {
            id: d.id,
            label: typeof raw.label === "string" && raw.label ? raw.label : d.id,
            category: raw.category === "tv" || raw.category === "ac" ? raw.category : "other",
            signature: sig,
          };
        })
      );
    });

    let expiryTimer: number | null = null;
    const scheduleExpiry = () => {
      const remaining = phase.validUntilMs - Date.now();
      if (remaining <= 0) {
        void signOut(guestAuth);
        setPhase({
          kind: "locked",
          title: isTrRef.current ? "Check-Out Saati Doldu" : "Check-Out Reached",
          message: isTrRef.current
            ? "Check-out saatiniz dolduğu için kumanda erişimi kilitlendi."
            : "Remote access is locked after check-out.",
        });
        return;
      }
      // Browser setTimeout clamps/overflows delays > 2^31-1 ms (~24.8 days) to 0ms.
      // Cap each hop to 2,000,000,000 ms (~23 days) and re-check safely.
      const delay = Math.min(remaining + 500, 2_000_000_000);
      expiryTimer = window.setTimeout(scheduleExpiry, delay);
    };
    scheduleExpiry();

    return () => {
      unsubUnit();
      unsubLearned();
      if (expiryTimer !== null) window.clearTimeout(expiryTimer);
    };
  }, [phase]);

  const pwaCfg = unit?.pwaConfig;
  const enableTvTab = pwaCfg?.enableTvTab ?? true;
  const enableAcTab = pwaCfg?.enableAcTab ?? true;
  const showWeather = pwaCfg?.showWeather ?? true;
  const showClimate = pwaCfg?.showClimateCard ?? true;
  const weatherCity = pwaCfg?.cityName || "İstanbul";
  const weatherLat = pwaCfg?.latitude ?? 41.01;
  const weatherLon = pwaCfg?.longitude ?? 28.98;

  useEffect(() => {
    if (!showWeather || phase.kind !== "active") return;
    let cancelled = false;
    const loadWeather = async () => {
      try {
        const res = await fetch(
          `https://api.open-meteo.com/v1/forecast?latitude=${weatherLat}&longitude=${weatherLon}&current=temperature_2m,weather_code&timezone=auto`
        );
        if (!res.ok) return;
        const data = await res.json();
        if (cancelled) return;
        const c = data.current;
        const code = typeof c?.weather_code === "number" ? c.weather_code : -1;
        const [desc, emoji] = WEATHER_CODES[code] || ["", "🌡️"];
        setWeather({
          temp: `${Math.round(c.temperature_2m)}°`,
          label: desc ? `${weatherCity} · ${desc}` : weatherCity,
          icon: emoji,
        });
      } catch {
        /* ignore weather fetch failure */
      }
    };
    void loadWeather();
    const t = window.setInterval(() => void loadWeather(), 900000);
    return () => {
      cancelled = true;
      window.clearInterval(t);
    };
  }, [showWeather, weatherCity, weatherLat, weatherLon, phase.kind]);

  const learnedMap = useMemo(
    () => new Map(learnedButtons.map((b) => [b.id, b])),
    [learnedButtons]
  );

  const readyCustomDevices = useMemo(
    () =>
      (unit?.customDevices || []).filter(
        (d) =>
          d.hasOnSignal ||
          d.hasOffSignal ||
          learnedMap.has(d.onButtonId) ||
          learnedMap.has(d.offButtonId)
      ),
    [unit?.customDevices, learnedMap]
  );
  const enableDevicesTab = readyCustomDevices.length > 0;

  useEffect(() => {
    if (view === "devices" && !enableDevicesTab) {
      setView(enableTvTab ? "tv" : "ac");
    } else if (view === "tv" && !enableTvTab && enableAcTab) {
      setView("ac");
    } else if (view === "ac" && !enableAcTab && enableTvTab) {
      setView("tv");
    }
  }, [view, enableTvTab, enableAcTab, enableDevicesTab]);

  const sendCommand = useCallback(
    async (payload: Record<string, unknown>, feedbackText?: string) => {
      if (typeof navigator !== "undefined" && "vibrate" in navigator) {
        try {
          navigator.vibrate(14);
        } catch {}
      }
      if (feedbackText) {
        showBanner(feedbackText, false);
      }
      setInFlightCount((c) => c + 1);
      try {
        const fn = httpsCallable<
          Record<string, unknown>,
          {
            wasClamped?: boolean;
            clampReasons?: string[];
            hubAcked?: boolean;
            roundtripMs?: number | null;
          }
        >(getPurelyRemoteGuestFunctions(), "sendGuestRemoteCommand");
        const { data } = await fn(payload);
        if (data?.wasClamped && data.clampReasons?.length) {
          showBanner(data.clampReasons[0], false);
          toast.info(data.clampReasons[0]);
        } else if (data?.hubAcked === false) {
          const warn = isTrRef.current
            ? "Hub yanıt vermedi — tekrar deneyin"
            : "Hub did not respond — please retry";
          showBanner(warn, true);
          toast.error(warn);
        } else if (data?.hubAcked === true && feedbackText) {
          const ms = typeof data.roundtripMs === "number" ? ` · ${data.roundtripMs} ms` : "";
          showBanner(`✓ ${feedbackText}${ms}`, false);
        }
      } catch (err: unknown) {
        const msg = err instanceof Error ? err.message : "Komut gönderilemedi.";
        showBanner(msg, true);
        toast.error(msg);
      } finally {
        setInFlightCount((c) => Math.max(0, c - 1));
      }
    },
    [showBanner]
  );

  const acTimerMins = remainingMinutes(unit?.autoOffTimers?.acOffAt, nowMs);
  const tvTimerMins = remainingMinutes(unit?.autoOffTimers?.tvOffAt, nowMs);

  const shellHeightClass =
    "h-[calc(100dvh-148px-env(safe-area-inset-top,0px)-env(safe-area-inset-bottom,0px))] min-h-[400px] sm:max-h-[780px] pt-2 pb-2.5";

  if (phase.kind === "loading" || (phase.kind === "active" && !unit)) {
    return (
      <section className={`w-full max-w-full flex items-center justify-center ${shellHeightClass}`}>
        <div className="w-full max-w-[420px] rounded-[26px] border border-[rgba(224,184,102,0.45)] bg-[#F7F3EA]/90 backdrop-blur-xl p-10 text-center shadow-[0_14px_34px_rgba(32,26,18,0.12)]">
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
      <section className={`w-full max-w-full flex items-center justify-center ${shellHeightClass}`}>
        <div className="luxury-service-card w-full max-w-[420px] rounded-[26px] p-6 text-center space-y-3">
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

    setUnit((prev) =>
      prev
        ? {
            ...prev,
            hvacConfig: {
              ...prev.hvacConfig,
              power,
              mode,
              targetTempC: tempC,
              fanSpeed,
            },
          }
        : prev
    );

    const feedback =
      label ||
      (power ? `Klima · ${tempC}°C (${mode.toUpperCase()})` : "Klima · Kapalı");

    void sendCommand(
      { target: "hvac", power, mode, tempC, fanSpeed, turbo: false },
      feedback
    );
  };

  return (
    <section className={`w-full max-w-full overflow-hidden flex flex-col ${shellHeightClass}`}>
      <div
        className="relative mx-auto flex h-full w-full max-w-[430px] flex-1 flex-col justify-between overflow-y-auto rounded-[28px] border border-[rgba(224,184,102,0.52)] px-4 py-3 text-[#1F1E1A] shadow-[0_14px_34px_rgba(32,26,18,0.14),inset_0_1px_2px_rgba(255,255,255,0.88)] backdrop-blur-xl"
        style={{
          background:
            "linear-gradient(165deg, rgba(251, 248, 241, 0.94) 0%, rgba(244, 238, 226, 0.92) 55%, rgba(238, 230, 214, 0.94) 100%)",
        }}
      >
        {/* Top Segmented Switcher: TV | Klima (| Cihazlar when defined) */}
        {((enableTvTab ? 1 : 0) + (enableAcTab ? 1 : 0) + (enableDevicesTab ? 1 : 0)) > 1 && (
          <div
            role="tablist"
            aria-label="Kumanda seçimi"
            className={`grid gap-1.5 rounded-full bg-[#E7E0D2]/90 p-1 shadow-[inset_0_2px_5px_rgba(68,54,32,0.12),0_1px_0_rgba(255,255,255,0.8)] shrink-0 ${
              enableDevicesTab && enableTvTab && enableAcTab ? "grid-cols-3" : "grid-cols-2"
            }`}
          >
            {enableTvTab && (
              <button
                type="button"
                role="tab"
                aria-selected={view === "tv"}
                onClick={() => setView("tv")}
                className={`flex h-[42px] items-center justify-center gap-1.5 rounded-full text-[12.5px] font-semibold tracking-wide transition-all cursor-pointer ${
                  view === "tv"
                    ? "bg-[#1F4A2E] text-[#FAF8F3] shadow-[0_6px_14px_rgba(31,74,46,0.28)]"
                    : "text-[#5A5042] hover:text-[#1F1E1A]"
                }`}
              >
                <Tv className="h-4 w-4 shrink-0" />
                <span translate="no" className="notranslate">TV</span>
              </button>
            )}
            {enableAcTab && (
              <button
                type="button"
                role="tab"
                aria-selected={view === "ac"}
                onClick={() => setView("ac")}
                className={`flex h-[42px] items-center justify-center gap-1.5 rounded-full text-[12.5px] font-semibold tracking-wide transition-all cursor-pointer ${
                  view === "ac"
                    ? "bg-[#1F4A2E] text-[#FAF8F3] shadow-[0_6px_14px_rgba(31,74,46,0.28)]"
                    : "text-[#5A5042] hover:text-[#1F1E1A]"
                }`}
              >
                <Snowflake className="h-4 w-4 shrink-0" />
                <span>{isTr ? "Klima" : "AC"}</span>
              </button>
            )}
            {enableDevicesTab && (
              <button
                type="button"
                role="tab"
                aria-selected={view === "devices"}
                onClick={() => setView("devices")}
                className={`flex h-[42px] items-center justify-center gap-1.5 rounded-full text-[12.5px] font-semibold tracking-wide transition-all cursor-pointer ${
                  view === "devices"
                    ? "bg-[#1F4A2E] text-[#FAF8F3] shadow-[0_6px_14px_rgba(31,74,46,0.28)]"
                    : "text-[#5A5042] hover:text-[#1F1E1A]"
                }`}
              >
                <Sliders className="h-4 w-4 shrink-0" />
                <span className="truncate">{isTr ? "Cihazlar" : "Devices"}</span>
              </button>
            )}
          </div>
        )}

        {/* Non-Layout-Shifting Floating Status Pill */}
        {statusBanner && (
          <div
            role="status"
            aria-live="polite"
            className={`pointer-events-none absolute left-1/2 top-[62px] z-30 flex -translate-x-1/2 items-center gap-1.5 rounded-full px-3.5 py-1 text-[11px] font-semibold shadow-lg whitespace-nowrap ${
              statusBanner.isError
                ? "bg-[#9E2A2B] text-white"
                : "bg-[#1F4A2E] text-[#FAF8F3]"
            }`}
          >
            <span>{statusBanner.text}</span>
            {inFlightCount > 0 && <Loader2 className="h-3 w-3 shrink-0 animate-spin" />}
          </div>
        )}

        {/* ================================================================ */}
        {/* VIEW 1: TV KUMANDASI — Sculptural Circular Wheel & Full-Height   */}
        {/* ================================================================ */}
        {view === "tv" && (
          <div className="flex flex-1 flex-col justify-between gap-1.5 pt-2 min-h-0">
            {/* Row 1: Power · Mute · Source */}
            <div className="grid grid-cols-3 gap-2 shrink-0">
              {isBtnVisible("tv_power") && (
                <button
                  type="button"
                  onClick={() => void sendCommand({ target: "tv", buttonName: "tv_power" }, "TV · Güç")}
                  className="flex h-[44px] items-center justify-center gap-1.5 rounded-full bg-gradient-to-b from-[#B33939] to-[#8F2425] text-white text-xs font-semibold tracking-wide shadow-[0_6px_14px_rgba(143,36,37,0.28),inset_0_1px_1px_rgba(255,255,255,0.3)] active:scale-95 cursor-pointer"
                >
                  <Power className="h-4 w-4" />
                  <span>{isTr ? "Güç" : "Power"}</span>
                </button>
              )}
              {isBtnVisible("tv_mute") && (
                <button
                  type="button"
                  onClick={() => void sendCommand({ target: "tv", buttonName: "tv_mute" }, "TV · Sessiz")}
                  className="flex h-[44px] items-center justify-center gap-1.5 rounded-full border border-white/80 bg-[#FAF7F0] text-xs font-semibold text-[#2A2620] shadow-[0_5px_12px_rgba(68,54,32,0.09),inset_0_1px_1px_#FFFFFF] active:scale-95 cursor-pointer"
                >
                  <VolumeX className="h-4 w-4 text-[#8C6D46]" />
                  <span>{isTr ? "Sessiz" : "Mute"}</span>
                </button>
              )}
              {isBtnVisible("tv_source") && (
                <button
                  type="button"
                  onClick={() => void sendCommand({ target: "tv", buttonName: "tv_source" }, "TV · Kaynak")}
                  className="flex h-[44px] items-center justify-center gap-1.5 rounded-full border border-white/80 bg-[#FAF7F0] text-xs font-semibold text-[#2A2620] shadow-[0_5px_12px_rgba(68,54,32,0.09),inset_0_1px_1px_#FFFFFF] active:scale-95 cursor-pointer"
                >
                  <Tv2 className="h-4 w-4 text-[#8C6D46]" />
                  <span>{isTr ? "Kaynak" : "Source"}</span>
                </button>
              )}
            </div>

            {/* Hero Centerpiece: Sculptural Circular Touch Wheel */}
            <div className="flex flex-1 items-center justify-center py-1 min-h-0">
              <div className="relative h-[clamp(164px,26dvh,224px)] w-[clamp(164px,26dvh,224px)] rounded-full border border-white/90 bg-gradient-to-b from-[#FAF7F0] to-[#EAE2D3] shadow-[0_14px_28px_rgba(64,48,24,0.14),inset_0_2px_4px_rgba(255,255,255,0.95)]">
                {/* Subtle Inner Track Ring */}
                <div className="pointer-events-none absolute inset-[13px] rounded-full border border-[#D7CCB8]/55" />

                {/* UP */}
                <button
                  type="button"
                  aria-label="Yukarı"
                  onClick={() => void sendCommand({ target: "tv", buttonName: "tv_up" }, "TV · Yukarı")}
                  className="absolute left-1/2 top-1.5 flex h-[48px] w-[72px] -translate-x-1/2 items-center justify-center rounded-full text-[#2A2620] transition hover:text-[#1F4A2E] active:scale-90 cursor-pointer"
                >
                  <ChevronUp className="h-6 w-6 stroke-[2.2]" />
                </button>

                {/* DOWN */}
                <button
                  type="button"
                  aria-label="Aşağı"
                  onClick={() => void sendCommand({ target: "tv", buttonName: "tv_down" }, "TV · Aşağı")}
                  className="absolute bottom-1.5 left-1/2 flex h-[48px] w-[72px] -translate-x-1/2 items-center justify-center rounded-full text-[#2A2620] transition hover:text-[#1F4A2E] active:scale-90 cursor-pointer"
                >
                  <ChevronDown className="h-6 w-6 stroke-[2.2]" />
                </button>

                {/* LEFT */}
                <button
                  type="button"
                  aria-label="Sol"
                  onClick={() => void sendCommand({ target: "tv", buttonName: "tv_left" }, "TV · Sol")}
                  className="absolute left-1.5 top-1/2 flex h-[72px] w-[48px] -translate-y-1/2 items-center justify-center rounded-full text-[#2A2620] transition hover:text-[#1F4A2E] active:scale-90 cursor-pointer"
                >
                  <ChevronLeft className="h-6 w-6 stroke-[2.2]" />
                </button>

                {/* RIGHT */}
                <button
                  type="button"
                  aria-label="Sağ"
                  onClick={() => void sendCommand({ target: "tv", buttonName: "tv_right" }, "TV · Sağ")}
                  className="absolute right-1.5 top-1/2 flex h-[72px] w-[48px] -translate-y-1/2 items-center justify-center rounded-full text-[#2A2620] transition hover:text-[#1F4A2E] active:scale-90 cursor-pointer"
                >
                  <ChevronRight className="h-6 w-6 stroke-[2.2]" />
                </button>

                {/* Center Raised Sculpted OK Disc */}
                <button
                  type="button"
                  translate="no"
                  onClick={() => void sendCommand({ target: "tv", buttonName: "tv_ok" }, "TV · OK")}
                  className="notranslate absolute left-1/2 top-1/2 flex h-[clamp(62px,10dvh,78px)] w-[clamp(62px,10dvh,78px)] -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full bg-gradient-to-b from-[#295E3B] to-[#1A3F27] text-sm font-bold tracking-[0.14em] text-[#FAF8F3] ring-4 ring-[#F6F1E7] shadow-[0_8px_18px_rgba(26,63,39,0.34),inset_0_1px_1px_rgba(255,255,255,0.28)] active:scale-95 cursor-pointer"
                >
                  OK
                </button>
              </div>
            </div>

            {/* Bottom Control Cluster — Proportional spacing without HDMI1 */}
            <div className="space-y-2.5 shrink-0">
              {/* Row 2: Back · Home · Menu */}
              <div className="grid grid-cols-3 gap-2">
                {isBtnVisible("tv_back") && (
                  <button
                    type="button"
                    onClick={() => void sendCommand({ target: "tv", buttonName: "tv_back" }, "TV · Geri")}
                    className="flex h-[44px] items-center justify-center gap-1.5 rounded-full border border-white/80 bg-[#FAF7F0] text-xs font-semibold text-[#2A2620] shadow-[0_4px_10px_rgba(68,54,32,0.08)] active:scale-95 cursor-pointer"
                  >
                    <ArrowLeft className="h-4 w-4 text-[#8C6D46]" />
                    <span>{isTr ? "Geri" : "Back"}</span>
                  </button>
                )}
                {isBtnVisible("tv_home") && (
                  <button
                    type="button"
                    onClick={() => void sendCommand({ target: "tv", buttonName: "tv_home" }, "TV · Ana Menü")}
                    className="flex h-[44px] items-center justify-center gap-1.5 rounded-full border border-white/80 bg-[#FAF7F0] text-xs font-semibold text-[#2A2620] shadow-[0_4px_10px_rgba(68,54,32,0.08)] active:scale-95 cursor-pointer"
                  >
                    <Home className="h-4 w-4 text-[#8C6D46]" />
                    <span>{isTr ? "Ana" : "Home"}</span>
                  </button>
                )}
                {isBtnVisible("tv_menu") && (
                  <button
                    type="button"
                    onClick={() => void sendCommand({ target: "tv", buttonName: "tv_menu" }, "TV · Menü")}
                    className="flex h-[44px] items-center justify-center gap-1.5 rounded-full border border-white/80 bg-[#FAF7F0] text-xs font-semibold text-[#2A2620] shadow-[0_4px_10px_rgba(68,54,32,0.08)] active:scale-95 cursor-pointer"
                  >
                    <Menu className="h-4 w-4 text-[#8C6D46]" />
                    <span>{isTr ? "Menü" : "Menu"}</span>
                  </button>
                )}
              </div>

              {/* Row 3: Twin Ergonomic Rocker Capsules (SES & KANAL) */}
              <div className="grid grid-cols-2 gap-2">
                <div className="flex h-[48px] items-center justify-between rounded-full border border-white/80 bg-[#FAF7F0] px-1.5 shadow-[0_5px_12px_rgba(68,54,32,0.09),inset_0_1px_1px_#FFFFFF]">
                  <button
                    type="button"
                    aria-label="Ses Azalt"
                    onClick={() => void sendCommand({ target: "tv", buttonName: "tv_vol_down" }, "TV · Ses −")}
                    className="flex h-[40px] w-[42px] items-center justify-center rounded-full bg-[#EFE9DC] text-[#1F4A2E] active:scale-90 cursor-pointer"
                  >
                    <Minus className="h-4 w-4 stroke-[2.2]" />
                  </button>
                  <span className="text-[10.5px] font-bold uppercase tracking-[0.14em] text-[#6B6153]">
                    {isTr ? "SES" : "VOL"}
                  </span>
                  <button
                    type="button"
                    aria-label="Ses Artır"
                    onClick={() => void sendCommand({ target: "tv", buttonName: "tv_vol_up" }, "TV · Ses +")}
                    className="flex h-[40px] w-[42px] items-center justify-center rounded-full bg-[#EFE9DC] text-[#1F4A2E] active:scale-90 cursor-pointer"
                  >
                    <Plus className="h-4 w-4 stroke-[2.2]" />
                  </button>
                </div>

                <div className="flex h-[48px] items-center justify-between rounded-full border border-white/80 bg-[#FAF7F0] px-1.5 shadow-[0_5px_12px_rgba(68,54,32,0.09),inset_0_1px_1px_#FFFFFF]">
                  <button
                    type="button"
                    aria-label="Önceki Kanal"
                    onClick={() => void sendCommand({ target: "tv", buttonName: "tv_ch_down" }, "TV · Kanal −")}
                    className="flex h-[40px] w-[42px] items-center justify-center rounded-full bg-[#EFE9DC] text-[#1F4A2E] active:scale-90 cursor-pointer"
                  >
                    <ChevronDown className="h-4 w-4 stroke-[2.2]" />
                  </button>
                  <span className="text-[10.5px] font-bold uppercase tracking-[0.12em] text-[#6B6153]">
                    {isTr ? "KANAL" : "CH"}
                  </span>
                  <button
                    type="button"
                    aria-label="Sonraki Kanal"
                    onClick={() => void sendCommand({ target: "tv", buttonName: "tv_ch_up" }, "TV · Kanal +")}
                    className="flex h-[40px] w-[42px] items-center justify-center rounded-full bg-[#EFE9DC] text-[#1F4A2E] active:scale-90 cursor-pointer"
                  >
                    <ChevronUp className="h-4 w-4 stroke-[2.2]" />
                  </button>
                </div>
              </div>

              {/* Row 4: Single Collapsible Auto-Off Timer Button */}
              <CollapsibleAutoOffButton
                label={isTr ? "Otomatik Kapatma" : "Auto-Off Timer"}
                activeMinutes={tvTimerMins}
                selectedPreset={unit.autoOffTimers?.tvMinutes ?? 0}
                isTr={isTr}
                onSelect={(minutes) => {
                  setUnit((prev) =>
                    prev
                      ? {
                          ...prev,
                          autoOffTimers: {
                            ...prev.autoOffTimers,
                            tvMinutes: minutes || null,
                            tvOffAt: minutes
                              ? ({ toMillis: () => Date.now() + minutes * 60000 } as Timestamp)
                              : null,
                          },
                        }
                      : prev
                  );
                  void sendCommand(
                    { target: "tv_timer", minutes },
                    minutes === 0
                      ? "TV otomatik kapatma kapalı"
                      : `TV ${minutes} dk sonra kapanacak`
                  );
                }}
              />
            </div>
          </div>
        )}

        {/* ================================================================ */}
        {/* VIEW 2: KLİMA KUMANDASI — Full-Height Sculpted Climate Control   */}
        {/* ================================================================ */}
        {view === "ac" && (
          <div className="flex flex-1 flex-col justify-between gap-1.5 pt-2 min-h-0">
            {doorBlocksAc && (
              <div className="flex items-center gap-2 rounded-2xl bg-[#FDECEC] border border-[#E5B8B8] px-3 py-1.5 text-[11px] font-medium text-[#9E2A2B] shrink-0">
                <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
                <span>
                  {isTr
                    ? "Kapı/pencere açık — klimayı açmak için kapatın."
                    : "Door/window open — close to turn AC on."}
                </span>
              </div>
            )}

            {/* Compact Proportional Weather + Room Climate Strip */}
            {(showWeather || showClimate) && (
              <div
                className={`grid shrink-0 items-center rounded-[16px] border border-white/85 bg-[#FAF7F0]/88 px-3 py-1.5 shadow-[0_4px_12px_rgba(68,54,32,0.06)] ${
                  showWeather && showClimate ? "grid-cols-2 divide-x divide-[#DED6C6]" : "grid-cols-1"
                }`}
              >
                {showWeather && (
                  <div className="flex items-center gap-2 pr-2 min-w-0">
                    <span className="text-[22px] leading-none shrink-0" aria-hidden="true">
                      {weather.icon}
                    </span>
                    <div className="min-w-0">
                      <div className="text-[9px] font-bold uppercase tracking-[0.12em] text-[#7A6F5E]">
                        {isTr ? "Hava Durumu" : "Weather"}
                      </div>
                      <div className="flex items-baseline gap-1.5 min-w-0">
                        <span translate="no" className="notranslate text-[15px] font-extrabold text-[#1F4A2E] leading-tight">
                          {weather.temp}
                        </span>
                        <span className="text-[10.5px] font-medium text-[#5A5042] truncate">
                          {weather.label}
                        </span>
                      </div>
                    </div>
                  </div>
                )}

                {showClimate && (
                  <div className={`flex items-center justify-between gap-2 min-w-0 ${showWeather ? "pl-3" : ""}`}>
                    <div className="min-w-0">
                      <div className="text-[9px] font-bold uppercase tracking-[0.12em] text-[#7A6F5E]">
                        {isTr ? "Oda Ortamı" : "Room Climate"}
                      </div>
                      <div className="mt-0.5 flex items-center gap-2.5">
                        <span translate="no" className="notranslate inline-flex items-center gap-0.5 text-[14.5px] font-extrabold text-[#1F4A2E] leading-tight">
                          <Thermometer className="h-3.5 w-3.5 text-[#8C6D46]" />
                          {typeof unit.climateState?.temperature === "number"
                            ? `${unit.climateState.temperature.toFixed(1)}°`
                            : "—"}
                        </span>
                        <span translate="no" className="notranslate inline-flex items-center gap-0.5 text-[13.5px] font-bold text-[#3E5C45] leading-tight">
                          <Droplets className="h-3.5 w-3.5 text-[#8C6D46]" />
                          {typeof unit.climateState?.humidity === "number"
                            ? `%${Math.round(unit.climateState.humidity)}`
                            : "—"}
                        </span>
                      </div>
                    </div>
                  </div>
                )}
              </div>
            )}

            {/* Hero Centerpiece: Sculpted Temperature Dial & Power */}
            <div className="flex flex-1 flex-col justify-center rounded-[20px] border border-white/85 bg-[#FAF7F0]/90 px-3.5 py-2 shadow-[0_8px_22px_rgba(68,54,32,0.09),inset_0_1px_2px_#FFFFFF] min-h-0">
              <div className="flex items-center justify-between gap-2">
                <span
                  className={`rounded-full px-2.5 py-0.5 text-[10px] font-bold uppercase tracking-widest ${
                    hvac.power
                      ? "bg-[#EAF3DE] text-[#1F4A2E]"
                      : "bg-[#EFE9DC] text-[#6B6153]"
                  }`}
                >
                  {hvac.power ? `${hvac.mode.toUpperCase()} · AÇIK` : "KAPALI"}
                </span>
                <span className="text-[10.5px] font-semibold text-[#7A6F5E]">
                  {hvac.minTempC}° – {hvac.maxTempC}°C
                </span>
              </div>

              <div className="my-auto flex items-center justify-between gap-3 py-1">
                <button
                  type="button"
                  aria-label="Sıcaklığı Düşür"
                  disabled={!hvac.power || hvac.targetTempC <= hvac.minTempC}
                  onClick={() =>
                    sendHvac(
                      { targetTempC: hvac.targetTempC - 1 },
                      `Klima · ${Math.max(hvac.minTempC, hvac.targetTempC - 1)}°C`
                    )
                  }
                  className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full border border-white/90 bg-gradient-to-b from-[#FAF7F0] to-[#EAE2D3] text-[#1F4A2E] shadow-[0_5px_12px_rgba(64,48,24,0.12)] active:scale-90 disabled:opacity-35 cursor-pointer"
                >
                  <Minus className="h-5 w-5 stroke-[2.2]" />
                </button>

                <div className="text-center">
                  <div
                    translate="no"
                    className="notranslate text-[clamp(34px,6dvh,46px)] font-black leading-none tracking-tight text-[#1F4A2E]"
                  >
                    {hvac.targetTempC}°
                  </div>
                  <div className="mt-0.5 text-[10px] font-medium text-[#7A6F5E]">
                    {isTr ? "Hedef Sıcaklık" : "Target Temp"}
                  </div>
                </div>

                <button
                  type="button"
                  aria-label="Sıcaklığı Artır"
                  disabled={!hvac.power || hvac.targetTempC >= hvac.maxTempC}
                  onClick={() =>
                    sendHvac(
                      { targetTempC: hvac.targetTempC + 1 },
                      `Klima · ${Math.min(hvac.maxTempC, hvac.targetTempC + 1)}°C`
                    )
                  }
                  className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full border border-white/90 bg-gradient-to-b from-[#FAF7F0] to-[#EAE2D3] text-[#1F4A2E] shadow-[0_5px_12px_rgba(64,48,24,0.12)] active:scale-90 disabled:opacity-35 cursor-pointer"
                >
                  <Plus className="h-5 w-5 stroke-[2.2]" />
                </button>
              </div>

              <button
                type="button"
                disabled={!hvac.power && doorBlocksAc}
                onClick={() =>
                  sendHvac(
                    { power: !hvac.power },
                    hvac.power ? "Klima kapatıldı" : "Klima açıldı"
                  )
                }
                className={`flex h-[42px] w-full items-center justify-center gap-2 rounded-full text-xs font-bold tracking-wide transition active:scale-[0.98] disabled:opacity-45 cursor-pointer ${
                  hvac.power
                    ? "bg-gradient-to-b from-[#B33939] to-[#8F2425] text-white shadow-[0_5px_12px_rgba(143,36,37,0.28)]"
                    : "bg-gradient-to-b from-[#295E3B] to-[#1A3F27] text-white shadow-[0_5px_12px_rgba(26,63,39,0.28)]"
                }`}
              >
                <Power className="h-4 w-4" />
                <span>
                  {hvac.power
                    ? isTr
                      ? "Klimayı Kapat"
                      : "Turn AC Off"
                    : isTr
                      ? "Klimayı Aç"
                      : "Turn AC On"}
                </span>
              </button>
            </div>

            {/* Bottom Climate Controls */}
            <div className="space-y-1.5 pt-1 shrink-0">
              {/* Mode Selector */}
              <div className="grid grid-cols-5 gap-1.5">
                {modeChoices.map(({ id, label, icon: Icon }) => {
                  const allowed = hvac.allowedModes.includes(id);
                  const active = hvac.power && hvac.mode === id;
                  return (
                    <button
                      key={id}
                      type="button"
                      disabled={!allowed || doorBlocksAc}
                      onClick={() => sendHvac({ power: true, mode: id }, `Klima · ${label}`)}
                      className={`flex h-[46px] flex-col items-center justify-center gap-0.5 rounded-2xl text-[10px] font-semibold transition active:scale-95 disabled:opacity-35 cursor-pointer ${
                        active
                          ? "bg-[#1F4A2E] text-white shadow-[0_5px_12px_rgba(31,74,46,0.26)]"
                          : "border border-white/80 bg-[#FAF7F0] text-[#2A2620] shadow-[0_4px_10px_rgba(68,54,32,0.07)]"
                      }`}
                    >
                      <Icon className="h-3.5 w-3.5" />
                      <span>{label}</span>
                    </button>
                  );
                })}
              </div>

              {/* Fan Speed Capsule */}
              <div className="grid grid-cols-4 gap-1 rounded-full bg-[#E7E0D2]/90 p-1 shadow-[inset_0_2px_4px_rgba(68,54,32,0.1)]">
                {fanChoices.map((fc) => {
                  const fcIdx = FAN_ORDER.indexOf(fc.id);
                  const allowed = fc.id === "auto" || (maxFanIdx >= 0 && fcIdx <= maxFanIdx);
                  const active = hvac.fanSpeed === fc.id;
                  return (
                    <button
                      key={fc.id}
                      type="button"
                      disabled={!hvac.power || !allowed}
                      onClick={() => sendHvac({ fanSpeed: fc.id }, `Klima · Fan ${fc.label}`)}
                      className={`h-[36px] rounded-full text-xs font-semibold transition active:scale-95 disabled:opacity-35 cursor-pointer ${
                        active
                          ? "bg-[#1F4A2E] text-white shadow-xs"
                          : "text-[#5A5042] hover:text-[#1F1E1A]"
                      }`}
                    >
                      {fc.label}
                    </button>
                  );
                })}
              </div>

              {/* Swing & Sleep Pills */}
              {((pwaCfg?.showSwingToggle ?? true) || (pwaCfg?.showSleepToggle ?? true)) && (
                <div className="grid grid-cols-2 gap-2">
                  {(pwaCfg?.showSwingToggle ?? true) && (
                    <button
                      type="button"
                      disabled={!hvac.power}
                      onClick={() => {
                        const next = !swingOn;
                        setSwingOn(next);
                        sendHvac({}, next ? "Salınım açıldı" : "Salınım kapatıldı");
                      }}
                      className={`flex h-[40px] items-center justify-center gap-1.5 rounded-full text-xs font-semibold transition active:scale-95 disabled:opacity-40 cursor-pointer ${
                        swingOn
                          ? "bg-[#1F4A2E] text-white shadow-sm"
                          : "border border-white/80 bg-[#FAF7F0] text-[#2A2620] shadow-[0_4px_10px_rgba(68,54,32,0.07)]"
                      }`}
                    >
                      <Wind className="h-4 w-4" />
                      <span>{isTr ? "Salınım" : "Swing"}</span>
                    </button>
                  )}
                  {(pwaCfg?.showSleepToggle ?? true) && (
                    <button
                      type="button"
                      disabled={!hvac.power}
                      onClick={() => {
                        const next = !sleepOn;
                        setSleepOn(next);
                        sendHvac(
                          { fanSpeed: next ? "low" : "auto" },
                          next ? "Sessiz uyku modu" : "Normal mod"
                        );
                      }}
                      className={`flex h-[40px] items-center justify-center gap-1.5 rounded-full text-xs font-semibold transition active:scale-95 disabled:opacity-40 cursor-pointer ${
                        sleepOn
                          ? "bg-[#1F4A2E] text-white shadow-sm"
                          : "border border-white/80 bg-[#FAF7F0] text-[#2A2620] shadow-[0_4px_10px_rgba(68,54,32,0.07)]"
                      }`}
                    >
                      <Moon className="h-4 w-4" />
                      <span>{isTr ? "Uyku" : "Sleep"}</span>
                    </button>
                  )}
                </div>
              )}

              {/* Single Collapsible Auto-Off Timer Button */}
              <CollapsibleAutoOffButton
                label={isTr ? "Otomatik Kapatma" : "Auto-Off Timer"}
                activeMinutes={acTimerMins}
                selectedPreset={unit.autoOffTimers?.acMinutes ?? 0}
                isTr={isTr}
                onSelect={(minutes) => {
                  setUnit((prev) =>
                    prev
                      ? {
                          ...prev,
                          autoOffTimers: {
                            ...prev.autoOffTimers,
                            acMinutes: minutes || null,
                            acOffAt: minutes
                              ? ({ toMillis: () => Date.now() + minutes * 60000 } as Timestamp)
                              : null,
                          },
                        }
                      : prev
                  );
                  void sendCommand(
                    { target: "ac_timer", minutes },
                    minutes === 0
                      ? "Klima otomatik kapatma kapalı"
                      : `Klima ${minutes} dk sonra kapanacak`
                  );
                }}
              />
            </div>
          </div>
        )}

        {/* ================================================================ */}
        {/* VIEW 3: ÖZEL IR CİHAZLAR (Tek Tuş Yukarı/Aşağı Anahtar + Çift Tuş) */}
        {/* ================================================================ */}
        {view === "devices" && (
          <div
            className={`flex flex-1 flex-col pt-3 min-h-0 ${
              readyCustomDevices.length === 1
                ? "justify-between"
                : readyCustomDevices.length === 2
                  ? "grid grid-rows-2 gap-3"
                  : "gap-2.5 overflow-y-auto"
            }`}
          >
            {readyCustomDevices.map((dev) => {
              const onLearned = learnedMap.get(dev.onButtonId);
              const offLearned = learnedMap.get(dev.offButtonId);
              const hasOn = Boolean(dev.hasOnSignal || onLearned);
              const hasOff = Boolean(dev.hasOffSignal || offLearned);
              const sameSignal =
                Boolean(onLearned?.signature && offLearned?.signature) &&
                onLearned?.signature === offLearned?.signature;
              const isSingleToggle =
                Boolean(dev.singleButton) || hasOn !== hasOff || sameSignal;
              const isOn = dev.lastPowerState === true;
              const toggleButtonId = hasOn ? dev.onButtonId : dev.offButtonId;
              const isSolo = readyCustomDevices.length === 1;
              const isPair = readyCustomDevices.length === 2;

              const typeLabel = CUSTOM_TYPE_LABELS[dev.type]
                ? isTr
                  ? CUSTOM_TYPE_LABELS[dev.type].tr
                  : CUSTOM_TYPE_LABELS[dev.type].en
                : isTr
                  ? "Cihaz"
                  : "Device";

              const handleSingleToggle = () => {
                const nextState = !isOn;
                optimisticCustomPowerRef.current.set(dev.id, {
                  state: nextState,
                  untilMs: Date.now() + 3000,
                });
                setUnit((prev) =>
                  prev?.customDevices
                    ? {
                        ...prev,
                        customDevices: prev.customDevices.map((c) =>
                          c.id === dev.id ? { ...c, lastPowerState: nextState } : c
                        ),
                      }
                    : prev
                );
                void sendCommand(
                  {
                    target: "tv",
                    buttonName: toggleButtonId,
                    desiredPowerState: nextState,
                  },
                  `${dev.name} · ${nextState ? (isTr ? "Açık" : "On") : isTr ? "Kapalı" : "Off"}`
                );
              };

              const saveDeviceAutomation = (nextAuto: CustomDeviceAutomation, label: string) => {
                setUnit((prev) =>
                  prev?.customDevices
                    ? {
                        ...prev,
                        customDevices: prev.customDevices.map((c) =>
                          c.id === dev.id ? { ...c, automation: nextAuto } : c
                        ),
                      }
                    : prev
                );
                void sendCommand(
                  {
                    target: "custom_automation",
                    deviceId: dev.id,
                    automation: {
                      sunsetOnEnabled: nextAuto.sunsetOnEnabled,
                      sunsetOffTime: nextAuto.sunsetOffTime || null,
                      sensorLightAutoEnabled: nextAuto.sensorLightAutoEnabled,
                      scheduleEnabled: nextAuto.scheduleEnabled,
                      scheduleStartTime: nextAuto.scheduleStartTime || null,
                      scheduleEndTime: nextAuto.scheduleEndTime || null,
                    },
                  },
                  label
                );
              };

              const sunsetLabel = estimateLocalSunsetHHMM(
                pwaCfg?.latitude ?? 41.0082,
                pwaCfg?.longitude ?? 28.9784
              );

              return (
                <div
                  key={dev.id}
                  className={`rounded-[24px] border border-white/85 bg-[#FAF7F0]/95 shadow-[0_8px_22px_rgba(68,54,32,0.09),inset_0_1px_2px_#FFFFFF] flex flex-col justify-between ${
                    isSolo ? "flex-1 p-5" : isPair ? "h-full p-4" : "p-3.5 gap-3"
                  }`}
                >
                  {/* Top Header */}
                  <div className="flex items-center justify-between gap-2 shrink-0">
                    <div className="flex min-w-0 items-center gap-3">
                      <span
                        className={`flex shrink-0 items-center justify-center rounded-2xl transition-colors duration-300 ${
                          isSolo ? "h-12 w-12" : "h-10 w-10"
                        } ${
                          isOn
                            ? "bg-[#FDF3D7] text-[#B8860B] shadow-[0_0_18px_rgba(218,165,32,0.32)]"
                            : "bg-[#EAE4D7] text-[#5C5346]"
                        }`}
                      >
                        <GuestCustomDeviceIcon
                          type={dev.type}
                          className={isSolo ? "h-6 w-6" : "h-5 w-5"}
                        />
                      </span>
                      <div className="min-w-0">
                        <div
                          className={`truncate font-semibold text-[#1F1E1A] ${
                            isSolo ? "text-[17px]" : "text-[14.5px]"
                          }`}
                        >
                          {dev.name}
                        </div>
                        <div className="text-[11px] text-[#7A6F5E]">
                          {typeLabel}
                          {isSingleToggle
                            ? ` · ${isTr ? "Tek Tuş Anahtar" : "Toggle Switch"}`
                            : ""}
                        </div>
                      </div>
                    </div>
                    <span
                      className={`shrink-0 rounded-full px-3 py-1 text-[11px] font-bold tracking-wide transition-colors ${
                        isOn
                          ? "bg-[#EAF3DE] text-[#1F4A2E]"
                          : "bg-[#EFE9DC] text-[#6B6153]"
                      }`}
                    >
                      {isOn
                        ? isTr
                          ? "AÇIK"
                          : "ON"
                        : isTr
                          ? "KAPALI"
                          : "OFF"}
                    </span>
                  </div>

                  {/* Control Body: Vertical Up/Down Rocker Switch for Single-Button Devices */}
                  {isSingleToggle ? (
                    <div
                      className={`flex flex-1 flex-col items-center justify-center ${
                        isSolo ? "gap-2.5 py-2" : "gap-2 py-2"
                      }`}
                    >
                      <button
                        type="button"
                        role="switch"
                        aria-checked={isOn}
                        aria-label={`${dev.name} ${isOn ? "Kapat" : "Aç"}`}
                        onClick={handleSingleToggle}
                        className={`group relative flex flex-col items-center justify-between rounded-[32px] border-2 p-2 transition-all duration-300 cursor-pointer active:scale-[0.98] ${
                          isSolo ? "h-[160px] w-[96px]" : "h-[126px] w-[76px]"
                        } ${
                          isOn
                            ? "border-[#C0DD97] bg-gradient-to-b from-[#EAF3DE] via-[#E2EED2] to-[#D6E5C1] shadow-[inset_0_4px_12px_rgba(31,74,46,0.16),0_12px_28px_rgba(31,74,46,0.16)]"
                            : "border-[#D8CEBC] bg-gradient-to-b from-[#EAE2D3] via-[#E5DCCB] to-[#DDD2BE] shadow-[inset_0_4px_12px_rgba(68,54,32,0.16),0_10px_24px_rgba(68,54,32,0.1)]"
                        }`}
                      >
                        {/* Top ON track cue */}
                        <span
                          className={`z-10 pt-1.5 text-[10px] font-extrabold uppercase tracking-[0.14em] transition-opacity ${
                            isOn ? "text-[#FAF8F3] opacity-95" : "text-[#6B6153] opacity-65"
                          }`}
                        >
                          {isTr ? "AÇIK" : "ON"}
                        </span>

                        {/* Bottom OFF track cue */}
                        <span
                          className={`z-10 pb-1.5 text-[10px] font-extrabold uppercase tracking-[0.14em] transition-opacity ${
                            !isOn ? "text-[#2A2620] opacity-90" : "text-[#3B6D11] opacity-55"
                          }`}
                        >
                          {isTr ? "KAPALI" : "OFF"}
                        </span>

                        {/* Sliding Vertical Switch Handle (UP = ON, DOWN = OFF) */}
                        <span
                          aria-hidden="true"
                          className={`pointer-events-none absolute left-2 right-2 flex flex-col items-center justify-center rounded-[24px] transition-all duration-300 ease-out ${
                            isSolo ? "h-[70px]" : "h-[54px]"
                          } ${
                            isOn
                              ? "top-2 bg-gradient-to-b from-[#2A623D] to-[#1A3F27] shadow-[0_8px_18px_rgba(26,63,39,0.36),inset_0_1px_2px_rgba(255,255,255,0.28)]"
                              : isSolo
                                ? "top-[78px] bg-gradient-to-b from-[#FFFDF9] to-[#EDE5D6] shadow-[0_6px_14px_rgba(64,48,24,0.18),inset_0_1px_2px_#FFFFFF]"
                                : "top-[62px] bg-gradient-to-b from-[#FFFDF9] to-[#EDE5D6] shadow-[0_6px_14px_rgba(64,48,24,0.18),inset_0_1px_2px_#FFFFFF]"
                          }`}
                        >
                          <span
                            className={`rounded-full transition-all duration-300 ${
                              isSolo ? "h-2 w-2 mb-1.5" : "h-2 w-2 mb-1"
                            } ${
                              isOn
                                ? "bg-[#F7D774] shadow-[0_0_10px_#F7D774]"
                                : "bg-[#B8AF9E]"
                            }`}
                          />
                          <Power
                            className={`${isSolo ? "h-5 w-5" : "h-4 w-4"} ${
                              isOn ? "text-[#FAF8F3]" : "text-[#6B6153]"
                            }`}
                          />
                        </span>
                      </button>

                      {isSolo && (
                        <p className="text-center text-[11px] font-medium text-[#6B6153]">
                          {isOn
                            ? isTr
                              ? "Kapatmak için anahtarı aşağı alın"
                              : "Tap switch down to turn off"
                            : isTr
                              ? "Açmak için anahtarı yukarı alın"
                              : "Tap switch up to turn on"}
                        </p>
                      )}
                    </div>
                  ) : (
                    <div
                      className={`grid grid-cols-2 gap-3 ${
                        isSolo ? "my-auto py-4" : "pt-1"
                      }`}
                    >
                      <button
                        type="button"
                        disabled={!hasOn}
                        onClick={() => {
                          setUnit((prev) =>
                            prev?.customDevices
                              ? {
                                  ...prev,
                                  customDevices: prev.customDevices.map((c) =>
                                    c.id === dev.id ? { ...c, lastPowerState: true } : c
                                  ),
                                }
                              : prev
                          );
                          void sendCommand(
                            { target: "tv", buttonName: dev.onButtonId },
                            `${dev.name} · ${isTr ? "Aç" : "On"}`
                          );
                        }}
                        className={`flex items-center justify-center gap-1.5 rounded-full bg-gradient-to-b from-[#295E3B] to-[#1A3F27] text-xs font-semibold tracking-wide text-[#FAF8F3] shadow-[0_6px_14px_rgba(26,63,39,0.25)] active:scale-95 disabled:opacity-40 cursor-pointer ${
                          isSolo ? "min-h-[56px] text-sm" : "min-h-[46px]"
                        }`}
                      >
                        <Power className="h-4 w-4" />
                        <span>{isTr ? "Aç" : "Turn On"}</span>
                      </button>

                      <button
                        type="button"
                        disabled={!hasOff}
                        onClick={() => {
                          setUnit((prev) =>
                            prev?.customDevices
                              ? {
                                  ...prev,
                                  customDevices: prev.customDevices.map((c) =>
                                    c.id === dev.id ? { ...c, lastPowerState: false } : c
                                  ),
                                }
                              : prev
                          );
                          void sendCommand(
                            { target: "tv", buttonName: dev.offButtonId, desiredPowerState: false },
                            `${dev.name} · ${isTr ? "Kapa" : "Off"}`
                          );
                        }}
                        className={`flex items-center justify-center gap-1.5 rounded-full border border-[#D4CBB8] bg-[#EFE9DC] text-xs font-semibold tracking-wide text-[#2A2620] shadow-[0_4px_10px_rgba(68,54,32,0.08)] active:scale-95 disabled:opacity-40 cursor-pointer ${
                          isSolo ? "min-h-[56px] text-sm" : "min-h-[46px]"
                        }`}
                      >
                        <Power className="h-4 w-4 text-[#9E2A2B]" />
                        <span>{isTr ? "Kapa" : "Turn Off"}</span>
                      </button>
                    </div>
                  )}

                  {/* Autonomous Lighting / Device Control Panel (Sunset, Ambient Light Sensor, Time Schedule) */}
                  <CustomDeviceAutomationPanel
                    automation={dev.automation}
                    sunsetLabel={sunsetLabel}
                    isTr={isTr}
                    compact={!isSolo}
                    onSave={saveDeviceAutomation}
                  />
                </div>
              );
            })}
          </div>
        )}
      </div>
    </section>
  );
}

function CustomDeviceAutomationPanel({
  automation,
  sunsetLabel,
  isTr,
  compact,
  onSave,
}: {
  automation?: CustomDeviceAutomation | null;
  sunsetLabel: string;
  isTr: boolean;
  compact: boolean;
  onSave: (next: CustomDeviceAutomation, label: string) => void;
}) {
  const [expanded, setExpanded] = useState(!compact);
  const current: CustomDeviceAutomation = {
    sunsetOnEnabled: Boolean(automation?.sunsetOnEnabled),
    sunsetOffTime: automation?.sunsetOffTime ?? "23:30",
    sensorLightAutoEnabled: Boolean(automation?.sensorLightAutoEnabled),
    scheduleEnabled: Boolean(automation?.scheduleEnabled),
    scheduleStartTime: automation?.scheduleStartTime ?? "18:00",
    scheduleEndTime: automation?.scheduleEndTime ?? "23:30",
  };
  const [sunsetOffDraft, setSunsetOffDraft] = useState(current.sunsetOffTime || "");
  const [startDraft, setStartDraft] = useState(current.scheduleStartTime || "18:00");
  const [endDraft, setEndDraft] = useState(current.scheduleEndTime || "23:30");

  useEffect(() => {
    setSunsetOffDraft(automation?.sunsetOffTime ?? "");
    setStartDraft(automation?.scheduleStartTime || "18:00");
    setEndDraft(automation?.scheduleEndTime || "23:30");
  }, [automation?.sunsetOffTime, automation?.scheduleStartTime, automation?.scheduleEndTime]);

  const activeCount =
    (current.sunsetOnEnabled ? 1 : 0) +
    (current.sensorLightAutoEnabled ? 1 : 0) +
    (current.scheduleEnabled ? 1 : 0);

  return (
    <div className="shrink-0 rounded-[18px] border border-[#DFD6C3] bg-[#F3EDE0]/90 p-2.5 text-[#1F1E1A]">
      <button
        type="button"
        onClick={() => setExpanded((v) => !v)}
        className="flex min-h-[34px] w-full items-center justify-between gap-2 px-1 text-left cursor-pointer"
      >
        <span className="flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-[0.12em] text-[#5C5346]">
          <Sparkles className="h-3.5 w-3.5 text-[#1F4A2E]" />
          <span>{isTr ? "Otonom Çalışma" : "Smart Automation"}</span>
        </span>
        <span className="flex items-center gap-1.5">
          <span
            className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${
              activeCount > 0
                ? "bg-[#EAF3DE] text-[#1F4A2E]"
                : "bg-[#E6DEC9] text-[#6B6153]"
            }`}
          >
            {activeCount > 0
              ? isTr
                ? `${activeCount} Aktif`
                : `${activeCount} Active`
              : isTr
                ? "Kapalı"
                : "Off"}
          </span>
          <ChevronDown
            className={`h-3.5 w-3.5 text-[#6B6153] transition-transform ${
              expanded ? "rotate-180" : ""
            }`}
          />
        </span>
      </button>

      {expanded && (
        <div className="mt-2 space-y-1.5">
          {/* 1. Sunset Auto-On */}
          <div className="rounded-xl border border-white/80 bg-[#FAF7F0] px-2.5 py-2">
            <div className="flex items-center justify-between gap-2">
              <div className="flex min-w-0 items-center gap-2">
                <Sunset className="h-4 w-4 shrink-0 text-[#B86E28]" />
                <div className="min-w-0">
                  <div className="truncate text-[11.5px] font-semibold text-[#1F1E1A]">
                    {isTr ? "Gün Batımında Aç" : "Turn On at Sunset"}
                  </div>
                  <div className="text-[10px] text-[#7A6F5E]">
                    {isTr ? `Gün batımı ~${sunsetLabel}` : `Sunset ~${sunsetLabel}`}
                  </div>
                </div>
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={current.sunsetOnEnabled}
                onClick={() =>
                  onSave(
                    {
                      ...current,
                      sunsetOnEnabled: !current.sunsetOnEnabled,
                      sunsetOffTime: sunsetOffDraft || null,
                    },
                    !current.sunsetOnEnabled
                      ? isTr
                        ? `Gün batımı (~${sunsetLabel}) aktif`
                        : "Sunset mode enabled"
                      : isTr
                        ? "Gün batımı kuralı kapatıldı"
                        : "Sunset mode disabled"
                  )
                }
                className={`relative inline-flex h-[26px] w-[44px] shrink-0 items-center rounded-full transition-colors cursor-pointer ${
                  current.sunsetOnEnabled ? "bg-[#1F4A2E]" : "bg-[#D5CCB9]"
                }`}
              >
                <span
                  className={`inline-block h-[20px] w-[20px] transform rounded-full bg-white shadow transition-transform ${
                    current.sunsetOnEnabled ? "translate-x-[21px]" : "translate-x-[3px]"
                  }`}
                />
              </button>
            </div>

            {current.sunsetOnEnabled && (
              <div className="mt-2 flex items-center justify-between gap-2 border-t border-[#ECE4D4] pt-2">
                <span className="text-[10.5px] font-medium text-[#6B6153]">
                  {isTr ? "Kapanış saati:" : "Turn off at:"}
                </span>
                <div className="flex items-center gap-1.5">
                  <input
                    type="time"
                    value={sunsetOffDraft}
                    onChange={(e) => {
                      const val = e.target.value;
                      setSunsetOffDraft(val);
                      onSave(
                        { ...current, sunsetOnEnabled: true, sunsetOffTime: val || null },
                        val
                          ? isTr
                            ? `Gün batımı → ${val} kapanış`
                            : `Sunset → Off at ${val}`
                          : isTr
                            ? "Gün batımı → Gün doğumu"
                            : "Sunset → Sunrise"
                      );
                    }}
                    className="h-[32px] rounded-lg border border-[#D8CEBC] bg-white px-2 text-[11px] font-semibold text-[#1F1E1A]"
                  />
                  {sunsetOffDraft && (
                    <button
                      type="button"
                      onClick={() => {
                        setSunsetOffDraft("");
                        onSave(
                          { ...current, sunsetOnEnabled: true, sunsetOffTime: null },
                          isTr ? "Gün doğumunda kapanacak" : "Off at sunrise"
                        );
                      }}
                      className="rounded-lg bg-[#EFE9DC] px-2 py-1 text-[10px] font-semibold text-[#5C5346]"
                    >
                      {isTr ? "Gün Doğumu" : "Sunrise"}
                    </button>
                  )}
                </div>
              </div>
            )}
          </div>

          {/* 2. Ambient Light Sensor Auto On/Off */}
          <div className="flex items-center justify-between gap-2 rounded-xl border border-white/80 bg-[#FAF7F0] px-2.5 py-2">
            <div className="flex min-w-0 items-center gap-2">
              <Sun className="h-4 w-4 shrink-0 text-[#8C6D46]" />
              <div className="min-w-0">
                <div className="truncate text-[11.5px] font-semibold text-[#1F1E1A]">
                  {isTr ? "Işık Sensörüne Göre" : "Ambient Light Sensor"}
                </div>
                <div className="text-[10px] text-[#7A6F5E]">
                  {isTr ? "Karanlıkta aç · Aydınlıkta kapa" : "Dark → On · Bright → Off"}
                </div>
              </div>
            </div>
            <button
              type="button"
              role="switch"
              aria-checked={current.sensorLightAutoEnabled}
              onClick={() =>
                onSave(
                  {
                    ...current,
                    sensorLightAutoEnabled: !current.sensorLightAutoEnabled,
                  },
                  !current.sensorLightAutoEnabled
                    ? isTr
                      ? "Işık sensörü otomasyonu aktif"
                      : "Light sensor automation on"
                    : isTr
                      ? "Işık sensörü otomasyonu kapatıldı"
                      : "Light sensor automation off"
                )
              }
              className={`relative inline-flex h-[26px] w-[44px] shrink-0 items-center rounded-full transition-colors cursor-pointer ${
                current.sensorLightAutoEnabled ? "bg-[#1F4A2E]" : "bg-[#D5CCB9]"
              }`}
            >
              <span
                className={`inline-block h-[20px] w-[20px] transform rounded-full bg-white shadow transition-transform ${
                  current.sensorLightAutoEnabled ? "translate-x-[21px]" : "translate-x-[3px]"
                }`}
              />
            </button>
          </div>

          {/* 3. Time Range Schedule */}
          <div className="rounded-xl border border-white/80 bg-[#FAF7F0] px-2.5 py-2">
            <div className="flex items-center justify-between gap-2">
              <div className="flex min-w-0 items-center gap-2">
                <Clock className="h-4 w-4 shrink-0 text-[#1F4A2E]" />
                <div className="min-w-0">
                  <div className="truncate text-[11.5px] font-semibold text-[#1F1E1A]">
                    {isTr ? "Saat Aralığı" : "Time Schedule"}
                  </div>
                  <div className="text-[10px] text-[#7A6F5E]">
                    {current.scheduleEnabled
                      ? `${startDraft} – ${endDraft}`
                      : isTr
                        ? "Belirli saatlerde açık kalsın"
                        : "Run between specific hours"}
                  </div>
                </div>
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={current.scheduleEnabled}
                onClick={() =>
                  onSave(
                    {
                      ...current,
                      scheduleEnabled: !current.scheduleEnabled,
                      scheduleStartTime: startDraft || "18:00",
                      scheduleEndTime: endDraft || "23:30",
                    },
                    !current.scheduleEnabled
                      ? isTr
                        ? `Saat aralığı (${startDraft}–${endDraft}) aktif`
                        : `Schedule (${startDraft}–${endDraft}) on`
                      : isTr
                        ? "Saat aralığı kapatıldı"
                        : "Schedule off"
                  )
                }
                className={`relative inline-flex h-[26px] w-[44px] shrink-0 items-center rounded-full transition-colors cursor-pointer ${
                  current.scheduleEnabled ? "bg-[#1F4A2E]" : "bg-[#D5CCB9]"
                }`}
              >
                <span
                  className={`inline-block h-[20px] w-[20px] transform rounded-full bg-white shadow transition-transform ${
                    current.scheduleEnabled ? "translate-x-[21px]" : "translate-x-[3px]"
                  }`}
                />
              </button>
            </div>

            {current.scheduleEnabled && (
              <div className="mt-2 flex flex-wrap items-center justify-between gap-1.5 border-t border-[#ECE4D4] pt-2">
                <div className="flex items-center gap-1.5">
                  <input
                    type="time"
                    aria-label={isTr ? "Başlangıç saati" : "Start time"}
                    value={startDraft}
                    onChange={(e) => setStartDraft(e.target.value)}
                    className="h-[32px] rounded-lg border border-[#D8CEBC] bg-white px-2 text-[11px] font-semibold text-[#1F1E1A]"
                  />
                  <span className="text-[11px] font-bold text-[#7A6F5E]">–</span>
                  <input
                    type="time"
                    aria-label={isTr ? "Bitiş saati" : "End time"}
                    value={endDraft}
                    onChange={(e) => setEndDraft(e.target.value)}
                    className="h-[32px] rounded-lg border border-[#D8CEBC] bg-white px-2 text-[11px] font-semibold text-[#1F1E1A]"
                  />
                </div>
                <button
                  type="button"
                  onClick={() =>
                    onSave(
                      {
                        ...current,
                        scheduleEnabled: true,
                        scheduleStartTime: startDraft || "18:00",
                        scheduleEndTime: endDraft || "23:30",
                      },
                      isTr
                        ? `Çalışma aralığı ${startDraft}–${endDraft} kaydedildi`
                        : `Schedule ${startDraft}–${endDraft} saved`
                    )
                  }
                  className="min-h-[32px] rounded-lg bg-[#1F4A2E] px-3 text-[11px] font-semibold text-white active:scale-95 cursor-pointer"
                >
                  {isTr ? "Kaydet" : "Save"}
                </button>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

/**
 * Single clean expandable Auto-Off Timer trigger pill.
 * Stays collapsed as 1 button; clicking opens the 15/30/45/60/90 dk selector upward.
 */
function CollapsibleAutoOffButton({
  label,
  activeMinutes,
  selectedPreset,
  isTr,
  onSelect,
}: {
  label: string;
  activeMinutes: number | null;
  selectedPreset: number;
  isTr: boolean;
  onSelect: (minutes: TimerMinutes) => void;
}) {
  const [open, setOpen] = useState(false);

  return (
    <div className="relative">
      {open && (
        <>
          <div
            className="fixed inset-0 z-20"
            aria-hidden="true"
            onClick={() => setOpen(false)}
          />
          <div
            role="menu"
            className="absolute bottom-full left-0 right-0 z-30 mb-2 rounded-[20px] border border-[rgba(224,184,102,0.5)] bg-[#FAF7F0]/98 p-2.5 shadow-[0_14px_32px_rgba(32,26,18,0.18)] backdrop-blur-xl"
          >
            <div className="mb-2 px-1 text-[10px] font-bold uppercase tracking-[0.14em] text-[#7A6F5E]">
              {isTr ? "Süre Seçin" : "Select Duration"}
            </div>
            <div className="grid grid-cols-3 gap-1.5">
              {TIMER_OPTIONS.map((m) => {
                const isSelected =
                  m === 0 ? !activeMinutes : Boolean(activeMinutes && selectedPreset === m);
                return (
                  <button
                    key={m}
                    type="button"
                    role="menuitem"
                    translate="no"
                    onClick={() => {
                      onSelect(m);
                      setOpen(false);
                    }}
                    className={`notranslate h-[42px] rounded-xl text-xs font-semibold transition active:scale-95 cursor-pointer ${
                      isSelected
                        ? "bg-[#1F4A2E] text-white shadow-xs"
                        : "bg-[#EFE9DC] text-[#2A2620] hover:bg-[#E4DCCB]"
                    }`}
                  >
                    {m === 0 ? (isTr ? "Kapalı" : "Off") : `${m} dk`}
                  </button>
                );
              })}
            </div>
          </div>
        </>
      )}

      <button
        type="button"
        aria-expanded={open}
        onClick={() => setOpen((v) => !v)}
        className={`flex h-[44px] w-full items-center justify-between rounded-full px-4 text-xs font-semibold transition active:scale-[0.99] cursor-pointer ${
          activeMinutes
            ? "border border-[#C0DD97] bg-[#EAF3DE] text-[#1F4A2E] shadow-xs"
            : "border border-white/80 bg-[#FAF7F0] text-[#2A2620] shadow-[0_4px_10px_rgba(68,54,32,0.08)]"
        }`}
      >
        <span className="flex items-center gap-2">
          <Clock className="h-4 w-4 text-[#8C6D46]" />
          <span>{label}</span>
        </span>
        <span className="flex items-center gap-1.5">
          <span translate="no" className="notranslate text-[11.5px] font-bold text-[#1F4A2E]">
            {activeMinutes ? `${activeMinutes} dk` : isTr ? "Kapalı" : "Off"}
          </span>
          <ChevronUp
            className={`h-4 w-4 text-[#8C6D46] transition-transform ${open ? "rotate-180" : ""}`}
          />
        </span>
      </button>
    </div>
  );
}
