"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  onAuthStateChanged,
  signInWithCustomToken,
  signInWithEmailAndPassword,
  signOut,
  type User,
} from "firebase/auth";
import {
  collection,
  doc,
  limit,
  onSnapshot,
  orderBy,
  query,
  where,
  type Timestamp,
} from "firebase/firestore";
import { httpsCallable } from "firebase/functions";
import {
  Activity,
  AlertCircle,
  Battery,
  Code2,
  DoorClosed,
  DoorOpen,
  Download,
  Droplets,
  ListOrdered,
  Loader2,
  LogOut,
  Moon,
  Radio,
  RefreshCw,
  Sliders,
  Snowflake,
  Sun,
  Thermometer,
  Wifi,
  WifiOff,
} from "lucide-react";
import { toast } from "sonner";
import { auth as xeniosAuth } from "@/lib/firebase";
import {
  getPurelyRemoteAuth,
  getPurelyRemoteDb,
  getPurelyRemoteFunctions,
  isPurelyRemoteConfigured,
} from "@/lib/purely-remote-firebase";
import {
  BLE_ROLES,
  formatAge,
  formatDateTime,
  formatUptime,
  getBleHealth,
  toMillis,
  type BleSensorRole,
  type LabBleSensor,
  type LabCommandLog,
  type LabHubDoc,
  type LabLearnedSignal,
  type LabProperty,
  type LabScenario,
  type LabSensorEvent,
  type LabSessionEvent,
  type LabTab,
  type LabUnit,
} from "./hub-lab-types";
import {
  ConfigView,
  EventsView,
  InspectorView,
  IrLabView,
  SignalBars,
} from "./hub-lab-views";

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed" }>;
}

export function HubLabApp() {
  const [user, setUser] = useState<User | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [xeniosReady, setXeniosReady] = useState(false);
  const [xeniosUid, setXeniosUid] = useState<string | null>(null);
  const [ssoLoading, setSsoLoading] = useState(false);
  const [ssoAttempted, setSsoAttempted] = useState(false);
  const [manualLogout, setManualLogout] = useState(false);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");

  const [installPrompt, setInstallPrompt] = useState<BeforeInstallPromptEvent | null>(null);

  const [properties, setProperties] = useState<LabProperty[]>([]);
  const [propId, setPropId] = useState("");
  const [units, setUnits] = useState<LabUnit[]>([]);
  const [unitId, setUnitId] = useState("");
  const [hubDoc, setHubDoc] = useState<LabHubDoc | null>(null);
  const [sensors, setSensors] = useState<LabBleSensor[]>([]);
  const [learned, setLearned] = useState<LabLearnedSignal[]>([]);
  const [commands, setCommands] = useState<LabCommandLog[]>([]);
  const [scenarios, setScenarios] = useState<LabScenario[]>([]);
  const [sensorEventsByMac, setSensorEventsByMac] = useState<Record<string, LabSensorEvent[]>>({});
  const [sessionEvents, setSessionEvents] = useState<LabSessionEvent[]>([]);

  const [propsLoading, setPropsLoading] = useState(false);
  const [unitsLoading, setUnitsLoading] = useState(false);
  const [sensorEventsLoading, setSensorEventsLoading] = useState(false);
  const [dataError, setDataError] = useState<string | null>(null);
  const [sensorEventsError, setSensorEventsError] = useState<string | null>(null);
  const [commandsError, setCommandsError] = useState<string | null>(null);
  const [retryKey, setRetryKey] = useState(0);
  const [busy, setBusy] = useState(false);
  const [tab, setTab] = useState<LabTab>("live");
  const [nowMs, setNowMs] = useState(() => Date.now());

  const prevSnapRef = useRef<{
    unitId: string;
    online: boolean | null;
    doors: Record<string, string>;
    acPower: boolean | null;
    temp: number | null;
  } | null>(null);

  const unit = useMemo(
    () => units.find((u) => u.id === unitId) ?? units[0] ?? null,
    [units, unitId]
  );

  // Scoped Service Worker registration + PWA Install prompt
  useEffect(() => {
    if (typeof window === "undefined") return;
    if ("serviceWorker" in navigator) {
      navigator.serviceWorker
        .register("/sw-hub-lab.js", { scope: "/hub-lab" })
        .catch(() => {});
    }
    const onPrompt = (e: Event) => {
      e.preventDefault();
      setInstallPrompt(e as BeforeInstallPromptEvent);
    };
    window.addEventListener("beforeinstallprompt", onPrompt);
    return () => window.removeEventListener("beforeinstallprompt", onPrompt);
  }, []);

  // 10s live ticker so relative timestamps & staleness never freeze
  useEffect(() => {
    const id = window.setInterval(() => setNowMs(Date.now()), 10_000);
    return () => window.clearInterval(id);
  }, []);

  // Auth listeners
  useEffect(() => {
    if (!isPurelyRemoteConfigured) {
      setAuthReady(true);
      return;
    }
    return onAuthStateChanged(getPurelyRemoteAuth(), (u) => {
      setUser(u);
      setAuthReady(true);
    });
  }, []);

  useEffect(() => {
    if (!xeniosAuth) {
      setXeniosReady(true);
      return;
    }
    return onAuthStateChanged(xeniosAuth, (u) => {
      const nextUid = u && !u.isAnonymous ? u.uid : null;
      setXeniosUid(nextUid);
      setXeniosReady(true);
      if (nextUid) setSsoAttempted(false);
    });
  }, []);

  const attemptSso = useCallback(async (showError = false) => {
    if (!isPurelyRemoteConfigured || !xeniosAuth) return false;
    setSsoLoading(true);
    try {
      await xeniosAuth.authStateReady();
      const staff = xeniosAuth.currentUser;
      if (!staff || staff.isAnonymous) {
        if (showError) toast.error("Önce PurelyAdmin oturumu açık olmalıdır.");
        return false;
      }
      const idToken = await staff.getIdToken();
      const res = await fetch("/api/remote-hub/sso-token", {
        method: "POST",
        headers: { Authorization: `Bearer ${idToken}` },
      });
      const data = (await res.json().catch(() => ({}))) as {
        success?: boolean;
        customToken?: string;
        error?: string;
      };
      if (!res.ok || !data.success || !data.customToken) {
        if (showError) toast.error(data.error || "SSO bağlantısı kurulamadı.");
        return false;
      }
      await signInWithCustomToken(getPurelyRemoteAuth(), data.customToken);
      setManualLogout(false);
      return true;
    } catch (err) {
      if (showError) toast.error(err instanceof Error ? err.message : "SSO hatası.");
      return false;
    } finally {
      setSsoLoading(false);
      setSsoAttempted(true);
    }
  }, []);

  useEffect(() => {
    if (!authReady || !xeniosReady || user || ssoAttempted || manualLogout) return;
    if (!xeniosUid) {
      setSsoAttempted(true);
      return;
    }
    void attemptSso(false);
  }, [authReady, xeniosReady, xeniosUid, user, ssoAttempted, manualLogout, attemptSso]);

  // Firestore: Properties
  useEffect(() => {
    if (!user) {
      setProperties([]);
      setPropsLoading(false);
      return;
    }
    setPropsLoading(true);
    setDataError(null);
    const db = getPurelyRemoteDb();
    return onSnapshot(
      query(collection(db, "properties"), where("ownerUid", "==", user.uid)),
      (snap) => {
        const list: LabProperty[] = snap.docs.map((d) => ({
          id: d.id,
          name: String(d.data().name || d.id),
          ownerUid: String(d.data().ownerUid || ""),
        }));
        setProperties(list);
        setPropId((prev) => (list.some((p) => p.id === prev) ? prev : list[0]?.id ?? ""));
        setPropsLoading(false);
      },
      () => {
        setDataError("Tesis listesi okunamadı.");
        setPropsLoading(false);
      }
    );
  }, [user, retryKey]);

  // Firestore: Units
  useEffect(() => {
    if (!propId) {
      setUnits([]);
      setUnitsLoading(false);
      return;
    }
    setUnitsLoading(true);
    const db = getPurelyRemoteDb();
    return onSnapshot(
      collection(db, "properties", propId, "units"),
      (snap) => {
        const list: LabUnit[] = snap.docs
          .map((d) => {
            const raw = d.data();
            return {
              id: d.id,
              ...(raw as Omit<LabUnit, "id">),
              raw,
            };
          })
          .sort((a, b) => a.roomNumber.localeCompare(b.roomNumber, "tr", { numeric: true }));
        setUnits(list);
        setUnitId((prev) => {
          if (list.some((u) => u.id === prev)) return prev;
          return list.find((u) => Boolean(u.hubMac))?.id ?? list[0]?.id ?? "";
        });
        setUnitsLoading(false);
      },
      () => {
        setDataError("Birim verileri okunamadı.");
        setUnitsLoading(false);
      }
    );
  }, [propId, retryKey]);

  // Firestore: Selected unit subcollections & hub device
  useEffect(() => {
    if (!propId || !unit) {
      setHubDoc(null);
      setSensors([]);
      setLearned([]);
      setCommands([]);
      setScenarios([]);
      return;
    }

    setSessionEvents([]);
    prevSnapRef.current = null;
    const db = getPurelyRemoteDb();

    const unsubScenarios = onSnapshot(
      collection(db, "properties", propId, "units", unit.id, "scenarios"),
      (snap) => {
        setScenarios(
          snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<LabScenario, "id">) }))
        );
      },
      () => {}
    );

    let unsubDevice = () => {};
    let unsubBle = () => {};
    let unsubLearned = () => {};
    let unsubCmds = () => {};

    if (unit.hubMac) {
      unsubDevice = onSnapshot(
        doc(db, "devices", unit.hubMac),
        (snap) => {
          if (snap.exists()) {
            const raw = snap.data();
            setHubDoc({ ...(raw as LabHubDoc), raw });
          } else {
            setHubDoc(null);
          }
        },
        () => setDataError("Hub canlı verisi okunamadı.")
      );

      unsubBle = onSnapshot(
        collection(db, "devices", unit.hubMac, "ble"),
        (snap) => {
          setSensors(
            snap.docs.map((d) => {
              const raw = d.data();
              return { id: d.id, ...(raw as Omit<LabBleSensor, "id">), raw };
            })
          );
        },
        () => setDataError("BLE sensör listesi okunamadı.")
      );

      unsubLearned = onSnapshot(
        collection(db, "devices", unit.hubMac, "learned"),
        (snap) => {
          const rows: LabLearnedSignal[] = snap.docs
            .map((d) => {
              const raw = d.data();
              const cat: LabLearnedSignal["category"] =
                raw.category === "tv" || raw.category === "ac" ? raw.category : "other";
              return {
                id: d.id,
                label: typeof raw.label === "string" && raw.label.trim() ? raw.label.trim() : d.id,
                category: cat,
                protocol: typeof raw.protocol === "string" ? raw.protocol : null,
                bits: typeof raw.bits === "number" ? raw.bits : null,
                data: typeof raw.data === "string" ? raw.data : null,
                rawString: typeof raw.rawString === "string" ? raw.rawString : null,
                learnedAtMs: toMillis(
                  (raw.learnedAt ?? raw.updatedAt ?? raw.createdAt) as Timestamp | string | number | null
                ),
                raw,
              };
            })
            .sort((a, b) => (b.learnedAtMs ?? 0) - (a.learnedAtMs ?? 0));
          setLearned(rows);
        },
        () => {}
      );

      setCommandsError(null);
      unsubCmds = onSnapshot(
        query(
          collection(db, "devices", unit.hubMac, "commands"),
          orderBy("createdAt", "desc"),
          limit(40)
        ),
        (snap) => {
          setCommands(
            snap.docs.map((d) => {
              const raw = d.data();
              return {
                id: d.id,
                type: typeof raw.type === "string" ? raw.type : "command",
                source: typeof raw.source === "string" ? raw.source : "—",
                status: typeof raw.status === "string" ? raw.status : "unknown",
                hubAcked: typeof raw.hubAcked === "boolean" ? raw.hubAcked : null,
                attempts: typeof raw.attempts === "number" ? raw.attempts : null,
                roundtripMs: typeof raw.roundtripMs === "number" ? raw.roundtripMs : null,
                error: typeof raw.error === "string" ? raw.error : null,
                transport: typeof raw.transport === "string" ? raw.transport : null,
                payload:
                  raw.payload && typeof raw.payload === "object"
                    ? (raw.payload as Record<string, unknown>)
                    : null,
                createdAtMs: toMillis(
                  (raw.createdAt ?? raw.executedAt) as Timestamp | string | number | null
                ),
                raw,
              };
            })
          );
          setCommandsError(null);
        },
        () => {
          setCommands([]);
          setCommandsError("Komut geçmişi okunamadı.");
        }
      );
    } else {
      setHubDoc(null);
      setSensors([]);
      setLearned([]);
      setCommands([]);
      setCommandsError(null);
    }

    return () => {
      unsubScenarios();
      unsubDevice();
      unsubBle();
      unsubLearned();
      unsubCmds();
    };
  }, [propId, unit?.id, unit?.hubMac, retryKey]);

  // Persistent BLE sensor events (`devices/{hubMac}/ble/{sensorMac}/events`)
  const sensorSig = sensors
    .map((s) => `${s.id}:${s.name || ""}:${s.role || "balcony_window"}`)
    .sort()
    .join("|");

  useEffect(() => {
    const mac = unit?.hubMac;
    if (!mac || sensors.length === 0) {
      setSensorEventsByMac({});
      setSensorEventsLoading(false);
      setSensorEventsError(null);
      return;
    }

    const db = getPurelyRemoteDb();
    setSensorEventsLoading(true);
    setSensorEventsError(null);
    const unsubs = sensors.map((s) =>
      onSnapshot(
        query(
          collection(db, "devices", mac, "ble", s.id, "events"),
          orderBy("ts", "desc"),
          limit(60)
        ),
        (snap) => {
          const rows: LabSensorEvent[] = snap.docs.map((d) => {
            const raw = d.data();
            return {
              id: `${s.id}_${d.id}`,
              sensorMac: s.id,
              sensorName: s.name || s.id,
              role: (s.role || "balcony_window") as BleSensorRole,
              type: typeof raw.type === "string" ? raw.type : "unknown",
              value: typeof raw.value === "string" ? raw.value : String(raw.value ?? ""),
              tsMs: toMillis(raw.ts as Timestamp | string | number | null),
            };
          });
          setSensorEventsByMac((prev) => ({ ...prev, [s.id]: rows }));
          setSensorEventsLoading(false);
        },
        () => {
          setSensorEventsError("Sensör olay geçmişi okunamadı.");
          setSensorEventsLoading(false);
        }
      )
    );
    return () => {
      for (const u of unsubs) u();
    };
  }, [unit?.hubMac, sensorSig, retryKey]);

  // Real-time session transition tracker
  useEffect(() => {
    if (!unit) return;
    const online = unit.hubMac ? Boolean(hubDoc?.online) : null;
    const doors: Record<string, string> = {};
    for (const s of sensors) doors[s.id] = s.door;
    const acPower = Boolean(unit.hvacConfig?.power);
    const temp =
      typeof unit.climateState?.temperature === "number"
        ? unit.climateState.temperature
        : null;

    const prev = prevSnapRef.current;
    if (!prev || prev.unitId !== unit.id) {
      prevSnapRef.current = { unitId: unit.id, online, doors, acPower, temp };
      return;
    }

    const push = (entry: Omit<LabSessionEvent, "id" | "atMs">) => {
      const now = Date.now();
      setSessionEvents((cur) =>
        [{ id: `${now}-${Math.random().toString(36).slice(2, 7)}`, atMs: now, ...entry }, ...cur].slice(0, 80)
      );
    };

    if (online !== null && prev.online !== null && online !== prev.online) {
      push({
        source: "hub",
        label: online ? "Hub Çevrimiçi" : "Hub Çevrimdışı",
        detail: unit.hubMac || "",
        tone: online ? "ok" : "err",
      });
    }
    for (const s of sensors) {
      const p = prev.doors[s.id];
      if (p && p !== s.door) {
        push({
          source: "sensor",
          label: `${s.name || s.id}: ${s.door === "closed" ? "Kapandı" : s.door === "left_open" ? "Uzun Açık" : "Açıldı"}`,
          detail: `${typeof s.rssi === "number" ? `${s.rssi} dBm` : ""}${typeof s.tiltDeg === "number" ? ` · ${s.tiltDeg}°` : ""}`,
          tone: s.door === "closed" ? "ok" : "warn",
        });
      }
    }
    if (prev.acPower !== null && prev.acPower !== acPower) {
      push({
        source: "hvac",
        label: acPower ? "Klima Açıldı" : "Klima Kapandı",
        detail: acPower ? `${unit.hvacConfig.targetTempC}°C ${unit.hvacConfig.mode.toUpperCase()}` : "Kapalı",
        tone: acPower ? "info" : "ok",
      });
    }
    if (prev.temp !== null && temp !== null && Math.abs(temp - prev.temp) >= 0.3) {
      push({
        source: "climate",
        label: `Sıcaklık ${temp.toFixed(1)}°C`,
        detail: `${prev.temp.toFixed(1)}°C → ${temp.toFixed(1)}°C`,
        tone: "info",
      });
    }
    prevSnapRef.current = { unitId: unit.id, online, doors, acPower, temp };
  }, [unit, hubDoc, sensors]);

  const callFn = useCallback(
    async <TReq, TRes = Record<string, unknown>>(name: string, payload: TReq): Promise<TRes> => {
      const fn = httpsCallable<TReq, TRes>(getPurelyRemoteFunctions(), name);
      const res = await fn(payload);
      return res.data;
    },
    []
  );

  const runAction = useCallback(async (msg: string, work: () => Promise<void>) => {
    setBusy(true);
    try {
      await work();
      toast.success(msg);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "İşlem başarısız.");
    } finally {
      setBusy(false);
    }
  }, []);

  const allSensorEvents = useMemo(
    () =>
      Object.values(sensorEventsByMac)
        .flat()
        .sort((a, b) => (b.tsMs ?? 0) - (a.tsMs ?? 0)),
    [sensorEventsByMac]
  );

  const hubOnline = Boolean(unit?.hubMac && hubDoc?.online);
  const hubAge = formatAge(hubDoc?.lastSeen ?? hubDoc?.updatedAt ?? null, nowMs);
  const okCmdCount = commands.filter((c) => c.status === "done" && c.hubAcked !== false).length;
  const ackRate = commands.length > 0 ? Math.round((okCmdCount / commands.length) * 100) : null;
  const avgRtt = useMemo(() => {
    const vals = commands
      .map((c) => c.roundtripMs)
      .filter((v): v is number => typeof v === "number" && Number.isFinite(v));
    return vals.length > 0 ? Math.round(vals.reduce((a, b) => a + b, 0) / vals.length) : null;
  }, [commands]);

  // Guard: Not configured
  if (!isPurelyRemoteConfigured) {
    return (
      <main className="flex min-h-dvh items-center justify-center p-6">
        <div className="max-w-md rounded-2xl border border-[#F87171]/40 bg-[#12141A] p-6 text-center text-sm text-[#FCA5A5]">
          `NEXT_PUBLIC_PURELY_REMOTE_API_KEY` ortam değişkeni tanımlı değil.
        </div>
      </main>
    );
  }

  // Guard: Loading auth
  if (!authReady || !xeniosReady || (ssoLoading && !user) || (!user && !ssoAttempted && !manualLogout)) {
    return (
      <main className="flex min-h-dvh flex-col items-center justify-center gap-3 p-6 text-sm text-[#8B909A]">
        <Loader2 className="h-6 w-6 animate-spin text-[#C9A227]" />
        <span>Purely Hub Lab bağlanıyor…</span>
      </main>
    );
  }

  // Guard: Login
  if (!user) {
    return (
      <main className="flex min-h-dvh items-center justify-center p-4">
        <div className="w-full max-w-sm space-y-5 rounded-3xl border border-[#2C313D] bg-[#12141A] p-6 shadow-2xl">
          <div className="space-y-1">
            <div className="inline-flex items-center gap-1.5 rounded-lg border border-[#C9A227]/40 bg-[#C9A227]/10 px-2.5 py-1 text-[10px] font-bold uppercase tracking-widest text-[#C9A227]">
              <Radio className="h-3.5 w-3.5" />
              <span>Purely Hub Lab · PWA</span>
            </div>
            <h1 className="pt-2 text-2xl font-bold tracking-tight text-[#F2EFE8]">
              Geliştirici Girişi
            </h1>
            <p className="text-xs text-[#8B909A]">
              Hub ve sensör test konsoluna PurelyAdmin oturumuyla veya e-posta hesabınızla bağlanın.
            </p>
          </div>

          <button
            type="button"
            disabled={ssoLoading}
            onClick={() => void attemptSso(true)}
            className="min-h-[48px] w-full rounded-xl bg-[#C9A227] text-xs font-bold text-[#0B0C0F]"
          >
            {ssoLoading ? "Bağlanıyor…" : "PurelyAdmin Oturumuyla Bağlan"}
          </button>

          <form
            className="space-y-3 border-t border-[#2C313D] pt-4"
            onSubmit={(e) => {
              e.preventDefault();
              void runAction("Oturum açıldı.", async () => {
                await signInWithEmailAndPassword(getPurelyRemoteAuth(), email.trim(), password);
                setManualLogout(false);
              });
            }}
          >
            <input
              type="email"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="E-posta"
              className="min-h-[46px] w-full rounded-xl border border-[#2C313D] bg-[#0B0C0F] px-3 text-sm text-[#F2EFE8]"
            />
            <input
              type="password"
              required
              minLength={6}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="Şifre"
              className="min-h-[46px] w-full rounded-xl border border-[#2C313D] bg-[#0B0C0F] px-3 text-sm text-[#F2EFE8]"
            />
            <button
              type="submit"
              disabled={busy}
              className="min-h-[46px] w-full rounded-xl border border-[#2C313D] bg-[#171A22] text-xs font-semibold text-[#F2EFE8]"
            >
              E-Posta ile Giriş
            </button>
          </form>
        </div>
      </main>
    );
  }

  const navItems: { id: LabTab; label: string; icon: typeof Activity }[] = [
    { id: "live", label: "Canlı", icon: Activity },
    { id: "events", label: "Olaylar", icon: ListOrdered },
    { id: "ir", label: "IR Lab", icon: Radio },
    { id: "config", label: "Yapılandır", icon: Sliders },
    { id: "inspector", label: "Ham Veri", icon: Code2 },
  ];

  const orderedSensors = [...sensors].sort((a, b) => {
    const aB = (a.role || "balcony_window") === "balcony_window" ? 0 : 1;
    const bB = (b.role || "balcony_window") === "balcony_window" ? 0 : 1;
    return aB - bB;
  });

  return (
    <div className="min-h-dvh w-full max-w-[100vw] overflow-x-hidden pb-[calc(84px+env(safe-area-inset-bottom,0px))] md:pb-8">
      {/* Sticky Top Developer Bar */}
      <header className="sticky top-0 z-40 border-b border-[#2C313D] bg-[#0B0C0F]/95 backdrop-blur-md">
        <div className="mx-auto flex max-w-6xl flex-col gap-2 px-3 py-2.5 sm:flex-row sm:items-center sm:justify-between sm:px-5">
          <div className="flex min-w-0 items-center justify-between gap-2">
            <div className="flex min-w-0 items-center gap-2.5">
              <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-[#C9A227]/40 bg-[#C9A227]/15 text-[#C9A227]">
                <Radio className="h-4 w-4" />
              </div>
              <div className="min-w-0">
                <div className="flex items-center gap-2">
                  <span className="truncate text-sm font-bold tracking-tight text-[#F2EFE8]">
                    Purely Hub Lab
                  </span>
                  <span
                    className={`inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-[10px] font-bold uppercase ${
                      hubOnline
                        ? "bg-[#4ADE80]/15 text-[#4ADE80]"
                        : "bg-[#F87171]/20 text-[#FCA5A5]"
                    }`}
                  >
                    <span
                      className={`h-1.5 w-1.5 rounded-full ${
                        hubOnline ? "bg-[#4ADE80]" : "bg-[#F87171]"
                      }`}
                    />
                    {hubOnline ? "Online" : "Offline"}
                  </span>
                </div>
                <div className="truncate font-mono text-[10.5px] text-[#8B909A]">
                  {unit?.hubMac || "Hub eşli değil"} · {hubAge.label}
                  {typeof hubDoc?.rssi === "number" ? ` · ${hubDoc.rssi} dBm` : ""}
                </div>
              </div>
            </div>

            <div className="flex shrink-0 items-center gap-1.5 sm:hidden">
              <button
                type="button"
                aria-label="Yenile"
                onClick={() => {
                  setDataError(null);
                  setRetryKey((k) => k + 1);
                }}
                className="inline-flex h-11 w-11 items-center justify-center rounded-xl border border-[#2C313D] bg-[#12141A] text-[#F2EFE8]"
              >
                <RefreshCw className="h-4 w-4" />
              </button>
              <button
                type="button"
                aria-label="Çıkış Yap"
                onClick={() => {
                  setManualLogout(true);
                  void signOut(getPurelyRemoteAuth());
                }}
                className="inline-flex h-11 w-11 items-center justify-center rounded-xl border border-[#2C313D] bg-[#12141A] text-[#8B909A]"
              >
                <LogOut className="h-4 w-4" />
              </button>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {properties.length > 0 && (
              <select
                aria-label="Tesis seç"
                value={propId}
                onChange={(e) => setPropId(e.target.value)}
                className="min-h-[40px] flex-1 rounded-xl border border-[#2C313D] bg-[#12141A] px-2.5 text-xs text-[#F2EFE8] sm:flex-initial"
              >
                {properties.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </select>
            )}
            {units.length > 0 && (
              <select
                aria-label="Birim seç"
                value={unit?.id || ""}
                onChange={(e) => setUnitId(e.target.value)}
                className="min-h-[40px] flex-1 rounded-xl border border-[#2C313D] bg-[#12141A] px-2.5 text-xs text-[#F2EFE8] sm:flex-initial"
              >
                {units.map((u) => (
                  <option key={u.id} value={u.id}>
                    Oda {u.roomNumber} · {u.name}
                    {u.hubMac ? " ●" : ""}
                  </option>
                ))}
              </select>
            )}
            {installPrompt && (
              <button
                type="button"
                onClick={() => {
                  void installPrompt.prompt().then(() => setInstallPrompt(null));
                }}
                className="inline-flex min-h-[40px] items-center gap-1 rounded-xl bg-[#C9A227] px-3 text-xs font-bold text-[#0B0C0F]"
              >
                <Download className="h-3.5 w-3.5" />
                <span>Yükle</span>
              </button>
            )}
            <button
              type="button"
              aria-label="Yenile"
              onClick={() => {
                setDataError(null);
                setRetryKey((k) => k + 1);
              }}
              className="hidden h-10 w-10 items-center justify-center rounded-xl border border-[#2C313D] bg-[#12141A] text-[#F2EFE8] sm:inline-flex"
            >
              <RefreshCw className="h-4 w-4" />
            </button>
            <button
              type="button"
              aria-label="Çıkış Yap"
              onClick={() => {
                setManualLogout(true);
                void signOut(getPurelyRemoteAuth());
              }}
              className="hidden h-10 w-10 items-center justify-center rounded-xl border border-[#2C313D] bg-[#12141A] text-[#8B909A] sm:inline-flex"
            >
              <LogOut className="h-4 w-4" />
            </button>
          </div>
        </div>

        {/* Desktop Nav Tabs */}
        <nav className="mx-auto hidden max-w-6xl gap-1.5 px-5 pb-2.5 md:flex">
          {navItems.map(({ id, label, icon: Icon }) => (
            <button
              key={id}
              type="button"
              onClick={() => setTab(id)}
              className={`inline-flex min-h-[42px] items-center gap-2 rounded-xl border px-4 text-xs font-semibold transition ${
                tab === id
                  ? "border-[#C9A227] bg-[#C9A227]/15 text-[#F2EFE8]"
                  : "border-transparent text-[#8B909A] hover:bg-[#171A22] hover:text-[#F2EFE8]"
              }`}
            >
              <Icon className={`h-4 w-4 ${tab === id ? "text-[#C9A227]" : ""}`} />
              <span>{label}</span>
            </button>
          ))}
        </nav>
      </header>

      {/* Main Content */}
      <main className="mx-auto max-w-6xl space-y-4 px-3 py-4 sm:px-5">
        {dataError && (
          <div
            role="alert"
            className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-[#F87171]/40 bg-[#F87171]/10 px-4 py-3 text-xs text-[#FCA5A5]"
          >
            <div className="flex items-center gap-2">
              <AlertCircle className="h-4 w-4 shrink-0" />
              <span>{dataError}</span>
            </div>
            <button
              type="button"
              onClick={() => {
                setDataError(null);
                setRetryKey((k) => k + 1);
              }}
              className="min-h-[38px] rounded-lg border border-[#F87171]/40 px-3 font-semibold"
            >
              Tekrar Dene
            </button>
          </div>
        )}

        {propsLoading || unitsLoading ? (
          <div className="flex min-h-[260px] items-center justify-center gap-2 text-xs text-[#8B909A]">
            <Loader2 className="h-5 w-5 animate-spin text-[#C9A227]" />
            <span>Canlı hub verileri yükleniyor…</span>
          </div>
        ) : !unit ? (
          <div className="rounded-2xl border border-dashed border-[#2C313D] bg-[#12141A] p-8 text-center text-xs text-[#8B909A]">
            Hesabınızda kayıtlı birim bulunamadı.
          </div>
        ) : tab === "live" ? (
          <div className="space-y-4">
            {/* Top Telemetry KPI Strip */}
            <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3 lg:grid-cols-6">
              <KpiCell
                label="Hub Durumu"
                value={hubOnline ? "Çevrimiçi" : "Çevrimdışı"}
                sub={hubAge.label}
                tone={hubOnline ? "ok" : "err"}
                icon={hubOnline ? Wifi : WifiOff}
              />
              <KpiCell
                label="Sıcaklık"
                value={
                  typeof unit.climateState?.temperature === "number"
                    ? `${unit.climateState.temperature.toFixed(1)}°C`
                    : "—"
                }
                sub={
                  typeof unit.climateState?.dewPoint === "number"
                    ? `Çiy ${unit.climateState.dewPoint.toFixed(1)}°C`
                    : "SHT4x"
                }
                icon={Thermometer}
              />
              <KpiCell
                label="Nem"
                value={
                  typeof unit.climateState?.humidity === "number"
                    ? `%${Math.round(unit.climateState.humidity)}`
                    : "—"
                }
                sub={hubDoc?.rssi ? `Wi-Fi ${hubDoc.rssi} dBm` : "—"}
                icon={Droplets}
              />
              <KpiCell
                label="Klima"
                value={unit.hvacConfig.power ? `${unit.hvacConfig.targetTempC}°C` : "Kapalı"}
                sub={
                  unit.hvacConfig.power
                    ? unit.hvacConfig.mode.toUpperCase()
                    : `${unit.hvacConfig.vendor}`
                }
                tone={unit.hvacConfig.power ? "ok" : undefined}
                icon={Snowflake}
              />
              <KpiCell
                label="ACK Başarı"
                value={ackRate !== null ? `%${ackRate}` : "—"}
                sub={avgRtt !== null ? `Ort ${avgRtt} ms` : `${commands.length} komut`}
                tone={ackRate !== null ? (ackRate >= 90 ? "ok" : ackRate >= 70 ? "warn" : "err") : undefined}
                icon={Activity}
              />
              <KpiCell
                label="Kayıtlı IR"
                value={`${learned.length}`}
                sub={formatUptime(hubDoc?.uptimeSec ?? hubDoc?.uptime) || hubDoc?.localIp || "tuş"}
                icon={Radio}
              />
            </div>

            {/* Hub Detail Strip */}
            <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 rounded-2xl border border-[#2C313D] bg-[#12141A] px-4 py-3 font-mono text-[11px] text-[#8B909A]">
              <span>
                MAC: <strong className="text-[#F2EFE8]">{unit.hubMac || "—"}</strong>
              </span>
              <span>
                IP: <strong className="text-[#F2EFE8]">{hubDoc?.localIp || hubDoc?.ip || "—"}</strong>
              </span>
              <span>
                FW: <strong className="text-[#F2EFE8]">{hubDoc?.firmwareVersion || "—"}</strong>
              </span>
              <span>
                MOD: <strong className="text-[#F2EFE8]">{hubDoc?.hubMode || "—"}</strong>
              </span>
              {typeof hubDoc?.freeHeap === "number" && (
                <span>
                  HEAP: <strong className="text-[#F2EFE8]">{Math.round(hubDoc.freeHeap / 1024)} KB</strong>
                </span>
              )}
              {hubDoc?.state?.irLearningMode && (
                <span className="rounded bg-[#F59E0B] px-1.5 py-0.5 font-sans font-bold text-[#0B0C0F]">
                  IR DİNLENİYOR
                </span>
              )}
            </div>

            {/* Paired Sensors Cards */}
            <section className="space-y-2.5">
              <div className="flex items-center justify-between">
                <h2 className="text-xs font-bold uppercase tracking-wider text-[#C9A227]">
                  Bağlı Sensörler ({orderedSensors.length})
                </h2>
                <button
                  type="button"
                  onClick={() => setTab("config")}
                  className="text-xs font-semibold text-[#8B909A] hover:text-[#F2EFE8]"
                >
                  Yönet →
                </button>
              </div>
              {orderedSensors.length === 0 ? (
                <div className="rounded-2xl border border-dashed border-[#2C313D] bg-[#12141A] p-6 text-center text-xs text-[#8B909A]">
                  Eşli sensör yok. <strong>Yapılandır</strong> sekmesinden BTHome / Xiaomi sensör ekleyin.
                </div>
              ) : (
                <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
                  {orderedSensors.map((s) => {
                    const roleMeta = BLE_ROLES.find((r) => r.id === (s.role || "balcony_window"));
                    const h = getBleHealth(s.rssi, s.lastSeen, nowMs);
                    const isOpen = s.door === "open" || s.door === "left_open";
                    const lowBat = typeof s.battery === "number" && s.battery < 20;
                    const lastChangeMs = toMillis(s.lastDoorChangeAt ?? null);
                    return (
                      <div
                        key={s.id}
                        className={`space-y-3 rounded-2xl border p-4 ${
                          h.stale
                            ? "border-[#F87171]/50 bg-[#F87171]/10"
                            : isOpen
                              ? "border-[#F59E0B]/50 bg-[#F59E0B]/10"
                              : "border-[#2C313D] bg-[#12141A]"
                        }`}
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div className="min-w-0">
                            <div className="flex items-center gap-2">
                              {isOpen ? (
                                <DoorOpen className="h-5 w-5 shrink-0 text-[#F59E0B]" />
                              ) : (
                                <DoorClosed className="h-5 w-5 shrink-0 text-[#4ADE80]" />
                              )}
                              <span className="truncate text-base font-bold text-[#F2EFE8]">
                                {s.name || s.id}
                              </span>
                            </div>
                            <div className="mt-1 flex flex-wrap items-center gap-1.5 text-[10.5px] text-[#8B909A]">
                              <span className="rounded bg-[#171A22] px-1.5 py-0.5 font-semibold text-[#C9A227]">
                                {roleMeta?.short || "Sensör"}
                              </span>
                              <span className="rounded bg-[#171A22] px-1.5 py-0.5 uppercase">
                                {s.protocol || "BLE"}
                              </span>
                              <span className="font-mono">{s.id}</span>
                            </div>
                          </div>
                          <span
                            className={`shrink-0 rounded-lg px-2.5 py-1 text-xs font-extrabold ${
                              isOpen
                                ? "bg-[#F59E0B] text-[#0B0C0F]"
                                : "bg-[#4ADE80] text-[#0B0C0F]"
                            }`}
                          >
                            {s.door === "closed" ? "KAPALI" : s.door === "left_open" ? "UZUN AÇIK" : "AÇIK"}
                          </span>
                        </div>

                        <div className="grid grid-cols-2 gap-2 text-xs sm:grid-cols-4">
                          <div className="rounded-xl border border-[#2C313D] bg-[#0B0C0F]/70 p-2.5">
                            <div className="text-[10px] text-[#8B909A]">Pil</div>
                            <div className={`mt-0.5 inline-flex items-center gap-1 font-bold ${lowBat ? "text-[#F87171]" : "text-[#F2EFE8]"}`}>
                              <Battery className="h-3.5 w-3.5" />
                              {typeof s.battery === "number" ? `%${s.battery}` : "—"}
                            </div>
                          </div>
                          <div className="rounded-xl border border-[#2C313D] bg-[#0B0C0F]/70 p-2.5">
                            <div className="text-[10px] text-[#8B909A]">Eğim</div>
                            <div className="mt-0.5 font-bold text-[#F2EFE8]">
                              {typeof s.tiltDeg === "number" ? `${s.tiltDeg}°` : "—"}
                            </div>
                          </div>
                          <div className="rounded-xl border border-[#2C313D] bg-[#0B0C0F]/70 p-2.5">
                            <div className="text-[10px] text-[#8B909A]">Işık</div>
                            <div className="mt-0.5 inline-flex items-center gap-1 font-bold text-[#F2EFE8]">
                              {s.light === "dark" ? <Moon className="h-3.5 w-3.5 text-[#93C5FD]" /> : <Sun className="h-3.5 w-3.5 text-[#C9A227]" />}
                              <span className="truncate">
                                {typeof s.illuminanceLux === "number"
                                  ? `${s.illuminanceLux} lx`
                                  : s.light === "dark"
                                    ? "Karanlık"
                                    : s.light === "dim"
                                      ? "Loş"
                                      : s.light === "bright"
                                        ? "Aydınlık"
                                        : "—"}
                              </span>
                            </div>
                          </div>
                          <div className="rounded-xl border border-[#2C313D] bg-[#0B0C0F]/70 p-2.5">
                            <div className="text-[10px] text-[#8B909A]">RSSI</div>
                            <div className="mt-0.5 font-mono font-bold text-[#F2EFE8]">
                              {typeof s.rssi === "number" ? `${s.rssi} dBm` : "—"}
                            </div>
                          </div>
                        </div>

                        <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-[#8B909A]">
                          <div className="inline-flex items-center gap-1.5 font-semibold">
                            <SignalBars level={h.level} tone={h.tone} />
                            <span
                              className={
                                h.tone === "ok"
                                  ? "text-[#4ADE80]"
                                  : h.tone === "warn"
                                    ? "text-[#FBBF24]"
                                    : "text-[#FCA5A5]"
                              }
                            >
                              {h.label} ({h.range}) · {h.ageLabel}
                            </span>
                          </div>
                          <span className="font-mono text-[10.5px]">
                            Son kapı: {formatDateTime(lastChangeMs)}
                          </span>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </section>

            {/* Quick Split: Recent Open/Close Events + Recent Commands */}
            <div className="grid grid-cols-1 gap-3 lg:grid-cols-2">
              <div className="space-y-2 rounded-2xl border border-[#2C313D] bg-[#12141A] p-4">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold uppercase tracking-wider text-[#F2EFE8]">
                    Son Açık / Kapalı Sinyalleri
                  </span>
                  <button
                    type="button"
                    onClick={() => setTab("events")}
                    className="text-xs font-semibold text-[#C9A227]"
                  >
                    Tümü →
                  </button>
                </div>
                {allSensorEvents.filter((e) => e.type === "door").slice(0, 6).length === 0 ? (
                  <div className="py-4 text-xs text-[#8B909A]">Kayıtlı kapı sinyali yok.</div>
                ) : (
                  <div className="space-y-1.5">
                    {allSensorEvents
                      .filter((e) => e.type === "door")
                      .slice(0, 6)
                      .map((ev) => {
                        const isOpen = ev.value === "open" || ev.value === "left_open";
                        return (
                          <div
                            key={ev.id}
                            className="flex items-center justify-between gap-2 rounded-xl bg-[#171A22] px-3 py-2 text-xs"
                          >
                            <div className="flex min-w-0 items-center gap-2">
                              <span className="font-mono text-[10.5px] text-[#8B909A]">
                                {formatDateTime(ev.tsMs)}
                              </span>
                              <span
                                className={`rounded px-1.5 py-0.5 text-[10px] font-bold uppercase ${
                                  isOpen
                                    ? "bg-[#F59E0B]/20 text-[#FBBF24]"
                                    : "bg-[#4ADE80]/15 text-[#4ADE80]"
                                }`}
                              >
                                {ev.value === "closed" ? "KAPALI" : "AÇIK"}
                              </span>
                              <span className="truncate text-[#F2EFE8]">{ev.sensorName}</span>
                            </div>
                            <span className="shrink-0 text-[10.5px] text-[#8B909A]">
                              {formatAge(ev.tsMs, nowMs).label}
                            </span>
                          </div>
                        );
                      })}
                  </div>
                )}
              </div>

              <div className="space-y-2 rounded-2xl border border-[#2C313D] bg-[#12141A] p-4">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold uppercase tracking-wider text-[#F2EFE8]">
                    Son Hub Komutları
                  </span>
                  <button
                    type="button"
                    onClick={() => setTab("events")}
                    className="text-xs font-semibold text-[#C9A227]"
                  >
                    Tümü →
                  </button>
                </div>
                {commands.slice(0, 6).length === 0 ? (
                  <div className="py-4 text-xs text-[#8B909A]">Kayıtlı komut yok.</div>
                ) : (
                  <div className="space-y-1.5">
                    {commands.slice(0, 6).map((c) => {
                      const ok = c.status === "done" && c.hubAcked !== false;
                      return (
                        <div
                          key={c.id}
                          className="flex items-center justify-between gap-2 rounded-xl bg-[#171A22] px-3 py-2 text-xs"
                        >
                          <div className="flex min-w-0 items-center gap-2">
                            <span className="font-mono text-[10.5px] text-[#8B909A]">
                              {formatDateTime(c.createdAtMs)}
                            </span>
                            <span
                              className={`rounded px-1.5 py-0.5 text-[10px] font-bold uppercase ${
                                ok
                                  ? "bg-[#4ADE80]/15 text-[#4ADE80]"
                                  : "bg-[#F87171]/25 text-[#FCA5A5]"
                              }`}
                            >
                              {ok ? "OK" : c.status}
                            </span>
                            <span className="truncate font-mono text-[#F2EFE8]">{c.type}</span>
                          </div>
                          <span className="shrink-0 font-mono text-[10.5px] text-[#8B909A]">
                            {typeof c.roundtripMs === "number" ? `${c.roundtripMs} ms` : c.source}
                          </span>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            </div>
          </div>
        ) : tab === "events" ? (
          <EventsView
            unit={unit}
            sensors={orderedSensors}
            sensorEvents={allSensorEvents}
            sensorEventsLoading={sensorEventsLoading}
            sensorEventsError={sensorEventsError}
            commands={commands}
            commandsError={commandsError}
            sessionEvents={sessionEvents}
            onClearSession={() => setSessionEvents([])}
            nowMs={nowMs}
          />
        ) : tab === "ir" ? (
          <IrLabView
            key={unit.id}
            propertyId={propId}
            unit={unit}
            hubDoc={hubDoc}
            learned={learned}
            busy={busy}
            callFn={callFn}
            runAction={runAction}
          />
        ) : tab === "config" ? (
          <ConfigView
            key={unit.id}
            propertyId={propId}
            unit={unit}
            hubDoc={hubDoc}
            sensors={orderedSensors}
            scenarios={scenarios}
            busy={busy}
            callFn={callFn}
            runAction={runAction}
            nowMs={nowMs}
          />
        ) : (
          <InspectorView
            key={unit.id}
            unit={unit}
            hubDoc={hubDoc}
            sensors={orderedSensors}
            learned={learned}
            commands={commands}
            scenarios={scenarios}
            nowMs={nowMs}
          />
        )}
      </main>

      {/* Mobile-First Bottom Tab Bar */}
      <nav
        aria-label="Hub Lab menü"
        className="fixed bottom-0 left-0 right-0 z-40 grid grid-cols-5 border-t border-[#2C313D] bg-[#0B0C0F]/95 pb-[env(safe-area-inset-bottom,0px)] backdrop-blur-md md:hidden"
      >
        {navItems.map(({ id, label, icon: Icon }) => {
          const active = tab === id;
          return (
            <button
              key={id}
              type="button"
              onClick={() => setTab(id)}
              className={`flex min-h-[58px] flex-col items-center justify-center gap-1 px-1 text-[10.5px] font-semibold transition ${
                active ? "text-[#C9A227]" : "text-[#8B909A]"
              }`}
            >
              <Icon className="h-5 w-5" />
              <span className="truncate">{label}</span>
            </button>
          );
        })}
      </nav>
    </div>
  );
}

function KpiCell({
  label,
  value,
  sub,
  tone,
  icon: Icon,
}: {
  label: string;
  value: string;
  sub: string;
  tone?: "ok" | "warn" | "err";
  icon: typeof Activity;
}) {
  const valColor =
    tone === "ok"
      ? "text-[#4ADE80]"
      : tone === "warn"
        ? "text-[#FBBF24]"
        : tone === "err"
          ? "text-[#FCA5A5]"
          : "text-[#F2EFE8]";
  return (
    <div className="min-w-0 rounded-2xl border border-[#2C313D] bg-[#12141A] p-3">
      <div className="flex items-center justify-between gap-1 text-[10px] font-semibold uppercase tracking-wider text-[#8B909A]">
        <span className="truncate">{label}</span>
        <Icon className="h-3.5 w-3.5 shrink-0 text-[#C9A227]" />
      </div>
      <div className={`mt-1 truncate text-lg font-extrabold ${valColor}`}>{value}</div>
      <div className="truncate font-mono text-[10px] text-[#8B909A]">{sub}</div>
    </div>
  );
}
