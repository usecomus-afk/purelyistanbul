"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import {
  onAuthStateChanged,
  signInWithCustomToken,
  signInWithEmailAndPassword,
  type User,
} from "firebase/auth";
import { auth as xeniosAuth } from "@/lib/firebase";
import {
  addDoc,
  collection,
  deleteDoc,
  doc,
  getDocs,
  limit,
  onSnapshot,
  orderBy,
  query,
  serverTimestamp,
  where,
  type Timestamp,
} from "firebase/firestore";
import { httpsCallable } from "firebase/functions";
import {
  Activity,
  AlertCircle,
  Battery,
  Blinds,
  Building2,
  Check,
  CheckCircle2,
  Clock,
  Copy,
  DoorClosed,
  DoorOpen,
  Download,
  Droplets,
  ExternalLink,
  Fan,
  Flame,
  KeyRound,
  Lightbulb,
  Link2,
  Loader2,
  Lock,
  Moon,
  Pencil,
  Plus,
  Power,
  QrCode,
  Radio,
  RefreshCw,
  ShieldCheck,
  Sliders,
  Snowflake,
  Sun,
  Thermometer,
  Trash2,
  Tv,
  Unlock,
  Wifi,
  WifiOff,
  X,
  Zap,
} from "lucide-react";
import { toast } from "sonner";
import type { Hotel, RoomRemoteHubLink } from "@/lib/types";
import { XeniosStore } from "@/lib/store";
import {
  getPurelyRemoteAuth,
  getPurelyRemoteDb,
  getPurelyRemoteFunctions,
  isPurelyRemoteConfigured,
} from "@/lib/purely-remote-firebase";

type HvacMode = "off" | "cool" | "heat" | "auto" | "dry" | "fan";
type HvacFanSpeed = "auto" | "min" | "low" | "medium" | "high" | "max";
type DetailTab = "test" | "autonomy" | "comfort" | "scenarios" | "devices" | "hardware" | "pwa_qr";
type BleSensorRole = "balcony_window" | "entrance_door" | "vasistas" | "other";
type BleSensorProtocol = "bthome" | "xiaomi";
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
  createdAt?: string;
}

interface NearbyBleSensor {
  mac: string;
  rssi: number;
  name?: string | null;
  protocol?: BleSensorProtocol;
  requiresBindkey?: boolean;
}

interface LiveHubDeviceDoc {
  online?: boolean;
  rssi?: number | null;
  firmwareVersion?: string | null;
  localIp?: string | null;
  ip?: string | null;
  hubMode?: string | null;
  mode?: string | null;
  uptimeSec?: number | null;
  uptime?: string | number | null;
  freeHeap?: number | null;
  lastSeen?: Timestamp | number | string | null;
  updatedAt?: Timestamp | number | string | null;
  state?: {
    irLearningMode?: boolean;
  };
  irLearnTarget?: {
    buttonName?: string;
    label?: string;
    customDeviceId?: string | null;
    customSlot?: "on" | "off" | null;
  } | null;
  nearbyBleSensors?: NearbyBleSensor[];
}

interface TestEventEntry {
  id: string;
  atMs: number;
  source: "hub" | "sensor" | "climate" | "hvac" | "tv" | "autonomy";
  label: string;
  detail: string;
  tone: "good" | "warn" | "info" | "danger";
}

interface RemoteProperty {
  id: string;
  name: string;
  ownerUid: string;
}

interface RemoteHvacConfig {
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
}

interface RemoteComfortClimateConfig {
  enabled: boolean;
  targetTempC: number;
  deviationC: 1 | 2;
  offDelayMinutes: 0 | 10 | 20 | 30;
  lastCheckAtMs?: number | null;
  targetReachedAtMs?: number | null;
  lastActionMode?: "cool" | "heat" | "off" | null;
  lastActionReason?: string | null;
  lastActionAtMs?: number | null;
}

interface RemoteAutonomyConfig {
  doorOpenAutoOffEnabled: boolean;
  doorOpenDelaySec: number;
  welcomeModeEnabled: boolean;
  welcomeTargetTempC: number;
  welcomeMode: Exclude<HvacMode, "off">;
  welcomeLeadMinutes: number;
  unoccupiedAutoOffEnabled: boolean;
  unoccupiedTimeoutMinutes: number;
  checkoutAutoPowerOff: boolean;
}

interface RemotePwaConfig {
  hotelTitle: string;
  roomSubtitle?: string | null;
  showWeather: boolean;
  cityName: string;
  latitude: number;
  longitude: number;
  showClimateCard: boolean;
  showCheckoutCard: boolean;
  enableTvTab: boolean;
  enableAcTab: boolean;
  showSwingToggle: boolean;
  showSleepToggle: boolean;
  visibleTvButtons: string[];
  welcomeNote?: string | null;
}

interface RemoteUnit {
  id: string;
  name: string;
  roomNumber: string;
  hubMac: string | null;
  hvacConfig: RemoteHvacConfig;
  tvConfig: { brand: string; power: boolean; learnedButtons: string[] };
  customDevices?: CustomIrDevice[];
  autonomy: RemoteAutonomyConfig;
  comfortClimate?: RemoteComfortClimateConfig;
  pwaConfig?: RemotePwaConfig;
  climateState?: {
    temperature: number | null;
    humidity: number | null;
    dewPoint: number | null;
    updatedAt?: Timestamp;
  };
  doorSummary?: { anyOpen: boolean; sensorCount: number };
  sensorsSummary?: {
    mac: string;
    name: string;
    role: BleSensorRole;
    protocol?: BleSensorProtocol;
    door: "open" | "closed" | "left_open";
    light?: "bright" | "dim" | "dark" | null;
    illuminanceLux?: number | null;
    tiltDeg?: number | null;
    battery?: number | null;
    rssi?: number | null;
    lastDoorChangeAt?: Timestamp | null;
  }[];
  entranceSummary?: {
    sensorMac: string;
    sensorName: string;
    state: "open" | "closed" | "left_open";
    lastOpenedAt?: Timestamp | null;
    lastClosedAt?: Timestamp | null;
    openCount: number;
  };
  lightSummary?: { state: "bright" | "dim" | "dark"; updatedAt?: Timestamp | null };
  guestAccess?: {
    active: boolean;
    stayId: string | null;
    guestName: string | null;
    reservationCode: string | null;
    qrUrl: string | null;
  };
  autoOffTimers?: {
    acOffAt?: Timestamp | null;
    acMinutes?: number | null;
    tvOffAt?: Timestamp | null;
    tvMinutes?: number | null;
  };
  energySavings?: {
    estimatedSavedKwh?: number;
    doorAutoOffCount?: number;
    unoccupiedAutoOffCount?: number;
    checkoutAutoOffCount?: number;
    timerAutoOffCount?: number;
    scenarioAutoOffCount?: number;
    guardrailClampCount?: number;
    totalInterventions?: number;
  };
  lastAutonomyAction?: { type: string; reason: string };
}

interface RemoteScenario {
  id: string;
  name: string;
  enabled: boolean;
  triggerType:
    | "door_open"
    | "door_closed"
    | "light_dark"
    | "light_dim"
    | "light_bright"
    | "temp_above"
    | "temp_below"
    | "humidity_above"
    | "checkin_lead"
    | "checkout_reached"
    | "unoccupied_timeout";
  thresholdValue: number;
  sensorMac?: string | null;
  actionType:
    | "ac_off"
    | "ac_set"
    | "tv_off"
    | "custom_device_on"
    | "custom_device_off"
    | "lock_pwa"
    | "notify_manager";
  actionTempC?: number | null;
  actionMode?: HvacMode | null;
  actionCustomDeviceId?: string | null;
}

interface RemoteBleSensor {
  id: string;
  name?: string;
  location?: string;
  role?: BleSensorRole;
  protocol?: BleSensorProtocol;
  door: "open" | "closed" | "left_open";
  light?: "bright" | "dim" | "dark" | null;
  illuminanceLux?: number | null;
  tiltDeg?: number | null;
  battery?: number | null;
  rssi?: number | null;
  lastSeen?: Timestamp | null;
  lightUpdatedAt?: Timestamp | null;
  lastDoorChangeAt?: Timestamp | null;
}

interface PersistedSensorEvent {
  id: string;
  sensorMac: string;
  sensorName: string;
  role: BleSensorRole;
  type: "door" | "light" | string;
  value: string;
  tsMs: number | null;
}

interface LearnedIrSignal {
  id: string;
  label: string;
  category: "tv" | "ac" | "other";
  protocol?: string | null;
  bits?: number | null;
  data?: string | null;
  rawString?: string | null;
  learnedAtMs: number | null;
}

interface HubCommandLog {
  id: string;
  type: string;
  source: string;
  status: string;
  hubAcked?: boolean | null;
  attempts?: number | null;
  roundtripMs?: number | null;
  error?: string | null;
  transport?: string | null;
  payload?: Record<string, unknown> | null;
  createdAtMs: number | null;
}

function formatDateTimeShort(ms: number | null): string {
  if (ms === null || !Number.isFinite(ms)) return "—";
  try {
    return new Date(ms).toLocaleString("tr-TR", {
      day: "2-digit",
      month: "short",
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
    });
  } catch {
    return "—";
  }
}

interface BleSignalHealth {
  level: 0 | 1 | 2 | 3 | 4;
  label: string;
  range: string;
  tone: "good" | "warn" | "danger";
  stale: boolean;
  ageLabel: string | null;
}

function toMillisSafe(ts?: Timestamp | number | string | null): number | null {
  if (ts === null || ts === undefined) return null;
  if (typeof ts === "number") return Number.isFinite(ts) ? ts : null;
  if (typeof ts === "string") {
    const parsed = Date.parse(ts);
    return Number.isFinite(parsed) ? parsed : null;
  }
  if (typeof ts.toMillis === "function") {
    try {
      return ts.toMillis();
    } catch {
      return null;
    }
  }
  return null;
}

function formatRelativeAge(
  ts?: Timestamp | number | string | null,
  nowMs: number = Date.now()
): { ageSec: number | null; label: string | null } {
  const ms = toMillisSafe(ts);
  if (ms === null) return { ageSec: null, label: null };
  const ageSec = Math.max(0, Math.round((nowMs - ms) / 1000));
  if (ageSec < 60) return { ageSec, label: `${ageSec} sn önce` };
  if (ageSec < 3600) return { ageSec, label: `${Math.floor(ageSec / 60)} dk önce` };
  if (ageSec < 86400) return { ageSec, label: `${Math.floor(ageSec / 3600)} sa önce` };
  return { ageSec, label: `${Math.floor(ageSec / 86400)} gün önce` };
}

function formatClockTime(ms: number): string {
  try {
    return new Date(ms).toLocaleTimeString("tr-TR", {
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
    });
  } catch {
    return "";
  }
}

function formatUptime(raw?: string | number | null): string | null {
  if (raw === null || raw === undefined) return null;
  if (typeof raw === "string") return raw.trim() || null;
  if (!Number.isFinite(raw) || raw < 0) return null;
  const totalSec = Math.floor(raw);
  const days = Math.floor(totalSec / 86400);
  const hours = Math.floor((totalSec % 86400) / 3600);
  const mins = Math.floor((totalSec % 3600) / 60);
  if (days > 0) return `${days}g ${hours}sa ${mins}dk`;
  if (hours > 0) return `${hours}sa ${mins}dk`;
  return `${mins}dk`;
}

function getHubSignalLabel(rssi?: number | null): {
  label: string;
  tone: "good" | "warn" | "danger";
} {
  if (typeof rssi !== "number") return { label: "Ölçüm bekleniyor", tone: "warn" };
  if (rssi >= -60) return { label: "Çok İyi", tone: "good" };
  if (rssi >= -72) return { label: "İyi", tone: "good" };
  if (rssi >= -82) return { label: "Orta", tone: "warn" };
  return { label: "Zayıf", tone: "danger" };
}

function getBleSignalHealth(
  rssi?: number | null,
  lastSeen?: Timestamp | number | string | null,
  nowMs: number = Date.now(),
  protocol?: string | null
): BleSignalHealth {
  const { ageSec, label: ageLabel } = formatRelativeAge(lastSeen, nowMs);
  // Xiaomi MCCGQ02HL emits sparse heartbeats (~20–60 min) when idle; allow 75 min.
  // BTHome v2 (Shelly BLU) emits frequent packets; allow 10 min.
  const staleThresholdSec = protocol === "xiaomi" ? 4500 : 600;

  if (ageSec !== null && ageSec > staleThresholdSec) {
    return {
      level: 0,
      label: "Sinyal Yok",
      range: "Menzil dışı / Kopuk",
      tone: "danger",
      stale: true,
      ageLabel,
    };
  }
  if (typeof rssi !== "number") {
    return {
      level: 0,
      label: "Ölçüm Bekleniyor",
      range: "—",
      tone: "warn",
      stale: false,
      ageLabel,
    };
  }
  if (rssi >= -55) {
    return { level: 4, label: "Mükemmel", range: "~0–2 m", tone: "good", stale: false, ageLabel };
  }
  if (rssi >= -68) {
    return { level: 3, label: "Çok İyi", range: "~2–5 m", tone: "good", stale: false, ageLabel };
  }
  if (rssi >= -78) {
    return { level: 2, label: "Orta", range: "~5–9 m", tone: "warn", stale: false, ageLabel };
  }
  if (rssi >= -88) {
    return { level: 1, label: "Zayıf", range: "~9–14 m", tone: "warn", stale: false, ageLabel };
  }
  return {
    level: 0,
    label: "Menzil Dışı",
    range: ">14 m · Yaklaştırın",
    tone: "danger",
    stale: false,
    ageLabel,
  };
}

function SignalBars({
  level,
  tone,
}: {
  level: 0 | 1 | 2 | 3 | 4;
  tone: "good" | "warn" | "danger";
}) {
  const activeColor =
    tone === "good"
      ? "bg-[#3B6D11]"
      : tone === "warn"
        ? "bg-[#C1622F]"
        : "bg-[#B91C1C]";
  return (
    <span className="inline-flex items-end gap-[2px] h-3 shrink-0" aria-hidden="true">
      {[1, 2, 3, 4].map((bar) => (
        <span
          key={bar}
          className={`w-[3px] rounded-xs ${bar <= level ? activeColor : "bg-[#D4CEBE]"}`}
          style={{ height: `${bar * 25}%` }}
        />
      ))}
    </span>
  );
}

const BLE_SENSOR_ROLES: { id: BleSensorRole; label: string; badge: string; defaultName: string }[] = [
  {
    id: "balcony_window",
    label: "Balkon / Teras / Pencere (Klima Kısıtı)",
    badge: "Balkon / Pencere",
    defaultName: "Balkon Kapısı",
  },
  {
    id: "entrance_door",
    label: "Hane Giriş Kapısı (Check-In / Check-Out Takibi)",
    badge: "Giriş · Check-In/Out",
    defaultName: "Hane Giriş Kapısı",
  },
  {
    id: "vasistas",
    label: "Vasistas / Eğimli Pencere (İvme / Eğim Açısı)",
    badge: "Vasistas",
    defaultName: "Vasistas Pencere",
  },
  {
    id: "other",
    label: "Diğer Kapı / Alan",
    badge: "Diğer Sensör",
    defaultName: "Oda Kapısı",
  },
];

function formatShortTime(ts?: Timestamp | null): string | null {
  if (!ts || typeof ts.toDate !== "function") return null;
  try {
    return ts.toDate().toLocaleTimeString("tr-TR", { hour: "2-digit", minute: "2-digit" });
  } catch {
    return null;
  }
}

const CUSTOM_DEVICE_TYPES: {
  id: CustomDeviceType;
  label: string;
  placeholder: string;
  category: "tv" | "ac" | "other";
}[] = [
  { id: "tv", label: "TV", placeholder: "Ör. Yatak Odası TV", category: "tv" },
  { id: "ac", label: "Klima", placeholder: "Ör. Salon Klima", category: "ac" },
  { id: "lighting", label: "Aydınlatma", placeholder: "Ör. Salon Avize / LED Şerit", category: "other" },
  { id: "fan", label: "Vantilatör", placeholder: "Ör. Tavan Vantilatörü", category: "other" },
  { id: "fireplace", label: "Şömine", placeholder: "Ör. Salon Şömine", category: "other" },
  { id: "shutter", label: "Panjur", placeholder: "Ör. Balkon Panjur", category: "other" },
  { id: "awning", label: "Gölgelik", placeholder: "Ör. Teras Gölgelik", category: "other" },
  { id: "other", label: "Diğer", placeholder: "Ör. Ses Sistemi / Perde", category: "other" },
];

function CustomDeviceIcon({
  type,
  className = "h-4 w-4",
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

const AC_BRANDS = [
  { id: "LG2", label: "Arçelik / Beko Inverter (LG2)" },
  { id: "Coolix", label: "Arçelik / Beko Klasik (Coolix)" },
  { id: "Daikin", label: "Daikin" },
  { id: "Mitsubishi", label: "Mitsubishi Electric" },
  { id: "MitsubishiHeavy152", label: "Mitsubishi Heavy" },
  { id: "VestelAc", label: "Vestel" },
  { id: "LG", label: "LG" },
  { id: "SamsungAc", label: "Samsung" },
  { id: "Gree", label: "Gree / Baymak" },
  { id: "Midea", label: "Midea / Bosch / Airfel / DemirDöküm" },
  { id: "ToshibaAc", label: "Toshiba" },
  { id: "FujitsuAc", label: "Fujitsu" },
  { id: "CarrierAc64", label: "Carrier / Alarko" },
  { id: "PanasonicAc", label: "Panasonic" },
  { id: "HaierAc", label: "Haier" },
] as const;

const TV_BRANDS = [
  { id: "lg", label: "LG TV (NEC · 17 Tuş)" },
  { id: "samsung", label: "Samsung TV (17 Tuş)" },
  { id: "sony", label: "Sony Bravia (SIRC · 17 Tuş)" },
  { id: "philips", label: "Philips TV (RC6 · 17 Tuş)" },
  { id: "vestel", label: "Vestel / Regal / Toshiba TR (RC5 · 17 Tuş)" },
  { id: "arcelik_beko", label: "Arçelik / Beko / Grundig (RC5 · 17 Tuş)" },
  { id: "tcl", label: "TCL / Android TV (NEC · 17 Tuş)" },
] as const;

const CITY_PRESETS = [
  { name: "İstanbul", lat: 41.01, lon: 28.98 },
  { name: "Bodrum", lat: 37.04, lon: 27.43 },
  { name: "Alaçatı / Çeşme", lat: 38.28, lon: 26.37 },
  { name: "Antalya", lat: 36.89, lon: 30.71 },
  { name: "Fethiye / Göcek", lat: 36.65, lon: 29.12 },
  { name: "Kapadokya", lat: 38.64, lon: 34.83 },
  { name: "Sapanca", lat: 40.69, lon: 30.27 },
] as const;

const DEFAULT_PWA_CONFIG: RemotePwaConfig = {
  hotelTitle: "PURELY / REMOTE",
  roomSubtitle: null,
  showWeather: true,
  cityName: "İstanbul",
  latitude: 41.01,
  longitude: 28.98,
  showClimateCard: true,
  showCheckoutCard: true,
  enableTvTab: true,
  enableAcTab: true,
  showSwingToggle: true,
  showSleepToggle: true,
  visibleTvButtons: [
    "tv_power", "tv_up", "tv_down", "tv_left", "tv_right", "tv_ok",
    "tv_back", "tv_home", "tv_menu", "tv_vol_up", "tv_vol_down",
    "tv_ch_up", "tv_ch_down", "tv_mute", "tv_source", "tv_netflix", "tv_youtube",
  ],
  welcomeNote: null,
};

interface PurelyRemoteHubPanelProps {
  hotels: Hotel[];
}

export function PurelyRemoteHubPanel({ hotels }: PurelyRemoteHubPanelProps) {
  const [user, setUser] = useState<User | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [xeniosStaffReady, setXeniosStaffReady] = useState(false);
  const [xeniosStaffUid, setXeniosStaffUid] = useState<string | null>(null);
  const [ssoLoading, setSsoLoading] = useState(false);
  const [ssoAttempted, setSsoAttempted] = useState(false);
  const [manualLogout, setManualLogout] = useState(false);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");

  const [properties, setProperties] = useState<RemoteProperty[]>([]);
  const [selectedPropId, setSelectedPropId] = useState("");
  const [units, setUnits] = useState<RemoteUnit[]>([]);
  const [selectedUnitId, setSelectedUnitId] = useState("");
  const [scenarios, setScenarios] = useState<RemoteScenario[]>([]);
  const [bleSensors, setBleSensors] = useState<RemoteBleSensor[]>([]);
  const [learnedCount, setLearnedCount] = useState(0);
  const [learnedIds, setLearnedIds] = useState<Set<string>>(new Set());
  const [learnedSignals, setLearnedSignals] = useState<LearnedIrSignal[]>([]);
  const [hubCommands, setHubCommands] = useState<HubCommandLog[]>([]);
  const [hubCommandsError, setHubCommandsError] = useState<string | null>(null);
  const [sensorEventsByMac, setSensorEventsByMac] = useState<Record<string, PersistedSensorEvent[]>>({});
  const [sensorEventsLoading, setSensorEventsLoading] = useState(false);
  const [sensorEventsError, setSensorEventsError] = useState<string | null>(null);
  const [sensorEventTypeFilter, setSensorEventTypeFilter] = useState<"all" | "door" | "light">("door");
  const [sensorEventMacFilter, setSensorEventMacFilter] = useState<string>("all");
  const [expandedRawIrId, setExpandedRawIrId] = useState<string | null>(null);
  const [liveHubDoc, setLiveHubDoc] = useState<LiveHubDeviceDoc | null>(null);
  const [newCustomType, setNewCustomType] = useState<CustomDeviceType>("fan");
  const [newCustomName, setNewCustomName] = useState("");
  const [newCustomSingleButton, setNewCustomSingleButton] = useState(false);

  // PurelyIstanbul Hotel/Room linking selector (connects existing PurelyIstanbul QR to this unit!)
  const [linkHotelId, setLinkHotelId] = useState(() => hotels[0]?.id ?? "");
  const [linkRoomId, setLinkRoomId] = useState(() => hotels[0]?.rooms?.[0]?.id ?? "");

  const [detailTab, setDetailTab] = useState<DetailTab>("test");
  const [busy, setBusy] = useState(false);
  const [checkoutBusyUnitId, setCheckoutBusyUnitId] = useState<string | null>(null);
  const unitPanelRef = useRef<HTMLDivElement | null>(null);
  const [nowMs, setNowMs] = useState(() => Date.now());
  const [propsLoading, setPropsLoading] = useState(false);
  const [unitsLoading, setUnitsLoading] = useState(false);
  const [dataError, setDataError] = useState<string | null>(null);
  const [retryKey, setRetryKey] = useState(0);
  const [copiedMac, setCopiedMac] = useState(false);
  const [testEvents, setTestEvents] = useState<TestEventEntry[]>([]);
  const prevSnapRef = useRef<{
    unitId: string;
    hubOnline: boolean | null;
    doors: Record<string, string>;
    lights: Record<string, string | null>;
    acPower: boolean | null;
    tvPower: boolean | null;
    temp: number | null;
    humidity: number | null;
    lastAction: string | null;
    staleSensors: Record<string, boolean>;
  } | null>(null);

  const pushTestEvent = useCallback((entry: Omit<TestEventEntry, "id" | "atMs">) => {
    const now = Date.now();
    const id = `${now}-${Math.random().toString(36).slice(2, 7)}`;
    setTestEvents((prev) => [{ id, atMs: now, ...entry }, ...prev].slice(0, 60));
  }, []);

  useEffect(() => {
    const id = window.setInterval(() => setNowMs(Date.now()), 10_000);
    return () => window.clearInterval(id);
  }, []);

  const [roomPickerOpen, setRoomPickerOpen] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState<{
    kind: "property" | "unit" | "sensor";
    id: string;
    label: string;
    warning?: string;
  } | null>(null);

  const [editHvac, setEditHvac] = useState<RemoteHvacConfig | null>(null);
  const [editAutonomy, setEditAutonomy] = useState<RemoteAutonomyConfig | null>(null);
  const [editComfort, setEditComfort] = useState<RemoteComfortClimateConfig>({
    enabled: false,
    targetTempC: 23,
    deviationC: 2,
    offDelayMinutes: 0,
  });
  const [editPwa, setEditPwa] = useState<RemotePwaConfig>(DEFAULT_PWA_CONFIG);

  const [scName, setScName] = useState("");
  const [scTrigger, setScTrigger] = useState<RemoteScenario["triggerType"]>("door_open");
  const [scThresholdText, setScThresholdText] = useState("20");
  const [scSensorMac, setScSensorMac] = useState("");
  const [scAction, setScAction] = useState<RemoteScenario["actionType"]>("ac_off");
  const [scActionTempText, setScActionTempText] = useState("23");
  const [scActionMode, setScActionMode] = useState<"cool" | "heat" | "auto">("heat");
  const [scActionCustomDeviceId, setScActionCustomDeviceId] = useState("");

  const [hubMacInput, setHubMacInput] = useState("9C:CC:01:61:56:C4");
  const [hubIpInput, setHubIpInput] = useState("192.168.1.109");
  const [hubMode, setHubMode] = useState<"tasmota" | "purely_firmware">("tasmota");
  const [issuedHubToken, setIssuedHubToken] = useState<string | null>(null);
  const [tvBrandId, setTvBrandId] = useState("lg");
  const [recBtnId, setRecBtnId] = useState("tv_hdmi1");
  const [recBtnLabel, setRecBtnLabel] = useState("HDMI 1");
  const [recCategory, setRecCategory] = useState<"tv" | "ac" | "other">("tv");
  const [recProto, setRecProto] = useState("NEC");
  const [recHex, setRecHex] = useState("");
  const [sensorProtocol, setSensorProtocol] = useState<BleSensorProtocol>("bthome");
  const [sensorMac, setSensorMac] = useState("");
  const [sensorBindkey, setSensorBindkey] = useState("");
  const [sensorRole, setSensorRole] = useState<BleSensorRole>("balcony_window");
  const [sensorName, setSensorName] = useState("Balkon Kapısı");
  const [showOtherBleDevices, setShowOtherBleDevices] = useState(false);
  const [editingSensorId, setEditingSensorId] = useState<string | null>(null);
  const [editingSensorName, setEditingSensorName] = useState("");
  const [editingSensorRole, setEditingSensorRole] = useState<BleSensorRole>("balcony_window");

  const [guestName, setGuestName] = useState("");
  const [reservationCode, setReservationCode] = useState("");
  const [checkInLocal, setCheckInLocal] = useState(() => toLocalInput(new Date()));
  const [checkOutLocal, setCheckOutLocal] = useState(() =>
    toLocalInput(new Date(Date.now() + 2 * 86400000))
  );
  const [copiedUrl, setCopiedUrl] = useState(false);

  const selectedUnit = units.find((u) => u.id === selectedUnitId) ?? units[0] ?? null;
  const targetHotel = hotels.find((h) => h.id === linkHotelId) ?? hotels[0];

  useEffect(() => {
    if (!linkHotelId && hotels[0]) {
      setLinkHotelId(hotels[0].id);
      setLinkRoomId(hotels[0].rooms?.[0]?.id ?? "");
    }
  }, [hotels, linkHotelId]);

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

  const attemptSsoSignIn = useCallback(async (showToastOnError = false) => {
    if (!isPurelyRemoteConfigured || !xeniosAuth) return false;
    setSsoLoading(true);
    try {
      await xeniosAuth.authStateReady();
      const staffUser = xeniosAuth.currentUser;
      if (!staffUser || staffUser.isAnonymous) {
        if (showToastOnError) {
          toast.error("Önce PurelyAdmin veya Otel Yönetim Paneli oturumu açık olmalıdır.");
        }
        return false;
      }

      const idToken = await staffUser.getIdToken();
      const res = await fetch("/api/remote-hub/sso-token", {
        method: "POST",
        headers: {
          Authorization: `Bearer ${idToken}`,
        },
      });
      const data = (await res.json().catch(() => ({}))) as {
        success?: boolean;
        customToken?: string;
        error?: string;
      };
      if (!res.ok || !data.success || !data.customToken) {
        if (showToastOnError) {
          toast.error(data.error || "Otomatik bağlantı kurulamadı.");
        }
        return false;
      }

      await signInWithCustomToken(getPurelyRemoteAuth(), data.customToken);
      setManualLogout(false);
      return true;
    } catch (err) {
      if (showToastOnError) {
        toast.error(err instanceof Error ? err.message : "Otomatik bağlantı hatası.");
      }
      return false;
    } finally {
      setSsoLoading(false);
      setSsoAttempted(true);
    }
  }, []);

  useEffect(() => {
    if (!xeniosAuth) {
      setXeniosStaffReady(true);
      return;
    }
    return onAuthStateChanged(xeniosAuth, (staffUser) => {
      const nextUid = staffUser && !staffUser.isAnonymous ? staffUser.uid : null;
      setXeniosStaffUid(nextUid);
      setXeniosStaffReady(true);
      if (nextUid) {
        // Parent panel session became available: allow fresh SSO attempt
        setSsoAttempted(false);
      }
    });
  }, []);

  useEffect(() => {
    if (!authReady || !xeniosStaffReady || user || ssoAttempted || manualLogout) return;
    if (!xeniosStaffUid) {
      setSsoAttempted(true);
      return;
    }
    void attemptSsoSignIn(false);
  }, [authReady, xeniosStaffReady, xeniosStaffUid, user, ssoAttempted, manualLogout, attemptSsoSignIn]);

  useEffect(() => {
    if (!user) {
      setProperties([]);
      setPropsLoading(false);
      return;
    }
    setPropsLoading(true);
    setDataError(null);
    const db = getPurelyRemoteDb();
    const q = query(collection(db, "properties"), where("ownerUid", "==", user.uid));
    return onSnapshot(
      q,
      (snap) => {
        const list: RemoteProperty[] = snap.docs.map((d) => ({
          id: d.id,
          ...(d.data() as Omit<RemoteProperty, "id">),
        }));
        setProperties(list);
        setSelectedPropId((prev) =>
          list.some((p) => p.id === prev) ? prev : list[0]?.id ?? ""
        );
        setPropsLoading(false);
      },
      (err) => {
        console.warn("[PurelyRemoteHub] properties dinleme hatası:", err);
        setDataError("Mülk verileri okunamadı. Bağlantınızı kontrol edip tekrar deneyin.");
        setPropsLoading(false);
      }
    );
  }, [user, retryKey]);

  useEffect(() => {
    if (!selectedPropId) {
      setUnits([]);
      setUnitsLoading(false);
      return;
    }
    setUnitsLoading(true);
    const db = getPurelyRemoteDb();
    return onSnapshot(
      collection(db, "properties", selectedPropId, "units"),
      (snap) => {
        const list: RemoteUnit[] = snap.docs
          .map((d) => ({ id: d.id, ...(d.data() as Omit<RemoteUnit, "id">) }))
          .sort((a, b) => a.roomNumber.localeCompare(b.roomNumber, "tr", { numeric: true }));
        setUnits(list);
        setSelectedUnitId((prev) =>
          list.some((u) => u.id === prev) ? prev : list[0]?.id ?? ""
        );
        setUnitsLoading(false);
      },
      (err) => {
        console.warn("[PurelyRemoteHub] units dinleme hatası:", err);
        setDataError("Birim telemetri verileri okunamadı. Tekrar deneyin.");
        setUnitsLoading(false);
      }
    );
  }, [selectedPropId, retryKey]);

  useEffect(() => {
    if (!selectedPropId || !selectedUnit) return;
    setEditHvac(selectedUnit.hvacConfig);
    setEditAutonomy(selectedUnit.autonomy);
    setEditComfort(
      selectedUnit.comfortClimate ?? {
        enabled: false,
        targetTempC: selectedUnit.autonomy?.welcomeTargetTempC ?? 23,
        deviationC: 2,
        offDelayMinutes: 0,
      }
    );
    setEditPwa(selectedUnit.pwaConfig ?? DEFAULT_PWA_CONFIG);
    setEditingSensorId(null);
    setTestEvents([]);
    prevSnapRef.current = null;
    if (selectedUnit.hubMac) setHubMacInput(selectedUnit.hubMac);

    const db = getPurelyRemoteDb();
    const unsubScenarios = onSnapshot(
      collection(db, "properties", selectedPropId, "units", selectedUnit.id, "scenarios"),
      (snap) => {
        setScenarios(
          snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<RemoteScenario, "id">) }))
        );
      },
      (err) => {
        console.warn("[PurelyRemoteHub] scenarios dinleme hatası:", err);
        setDataError("Senaryo listesi okunamadı.");
      }
    );

    let unsubBle = () => {};
    let unsubLearned = () => {};
    let unsubCommands = () => {};
    let unsubDevice = () => {};
    if (selectedUnit.hubMac) {
      unsubBle = onSnapshot(
        collection(db, "devices", selectedUnit.hubMac, "ble"),
        (snap) => {
          setBleSensors(
            snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<RemoteBleSensor, "id">) }))
          );
        },
        (err) => {
          console.warn("[PurelyRemoteHub] ble dinleme hatası:", err);
          setDataError("BLE sensör verileri okunamadı.");
        }
      );
      unsubLearned = onSnapshot(
        collection(db, "devices", selectedUnit.hubMac, "learned"),
        (snap) => {
          setLearnedCount(snap.size);
          setLearnedIds(new Set(snap.docs.map((d) => d.id)));
          const parsedSignals: LearnedIrSignal[] = snap.docs
            .map((d) => {
              const raw = d.data() as Record<string, unknown>;
              const cat: LearnedIrSignal["category"] =
                raw.category === "tv" || raw.category === "ac" ? raw.category : "other";
              return {
                id: d.id,
                label: typeof raw.label === "string" && raw.label.trim() ? raw.label.trim() : d.id,
                category: cat,
                protocol: typeof raw.protocol === "string" ? raw.protocol : null,
                bits: typeof raw.bits === "number" ? raw.bits : null,
                data: typeof raw.data === "string" ? raw.data : null,
                rawString: typeof raw.rawString === "string" ? raw.rawString : null,
                learnedAtMs: toMillisSafe(
                  (raw.learnedAt ?? raw.updatedAt ?? raw.createdAt) as Timestamp | number | string | null
                ),
              };
            })
            .sort((a, b) => (b.learnedAtMs ?? 0) - (a.learnedAtMs ?? 0));
          setLearnedSignals(parsedSignals);
        },
        (err) => {
          console.warn("[PurelyRemoteHub] learned IR dinleme hatası:", err);
        }
      );
      setHubCommandsError(null);
      unsubCommands = onSnapshot(
        query(
          collection(db, "devices", selectedUnit.hubMac, "commands"),
          orderBy("createdAt", "desc"),
          limit(25)
        ),
        (snap) => {
          const rows: HubCommandLog[] = snap.docs.map((d) => {
            const raw = d.data() as Record<string, unknown>;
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
              createdAtMs: toMillisSafe(
                (raw.createdAt ?? raw.executedAt) as Timestamp | number | string | null
              ),
            };
          });
          setHubCommands(rows);
          setHubCommandsError(null);
        },
        (err) => {
          console.warn("[PurelyRemoteHub] commands dinleme hatası:", err);
          setHubCommands([]);
          setHubCommandsError("Komut geçmişi okunamadı (yetki veya bağlantı hatası).");
        }
      );
      unsubDevice = onSnapshot(
        doc(db, "devices", selectedUnit.hubMac),
        (snap) => {
          setLiveHubDoc(snap.exists() ? (snap.data() as LiveHubDeviceDoc) : null);
        },
        (err) => {
          console.warn("[PurelyRemoteHub] device dinleme hatası:", err);
          setDataError("Hub canlı bağlantı verisi okunamadı.");
        }
      );
    } else {
      setBleSensors([]);
      setLearnedCount(0);
      setLearnedIds(new Set());
      setLearnedSignals([]);
      setHubCommands([]);
      setHubCommandsError(null);
      setSensorEventsByMac({});
      setSensorEventsError(null);
      setLiveHubDoc(null);
    }

    return () => {
      unsubScenarios();
      unsubBle();
      unsubLearned();
      unsubCommands();
      unsubDevice();
    };
  }, [selectedPropId, selectedUnit?.id, selectedUnit?.hubMac, retryKey]);

  // Persistent BLE sensor open/close & light event history (`devices/{hubMac}/ble/{sensorMac}/events`).
  const sensorKeyList = bleSensors
    .map((s) => `${s.id}:${s.name || ""}:${s.role || "balcony_window"}`)
    .sort()
    .join("|");

  useEffect(() => {
    const hubMac = selectedUnit?.hubMac;
    if (!hubMac || bleSensors.length === 0) {
      setSensorEventsByMac({});
      setSensorEventsLoading(false);
      setSensorEventsError(null);
      return;
    }

    const db = getPurelyRemoteDb();
    setSensorEventsLoading(true);
    setSensorEventsError(null);
    const activeMacs = new Set(bleSensors.map((s) => s.id));
    setSensorEventsByMac((prev) => {
      const next: Record<string, PersistedSensorEvent[]> = {};
      for (const mac of activeMacs) {
        if (prev[mac]) next[mac] = prev[mac];
      }
      return next;
    });

    const unsubs = bleSensors.map((sensor) => {
      const q = query(
        collection(db, "devices", hubMac, "ble", sensor.id, "events"),
        orderBy("ts", "desc"),
        limit(40)
      );
      return onSnapshot(
        q,
        (snap) => {
          const rows: PersistedSensorEvent[] = snap.docs.map((d) => {
            const raw = d.data() as Record<string, unknown>;
            return {
              id: `${sensor.id}_${d.id}`,
              sensorMac: sensor.id,
              sensorName: sensor.name || sensor.id,
              role: (sensor.role || "balcony_window") as BleSensorRole,
              type: typeof raw.type === "string" ? raw.type : "unknown",
              value: typeof raw.value === "string" ? raw.value : String(raw.value ?? ""),
              tsMs: toMillisSafe(raw.ts as Timestamp | number | string | null),
            };
          });
          setSensorEventsByMac((prev) => ({ ...prev, [sensor.id]: rows }));
          setSensorEventsLoading(false);
        },
        (err) => {
          console.warn(`[PurelyRemoteHub] BLE event geçmişi hatası (${sensor.id}):`, err);
          setSensorEventsError("Bazı sensörlerin kalıcı olay geçmişi okunamadı.");
          setSensorEventsLoading(false);
        }
      );
    });

    return () => {
      for (const u of unsubs) u();
    };
  }, [selectedUnit?.hubMac, sensorKeyList, retryKey]);

  // Real-time transition tracker for the 1-week home test session (zero mock data).
  useEffect(() => {
    if (!selectedUnit) return;
    const hubOnline = selectedUnit.hubMac ? Boolean(liveHubDoc?.online) : null;
    const doors: Record<string, string> = {};
    const lights: Record<string, string | null> = {};
    const staleSensors: Record<string, boolean> = {};
    for (const s of bleSensors) {
      doors[s.id] = s.door;
      lights[s.id] = s.light ?? null;
      staleSensors[s.id] = getBleSignalHealth(s.rssi, s.lastSeen, nowMs, s.protocol).stale;
    }
    const acPower = Boolean(selectedUnit.hvacConfig?.power);
    const tvPower = Boolean(selectedUnit.tvConfig?.power);
    const temp =
      typeof selectedUnit.climateState?.temperature === "number"
        ? selectedUnit.climateState.temperature
        : null;
    const humidity =
      typeof selectedUnit.climateState?.humidity === "number"
        ? selectedUnit.climateState.humidity
        : null;
    const lastAction = selectedUnit.lastAutonomyAction?.reason ?? null;

    const prev = prevSnapRef.current;
    if (!prev || prev.unitId !== selectedUnit.id) {
      prevSnapRef.current = {
        unitId: selectedUnit.id,
        hubOnline,
        doors,
        lights,
        acPower,
        tvPower,
        temp,
        humidity,
        lastAction,
        staleSensors,
      };
      return;
    }

    if (hubOnline !== null && prev.hubOnline !== null && hubOnline !== prev.hubOnline) {
      pushTestEvent({
        source: "hub",
        label: hubOnline ? "Hub Çevrimiçi" : "Hub Çevrimdışı",
        detail: selectedUnit.hubMac || "Comus IR Hub",
        tone: hubOnline ? "good" : "danger",
      });
    }

    for (const s of bleSensors) {
      const sLabel = s.name || s.id;
      const prevDoor = prev.doors[s.id];
      if (prevDoor && prevDoor !== s.door) {
        const doorTr =
          s.door === "closed" ? "Kapandı" : s.door === "left_open" ? "Uzun Süre Açık" : "Açıldı";
        pushTestEvent({
          source: "sensor",
          label: `${sLabel} ${doorTr}`,
          detail: [
            typeof s.tiltDeg === "number" ? `Eğim ${s.tiltDeg}°` : null,
            typeof s.illuminanceLux === "number" ? `${s.illuminanceLux} lx` : null,
            typeof s.rssi === "number" ? `${s.rssi} dBm` : null,
          ]
            .filter(Boolean)
            .join(" · ") || s.id,
          tone: s.door === "closed" ? "good" : "warn",
        });
      }
      const prevLight = prev.lights[s.id];
      const currLight = s.light ?? null;
      if (prevLight && currLight && prevLight !== currLight) {
        const lTr = currLight === "dark" ? "Karanlık" : currLight === "dim" ? "Loş" : "Aydınlık";
        pushTestEvent({
          source: "sensor",
          label: `${sLabel} Işık: ${lTr}`,
          detail: typeof s.illuminanceLux === "number" ? `${s.illuminanceLux} lx` : "Işık sensörü",
          tone: "info",
        });
      }
      const prevStale = prev.staleSensors[s.id];
      const currStale = staleSensors[s.id];
      if (prevStale !== undefined && prevStale !== currStale) {
        pushTestEvent({
          source: "sensor",
          label: currStale ? `${sLabel} Sinyal Kesildi` : `${sLabel} Sinyal Geri Geldi`,
          detail: currStale ? "5 dk+ veri alınamadı" : typeof s.rssi === "number" ? `${s.rssi} dBm` : s.id,
          tone: currStale ? "danger" : "good",
        });
      }
    }

    if (prev.acPower !== null && prev.acPower !== acPower) {
      pushTestEvent({
        source: "hvac",
        label: acPower ? "Klima Açıldı" : "Klima Kapandı",
        detail: acPower
          ? `${selectedUnit.hvacConfig.targetTempC}°C · ${selectedUnit.hvacConfig.mode.toUpperCase()}`
          : "Kapalı",
        tone: acPower ? "info" : "good",
      });
    }

    if (prev.tvPower !== null && prev.tvPower !== tvPower) {
      pushTestEvent({
        source: "tv",
        label: tvPower ? "TV Açıldı" : "TV Kapandı",
        detail: selectedUnit.tvConfig?.brand || "TV",
        tone: "info",
      });
    }

    if (prev.temp !== null && temp !== null && Math.abs(temp - prev.temp) >= 0.3) {
      pushTestEvent({
        source: "climate",
        label: `Sıcaklık ${temp.toFixed(1)}°C`,
        detail: `${prev.temp.toFixed(1)}°C → ${temp.toFixed(1)}°C`,
        tone: "info",
      });
    }

    if (prev.humidity !== null && humidity !== null && Math.abs(humidity - prev.humidity) >= 2) {
      pushTestEvent({
        source: "climate",
        label: `Nem %${Math.round(humidity)}`,
        detail: `%${Math.round(prev.humidity)} → %${Math.round(humidity)}`,
        tone: "info",
      });
    }

    if (lastAction && lastAction !== prev.lastAction) {
      pushTestEvent({
        source: "autonomy",
        label: "Otonom Aksiyon",
        detail: lastAction,
        tone: "warn",
      });
    }

    prevSnapRef.current = {
      unitId: selectedUnit.id,
      hubOnline,
      doors,
      lights,
      acPower,
      tvPower,
      temp,
      humidity,
      lastAction,
      staleSensors,
    };
  }, [selectedUnit, liveHubDoc, bleSensors, nowMs, pushTestEvent]);

  const callFn = async <TReq, TRes = Record<string, unknown>>(
    name: string,
    payload: TReq
  ): Promise<TRes> => {
    const fn = httpsCallable<TReq, TRes>(getPurelyRemoteFunctions(), name);
    const res = await fn(payload);
    return res.data;
  };

  const runAction = async (successText: string, work: () => Promise<void>) => {
    setBusy(true);
    try {
      await work();
      toast.success(successText);
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : "İşlem sırasında hata oluştu.");
    } finally {
      setBusy(false);
    }
  };

  const requestDeleteProperty = async (prop: RemoteProperty) => {
    try {
      const db = getPurelyRemoteDb();
      const unitSnap = await getDocs(collection(db, "properties", prop.id, "units"));
      const hasLinkedHub = unitSnap.docs.some((d) => Boolean(d.data()?.hubMac));
      setConfirmDelete({
        kind: "property",
        id: prop.id,
        label: prop.name,
        warning: hasLinkedHub
          ? "Bu tesiste eşli IR Hub bulunan birim var. Silmek istediğinize emin misiniz?"
          : unitSnap.size > 0
            ? `Bu tesise bağlı ${unitSnap.size} birim de silinecektir.`
            : undefined,
      });
    } catch {
      setConfirmDelete({ kind: "property", id: prop.id, label: prop.name });
    }
  };

  const executeConfirmedDelete = async () => {
    if (!confirmDelete) return;
    const target = confirmDelete;
    setConfirmDelete(null);

    if (target.kind === "property") {
      await runAction(`"${target.label}" mülkü silindi.`, async () => {
        const db = getPurelyRemoteDb();
        const unitSnap = await getDocs(collection(db, "properties", target.id, "units"));
        for (const uDoc of unitSnap.docs) {
          await deleteDoc(uDoc.ref);
        }
        await deleteDoc(doc(db, "properties", target.id));
        if (selectedPropId === target.id) {
          const next = properties.find((p) => p.id !== target.id);
          setSelectedPropId(next?.id ?? "");
        }
      });
      return;
    }

    if (target.kind === "unit" && selectedPropId) {
      await runAction(`"${target.label}" birimi silindi.`, async () => {
        const db = getPurelyRemoteDb();
        await deleteDoc(doc(db, "properties", selectedPropId, "units", target.id));
        if (selectedUnitId === target.id) {
          const next = units.find((u) => u.id !== target.id);
          setSelectedUnitId(next?.id ?? "");
        }
      });
      return;
    }

    if (target.kind === "sensor" && selectedPropId && selectedUnit) {
      await runAction(`"${target.label}" sensörü kaldırıldı.`, async () => {
        await callFn("removeXiaomiSensor", {
          propertyId: selectedPropId,
          unitId: selectedUnit.id,
          sensorMac: target.id,
        });
      });
    }
  };

  const selectOrCreateHotelRoomUnit = async (room: {
    id: string;
    number: string;
    type?: string;
  }) => {
    if (!selectedPropId) {
      toast.error("Önce yukarıdan bir mülk / tesis seçin.");
      return;
    }
    const normNum = room.number.trim().toLowerCase();
    const existing = units.find(
      (u) => u.roomNumber.trim().toLowerCase() === normNum
    );
    setLinkRoomId(room.id);
    setRoomPickerOpen(false);
    if (existing) {
      setSelectedUnitId(existing.id);
      unitPanelRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
      return;
    }
    await runAction(`Oda ${room.number} birimi oluşturuldu ve seçildi.`, async () => {
      const ref = await addDoc(
        collection(getPurelyRemoteDb(), "properties", selectedPropId, "units"),
        {
          name: room.type?.trim() || `Oda ${room.number}`,
          roomNumber: room.number.trim(),
          hubMac: null,
          hvacConfig: {
            vendor: "Daikin",
            minTempC: 20,
            maxTempC: 26,
            allowedModes: ["off", "cool", "heat", "dry", "auto"],
            maxFanSpeed: "high",
            allowTurbo: false,
            power: false,
            targetTempC: 24,
            mode: "off",
            fanSpeed: "auto",
          },
          tvConfig: { brand: "LG TV", power: false, learnedButtons: [] },
          autonomy: {
            doorOpenAutoOffEnabled: true,
            doorOpenDelaySec: 120,
            welcomeModeEnabled: true,
            welcomeTargetTempC: 23,
            welcomeMode: "cool",
            welcomeLeadMinutes: 30,
            unoccupiedAutoOffEnabled: true,
            unoccupiedTimeoutMinutes: 45,
            checkoutAutoPowerOff: true,
          },
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        }
      );
      setSelectedUnitId(ref.id);
      setTimeout(() => {
        unitPanelRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
      }, 150);
    });
  };

  /**
   * One-tap Check-Out OFF / ON sliding switch directly inside each unit's hub card.
   * - OFF: revokes Guest QR session immediately (`guestAccess.active = false`), blocking PWA remote access.
   * - ON: issues a fresh active Guest QR session and syncs it to the linked PurelyIstanbul room QR.
   */
  const handleUnitCheckoutToggle = async (u: RemoteUnit) => {
    if (!selectedPropId || checkoutBusyUnitId || busy) return;
    const currentlyActive = Boolean(u.guestAccess?.active);

    if (!currentlyActive && !u.hubMac) {
      toast.error(`Oda ${u.roomNumber} için önce bir IR Hub eşlemelisiniz.`);
      return;
    }

    const syncMatchingRoomQr = (qrUrl: string | null) => {
      if (!targetHotel) return;
      const matchedRoom = targetHotel.rooms.find(
        (r) =>
          r.remoteHub?.unitId === u.id ||
          r.number.trim().toLowerCase() === u.roomNumber.trim().toLowerCase()
      );
      if (!matchedRoom) return;
      const nextLink: RoomRemoteHubLink = {
        enabled: true,
        propertyId: selectedPropId,
        unitId: u.id,
        hubMac: u.hubMac || matchedRoom.remoteHub?.hubMac || "",
        hubMode: matchedRoom.remoteHub?.hubMode || hubMode,
        localIp: matchedRoom.remoteHub?.localIp || hubIpInput,
        activeQrUrl: qrUrl ?? undefined,
      };
      const updatedRooms = targetHotel.rooms.map((r) =>
        r.id === matchedRoom.id ? { ...r, remoteHub: nextLink } : r
      );
      XeniosStore.updateHotel(targetHotel.id, { rooms: updatedRooms });
    };

    setCheckoutBusyUnitId(u.id);
    try {
      if (currentlyActive) {
        await callFn("revokeGuestAccess", {
          propertyId: selectedPropId,
          unitId: u.id,
          powerOffDevices: Boolean(u.autonomy?.checkoutAutoPowerOff),
        });
        syncMatchingRoomQr(null);
        toast.success(`Oda ${u.roomNumber} Check-Out OFF — misafir QR kumanda erişimi kapatıldı.`);
      } else {
        const now = Date.now();
        const res = await callFn<Record<string, unknown>, { qrUrl: string }>(
          "issueGuestAccess",
          {
            propertyId: selectedPropId,
            unitId: u.id,
            guestName: u.guestAccess?.guestName || "Misafir",
            reservationCode: u.guestAccess?.reservationCode || "AKTIF",
            checkInIso: new Date(now - 60_000).toISOString(),
            checkOutIso: new Date(now + 30 * 86_400_000).toISOString(),
          }
        );
        syncMatchingRoomQr(res.qrUrl);
        toast.success(`Oda ${u.roomNumber} Check-Out ON — misafir QR kumanda erişimi açıldı.`);
      }
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : "Check-Out erişim durumu güncellenemedi.");
    } finally {
      setCheckoutBusyUnitId(null);
    }
  };

  /**
   * Links the selected PurelyRemoteHub unit (and its live QR URL) directly onto
   * the chosen PurelyIstanbul Hotel Room so the guest's existing QR opens Kumanda immediately.
   */
  const syncUnitLinkToPurelyIstanbulRoom = (qrUrlOverride?: string | null, enabled = true) => {
    if (!targetHotel || !linkRoomId || !selectedUnit || !selectedPropId) return;
    const nextLink: RoomRemoteHubLink = {
      enabled,
      propertyId: selectedPropId,
      unitId: selectedUnit.id,
      hubMac: selectedUnit.hubMac || hubMacInput.replace(/[:-]/g, "").toUpperCase(),
      hubMode,
      localIp: hubIpInput,
      activeQrUrl:
        qrUrlOverride !== undefined
          ? qrUrlOverride ?? undefined
          : selectedUnit.guestAccess?.qrUrl ?? undefined,
    };
    const updatedRooms = targetHotel.rooms.map((r) =>
      r.id === linkRoomId ? { ...r, remoteHub: nextLink } : r
    );
    XeniosStore.updateHotel(targetHotel.id, { rooms: updatedRooms });
  };

  if (!isPurelyRemoteConfigured) {
    return (
      <div className="comus-card">
        <p className="text-sm font-medium text-[#9C4E24]">
          PurelyRemoteHub bağlantısı için `NEXT_PUBLIC_PURELY_REMOTE_API_KEY` ortam değişkenini tanımlayın.
        </p>
      </div>
    );
  }

  if (!authReady || !xeniosStaffReady || (ssoLoading && !user) || (!user && !ssoAttempted && !manualLogout)) {
    return (
      <div className="flex min-h-[220px] items-center justify-center gap-2 text-sm text-[#6B6B55]">
        <Loader2 className="h-4 w-4 animate-spin" />
        <span>PurelyRemoteHub oturumu otomatik bağlanıyor…</span>
      </div>
    );
  }

  if (!user) {
    return (
      <div className="comus-card mx-auto max-w-md space-y-4">
        <div>
          <div className="text-[10px] font-semibold uppercase tracking-widest text-[#3B6D11]">
            PurelyRemoteHub · IoT &amp; Kumanda Bulutu
          </div>
          <h2 className="comus-serif mt-1 text-2xl text-[#2C2C1A]">
            Yönetici Oturumu Aç
          </h2>
          <p className="mt-1 text-xs text-[#6B6B55]">
            Mevcut yönetim oturumunuzla otomatik bağlanabilir veya `purely-remote-hub` hesabınızla manuel giriş yapabilirsiniz.
          </p>
        </div>

        <button
          type="button"
          disabled={ssoLoading || busy}
          onClick={() => void attemptSsoSignIn(true)}
          className="comus-btn-primary min-h-[44px] w-full"
        >
          {ssoLoading ? "Otomatik Bağlanıyor…" : "Mevcut Oturumla Otomatik Bağlan"}
        </button>

        <div className="flex items-center gap-2 text-[11px] text-[#6B6B55]">
          <div className="h-px flex-1 bg-[#C8C4B0]" />
          <span>veya e-posta ile</span>
          <div className="h-px flex-1 bg-[#C8C4B0]" />
        </div>

        <form
          className="space-y-3"
          onSubmit={(e) => {
            e.preventDefault();
            void runAction("PurelyRemoteHub oturumu açıldı.", async () => {
              await signInWithEmailAndPassword(getPurelyRemoteAuth(), email.trim(), password);
              setManualLogout(false);
            });
          }}
        >
          <div>
            <label className="comus-label">E-Posta</label>
            <input
              type="email"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              className="comus-input min-h-[44px]"
            />
          </div>
          <div>
            <label className="comus-label">Şifre</label>
            <input
              type="password"
              required
              minLength={6}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              className="comus-input min-h-[44px]"
            />
          </div>
          <button type="submit" disabled={busy} className="comus-btn-ghost min-h-[44px] w-full">
            {busy ? "Bağlanıyor…" : "E-Posta ile Bağlan"}
          </button>
        </form>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col gap-3 border-b border-[#C8C4B0] pb-4 sm:flex-row sm:items-end sm:justify-between">
        <div className="min-w-0">
          <div className="text-xs uppercase tracking-widest text-[#3B6D11]">
            Ev Testi · Comus IR Hub · Shelly BTHome Sensör · QR Kumanda
          </div>
          <h1 className="comus-serif text-3xl font-light text-[#2C2C1A] sm:text-4xl">
            Purely<em className="italic text-[#3B6D11]">RemoteHub</em>
          </h1>
          <p className="mt-1 text-sm font-light text-[#6B6B55]">
            1 haftalık kesintisiz test için hub sağlığı, balkon kapısı sensörü, otonomi gecikmeleri, senaryolar ve canlı olay takibi.
          </p>
        </div>
        <button
          type="button"
          onClick={() => {
            setDataError(null);
            setRetryKey((k) => k + 1);
          }}
          className="comus-btn-ghost min-h-[44px] w-full shrink-0 sm:w-auto"
        >
          <RefreshCw className="h-4 w-4" />
          <span>Bağlantıyı Yenile</span>
        </button>
      </div>

      {/* Live Connection / Firestore Error Banner */}
      {dataError && (
        <div
          role="alert"
          className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#E6C4B0] bg-[#FFF4EE] px-4 py-3 text-xs text-[#9C4E24]"
        >
          <div className="flex min-w-0 items-center gap-2 font-medium">
            <AlertCircle className="h-4 w-4 shrink-0" />
            <span className="break-words">{dataError}</span>
          </div>
          <button
            type="button"
            onClick={() => {
              setDataError(null);
              setRetryKey((k) => k + 1);
            }}
            className="inline-flex min-h-[44px] shrink-0 items-center gap-1.5 rounded-lg border border-[#C1622F]/40 bg-white px-3 text-xs font-semibold text-[#9C4E24] hover:bg-[#F3E3D8]"
          >
            <RefreshCw className="h-3.5 w-3.5" />
            <span>Tekrar Dene</span>
          </button>
        </div>
      )}

      {/* Property Bar (1. Mülk / Tesis Seçimi — Silme destekli, manuel mülk ekleme kaldırıldı) */}
      <div className="comus-card space-y-3">
        <div className="text-[10px] font-semibold uppercase tracking-widest text-[#6B6B55]">
          1. Mülk / Tesis Seçimi (Odalar aşağıda listelenir)
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {propsLoading ? (
            <div className="inline-flex min-h-[44px] items-center gap-2 text-xs text-[#6B6B55]">
              <Loader2 className="h-4 w-4 animate-spin text-[#3B6D11]" />
              <span>Tesisler yükleniyor…</span>
            </div>
          ) : properties.length === 0 ? (
            <div className="text-xs text-[#6B6B55]">Henüz kayıtlı tesis bulunmuyor.</div>
          ) : (
            properties.map((p) => {
              const isSelected = p.id === selectedPropId;
              return (
                <div
                  key={p.id}
                  className={`inline-flex min-h-[44px] items-center overflow-hidden rounded-lg border transition ${
                    isSelected
                      ? "border-[#C0DD97] bg-[#EAF3DE] text-[#3B6D11]"
                      : "border-[#C8C4B0] bg-[#F6F1E8] text-[#6B6B55]"
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => setSelectedPropId(p.id)}
                    className="inline-flex min-h-[44px] items-center gap-1.5 px-3.5 text-xs font-medium"
                  >
                    <Building2 className="h-3.5 w-3.5 shrink-0" />
                    <span>{p.name}</span>
                  </button>
                  <button
                    type="button"
                    disabled={busy}
                    aria-label={`${p.name} mülkünü sil`}
                    title={`${p.name} mülkünü sil`}
                    onClick={() => void requestDeleteProperty(p)}
                    className="inline-flex min-h-[44px] min-w-[40px] items-center justify-center border-l border-[#C8C4B0]/60 text-[#9C4E24] hover:bg-[#FEF2F2] hover:text-[#B91C1C]"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              );
            })
          )}
        </div>
      </div>

      {/* Main Split: Live Units Grid + Config Panel */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
        {/* Units Live Telemetry List — Sadece sensörlü/aktif oda kartları + açılır pencereli Mülk Ekle */}
        <div className="comus-card space-y-3 lg:col-span-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="text-[10px] font-semibold uppercase tracking-widest text-[#6B6B55]">
              2. Birim Seçimi · Canlı Hub Durumu ({units.length})
            </div>
            {selectedPropId && (
              <button
                type="button"
                disabled={busy}
                onClick={() => setRoomPickerOpen(true)}
                className="comus-btn-primary min-h-[44px] px-3 text-xs"
              >
                <Plus className="h-3.5 w-3.5" />
                <span>Mülk Ekle</span>
              </button>
            )}
          </div>

          <div className="space-y-2.5 pt-1">
            {unitsLoading ? (
              <div className="flex items-center justify-center gap-2 rounded-xl border border-[#C8C4B0]/70 bg-[#F6F1E8] p-6 text-xs text-[#6B6B55]">
                <Loader2 className="h-4 w-4 animate-spin text-[#3B6D11]" />
                <span>Birimler yükleniyor…</span>
              </div>
            ) : units.length === 0 ? (
              <div className="rounded-xl border border-dashed border-[#C8C4B0] bg-[#F6F1E8] p-5 text-center text-xs text-[#6B6B55]">
                Henüz birim eklenmedi. Yukarıdaki <strong>+ Mülk Ekle</strong> butonundan oda seçebilirsiniz.
              </div>
            ) : (
              units.map((u) => {
                const active = u.id === selectedUnit?.id;
                const acOn = Boolean(u.hvacConfig?.power);
                const tvOn = Boolean(u.tvConfig?.power);
                const liveSensorMap = active
                  ? new Map(bleSensors.map((bs) => [bs.id, bs]))
                  : null;
                const cardSensors: {
                  mac: string;
                  name: string;
                  role: BleSensorRole;
                  protocol?: BleSensorProtocol;
                  door: "open" | "closed" | "left_open";
                  light?: "bright" | "dim" | "dark" | null;
                  illuminanceLux?: number | null;
                  tiltDeg?: number | null;
                  battery?: number | null;
                  rssi?: number | null;
                  lastSeen?: Timestamp | null;
                  lastDoorChangeAt?: Timestamp | null;
                }[] =
                  u.sensorsSummary && u.sensorsSummary.length > 0
                    ? u.sensorsSummary.map((ss) => {
                        const liveMatch = liveSensorMap?.get(ss.mac);
                        return {
                          ...ss,
                          protocol: liveMatch?.protocol ?? ss.protocol,
                          illuminanceLux: liveMatch?.illuminanceLux ?? ss.illuminanceLux ?? null,
                          tiltDeg:
                            typeof liveMatch?.tiltDeg === "number"
                              ? liveMatch.tiltDeg
                              : ss.tiltDeg ?? null,
                          battery:
                            typeof liveMatch?.battery === "number"
                              ? liveMatch.battery
                              : ss.battery ?? null,
                          rssi:
                            typeof liveMatch?.rssi === "number"
                              ? liveMatch.rssi
                              : ss.rssi ?? null,
                          lastSeen: liveMatch?.lastSeen ?? null,
                        };
                      })
                    : active && bleSensors.length > 0
                      ? bleSensors.map((s) => ({
                          mac: s.id,
                          name: s.name || s.id,
                          role: (s.role || "balcony_window") as BleSensorRole,
                          protocol: s.protocol,
                          door: s.door,
                          light: s.light ?? null,
                          illuminanceLux: s.illuminanceLux ?? null,
                          tiltDeg: typeof s.tiltDeg === "number" ? s.tiltDeg : null,
                          battery: s.battery ?? null,
                          rssi: s.rssi ?? null,
                          lastSeen: s.lastSeen ?? null,
                          lastDoorChangeAt: s.lastDoorChangeAt ?? null,
                        }))
                      : [];
                const unitLight =
                  u.lightSummary?.state ??
                  cardSensors.find((s) => s.light)?.light ??
                  null;

                return (
                  <div
                    key={u.id}
                    role="button"
                    tabIndex={0}
                    onClick={() => {
                      setSelectedUnitId(u.id);
                      const matchingRoom = targetHotel?.rooms?.find(
                        (r) => r.number.trim().toLowerCase() === u.roomNumber.trim().toLowerCase()
                      );
                      if (matchingRoom) setLinkRoomId(matchingRoom.id);
                      unitPanelRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
                    }}
                    onKeyDown={(e) => {
                      if (e.key === "Enter" || e.key === " ") {
                        e.preventDefault();
                        setSelectedUnitId(u.id);
                      }
                    }}
                    className={`w-full cursor-pointer rounded-xl border p-3.5 text-left transition ${
                      active
                        ? "border-[#C0DD97] bg-[#EAF3DE]/80"
                        : "border-[#C8C4B0]/70 bg-[#F6F1E8]/60 hover:bg-[#F6F1E8]"
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="truncate text-sm font-semibold text-[#2C2C1A]">
                        Oda {u.roomNumber} · {u.name}
                      </span>
                      <div className="flex shrink-0 items-center gap-1.5">
                        <span
                          className={`rounded-md px-2 py-0.5 text-[10px] font-semibold uppercase ${
                            u.guestAccess?.active
                              ? "bg-[#EAF3DE] text-[#3B6D11]"
                              : "bg-[#EDE8DE] text-[#6B6B55]"
                          }`}
                        >
                          {u.guestAccess?.active ? "QR Aktif" : "Kilitli"}
                        </span>
                        <button
                          type="button"
                          aria-label={`Oda ${u.roomNumber} birimini sil`}
                          title="Birimi sil"
                          onClick={(e) => {
                            e.stopPropagation();
                            setConfirmDelete({
                              kind: "unit",
                              id: u.id,
                              label: `Oda ${u.roomNumber} · ${u.name}`,
                              warning: u.hubMac
                                ? "Bu birime bağlı bir IR Hub var. Silmek istediğinize emin misiniz?"
                                : undefined,
                            });
                          }}
                          className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-[#9C4E24]/80 hover:bg-[#FEF2F2] hover:text-[#B91C1C]"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </div>

                    {/* Live SHT4x Temp/Humidity & Ambient Light */}
                    <div className="mt-2 flex flex-wrap items-center gap-3 text-xs text-[#2C2C1A]">
                      <span className="inline-flex items-center gap-1 font-medium">
                        <Thermometer className="h-3.5 w-3.5 text-[#3B6D11]" />
                        {typeof u.climateState?.temperature === "number"
                          ? `${u.climateState.temperature.toFixed(1)}°C`
                          : "—"}
                      </span>
                      <span className="inline-flex items-center gap-1 font-medium">
                        <Droplets className="h-3.5 w-3.5 text-[#3B6D11]" />
                        {typeof u.climateState?.humidity === "number"
                          ? `%${Math.round(u.climateState.humidity)}`
                          : "—"}
                      </span>
                      <span
                        className={`inline-flex items-center gap-1 font-medium ${
                          unitLight === "dark"
                            ? "text-[#3B4A6B]"
                            : unitLight === "dim"
                              ? "text-[#8A6D3B]"
                              : unitLight === "bright"
                                ? "text-[#9C6B14]"
                                : "text-[#6B6B55]"
                        }`}
                      >
                        {unitLight === "dark" ? (
                          <Moon className="h-3.5 w-3.5" />
                        ) : (
                          <Sun className="h-3.5 w-3.5" />
                        )}
                        {unitLight === "dark"
                          ? "Karanlık"
                          : unitLight === "dim"
                            ? "Loş"
                            : unitLight === "bright"
                              ? "Aydınlık"
                              : "Işık —"}
                      </span>
                      {cardSensors.length === 0 && (
                        <span
                          className={`inline-flex items-center gap-1 ${
                            u.doorSummary?.anyOpen ? "font-semibold text-[#9C4E24]" : "text-[#6B6B55]"
                          }`}
                        >
                          {u.doorSummary?.anyOpen ? (
                            <DoorOpen className="h-3.5 w-3.5" />
                          ) : (
                            <DoorClosed className="h-3.5 w-3.5" />
                          )}
                          {u.doorSummary?.anyOpen ? "Kapı Açık" : "Kapalı"}
                        </span>
                      )}
                    </div>

                    {/* All Paired Multi-Sensors Live Badges (Balkon/Pencere + Hane Giriş Kapısı) */}
                    {cardSensors.length > 0 && (
                      <div className="mt-2 flex flex-wrap items-center gap-1.5">
                        {cardSensors.map((s) => {
                          const isOpen = s.door === "open" || s.door === "left_open";
                          const isEntrance = s.role === "entrance_door";
                          const lastTime = formatShortTime(s.lastDoorChangeAt);
                          return (
                            <span
                              key={s.mac}
                              className={`inline-flex items-center gap-1 rounded-md px-2 py-0.5 text-[11px] font-medium ${
                                isOpen
                                  ? "bg-[#F3E3D8] text-[#9C4E24]"
                                  : isEntrance
                                    ? "bg-[#E8EDF5] text-[#2C3E66]"
                                    : "bg-[#EAF3DE] text-[#3B6D11]"
                              }`}
                            >
                              {isEntrance ? (
                                <KeyRound className="h-3 w-3 shrink-0" />
                              ) : isOpen ? (
                                <DoorOpen className="h-3 w-3 shrink-0" />
                              ) : (
                                <DoorClosed className="h-3 w-3 shrink-0" />
                              )}
                              <span className="max-w-[110px] truncate">{s.name}:</span>
                              <span>
                                {s.door === "closed"
                                  ? "Kapalı"
                                  : s.door === "left_open"
                                    ? "Uzun Açık"
                                    : "Açık"}
                              </span>
                              {isEntrance && lastTime && (
                                <span className="opacity-75">· {lastTime}</span>
                              )}
                              {s.role === "vasistas" && (
                                <span className="opacity-85">
                                  · İvme {typeof s.tiltDeg === "number" ? `${s.tiltDeg}°` : "—"}
                                </span>
                              )}
                              {s.role !== "vasistas" && typeof s.tiltDeg === "number" && s.tiltDeg > 0 && (
                                <span className="opacity-85">· {s.tiltDeg}°</span>
                              )}
                              {typeof s.rssi === "number" && (() => {
                                const h = getBleSignalHealth(s.rssi, s.lastSeen, nowMs, s.protocol);
                                return (
                                  <span className="ml-0.5 inline-flex items-center gap-1 opacity-85">
                                    <SignalBars level={h.level} tone={h.tone} />
                                    <span className="text-[10px]">
                                      {h.stale ? h.label : h.range}
                                    </span>
                                  </span>
                                );
                              })()}
                            </span>
                          );
                        })}
                      </div>
                    )}

                    {/* Live Entrance Check-In / Check-Out Movement Summary */}
                    {u.entranceSummary && (
                      <div className="mt-1.5 flex flex-wrap items-center gap-1.5 text-[11px] text-[#2C3E66]">
                        <KeyRound className="h-3 w-3 shrink-0" />
                        <span className="font-medium">Giriş/Çıkış Takibi:</span>
                        <span>
                          {u.entranceSummary.openCount} geçiş
                          {formatShortTime(u.entranceSummary.lastOpenedAt)
                            ? ` · Son giriş ${formatShortTime(u.entranceSummary.lastOpenedAt)}`
                            : ""}
                        </span>
                      </div>
                    )}

                    {/* Live AC, TV & Custom Device (Lighting/IR Relay) Power Badges */}
                    <div className="mt-2 flex flex-wrap items-center gap-1.5">
                      <span
                        className={`inline-flex items-center gap-1 rounded-md px-2 py-0.5 text-[11px] font-medium ${
                          acOn
                            ? "bg-[#3B6D11] text-white"
                            : "bg-[#EDE8DE] text-[#6B6B55]"
                        }`}
                      >
                        <Snowflake className="h-3 w-3" />
                        {acOn ? `Klima Açık · ${u.hvacConfig.targetTempC}°C` : "Klima Kapalı"}
                      </span>
                      <span
                        className={`inline-flex items-center gap-1 rounded-md px-2 py-0.5 text-[11px] font-medium ${
                          tvOn
                            ? "bg-[#C1622F] text-white"
                            : "bg-[#EDE8DE] text-[#6B6B55]"
                        }`}
                      >
                        <Tv className="h-3 w-3" />
                        {tvOn ? "TV Açık" : "TV Kapalı"}
                      </span>
                      {(u.customDevices || []).map((cd) => {
                        const isOn = cd.lastPowerState === true;
                        return (
                          <span
                            key={cd.id}
                            className={`inline-flex items-center gap-1 rounded-md px-2 py-0.5 text-[11px] font-medium ${
                              isOn
                                ? "bg-[#B7791F] text-white"
                                : "bg-[#EDE8DE] text-[#6B6B55]"
                            }`}
                          >
                            <CustomDeviceIcon type={cd.type} className="h-3 w-3" />
                            <span className="max-w-[110px] truncate">{cd.name}</span>
                            <span>
                              {cd.lastPowerState === null || cd.lastPowerState === undefined
                                ? ""
                                : isOn
                                  ? "Açık"
                                  : "Kapalı"}
                            </span>
                          </span>
                        );
                      })}
                    </div>

                    {/* Sliding Check-Out OFF / ON Switch (Controls Guest QR PWA Access) */}
                    {(() => {
                      const isQrOn = Boolean(u.guestAccess?.active);
                      const isToggling = checkoutBusyUnitId === u.id;
                      return (
                        <div
                          onClick={(e) => e.stopPropagation()}
                          onKeyDown={(e) => e.stopPropagation()}
                          className="mt-2.5 flex min-w-0 items-center justify-between gap-2 border-t border-[#C8C4B0]/60 pt-2.5"
                        >
                          <div className="min-w-0">
                            <div className="flex items-center gap-1.5 text-[11px] font-semibold text-[#2C2C1A]">
                              {isQrOn ? (
                                <Unlock className="h-3.5 w-3.5 shrink-0 text-[#3B6D11]" />
                              ) : (
                                <Lock className="h-3.5 w-3.5 shrink-0 text-[#9C4E24]" />
                              )}
                              <span className="truncate">Check-Out (QR Kumanda)</span>
                            </div>
                            <div className="truncate text-[10.5px] text-[#6B6B55]">
                              {isQrOn
                                ? "ON · Misafir QR ile kumandaya erişebilir"
                                : "OFF · Misafir QR kumanda erişimi kilitli"}
                            </div>
                          </div>

                          <button
                            type="button"
                            role="switch"
                            aria-checked={isQrOn}
                            aria-label={`Oda ${u.roomNumber} Check-Out QR Kumanda erişimi: ${isQrOn ? "ON" : "OFF"}`}
                            disabled={busy || isToggling || (!isQrOn && !u.hubMac)}
                            onClick={(e) => {
                              e.stopPropagation();
                              void handleUnitCheckoutToggle(u);
                            }}
                            className="inline-flex min-h-[44px] shrink-0 items-center justify-center py-1 focus:outline-none disabled:opacity-55 cursor-pointer"
                          >
                            <span
                              className={`relative inline-flex h-[36px] w-[82px] items-center rounded-full border p-1 transition-colors duration-200 ${
                                isQrOn
                                  ? "border-[#2E590C] bg-[#3B6D11]"
                                  : "border-[#B89D8A] bg-[#9C4E24]"
                              }`}
                            >
                              <span
                                className={`pointer-events-none absolute left-2.5 text-[10px] font-extrabold tracking-wider text-white transition-opacity ${
                                  isQrOn ? "opacity-100" : "opacity-0"
                                }`}
                              >
                                ON
                              </span>
                              <span
                                className={`pointer-events-none absolute right-2 text-[10px] font-extrabold tracking-wider text-white transition-opacity ${
                                  isQrOn ? "opacity-0" : "opacity-100"
                                }`}
                              >
                                OFF
                              </span>
                              <span
                                aria-hidden="true"
                                className={`inline-flex h-[26px] w-[26px] transform items-center justify-center rounded-full bg-white shadow-sm transition-transform duration-200 ${
                                  isQrOn ? "translate-x-[46px]" : "translate-x-0"
                                }`}
                              >
                                {isToggling && (
                                  <Loader2 className="h-3 w-3 animate-spin text-[#3B6D11]" />
                                )}
                              </span>
                            </span>
                          </button>
                        </div>
                      );
                    })()}
                  </div>
                );
              })
            )}
          </div>
        </div>

        {/* Selected Unit Management Panel */}
        <div ref={unitPanelRef} className="comus-card space-y-5 lg:col-span-8">
          {!selectedUnit || !editHvac || !editAutonomy ? (
            <div className="py-12 text-center text-sm text-[#6B6B55]">
              Canlı sensör değerlerini, kısıtlama senaryolarını ve QR kumanda ayarlarını yönetmek için soldan bir birim seçin.
            </div>
          ) : (
            <>
              {/* Unit Live Telemetry Banner */}
              <div className="space-y-3 border-b border-[#C8C4B0]/60 pb-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <div className="text-[10px] font-semibold uppercase tracking-widest text-[#6B6B55]">
                      Hub MAC: {selectedUnit.hubMac || "Henüz eşlenmedi"}
                    </div>
                    <h2 className="comus-serif text-2xl text-[#2C2C1A]">
                      Oda {selectedUnit.roomNumber} — {selectedUnit.name}
                    </h2>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    {(() => {
                      const matchedHotelRoom = targetHotel?.rooms?.find(
                        (r) =>
                          r.number.trim().toLowerCase() ===
                          selectedUnit.roomNumber.trim().toLowerCase()
                      );
                      const previewHref =
                        targetHotel && matchedHotelRoom?.remoteHub?.enabled
                          ? `/stay/${encodeURIComponent(targetHotel.id)}/${encodeURIComponent(matchedHotelRoom.number)}?tab=remote`
                          : selectedUnit.guestAccess?.active && selectedUnit.guestAccess.qrUrl
                            ? selectedUnit.guestAccess.qrUrl
                            : null;
                      if (!previewHref) return null;
                      const isExternal = previewHref.startsWith("http");
                      return (
                        <a
                          href={previewHref}
                          target={isExternal ? "_blank" : undefined}
                          rel={isExternal ? "noopener noreferrer" : undefined}
                          className="comus-btn-primary min-h-[44px]"
                        >
                          <ExternalLink className="h-4 w-4" />
                          <span>Canlı PWA Kumandayı Aç</span>
                        </a>
                      );
                    })()}
                    {selectedUnit.lastAutonomyAction && (
                      <span className="rounded-lg bg-[#EAF3DE] px-3 py-1.5 text-xs font-medium text-[#3B6D11]">
                        {selectedUnit.lastAutonomyAction.reason}
                      </span>
                    )}
                  </div>
                </div>

                {/* Live Hairline Stats Grid */}
                <div className="comus-hairline-grid grid-cols-2 sm:grid-cols-3">
                  <div className="comus-hairline-cell !p-3">
                    <div className="text-[10px] uppercase tracking-wider text-[#6B6B55]">Sıcaklık</div>
                    <div className="mt-1 text-lg font-semibold text-[#2C2C1A]">
                      {typeof selectedUnit.climateState?.temperature === "number"
                        ? `${selectedUnit.climateState.temperature.toFixed(1)}°C`
                        : "—"}
                    </div>
                  </div>
                  <div className="comus-hairline-cell !p-3">
                    <div className="text-[10px] uppercase tracking-wider text-[#6B6B55]">Nem</div>
                    <div className="mt-1 text-lg font-semibold text-[#2C2C1A]">
                      {typeof selectedUnit.climateState?.humidity === "number"
                        ? `%${Math.round(selectedUnit.climateState.humidity)}`
                        : "—"}
                    </div>
                  </div>
                  <div className="comus-hairline-cell !p-3">
                    <div className="text-[10px] uppercase tracking-wider text-[#6B6B55]">Ortam Işığı</div>
                    {(() => {
                      const lightSensor = bleSensors.find((s) => s.light) ?? bleSensors[0] ?? null;
                      const st =
                        selectedUnit.lightSummary?.state ??
                        lightSensor?.light ??
                        null;
                      const lux =
                        typeof lightSensor?.illuminanceLux === "number"
                          ? lightSensor.illuminanceLux
                          : null;
                      const updatedAtLabel = formatShortTime(
                        lightSensor?.lightUpdatedAt ?? selectedUnit.lightSummary?.updatedAt
                      );
                      const label =
                        lux !== null
                          ? lux <= 12
                            ? `Karanlık (${lux} lx)`
                            : lux < 50
                              ? `Loş (${lux} lx)`
                              : `Aydınlık (${lux} lx)`
                          : st === "dark"
                            ? "Karanlık"
                            : st === "dim"
                              ? "Loş"
                              : st === "bright"
                                ? "Aydınlık"
                                : "Bekleniyor";
                      return (
                        <div className="mt-1 space-y-0.5">
                          <div className="flex items-center gap-1 text-sm font-semibold text-[#2C2C1A]">
                            {st === "dark" ? (
                              <Moon className="h-4 w-4 shrink-0 text-[#3B4A6B]" />
                            ) : (
                              <Sun className="h-4 w-4 shrink-0 text-[#9C6B14]" />
                            )}
                            <span className="truncate">{label}</span>
                          </div>
                          {updatedAtLabel && (
                            <div className="text-[10px] text-[#6B6B55]">
                              Son okuma {updatedAtLabel}
                            </div>
                          )}
                        </div>
                      );
                    })()}
                  </div>
                  <div className="comus-hairline-cell !p-3">
                    <div className="text-[10px] uppercase tracking-wider text-[#6B6B55]">Klima</div>
                    <div className="mt-1 text-sm font-semibold text-[#3B6D11]">
                      {selectedUnit.hvacConfig.power
                        ? `Açık · ${selectedUnit.hvacConfig.targetTempC}°C`
                        : "Kapalı"}
                    </div>
                  </div>
                  <div className="comus-hairline-cell !p-3">
                    <div className="text-[10px] uppercase tracking-wider text-[#6B6B55]">TV</div>
                    <div className="mt-1 text-sm font-semibold text-[#2C2C1A]">
                      {selectedUnit.tvConfig?.power ? "Açık" : "Kapalı"}
                    </div>
                  </div>
                  <div className="comus-hairline-cell !p-3">
                    <div className="text-[10px] uppercase tracking-wider text-[#6B6B55]">Bağlantı &amp; Menzil</div>
                    {(() => {
                      const hubOnline = Boolean(selectedUnit.hubMac && liveHubDoc?.online);
                      const hubAge = formatRelativeAge(
                        liveHubDoc?.lastSeen ?? liveHubDoc?.updatedAt ?? null,
                        nowMs
                      );
                      const primarySensor =
                        bleSensors.find((s) => (s.role || "balcony_window") === "balcony_window") ??
                        bleSensors[0] ??
                        null;
                      const health = primarySensor
                        ? getBleSignalHealth(primarySensor.rssi, primarySensor.lastSeen, nowMs, primarySensor.protocol)
                        : null;
                      const sensorOnline = Boolean(hubOnline && primarySensor && health && !health.stale);
                      return (
                        <div className="mt-1 space-y-1 text-xs font-semibold">
                          <div className={`flex items-center gap-1.5 ${hubOnline ? "text-[#3B6D11]" : "text-[#9C4E24]"}`}>
                            <span
                              style={{ borderRadius: "9999px" }}
                              className={`h-2 w-2 shrink-0 ${hubOnline ? "bg-[#3B6D11]" : "bg-[#9C4E24]"}`}
                            />
                            <span className="truncate">
                              {hubOnline
                                ? `Hub Online${typeof liveHubDoc?.rssi === "number" ? ` · ${liveHubDoc.rssi} dBm` : ""}`
                                : "Hub Offline"}
                            </span>
                          </div>
                          {hubAge.label && (
                            <div className="text-[10px] font-normal text-[#6B6B55]">
                              Hub son paket: {hubAge.label}
                            </div>
                          )}
                          {!primarySensor || !health ? (
                            <div className="flex items-center gap-1.5 text-[#6B6B55]">
                              <span
                                style={{ borderRadius: "9999px" }}
                                className="h-2 w-2 shrink-0 bg-[#B8B2A0]"
                              />
                              <span>Sensör Yok</span>
                            </div>
                          ) : (
                            <div
                              className={`flex items-center gap-1.5 ${
                                health.tone === "good"
                                  ? "text-[#3B6D11]"
                                  : health.tone === "warn"
                                    ? "text-[#9C4E24]"
                                    : "text-[#B91C1C]"
                              }`}
                            >
                              <SignalBars level={health.level} tone={health.tone} />
                              <span className="truncate">
                                {sensorOnline
                                  ? `Sensör ${health.label} (${health.range})`
                                  : `Sensör ${health.label}`}
                              </span>
                            </div>
                          )}
                        </div>
                      );
                    })()}
                  </div>
                </div>
              </div>

              {/* Link PurelyRemoteHub Unit -> Existing PurelyIstanbul Hotel Room QR */}
              {hotels.length > 0 && (
                <div className="rounded-xl border border-[#C0DD97] bg-[#EAF3DE]/60 p-3.5 space-y-2.5">
                  <div className="flex items-center gap-2 text-xs font-semibold text-[#3B6D11]">
                    <Link2 className="h-4 w-4" />
                    <span>PurelyIstanbul Mevcut QR Odasına Bağla (Alt Menü → Kumanda)</span>
                  </div>
                  <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                    <select
                      value={linkHotelId}
                      onChange={(e) => {
                        const nextH = hotels.find((h) => h.id === e.target.value);
                        setLinkHotelId(e.target.value);
                        setLinkRoomId(nextH?.rooms?.[0]?.id ?? "");
                      }}
                      className="comus-input min-h-[44px]"
                    >
                      {hotels.map((h) => (
                        <option key={h.id} value={h.id}>
                          {h.name}
                        </option>
                      ))}
                    </select>
                    <select
                      value={linkRoomId}
                      onChange={(e) => setLinkRoomId(e.target.value)}
                      className="comus-input min-h-[44px]"
                    >
                      {(targetHotel?.rooms || []).map((r) => (
                        <option key={r.id} value={r.id}>
                          Oda {r.number} ({r.type})
                        </option>
                      ))}
                    </select>
                    <button
                      type="button"
                      disabled={!targetHotel || !linkRoomId}
                      onClick={() => {
                        syncUnitLinkToPurelyIstanbulRoom();
                        toast.success(
                          `PurelyIstanbul ${targetHotel?.name} odası mevcut QR alt menüsündeki Kumanda sekmesine bağlandı.`
                        );
                      }}
                      className="comus-btn-primary min-h-[44px] w-full"
                    >
                      QR Kumandayı Eşle
                    </button>
                  </div>
                </div>
              )}

              {/* Section Tabs — 7 Clear Touch-Friendly Controls (Default: Canlı Test) */}
              <div className="grid grid-cols-2 gap-2 sm:grid-cols-4 xl:grid-cols-7">
                {(
                  [
                    ["test", "Canlı Test", Activity],
                    ["autonomy", "Kısıtlar", Sliders],
                    ["comfort", "Konfor", Thermometer],
                    ["scenarios", "Senaryo & BLE", Zap],
                    ["devices", "Cihazlar", Radio],
                    ["hardware", "Hub & IR", Tv],
                    ["pwa_qr", "QR & PWA", QrCode],
                  ] as const
                ).map(([key, label, Icon]) => (
                  <button
                    key={key}
                    type="button"
                    onClick={() => setDetailTab(key)}
                    className={`inline-flex min-h-[46px] items-center justify-center gap-1.5 rounded-xl border px-2 text-center text-xs font-semibold transition ${
                      detailTab === key
                        ? "border-[#3B6D11] bg-[#3B6D11] text-white shadow-sm"
                        : "border-[#C8C4B0] bg-[#F6F1E8] text-[#2C2C1A] hover:bg-[#EAF3DE]"
                    }`}
                  >
                    <Icon className="h-4 w-4 shrink-0" />
                    <span className="truncate">{label}</span>
                  </button>
                ))}
              </div>

              {/* TAB 0: 1-Week Continuous Home Test Dashboard (Hub + Balcony Door Shelly Sensor + Live Checks + Real Event Log) */}
              {detailTab === "test" && (() => {
                const hubOnline = Boolean(selectedUnit.hubMac && liveHubDoc?.online);
                const hubLastSeen = liveHubDoc?.lastSeen ?? liveHubDoc?.updatedAt ?? null;
                const hubAge = formatRelativeAge(hubLastSeen, nowMs);
                const hubSignal = getHubSignalLabel(liveHubDoc?.rssi);
                const hubIp = liveHubDoc?.localIp || liveHubDoc?.ip || null;
                const hubModeLabel = liveHubDoc?.hubMode || liveHubDoc?.mode || null;
                const hubUptime = formatUptime(liveHubDoc?.uptimeSec ?? liveHubDoc?.uptime);
                const hubHeapKb =
                  typeof liveHubDoc?.freeHeap === "number" && Number.isFinite(liveHubDoc.freeHeap)
                    ? Math.round(liveHubDoc.freeHeap / 1024)
                    : null;

                const orderedSensors = [...bleSensors].sort((a, b) => {
                  const aBalcony = (a.role || "balcony_window") === "balcony_window" ? 0 : 1;
                  const bBalcony = (b.role || "balcony_window") === "balcony_window" ? 0 : 1;
                  return aBalcony - bBalcony;
                });
                const balconySensor =
                  orderedSensors.find((s) => (s.role || "balcony_window") === "balcony_window") ??
                  null;
                const hasFreshSensor = orderedSensors.some(
                  (s) => !getBleSignalHealth(s.rssi, s.lastSeen, nowMs, s.protocol).stale
                );
                const hasClimate =
                  typeof selectedUnit.climateState?.temperature === "number" &&
                  typeof selectedUnit.climateState?.humidity === "number";
                const climateAge = formatRelativeAge(selectedUnit.climateState?.updatedAt, nowMs);
                const hasDoorGuard = Boolean(selectedUnit.autonomy?.doorOpenAutoOffEnabled);
                const activeScenarioCount = scenarios.filter((s) => s.enabled).length;
                const checks: {
                  id: string;
                  title: string;
                  detail: string;
                  ok: boolean;
                  warn?: boolean;
                  targetTab: DetailTab;
                  cta: string;
                }[] = [
                  {
                    id: "hub",
                    title: "Comus IR Hub Çevrimiçi",
                    detail: selectedUnit.hubMac
                      ? hubOnline
                        ? `Bağlı · ${typeof liveHubDoc?.rssi === "number" ? `${liveHubDoc.rssi} dBm` : "RSSI bekleniyor"}${hubAge.label ? ` · ${hubAge.label}` : ""}`
                        : `Çevrimdışı (${selectedUnit.hubMac})${hubAge.label ? ` · Son ${hubAge.label}` : ""}`
                      : "Bu birime henüz hub eşlenmedi",
                    ok: hubOnline,
                    targetTab: "hardware",
                    cta: "Hub & IR",
                  },
                  {
                    id: "climate",
                    title: "Hub Sıcaklık & Nem Telemetrisi",
                    detail: hasClimate
                      ? `${selectedUnit.climateState!.temperature!.toFixed(1)}°C · %${Math.round(selectedUnit.climateState!.humidity!)}${climateAge.label ? ` · ${climateAge.label}` : ""}`
                      : "Hub'dan sıcaklık/nem verisi bekleniyor",
                    ok: hasClimate,
                    targetTab: "comfort",
                    cta: "Konfor",
                  },
                  {
                    id: "balcony",
                    title: "Balkon Kapısı / Shelly Sensörü",
                    detail: balconySensor
                      ? (() => {
                          const h = getBleSignalHealth(
                            balconySensor.rssi,
                            balconySensor.lastSeen,
                            nowMs,
                            balconySensor.protocol
                          );
                          return `${balconySensor.name || balconySensor.id} · ${
                            balconySensor.door === "closed"
                              ? "Kapalı"
                              : balconySensor.door === "left_open"
                                ? "Uzun Açık"
                                : "Açık"
                          } · ${h.label}${h.ageLabel ? ` (${h.ageLabel})` : ""}${
                            typeof balconySensor.battery === "number"
                              ? ` · Pil %${balconySensor.battery}`
                              : ""
                          }`;
                        })()
                      : orderedSensors.length > 0
                        ? `${orderedSensors.length} sensör eşli (Balkon rolü atanmamış)`
                        : "Henüz eşli BTHome / BLE sensörü yok",
                    ok: Boolean(balconySensor && hasFreshSensor),
                    warn: Boolean(orderedSensors.length > 0 && !hasFreshSensor),
                    targetTab: "scenarios",
                    cta: "BLE Eşle",
                  },
                  {
                    id: "guard",
                    title: "Kapı Açıkken Klima Koruması",
                    detail: hasDoorGuard
                      ? `Aktif · ${selectedUnit.autonomy.doorOpenDelaySec} sn gecikme sonrası kapatır`
                      : "Kapalı — Balkon testi için açıp gecikme (sn) belirleyin",
                    ok: hasDoorGuard,
                    warn: !hasDoorGuard,
                    targetTab: "autonomy",
                    cta: "Kısıtlar",
                  },
                  {
                    id: "ir",
                    title: "Klima & TV IR Komut Hazırlığı",
                    detail: `Klima: ${selectedUnit.hvacConfig.vendor} (${selectedUnit.hvacConfig.minTempC}–${selectedUnit.hvacConfig.maxTempC}°C) · ${learnedCount} kayıtlı IR tuş`,
                    ok: Boolean(selectedUnit.hvacConfig.vendor && learnedCount > 0),
                    warn: Boolean(selectedUnit.hvacConfig.vendor && learnedCount === 0),
                    targetTab: "hardware",
                    cta: "IR Ayarla",
                  },
                  {
                    id: "automation",
                    title: "Senaryo & Konfor Otomasyonu",
                    detail: `${activeScenarioCount} aktif senaryo · Konfor iklimlendirme ${
                      selectedUnit.comfortClimate?.enabled
                        ? `Aktif (${selectedUnit.comfortClimate.targetTempC}°C ±${selectedUnit.comfortClimate.deviationC}°C)`
                        : "Kapalı"
                    }`,
                    ok: activeScenarioCount > 0 || Boolean(selectedUnit.comfortClimate?.enabled),
                    warn: activeScenarioCount === 0 && !selectedUnit.comfortClimate?.enabled,
                    targetTab: "scenarios",
                    cta: "Senaryolar",
                  },
                ];
                const okCount = checks.filter((c) => c.ok).length;

                const exportEventsCsv = () => {
                  if (testEvents.length === 0) return;
                  const rows = [
                    ["TarihSaat", "Kaynak", "Olay", "Detay"].join(","),
                    ...testEvents.map((ev) =>
                      [
                        new Date(ev.atMs).toISOString(),
                        ev.source,
                        `"${ev.label.replace(/"/g, '""')}"`,
                        `"${ev.detail.replace(/"/g, '""')}"`,
                      ].join(",")
                    ),
                  ];
                  const blob = new Blob([`\uFEFF${rows.join("\n")}`], {
                    type: "text/csv;charset=utf-8;",
                  });
                  const url = URL.createObjectURL(blob);
                  const a = document.createElement("a");
                  a.href = url;
                  a.download = `purely-remote-test-${selectedUnit.roomNumber || "oda"}-${new Date()
                    .toISOString()
                    .slice(0, 10)}.csv`;
                  document.body.appendChild(a);
                  a.click();
                  document.body.removeChild(a);
                  URL.revokeObjectURL(url);
                  toast.success("Canlı test olay akışı CSV olarak indirildi.");
                };

                return (
                  <div className="space-y-4">
                    {/* Top Row: Hub Live Health + Environment & HVAC */}
                    <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
                      {/* Hub Health Card */}
                      <div className="space-y-3 rounded-xl border border-[#C8C4B0] bg-[#F6F1E8]/70 p-4 min-w-0">
                        <div className="flex flex-wrap items-start justify-between gap-2">
                          <div className="flex min-w-0 items-center gap-2">
                            <span
                              className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-xl ${
                                hubOnline
                                  ? "bg-[#EAF3DE] text-[#3B6D11]"
                                  : "bg-[#F3E3D8] text-[#9C4E24]"
                              }`}
                            >
                              {hubOnline ? <Wifi className="h-4 w-4" /> : <WifiOff className="h-4 w-4" />}
                            </span>
                            <div className="min-w-0">
                              <div className="text-[10px] font-semibold uppercase tracking-wider text-[#6B6B55]">
                                Comus IR Hub Durumu
                              </div>
                              <div className="text-sm font-bold text-[#2C2C1A]">
                                {hubOnline ? "Çevrimiçi (Aktif)" : selectedUnit.hubMac ? "Çevrimdışı" : "Eşli Hub Yok"}
                              </div>
                            </div>
                          </div>
                          {selectedUnit.hubMac && (
                            <button
                              type="button"
                              onClick={() => {
                                if (!navigator.clipboard) {
                                  toast.error("Panoya kopyalama desteklenmiyor.");
                                  return;
                                }
                                void navigator.clipboard
                                  .writeText(selectedUnit.hubMac || "")
                                  .then(() => {
                                    setCopiedMac(true);
                                    setTimeout(() => setCopiedMac(false), 1500);
                                  })
                                  .catch(() => toast.error("MAC adresi kopyalanamadı."));
                              }}
                              className="inline-flex min-h-[38px] items-center gap-1 rounded-lg border border-[#C8C4B0] bg-[#FFFCFA] px-2.5 font-mono text-[11px] text-[#2C2C1A] hover:bg-[#EAF3DE]"
                            >
                              <span>{selectedUnit.hubMac}</span>
                              {copiedMac ? (
                                <Check className="h-3 w-3 text-[#3B6D11]" />
                              ) : (
                                <Copy className="h-3 w-3 text-[#6B6B55]" />
                              )}
                            </button>
                          )}
                        </div>

                        <div className="grid grid-cols-2 gap-2 text-xs">
                          <div className="rounded-lg border border-[#C8C4B0]/60 bg-[#FFFCFA] p-2.5 min-w-0">
                            <div className="text-[10px] uppercase text-[#6B6B55]">Wi-Fi Sinyal</div>
                            <div
                              className={`mt-0.5 font-semibold ${
                                hubSignal.tone === "good"
                                  ? "text-[#3B6D11]"
                                  : hubSignal.tone === "warn"
                                    ? "text-[#9C4E24]"
                                    : "text-[#B91C1C]"
                              }`}
                            >
                              {typeof liveHubDoc?.rssi === "number"
                                ? `${liveHubDoc.rssi} dBm · ${hubSignal.label}`
                                : "—"}
                            </div>
                          </div>
                          <div className="rounded-lg border border-[#C8C4B0]/60 bg-[#FFFCFA] p-2.5 min-w-0">
                            <div className="text-[10px] uppercase text-[#6B6B55]">Son Paket</div>
                            <div className="mt-0.5 font-semibold text-[#2C2C1A]">
                              {hubAge.label || "Bekleniyor"}
                            </div>
                          </div>
                          <div className="rounded-lg border border-[#C8C4B0]/60 bg-[#FFFCFA] p-2.5 min-w-0">
                            <div className="text-[10px] uppercase text-[#6B6B55]">Firmware / Mod</div>
                            <div className="mt-0.5 truncate font-semibold text-[#2C2C1A]">
                              {liveHubDoc?.firmwareVersion || hubModeLabel || "—"}
                            </div>
                          </div>
                          <div className="rounded-lg border border-[#C8C4B0]/60 bg-[#FFFCFA] p-2.5 min-w-0">
                            <div className="text-[10px] uppercase text-[#6B6B55]">IP / Kayıtlı IR</div>
                            <div className="mt-0.5 truncate font-semibold text-[#2C2C1A]">
                              {hubIp ? `${hubIp} · ` : ""}
                              {learnedCount} tuş
                            </div>
                          </div>
                        </div>

                        {(hubUptime || hubHeapKb !== null || liveHubDoc?.state?.irLearningMode) && (
                          <div className="flex flex-wrap items-center gap-2 text-[11px] text-[#6B6B55]">
                            {hubUptime && (
                              <span className="inline-flex items-center gap-1 rounded-md bg-[#FFFCFA] px-2 py-1 border border-[#C8C4B0]/60">
                                <Clock className="h-3 w-3 text-[#3B6D11]" />
                                Çalışma Süresi: <strong className="text-[#2C2C1A]">{hubUptime}</strong>
                              </span>
                            )}
                            {hubHeapKb !== null && (
                              <span className="rounded-md bg-[#FFFCFA] px-2 py-1 border border-[#C8C4B0]/60">
                                Boş Bellek: <strong className="text-[#2C2C1A]">{hubHeapKb} KB</strong>
                              </span>
                            )}
                            {liveHubDoc?.state?.irLearningMode && (
                              <span className="inline-flex items-center gap-1 rounded-md bg-[#FFF4EE] px-2 py-1 font-semibold text-[#9C4E24] border border-[#E6C4B0]">
                                <Radio className="h-3 w-3 animate-pulse" />
                                IR Öğrenme Aktif
                              </span>
                            )}
                          </div>
                        )}
                      </div>

                      {/* Environment & HVAC Live Card */}
                      <div className="space-y-3 rounded-xl border border-[#C8C4B0] bg-[#F6F1E8]/70 p-4 min-w-0">
                        <div className="flex items-center justify-between gap-2">
                          <div className="flex items-center gap-2">
                            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[#EAF3DE] text-[#3B6D11]">
                              <Thermometer className="h-4 w-4" />
                            </span>
                            <div>
                              <div className="text-[10px] font-semibold uppercase tracking-wider text-[#6B6B55]">
                                Ortam &amp; İklimlendirme Özeti
                              </div>
                              <div className="text-sm font-bold text-[#2C2C1A]">
                                {hasClimate
                                  ? `${selectedUnit.climateState!.temperature!.toFixed(1)}°C · %${Math.round(selectedUnit.climateState!.humidity!)}`
                                  : "Sıcaklık/nem bekleniyor"}
                              </div>
                            </div>
                          </div>
                          {climateAge.label && (
                            <span className="text-[10.5px] text-[#6B6B55]">{climateAge.label}</span>
                          )}
                        </div>

                        <div className="grid grid-cols-2 gap-2 text-xs">
                          <div className="rounded-lg border border-[#C8C4B0]/60 bg-[#FFFCFA] p-2.5 min-w-0">
                            <div className="text-[10px] uppercase text-[#6B6B55]">Çiy Noktası</div>
                            <div className="mt-0.5 font-semibold text-[#2C2C1A]">
                              {typeof selectedUnit.climateState?.dewPoint === "number"
                                ? `${selectedUnit.climateState.dewPoint.toFixed(1)}°C`
                                : "—"}
                            </div>
                          </div>
                          <div className="rounded-lg border border-[#C8C4B0]/60 bg-[#FFFCFA] p-2.5 min-w-0">
                            <div className="text-[10px] uppercase text-[#6B6B55]">Klima Durumu</div>
                            <div
                              className={`mt-0.5 truncate font-semibold ${
                                selectedUnit.hvacConfig.power ? "text-[#3B6D11]" : "text-[#6B6B55]"
                              }`}
                            >
                              {selectedUnit.hvacConfig.power
                                ? `Açık · ${selectedUnit.hvacConfig.targetTempC}°C (${selectedUnit.hvacConfig.mode.toUpperCase()})`
                                : "Kapalı"}
                            </div>
                          </div>
                          <div className="rounded-lg border border-[#C8C4B0]/60 bg-[#FFFCFA] p-2.5 min-w-0">
                            <div className="text-[10px] uppercase text-[#6B6B55]">Kısıt Aralığı</div>
                            <div className="mt-0.5 font-semibold text-[#2C2C1A]">
                              {selectedUnit.hvacConfig.minTempC}–{selectedUnit.hvacConfig.maxTempC}°C · {selectedUnit.hvacConfig.maxFanSpeed}
                            </div>
                          </div>
                          <div className="rounded-lg border border-[#C8C4B0]/60 bg-[#FFFCFA] p-2.5 min-w-0">
                            <div className="text-[10px] uppercase text-[#6B6B55]">TV / Özel Cihaz</div>
                            <div className="mt-0.5 truncate font-semibold text-[#2C2C1A]">
                              TV: {selectedUnit.tvConfig?.power ? "Açık" : "Kapalı"} ·{" "}
                              {(selectedUnit.customDevices || []).length} cihaz
                            </div>
                          </div>
                        </div>

                        <div className="rounded-lg border border-[#C0DD97]/80 bg-[#EAF3DE]/60 px-3 py-2 text-[11px] text-[#2E590C]">
                          Kapı koruması:{" "}
                          <strong>
                            {selectedUnit.autonomy?.doorOpenAutoOffEnabled
                              ? `Açık (${selectedUnit.autonomy.doorOpenDelaySec} sn gecikme)`
                              : "Kapalı"}
                          </strong>{" "}
                          · Konfor:{" "}
                          <strong>
                            {selectedUnit.comfortClimate?.enabled
                              ? `${selectedUnit.comfortClimate.targetTempC}°C ±${selectedUnit.comfortClimate.deviationC}°C`
                              : "Kapalı"}
                          </strong>
                        </div>
                      </div>
                    </div>

                    {/* Paired Sensors — Highlighted for Balcony Door Shelly BLU Door/Window Test */}
                    <div className="space-y-3 rounded-xl border border-[#C8C4B0] bg-[#FFFCFA] p-4">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div>
                          <div className="text-[10.5px] font-semibold uppercase tracking-wider text-[#3B6D11]">
                            Balkon Kapısı &amp; Eşli Shelly / BLE Sensörler ({orderedSensors.length})
                          </div>
                          <p className="text-xs text-[#6B6B55]">
                            Kapı aç/kapa, eğim açısı, ortam ışığı (lux), pil ve canlı BLE sinyal sağlığı her 10 saniyede güncellenir.
                          </p>
                        </div>
                        <button
                          type="button"
                          onClick={() => setDetailTab("scenarios")}
                          className="comus-btn-ghost min-h-[44px] px-3 text-xs"
                        >
                          <Zap className="h-3.5 w-3.5" />
                          <span>Sensör &amp; Senaryo Yönet</span>
                        </button>
                      </div>

                      {orderedSensors.length === 0 ? (
                        <div className="rounded-xl border border-dashed border-[#C8C4B0] bg-[#F6F1E8] p-5 text-center text-xs text-[#6B6B55]">
                          Henüz eşli sensör görünmüyor. Balkon kapısındaki Shelly sensörü eklemek için{" "}
                          <button
                            type="button"
                            onClick={() => setDetailTab("scenarios")}
                            className="font-semibold text-[#3B6D11] underline"
                          >
                            Senaryo &amp; BLE
                          </button>{" "}
                          sekmesine geçip BTHome v2 ile 1 tıkla bağlayın.
                        </div>
                      ) : (
                        <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
                          {orderedSensors.map((s) => {
                            const roleMeta = BLE_SENSOR_ROLES.find(
                              (r) => r.id === (s.role || "balcony_window")
                            );
                            const isOpen = s.door === "open" || s.door === "left_open";
                            const h = getBleSignalHealth(s.rssi, s.lastSeen, nowMs, s.protocol);
                            const changeAge = formatRelativeAge(s.lastDoorChangeAt, nowMs);
                            const lightAge = formatRelativeAge(s.lightUpdatedAt, nowMs);
                            const lowBattery = typeof s.battery === "number" && s.battery < 20;
                            return (
                              <div
                                key={s.id}
                                className={`space-y-2.5 rounded-xl border p-3.5 min-w-0 ${
                                  h.stale
                                    ? "border-[#FCA5A5] bg-[#FEF2F2]"
                                    : isOpen
                                      ? "border-[#E6C4B0] bg-[#FFF4EE]"
                                      : "border-[#C0DD97] bg-[#EAF3DE]/60"
                                }`}
                              >
                                <div className="flex flex-wrap items-start justify-between gap-2">
                                  <div className="min-w-0">
                                    <div className="flex flex-wrap items-center gap-1.5">
                                      {isOpen ? (
                                        <DoorOpen className="h-4 w-4 shrink-0 text-[#9C4E24]" />
                                      ) : (
                                        <DoorClosed className="h-4 w-4 shrink-0 text-[#3B6D11]" />
                                      )}
                                      <span className="truncate text-sm font-bold text-[#2C2C1A]">
                                        {s.name || s.id}
                                      </span>
                                    </div>
                                    <div className="mt-0.5 flex flex-wrap items-center gap-1.5 text-[10.5px] text-[#6B6B55]">
                                      <span className="rounded bg-[#FFFCFA] px-1.5 py-0.5 font-semibold border border-[#C8C4B0]/60">
                                        {roleMeta?.badge || "Balkon / Pencere"}
                                      </span>
                                      <span className="rounded bg-[#FFFCFA] px-1.5 py-0.5 font-semibold border border-[#C8C4B0]/60">
                                        {s.protocol === "bthome" ? "BTHome v2" : s.protocol === "xiaomi" ? "Xiaomi" : "BLE"}
                                      </span>
                                      <span className="font-mono text-[10px]">{s.id}</span>
                                    </div>
                                  </div>
                                  <div className="flex shrink-0 items-center gap-1.5">
                                    <button
                                      type="button"
                                      aria-label={`${s.name || s.id} adını düzenle`}
                                      title="Sensör adını ve rolünü düzenle"
                                      disabled={busy}
                                      onClick={() => {
                                        setEditingSensorId(s.id);
                                        setEditingSensorName(s.name || s.id);
                                        setEditingSensorRole((s.role || "balcony_window") as BleSensorRole);
                                      }}
                                      className="inline-flex h-10 w-10 items-center justify-center rounded-lg border border-[#C8C4B0] bg-[#FFFCFA] text-[#2C2C1A] hover:bg-[#EAF3DE]"
                                    >
                                      <Pencil className="h-3.5 w-3.5" />
                                    </button>
                                    <span
                                      className={`shrink-0 rounded-lg px-2.5 py-1 text-xs font-bold ${
                                        isOpen
                                          ? "bg-[#C1622F] text-white"
                                          : "bg-[#3B6D11] text-white"
                                      }`}
                                    >
                                      {s.door === "closed"
                                        ? "KAPALI"
                                        : s.door === "left_open"
                                          ? "UZUN AÇIK"
                                          : "AÇIK"}
                                    </span>
                                  </div>
                                </div>

                                {editingSensorId === s.id && (
                                  <form
                                    className="space-y-2 rounded-xl border border-[#C0DD97] bg-[#FFFCFA] p-2.5"
                                    onSubmit={(e) => {
                                      e.preventDefault();
                                      const nextName = editingSensorName.trim();
                                      if (!nextName) return;
                                      void runAction(
                                        `${nextName} sensör bilgileri güncellendi.`,
                                        async () => {
                                          await callFn("updateBleSensor", {
                                            propertyId: selectedPropId,
                                            unitId: selectedUnit.id,
                                            sensorMac: s.id,
                                            sensorName: nextName,
                                            role: editingSensorRole,
                                          });
                                          setEditingSensorId(null);
                                        }
                                      );
                                    }}
                                  >
                                    <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                                      <input
                                        type="text"
                                        required
                                        maxLength={80}
                                        value={editingSensorName}
                                        onChange={(e) => setEditingSensorName(e.target.value)}
                                        placeholder="Sensör adı"
                                        className="comus-input min-h-[44px] w-full bg-white text-[#2C2C1A]"
                                      />
                                      <select
                                        value={editingSensorRole}
                                        onChange={(e) =>
                                          setEditingSensorRole(e.target.value as BleSensorRole)
                                        }
                                        className="comus-input min-h-[44px] w-full bg-white text-[#2C2C1A]"
                                      >
                                        {BLE_SENSOR_ROLES.map((r) => (
                                          <option key={r.id} value={r.id}>
                                            {r.label}
                                          </option>
                                        ))}
                                      </select>
                                    </div>
                                    <div className="flex flex-wrap items-center gap-2">
                                      <button
                                        type="submit"
                                        disabled={busy || !editingSensorName.trim()}
                                        className="comus-btn-primary min-h-[40px] px-3 text-xs"
                                      >
                                        <Check className="h-3.5 w-3.5" />
                                        <span>Kaydet</span>
                                      </button>
                                      <button
                                        type="button"
                                        onClick={() => setEditingSensorId(null)}
                                        className="comus-btn-ghost min-h-[40px] px-3 text-xs"
                                      >
                                        İptal
                                      </button>
                                    </div>
                                  </form>
                                )}

                                <div className="grid grid-cols-2 gap-2 text-xs sm:grid-cols-4">
                                  <div className="rounded-lg bg-[#FFFCFA] p-2 border border-[#C8C4B0]/50">
                                    <div className="text-[10px] text-[#6B6B55]">Pil</div>
                                    <div
                                      className={`mt-0.5 inline-flex items-center gap-1 font-semibold ${
                                        lowBattery ? "text-[#B91C1C]" : "text-[#2C2C1A]"
                                      }`}
                                    >
                                      <Battery className="h-3.5 w-3.5 shrink-0" />
                                      <span>{typeof s.battery === "number" ? `%${s.battery}` : "—"}</span>
                                    </div>
                                  </div>
                                  <div className="rounded-lg bg-[#FFFCFA] p-2 border border-[#C8C4B0]/50">
                                    <div className="text-[10px] text-[#6B6B55]">Eğim Açısı</div>
                                    <div className="mt-0.5 font-semibold text-[#2C2C1A]">
                                      {typeof s.tiltDeg === "number" ? `${s.tiltDeg}°` : "—"}
                                    </div>
                                  </div>
                                  <div className="rounded-lg bg-[#FFFCFA] p-2 border border-[#C8C4B0]/50">
                                    <div className="text-[10px] text-[#6B6B55]">Işık</div>
                                    <div className="mt-0.5 truncate font-semibold text-[#2C2C1A]">
                                      {typeof s.illuminanceLux === "number"
                                        ? `${s.illuminanceLux} lx`
                                        : s.light === "dark"
                                          ? "Karanlık"
                                          : s.light === "dim"
                                            ? "Loş"
                                            : s.light === "bright"
                                              ? "Aydınlık"
                                              : "—"}
                                    </div>
                                  </div>
                                  <div className="rounded-lg bg-[#FFFCFA] p-2 border border-[#C8C4B0]/50">
                                    <div className="text-[10px] text-[#6B6B55]">Son Değişim</div>
                                    <div className="mt-0.5 truncate font-semibold text-[#2C2C1A]">
                                      {changeAge.label || formatShortTime(s.lastDoorChangeAt) || "—"}
                                    </div>
                                  </div>
                                </div>

                                <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
                                  <div
                                    className={`inline-flex items-center gap-1.5 font-semibold ${
                                      h.tone === "good"
                                        ? "text-[#3B6D11]"
                                        : h.tone === "warn"
                                          ? "text-[#9C4E24]"
                                          : "text-[#B91C1C]"
                                    }`}
                                  >
                                    <SignalBars level={h.level} tone={h.tone} />
                                    <span>
                                      {h.label} ({h.range})
                                      {typeof s.rssi === "number" ? ` · ${s.rssi} dBm` : ""}
                                    </span>
                                  </div>
                                  <span className="text-[#6B6B55]">
                                    {h.ageLabel ? `Son sinyal: ${h.ageLabel}` : "Sinyal zamanı yok"}
                                    {lightAge.label ? ` · Işık ${lightAge.label}` : ""}
                                  </span>
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      )}
                    </div>

                    {/* 1-Week Test Readiness Checklist (Calculated purely from real live Firestore state) */}
                    <div className="space-y-3 rounded-xl border border-[#C8C4B0] bg-[#F6F1E8]/70 p-4">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex items-center gap-2">
                          <ShieldCheck className="h-4 w-4 text-[#3B6D11]" />
                          <span className="text-[11px] font-semibold uppercase tracking-wider text-[#2C2C1A]">
                            7 Günlük Test Yapılandırma Kontrolü ({okCount}/{checks.length} Hazır)
                          </span>
                        </div>
                        <span className="text-[11px] text-[#6B6B55]">
                          Gerçek canlı veriden otomatik hesaplanır
                        </span>
                      </div>

                      <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                        {checks.map((c) => (
                          <div
                            key={c.id}
                            className={`flex items-center justify-between gap-2 rounded-xl border p-3 min-w-0 ${
                              c.ok
                                ? "border-[#C0DD97] bg-[#FFFCFA]"
                                : c.warn
                                  ? "border-[#E6C4B0] bg-[#FFF4EE]"
                                  : "border-[#FCA5A5] bg-[#FEF2F2]"
                            }`}
                          >
                            <div className="flex min-w-0 items-start gap-2">
                              {c.ok ? (
                                <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-[#3B6D11]" />
                              ) : (
                                <AlertCircle
                                  className={`mt-0.5 h-4 w-4 shrink-0 ${
                                    c.warn ? "text-[#9C4E24]" : "text-[#B91C1C]"
                                  }`}
                                />
                              )}
                              <div className="min-w-0">
                                <div className="truncate text-xs font-semibold text-[#2C2C1A]">
                                  {c.title}
                                </div>
                                <div className="break-words text-[11px] text-[#6B6B55]">
                                  {c.detail}
                                </div>
                              </div>
                            </div>
                            <button
                              type="button"
                              onClick={() => setDetailTab(c.targetTab)}
                              className="inline-flex min-h-[38px] shrink-0 items-center rounded-lg border border-[#C8C4B0] bg-[#F6F1E8] px-2.5 text-[11px] font-semibold text-[#2C2C1A] hover:bg-[#EAF3DE] hover:text-[#3B6D11]"
                            >
                              {c.cta}
                            </button>
                          </div>
                        ))}
                      </div>
                    </div>

                    {/* 1. Persistent BLE Sensor Open/Close & Light Event History (`devices/{hubMac}/ble/{mac}/events`) */}
                    {(() => {
                      const allPersistedEvents = Object.values(sensorEventsByMac)
                        .flat()
                        .sort((a, b) => (b.tsMs ?? 0) - (a.tsMs ?? 0));
                      const filteredEvents = allPersistedEvents.filter((ev) => {
                        if (sensorEventTypeFilter !== "all" && ev.type !== sensorEventTypeFilter) {
                          return false;
                        }
                        if (sensorEventMacFilter !== "all" && ev.sensorMac !== sensorEventMacFilter) {
                          return false;
                        }
                        return true;
                      });
                      const exportSensorHistoryCsv = () => {
                        if (filteredEvents.length === 0) return;
                        const rows = [
                          ["TarihSaatUTC", "Sensor", "MAC", "Rol", "Tur", "Deger"].join(","),
                          ...filteredEvents.map((ev) =>
                            [
                              ev.tsMs ? new Date(ev.tsMs).toISOString() : "",
                              `"${ev.sensorName.replace(/"/g, '""')}"`,
                              ev.sensorMac,
                              ev.role,
                              ev.type,
                              ev.value,
                            ].join(",")
                          ),
                        ];
                        const blob = new Blob([`\uFEFF${rows.join("\n")}`], {
                          type: "text/csv;charset=utf-8;",
                        });
                        const url = URL.createObjectURL(blob);
                        const a = document.createElement("a");
                        a.href = url;
                        a.download = `purely-sensor-gecmis-${selectedUnit.roomNumber || "oda"}-${new Date()
                          .toISOString()
                          .slice(0, 10)}.csv`;
                        document.body.appendChild(a);
                        a.click();
                        document.body.removeChild(a);
                        URL.revokeObjectURL(url);
                        toast.success("Sensör açık/kapalı geçmişi CSV olarak indirildi.");
                      };

                      return (
                        <div className="space-y-3 rounded-xl border border-[#C8C4B0] bg-[#FFFCFA] p-4">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <div>
                              <div className="text-[11px] font-semibold uppercase tracking-wider text-[#3B6D11]">
                                Kalıcı Sensör Sinyal Geçmişi ({filteredEvents.length} kayıt)
                              </div>
                              <p className="text-[11px] text-[#6B6B55]">
                                Doğrudan veritabanındaki <code className="text-[10.5px]">ble/events</code> kayıtlarından okunur — sayfa yenilense de geçmiş korunur.
                              </p>
                            </div>
                            <button
                              type="button"
                              disabled={filteredEvents.length === 0}
                              onClick={exportSensorHistoryCsv}
                              className="comus-btn-ghost min-h-[44px] px-3 text-xs disabled:opacity-50"
                            >
                              <Download className="h-3.5 w-3.5" />
                              <span>CSV İndir</span>
                            </button>
                          </div>

                          <div className="flex flex-wrap items-center gap-1.5">
                            {(
                              [
                                ["door", "Açık / Kapalı"],
                                ["light", "Işık"],
                                ["all", "Tümü"],
                              ] as const
                            ).map(([k, lbl]) => (
                              <button
                                key={k}
                                type="button"
                                onClick={() => setSensorEventTypeFilter(k)}
                                className={`min-h-[40px] rounded-lg border px-3 text-xs font-semibold transition ${
                                  sensorEventTypeFilter === k
                                    ? "border-[#3B6D11] bg-[#3B6D11] text-white"
                                    : "border-[#C8C4B0] bg-[#F6F1E8] text-[#2C2C1A] hover:bg-[#EAF3DE]"
                                }`}
                              >
                                {lbl}
                              </button>
                            ))}
                            {orderedSensors.length > 1 && (
                              <select
                                aria-label="Sensör filtresi"
                                value={sensorEventMacFilter}
                                onChange={(e) => setSensorEventMacFilter(e.target.value)}
                                className="comus-input min-h-[40px] w-auto min-w-[160px] text-xs"
                              >
                                <option value="all">Tüm Sensörler</option>
                                {orderedSensors.map((s) => (
                                  <option key={s.id} value={s.id}>
                                    {s.name || s.id}
                                  </option>
                                ))}
                              </select>
                            )}
                          </div>

                          {sensorEventsError && (
                            <div className="rounded-lg border border-[#E6C4B0] bg-[#FFF4EE] px-3 py-2 text-xs text-[#9C4E24]">
                              {sensorEventsError}
                            </div>
                          )}

                          {sensorEventsLoading && allPersistedEvents.length === 0 ? (
                            <div className="flex items-center justify-center gap-2 py-5 text-xs text-[#6B6B55]">
                              <Loader2 className="h-4 w-4 animate-spin text-[#3B6D11]" />
                              <span>Sensör sinyal geçmişi yükleniyor…</span>
                            </div>
                          ) : filteredEvents.length === 0 ? (
                            <div className="rounded-xl border border-dashed border-[#C8C4B0] bg-[#F6F1E8] p-4 text-center text-xs text-[#6B6B55]">
                              Bu filtreye uygun kayıtlı sensör sinyali bulunamadı.
                            </div>
                          ) : (
                            <div className="max-h-[320px] space-y-1.5 overflow-y-auto pr-1">
                              {filteredEvents.map((ev) => {
                                const isDoor = ev.type === "door";
                                const isOpen = ev.value === "open" || ev.value === "left_open";
                                const valLabel = isDoor
                                  ? ev.value === "closed"
                                    ? "KAPALI"
                                    : ev.value === "left_open"
                                      ? "UZUN AÇIK"
                                      : "AÇIK"
                                  : ev.value === "dark"
                                    ? "KARANLIK"
                                    : ev.value === "dim"
                                      ? "LOŞ"
                                      : ev.value === "bright"
                                        ? "AYDINLIK"
                                        : ev.value.toUpperCase();
                                const age = formatRelativeAge(ev.tsMs, nowMs).label;
                                return (
                                  <div
                                    key={ev.id}
                                    className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[#C8C4B0]/60 bg-[#F6F1E8]/70 px-3 py-2 text-xs"
                                  >
                                    <div className="flex min-w-0 flex-wrap items-center gap-2">
                                      <span className="font-mono text-[10.5px] font-semibold text-[#2C2C1A]">
                                        {formatDateTimeShort(ev.tsMs)}
                                      </span>
                                      <span
                                        className={`rounded px-2 py-0.5 text-[10px] font-bold uppercase ${
                                          isDoor
                                            ? isOpen
                                              ? "bg-[#C1622F] text-white"
                                              : "bg-[#3B6D11] text-white"
                                            : "bg-[#EDF2FA] text-[#2C3E66]"
                                        }`}
                                      >
                                        {valLabel}
                                      </span>
                                      <span className="truncate font-medium text-[#2C2C1A]">
                                        {ev.sensorName}
                                      </span>
                                    </div>
                                    <span className="text-[11px] text-[#6B6B55]">
                                      {age || "—"}
                                    </span>
                                  </div>
                                );
                              })}
                            </div>
                          )}
                        </div>
                      );
                    })()}

                    {/* 2. IR Receiver Listening Status & Captured / Learned IR Signals (`devices/{hubMac}/learned`) */}
                    <div className="space-y-3 rounded-xl border border-[#C8C4B0] bg-[#FFFCFA] p-4">
                      <div className="flex flex-wrap items-start justify-between gap-2">
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="text-[11px] font-semibold uppercase tracking-wider text-[#2C2C1A]">
                              IR Alıcı &amp; Yakalanan Sinyaller ({learnedSignals.length})
                            </span>
                            <span
                              className={`rounded-md px-2 py-0.5 text-[10px] font-bold uppercase ${
                                liveHubDoc?.state?.irLearningMode
                                  ? "bg-[#C1622F] text-white animate-pulse"
                                  : "bg-[#EDE8DE] text-[#6B6B55]"
                              }`}
                            >
                              {liveHubDoc?.state?.irLearningMode
                                ? "Dinleme Modu Aktif"
                                : "Pasif IR Kayıt Yok"}
                            </span>
                          </div>
                          <p className="mt-1 text-[11px] text-[#6B6B55]">
                            Mevcut hub yazılımı ve arka uç yalnızca <code className="text-[10.5px]">ble</code>, <code className="text-[10.5px]">commands</code> ve <code className="text-[10.5px]">learned</code> koleksiyonlarını tutuyor. Kumandalardan 7/24 pasif IR sinyali yakalamak için Tasmota/Berry scripti ve arka uçta yeni bir <code className="text-[10.5px]">ir_events</code> akışı gerekir. Aşağıda hub&apos;a kaydedilmiş gerçek IR sinyalleri yer alır.
                          </p>
                        </div>
                        <div className="flex shrink-0 flex-wrap gap-2">
                          {liveHubDoc?.state?.irLearningMode ? (
                            <button
                              type="button"
                              disabled={busy}
                              onClick={() =>
                                void runAction("IR dinleme modu kapatıldı.", async () => {
                                  await callFn("sendManagerCommand", {
                                    propertyId: selectedPropId,
                                    unitId: selectedUnit.id,
                                    action: { type: "ir_learn_stop" },
                                  });
                                })
                              }
                              className="comus-btn-terracotta min-h-[44px] px-3 text-xs"
                            >
                              <X className="h-3.5 w-3.5" />
                              <span>Dinlemeyi Durdur</span>
                            </button>
                          ) : (
                            <button
                              type="button"
                              disabled={busy || !selectedUnit.hubMac}
                              onClick={() =>
                                void runAction(
                                  "Hub IR alıcısı dinleme moduna alındı. Fiziksel kumandadan bir tuşa basın.",
                                  async () => {
                                    await callFn("sendManagerCommand", {
                                      propertyId: selectedPropId,
                                      unitId: selectedUnit.id,
                                      action: {
                                        type: "ir_learn_start",
                                        buttonName: recBtnId.trim() || "test_ir",
                                        category: recCategory,
                                        label: recBtnLabel.trim() || "Test IR Sinyali",
                                      },
                                    });
                                  }
                                )
                              }
                              className="comus-btn-primary min-h-[44px] px-3 text-xs"
                            >
                              <Radio className="h-3.5 w-3.5" />
                              <span>IR Dinlemeyi Başlat</span>
                            </button>
                          )}
                        </div>
                      </div>

                      {learnedSignals.length === 0 ? (
                        <div className="rounded-xl border border-dashed border-[#C8C4B0] bg-[#F6F1E8] p-4 text-center text-xs text-[#6B6B55]">
                          Henüz kaydedilmiş IR sinyali yok. Yukarıdan <strong>IR Dinlemeyi Başlat</strong> diyerek kumandadan sinyal yakalayabilir veya <strong>Hub &amp; IR</strong> sekmesinden TV kütüphanesi yükleyebilirsiniz.
                        </div>
                      ) : (
                        <div className="max-h-[300px] space-y-2 overflow-y-auto pr-1">
                          {learnedSignals.map((sig) => {
                            const isRawOpen = expandedRawIrId === sig.id;
                            return (
                              <div
                                key={sig.id}
                                className="space-y-1.5 rounded-lg border border-[#C8C4B0]/60 bg-[#F6F1E8]/70 px-3 py-2 text-xs"
                              >
                                <div className="flex flex-wrap items-center justify-between gap-2">
                                  <div className="min-w-0 space-y-0.5">
                                    <div className="flex flex-wrap items-center gap-1.5">
                                      <span className="font-semibold text-[#2C2C1A]">{sig.label}</span>
                                      <span className="rounded bg-[#FFFCFA] px-1.5 py-0.5 text-[10px] font-semibold uppercase text-[#6B6B55] border border-[#C8C4B0]/60">
                                        {sig.category}
                                      </span>
                                      {sig.protocol && (
                                        <span className="rounded bg-[#EAF3DE] px-1.5 py-0.5 text-[10px] font-bold text-[#3B6D11]">
                                          {sig.protocol}
                                          {sig.bits ? ` · ${sig.bits}b` : ""}
                                        </span>
                                      )}
                                      {sig.data && (
                                        <code className="rounded bg-[#FFFCFA] px-1.5 py-0.5 font-mono text-[10.5px] text-[#2C2C1A] border border-[#C8C4B0]/60">
                                          {sig.data}
                                        </code>
                                      )}
                                    </div>
                                    <div className="text-[10.5px] text-[#6B6B55]">
                                      ID: <span className="font-mono">{sig.id}</span>
                                      {sig.learnedAtMs
                                        ? ` · Yakalama: ${formatDateTimeShort(sig.learnedAtMs)}`
                                        : ""}
                                    </div>
                                  </div>
                                  <div className="flex shrink-0 items-center gap-1.5">
                                    {sig.rawString && (
                                      <button
                                        type="button"
                                        onClick={() =>
                                          setExpandedRawIrId(isRawOpen ? null : sig.id)
                                        }
                                        className="comus-btn-ghost min-h-[38px] px-2.5 text-[11px]"
                                      >
                                        {isRawOpen ? "Raw Gizle" : "Raw"}
                                      </button>
                                    )}
                                    <button
                                      type="button"
                                      disabled={busy}
                                      onClick={() =>
                                        void runAction(`${sig.label} IR testi gönderildi.`, async () => {
                                          await callFn("sendManagerCommand", {
                                            propertyId: selectedPropId,
                                            unitId: selectedUnit.id,
                                            action: {
                                              type: "ir_send_learned",
                                              buttonName: sig.id,
                                            },
                                          });
                                        })
                                      }
                                      className="comus-btn-ghost min-h-[38px] px-2.5 text-[11px]"
                                    >
                                      Test Gönder
                                    </button>
                                  </div>
                                </div>
                                {isRawOpen && sig.rawString && (
                                  <pre className="max-h-24 overflow-auto break-all whitespace-pre-wrap rounded bg-[#FFFCFA] p-2 font-mono text-[10px] text-[#2C2C1A] border border-[#C8C4B0]/60">
                                    {sig.rawString}
                                  </pre>
                                )}
                              </div>
                            );
                          })}
                        </div>
                      )}
                    </div>

                    {/* 3. Outgoing IR Command History (`devices/{hubMac}/commands`) */}
                    <div className="space-y-3 rounded-xl border border-[#C8C4B0] bg-[#FFFCFA] p-4">
                      <div>
                        <div className="text-[11px] font-semibold uppercase tracking-wider text-[#2C2C1A]">
                          Son Gönderilen IR Komutları ({hubCommands.length})
                        </div>
                        <p className="text-[11px] text-[#6B6B55]">
                          Hub&apos;a iletilen son 25 klima/TV komutu, kaynağı ve onay/hata durumu (<code className="text-[10.5px]">commands</code>).
                        </p>
                      </div>

                      {hubCommandsError && (
                        <div className="rounded-lg border border-[#E6C4B0] bg-[#FFF4EE] px-3 py-2 text-xs text-[#9C4E24]">
                          {hubCommandsError}
                        </div>
                      )}

                      {hubCommands.length === 0 ? (
                        <div className="rounded-xl border border-dashed border-[#C8C4B0] bg-[#F6F1E8] p-4 text-center text-xs text-[#6B6B55]">
                          Henüz komut kaydı görünmüyor.
                        </div>
                      ) : (
                        <div className="max-h-[260px] space-y-1.5 overflow-y-auto pr-1">
                          {hubCommands.map((cmd) => {
                            const ok = cmd.status === "done" && cmd.hubAcked !== false;
                            const p = cmd.payload || {};
                            const summary =
                              cmd.type === "ir_hvac"
                                ? p.power === false
                                  ? "Klima KAPAT"
                                  : `Klima ${String(p.mode || "").toUpperCase()} ${p.tempC ?? ""}°C`
                                : typeof p.buttonName === "string"
                                  ? `${p.buttonName}${typeof p.data === "string" ? ` (${p.data})` : ""}`
                                  : cmd.type;
                            return (
                              <div
                                key={cmd.id}
                                className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[#C8C4B0]/60 bg-[#F6F1E8]/70 px-3 py-2 text-xs"
                              >
                                <div className="flex min-w-0 flex-wrap items-center gap-2">
                                  <span className="font-mono text-[10.5px] text-[#6B6B55]">
                                    {formatDateTimeShort(cmd.createdAtMs)}
                                  </span>
                                  <span
                                    className={`rounded px-1.5 py-0.5 text-[10px] font-bold uppercase ${
                                      ok
                                        ? "bg-[#EAF3DE] text-[#3B6D11]"
                                        : "bg-[#FEF2F2] text-[#B91C1C]"
                                    }`}
                                  >
                                    {ok ? "OK" : cmd.status}
                                  </span>
                                  <span className="rounded bg-[#FFFCFA] px-1.5 py-0.5 text-[10px] font-semibold text-[#6B6B55] border border-[#C8C4B0]/60">
                                    {cmd.source}
                                  </span>
                                  <span className="font-semibold text-[#2C2C1A]">{summary}</span>
                                </div>
                                <span className="break-words text-[10.5px] text-[#6B6B55]">
                                  {typeof cmd.roundtripMs === "number" ? `${cmd.roundtripMs} ms` : ""}
                                  {typeof cmd.attempts === "number" && cmd.attempts > 1
                                    ? ` · ${cmd.attempts} deneme`
                                    : ""}
                                  {cmd.error ? ` · ${cmd.error}` : ""}
                                </span>
                              </div>
                            );
                          })}
                        </div>
                      )}
                    </div>

                    {/* Real-Time Session Event Log (Zero mock data — records real transitions while open) */}
                    <div className="space-y-3 rounded-xl border border-[#C8C4B0] bg-[#FFFCFA] p-4">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div>
                          <div className="text-[11px] font-semibold uppercase tracking-wider text-[#2C2C1A]">
                            Canlı Olay Akışı (Bu Oturum · {testEvents.length} kayıt)
                          </div>
                          <p className="text-[11px] text-[#6B6B55]">
                            Bu ekran açıkken gerçekleşen kapı aç/kapa, hub bağlantı, sıcaklık/nem ve otonom aksiyon değişimlerini kaydeder. Sayfa yenilendiğinde sıfırlanır.
                          </p>
                        </div>
                        <div className="flex flex-wrap items-center gap-2">
                          <button
                            type="button"
                            disabled={testEvents.length === 0}
                            onClick={exportEventsCsv}
                            className="comus-btn-ghost min-h-[44px] px-3 text-xs disabled:opacity-50"
                          >
                            <Download className="h-3.5 w-3.5" />
                            <span>CSV İndir</span>
                          </button>
                          <button
                            type="button"
                            disabled={testEvents.length === 0}
                            onClick={() => setTestEvents([])}
                            className="comus-btn-ghost min-h-[44px] px-3 text-xs disabled:opacity-50"
                          >
                            Temizle
                          </button>
                        </div>
                      </div>

                      {testEvents.length === 0 ? (
                        <div className="rounded-xl border border-dashed border-[#C8C4B0] bg-[#F6F1E8] p-4 text-center text-xs text-[#6B6B55]">
                          Henüz canlı değişim yakalanmadı. Test için balkon kapısını açıp kapatabilir veya hub bağlantı durumunu gözlemleyebilirsiniz.
                        </div>
                      ) : (
                        <div className="max-h-[280px] space-y-1.5 overflow-y-auto pr-1">
                          {testEvents.map((ev) => (
                            <div
                              key={ev.id}
                              className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[#C8C4B0]/60 bg-[#F6F1E8]/70 px-3 py-2 text-xs"
                            >
                              <div className="flex min-w-0 flex-wrap items-center gap-2">
                                <span className="font-mono text-[10.5px] text-[#6B6B55]">
                                  {formatClockTime(ev.atMs)}
                                </span>
                                <span
                                  className={`rounded px-1.5 py-0.5 text-[10px] font-bold uppercase ${
                                    ev.tone === "good"
                                      ? "bg-[#EAF3DE] text-[#3B6D11]"
                                      : ev.tone === "warn"
                                        ? "bg-[#F3E3D8] text-[#9C4E24]"
                                        : ev.tone === "danger"
                                          ? "bg-[#FEF2F2] text-[#B91C1C]"
                                          : "bg-[#EDF2FA] text-[#2C3E66]"
                                  }`}
                                >
                                  {ev.source}
                                </span>
                                <span className="font-semibold text-[#2C2C1A]">{ev.label}</span>
                              </div>
                              <span className="break-words text-[11px] text-[#6B6B55]">{ev.detail}</span>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  </div>
                );
              })()}

              {/* TAB 1: Energy Guardrails & Autonomous Limits */}
              {detailTab === "autonomy" && (
                <div className="space-y-4">
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                    <div>
                      <label className="comus-label">Klima Markası (IRhvac)</label>
                      <select
                        value={editHvac.vendor}
                        onChange={(e) => setEditHvac({ ...editHvac, vendor: e.target.value })}
                        className="comus-input min-h-[44px]"
                      >
                        {AC_BRANDS.map((b) => (
                          <option key={b.id} value={b.id}>{b.label}</option>
                        ))}
                      </select>
                    </div>
                    <div>
                      <label className="comus-label">Maksimum Fan Hızı</label>
                      <select
                        value={editHvac.maxFanSpeed}
                        onChange={(e) =>
                          setEditHvac({ ...editHvac, maxFanSpeed: e.target.value as HvacFanSpeed })
                        }
                        className="comus-input min-h-[44px]"
                      >
                        <option value="low">Düşük</option>
                        <option value="medium">Orta</option>
                        <option value="high">Yüksek</option>
                        <option value="max">Maksimum</option>
                      </select>
                    </div>
                    <div>
                      <label className="comus-label">Asgari Derece (°C)</label>
                      <input
                        type="number"
                        min={16}
                        max={editHvac.maxTempC}
                        value={editHvac.minTempC}
                        onChange={(e) => setEditHvac({ ...editHvac, minTempC: Number(e.target.value) })}
                        className="comus-input min-h-[44px]"
                      />
                    </div>
                    <div>
                      <label className="comus-label">Azami Derece (°C)</label>
                      <input
                        type="number"
                        min={editHvac.minTempC}
                        max={30}
                        value={editHvac.maxTempC}
                        onChange={(e) => setEditHvac({ ...editHvac, maxTempC: Number(e.target.value) })}
                        className="comus-input min-h-[44px]"
                      />
                    </div>
                  </div>

                  <div className="space-y-3 rounded-xl border border-[#C8C4B0]/70 bg-[#F6F1E8]/60 p-4">
                    <div className="text-[11px] font-semibold uppercase tracking-wider text-[#6B6B55]">
                      İzin Verilen Klima Modları
                    </div>
                    <div className="flex flex-wrap gap-2">
                      {(
                        [
                          ["cool", "Soğutma"],
                          ["heat", "Isıtma"],
                          ["auto", "Otomatik"],
                          ["dry", "Nem Alma"],
                          ["fan", "Fan"],
                        ] as const
                      ).map(([modeKey, modeLabel]) => {
                        const checked = editHvac.allowedModes.includes(modeKey);
                        return (
                          <button
                            key={modeKey}
                            type="button"
                            onClick={() => {
                              const nextModes = checked
                                ? editHvac.allowedModes.filter((m) => m !== modeKey)
                                : [...editHvac.allowedModes, modeKey];
                              if (!nextModes.some((m) => m !== "off")) {
                                toast.error("En az bir aktif klima modu seçili olmalıdır.");
                                return;
                              }
                              setEditHvac({ ...editHvac, allowedModes: nextModes });
                            }}
                            className={`min-h-[44px] rounded-xl border px-3.5 text-xs font-semibold transition ${
                              checked
                                ? "border-[#3B6D11] bg-[#3B6D11] text-white"
                                : "border-[#C8C4B0] bg-[#FFFCFA] text-[#2C2C1A] hover:bg-[#EAF3DE]"
                            }`}
                          >
                            {modeLabel}
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  <div className="space-y-4 rounded-xl border border-[#C8C4B0]/70 bg-[#F6F1E8]/60 p-4">
                    <ToggleLine
                      label="Turbo / Maksimum Performansa İzin Ver"
                      checked={editHvac.allowTurbo}
                      onChange={(v) => setEditHvac({ ...editHvac, allowTurbo: v })}
                    />

                    <div className="space-y-2 border-t border-[#C8C4B0]/50 pt-3">
                      <ToggleLine
                        label={`Kapı/Pencere Açıkken Klimayı Kapat (${editAutonomy.doorOpenDelaySec} sn)`}
                        checked={editAutonomy.doorOpenAutoOffEnabled}
                        onChange={(v) => setEditAutonomy({ ...editAutonomy, doorOpenAutoOffEnabled: v })}
                      />
                      <div className="flex flex-wrap items-center gap-1.5">
                        {[10, 30, 60, 120, 180, 300].map((sec) => (
                          <button
                            key={sec}
                            type="button"
                            onClick={() =>
                              setEditAutonomy({ ...editAutonomy, doorOpenDelaySec: sec })
                            }
                            className={`min-h-[40px] rounded-lg border px-2.5 text-xs font-semibold transition ${
                              editAutonomy.doorOpenDelaySec === sec
                                ? "border-[#3B6D11] bg-[#3B6D11] text-white"
                                : "border-[#C8C4B0] bg-[#FFFCFA] text-[#2C2C1A] hover:bg-[#EAF3DE]"
                            }`}
                          >
                            {sec} sn
                          </button>
                        ))}
                        <input
                          type="number"
                          aria-label="Kapı açık gecikme süresi (saniye)"
                          min={0}
                          max={600}
                          value={editAutonomy.doorOpenDelaySec}
                          onChange={(e) =>
                            setEditAutonomy({
                              ...editAutonomy,
                              doorOpenDelaySec: Math.min(
                                600,
                                Math.max(0, Number(e.target.value) || 0)
                              ),
                            })
                          }
                          className="comus-input min-h-[40px] w-24"
                        />
                      </div>
                    </div>

                    <div className="space-y-2 border-t border-[#C8C4B0]/50 pt-3">
                      <ToggleLine
                        label={`Check-In Karşılama Modu (${editAutonomy.welcomeTargetTempC}°C)`}
                        checked={editAutonomy.welcomeModeEnabled}
                        onChange={(v) => setEditAutonomy({ ...editAutonomy, welcomeModeEnabled: v })}
                      />
                      <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                        <div>
                          <label className="comus-label">Hedef °C</label>
                          <input
                            type="number"
                            min={editHvac.minTempC}
                            max={editHvac.maxTempC}
                            value={editAutonomy.welcomeTargetTempC}
                            onChange={(e) =>
                              setEditAutonomy({
                                ...editAutonomy,
                                welcomeTargetTempC: Math.min(
                                  editHvac.maxTempC,
                                  Math.max(editHvac.minTempC, Number(e.target.value) || 23)
                                ),
                              })
                            }
                            className="comus-input min-h-[44px]"
                          />
                        </div>
                        <div>
                          <label className="comus-label">Mod</label>
                          <select
                            value={editAutonomy.welcomeMode}
                            onChange={(e) =>
                              setEditAutonomy({
                                ...editAutonomy,
                                welcomeMode: e.target.value as Exclude<HvacMode, "off">,
                              })
                            }
                            className="comus-input min-h-[44px]"
                          >
                            <option value="cool">Soğutma</option>
                            <option value="heat">Isıtma</option>
                            <option value="auto">Otomatik</option>
                            <option value="dry">Nem Alma</option>
                            <option value="fan">Fan</option>
                          </select>
                        </div>
                        <div>
                          <label className="comus-label">Ön Çalışma (dk)</label>
                          <input
                            type="number"
                            min={5}
                            max={180}
                            value={editAutonomy.welcomeLeadMinutes}
                            onChange={(e) =>
                              setEditAutonomy({
                                ...editAutonomy,
                                welcomeLeadMinutes: Math.min(
                                  180,
                                  Math.max(5, Number(e.target.value) || 30)
                                ),
                              })
                            }
                            className="comus-input min-h-[44px]"
                          />
                        </div>
                      </div>
                    </div>

                    <div className="space-y-2 border-t border-[#C8C4B0]/50 pt-3">
                      <ToggleLine
                        label={`Boş Oda Otomatik Klima & TV Kapat (${editAutonomy.unoccupiedTimeoutMinutes} dk)`}
                        checked={editAutonomy.unoccupiedAutoOffEnabled}
                        onChange={(v) => setEditAutonomy({ ...editAutonomy, unoccupiedAutoOffEnabled: v })}
                      />
                      <div className="flex flex-wrap items-center gap-1.5">
                        {[15, 30, 45, 60, 90, 120].map((mins) => (
                          <button
                            key={mins}
                            type="button"
                            onClick={() =>
                              setEditAutonomy({ ...editAutonomy, unoccupiedTimeoutMinutes: mins })
                            }
                            className={`min-h-[40px] rounded-lg border px-2.5 text-xs font-semibold transition ${
                              editAutonomy.unoccupiedTimeoutMinutes === mins
                                ? "border-[#3B6D11] bg-[#3B6D11] text-white"
                                : "border-[#C8C4B0] bg-[#FFFCFA] text-[#2C2C1A] hover:bg-[#EAF3DE]"
                            }`}
                          >
                            {mins} dk
                          </button>
                        ))}
                        <input
                          type="number"
                          aria-label="Boş oda kapatma süresi (dakika)"
                          min={5}
                          max={360}
                          value={editAutonomy.unoccupiedTimeoutMinutes}
                          onChange={(e) =>
                            setEditAutonomy({
                              ...editAutonomy,
                              unoccupiedTimeoutMinutes: Math.min(
                                360,
                                Math.max(5, Number(e.target.value) || 45)
                              ),
                            })
                          }
                          className="comus-input min-h-[40px] w-24"
                        />
                      </div>
                    </div>

                    <div className="border-t border-[#C8C4B0]/50 pt-3">
                      <ToggleLine
                        label="Check-Out Saatinde Klima & TV Kapat"
                        checked={editAutonomy.checkoutAutoPowerOff}
                        onChange={(v) => setEditAutonomy({ ...editAutonomy, checkoutAutoPowerOff: v })}
                      />
                    </div>
                  </div>

                  <button
                    type="button"
                    disabled={busy}
                    onClick={() =>
                      void runAction("Kısıtlama ve otonomi politikaları kaydedildi.", async () => {
                        await callFn("updateUnitPolicies", {
                          propertyId: selectedPropId,
                          unitId: selectedUnit.id,
                          hvacConfig: editHvac,
                          autonomy: editAutonomy,
                        });
                      })
                    }
                    className="comus-btn-primary min-h-[44px] w-full"
                  >
                    Politikaları Kaydet &amp; Hub&apos;a Gönder
                  </button>
                </div>
              )}

              {/* TAB: Konfor İklimlendirme (Zero-Keyboard Quick Controls) */}
              {detailTab === "comfort" && (() => {
                const liveTemp =
                  typeof selectedUnit.climateState?.temperature === "number"
                    ? selectedUnit.climateState.temperature
                    : null;
                const lowLimit = editComfort.targetTempC - editComfort.deviationC;
                const highLimit = editComfort.targetTempC + editComfort.deviationC;
                const saveComfort = (next: RemoteComfortClimateConfig, msg: string) => {
                  setEditComfort(next);
                  void runAction(msg, async () => {
                    await callFn("updateUnitComfortClimate", {
                      propertyId: selectedPropId,
                      unitId: selectedUnit.id,
                      enabled: next.enabled,
                      targetTempC: next.targetTempC,
                      deviationC: next.deviationC,
                      offDelayMinutes: next.offDelayMinutes,
                    });
                  });
                };
                const lastCheckStr =
                  typeof selectedUnit.comfortClimate?.lastCheckAtMs === "number"
                    ? new Date(selectedUnit.comfortClimate.lastCheckAtMs).toLocaleTimeString(
                        "tr-TR",
                        { hour: "2-digit", minute: "2-digit" }
                      )
                    : null;
                const nextCheckStr =
                  typeof selectedUnit.comfortClimate?.lastCheckAtMs === "number"
                    ? new Date(
                        selectedUnit.comfortClimate.lastCheckAtMs + 60 * 60 * 1000
                      ).toLocaleTimeString("tr-TR", { hour: "2-digit", minute: "2-digit" })
                    : null;

                return (
                  <div className="space-y-4">
                    {/* Top Enable Toggle + Live Room Summary */}
                    <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#C0DD97] bg-[#EAF3DE]/70 p-4">
                      <div className="min-w-0">
                        <div className="text-[11px] font-semibold uppercase tracking-wider text-[#2E590C]">
                          Konfor İklimlendirme (Saatlik Otomatik Kontrol)
                        </div>
                        <p className="mt-0.5 text-xs text-[#2C2C1A]">
                          Her saatte 1 kez hub sıcaklık sensörünü kontrol eder; ideal dereceden sapma varsa klimayı çalıştırır ve hedefe gelince kapatır.
                        </p>
                      </div>
                      <button
                        type="button"
                        role="switch"
                        aria-checked={editComfort.enabled}
                        disabled={busy}
                        onClick={() =>
                          saveComfort(
                            { ...editComfort, enabled: !editComfort.enabled },
                            !editComfort.enabled
                              ? `Konfor İklimlendirme aktif edildi (${editComfort.targetTempC}°C ±${editComfort.deviationC}°C).`
                              : "Konfor İklimlendirme kapatıldı."
                          )
                        }
                        className="inline-flex min-h-[44px] shrink-0 items-center justify-center cursor-pointer disabled:opacity-50"
                      >
                        <span
                          className={`relative inline-flex h-[36px] w-[82px] items-center rounded-full border p-1 transition-colors duration-200 ${
                            editComfort.enabled
                              ? "border-[#2E590C] bg-[#3B6D11]"
                              : "border-[#B8B2A0] bg-[#9C9482]"
                          }`}
                        >
                          <span
                            className={`pointer-events-none absolute left-2.5 text-[10px] font-extrabold tracking-wider text-white transition-opacity ${
                              editComfort.enabled ? "opacity-100" : "opacity-0"
                            }`}
                          >
                            AÇIK
                          </span>
                          <span
                            className={`pointer-events-none absolute right-2 text-[10px] font-extrabold tracking-wider text-white transition-opacity ${
                              editComfort.enabled ? "opacity-0" : "opacity-100"
                            }`}
                          >
                            KAPALI
                          </span>
                          <span
                            aria-hidden="true"
                            className={`inline-flex h-[26px] w-[26px] transform items-center justify-center rounded-full bg-white shadow-sm transition-transform duration-200 ${
                              editComfort.enabled ? "translate-x-[46px]" : "translate-x-0"
                            }`}
                          />
                        </span>
                      </button>
                    </div>

                    {/* 1. İdeal Oda Sıcaklığı (Stepper + Quick Chips, ZERO keyboard!) */}
                    <div className="space-y-3 rounded-xl border border-[#C8C4B0]/70 bg-[#F6F1E8]/60 p-4">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="text-[11px] font-semibold uppercase tracking-wider text-[#6B6B55]">
                          1. İdeal Oda Sıcaklığı
                        </span>
                        {liveTemp !== null && (
                          <span className="rounded-md bg-white px-2 py-0.5 text-[11px] font-semibold text-[#2C2C1A] border border-[#C8C4B0]/60">
                            Şu an oda: {liveTemp.toFixed(1)}°C
                          </span>
                        )}
                      </div>

                      <div className="flex items-center justify-center gap-4">
                        <button
                          type="button"
                          aria-label="İdeal sıcaklığı 1 derece düşür"
                          onClick={() =>
                            setEditComfort((prev) => ({
                              ...prev,
                              targetTempC: Math.max(16, prev.targetTempC - 1),
                            }))
                          }
                          className="inline-flex h-[52px] w-[52px] items-center justify-center rounded-full border border-[#C8C4B0] bg-white text-2xl font-bold text-[#2C2C1A] shadow-xs active:scale-95 cursor-pointer"
                        >
                          −
                        </button>
                        <div className="min-w-[110px] text-center">
                          <div className="text-4xl font-extrabold tracking-tight text-[#1F4A2E]">
                            {editComfort.targetTempC}°C
                          </div>
                          <div className="text-[11px] font-medium text-[#6B6B55]">
                            İdeal hedef sıcaklık
                          </div>
                        </div>
                        <button
                          type="button"
                          aria-label="İdeal sıcaklığı 1 derece yükselt"
                          onClick={() =>
                            setEditComfort((prev) => ({
                              ...prev,
                              targetTempC: Math.min(30, prev.targetTempC + 1),
                            }))
                          }
                          className="inline-flex h-[52px] w-[52px] items-center justify-center rounded-full border border-[#C8C4B0] bg-white text-2xl font-bold text-[#2C2C1A] shadow-xs active:scale-95 cursor-pointer"
                        >
                          +
                        </button>
                      </div>

                      <div className="grid grid-cols-5 gap-1.5 sm:grid-cols-9">
                        {[19, 20, 21, 22, 23, 24, 25, 26, 27].map((deg) => (
                          <button
                            key={deg}
                            type="button"
                            onClick={() =>
                              setEditComfort((prev) => ({ ...prev, targetTempC: deg }))
                            }
                            className={`min-h-[44px] rounded-xl border text-xs font-bold transition active:scale-95 cursor-pointer ${
                              editComfort.targetTempC === deg
                                ? "border-[#3B6D11] bg-[#3B6D11] text-white shadow-xs"
                                : "border-[#C8C4B0] bg-white text-[#2C2C1A] hover:bg-[#EAF3DE]"
                            }`}
                          >
                            {deg}°
                          </button>
                        ))}
                      </div>
                    </div>

                    {/* 2. Sapma Toleransı (±1°C / ±2°C) */}
                    <div className="space-y-2.5 rounded-xl border border-[#C8C4B0]/70 bg-[#F6F1E8]/60 p-4">
                      <div className="text-[11px] font-semibold uppercase tracking-wider text-[#6B6B55]">
                        2. İdeal Sıcaklıktan Sapma Seçeneği
                      </div>
                      <div className="grid grid-cols-2 gap-2">
                        {([1, 2] as const).map((dev) => (
                          <button
                            key={dev}
                            type="button"
                            onClick={() =>
                              setEditComfort((prev) => ({ ...prev, deviationC: dev }))
                            }
                            className={`min-h-[54px] rounded-xl border px-3 py-2 text-center transition active:scale-[0.98] cursor-pointer ${
                              editComfort.deviationC === dev
                                ? "border-[#3B6D11] bg-[#3B6D11] text-white shadow-xs"
                                : "border-[#C8C4B0] bg-white text-[#2C2C1A] hover:bg-[#EAF3DE]"
                            }`}
                          >
                            <div className="text-sm font-bold">±{dev}°C Sapma</div>
                            <div className="text-[10.5px] opacity-85">
                              {editComfort.targetTempC - dev}°C altı ·{" "}
                              {editComfort.targetTempC + dev}°C üstü
                            </div>
                          </button>
                        ))}
                      </div>
                      <div className="rounded-lg border border-[#C0DD97]/80 bg-[#EAF3DE]/70 px-3 py-2 text-[11.5px] font-medium text-[#2E590C]">
                        Oda <strong>{lowLimit}°C veya altına</strong> düşerse klima{" "}
                        <strong>Isıtma ({editComfort.targetTempC}°C)</strong> ·{" "}
                        <strong>{highLimit}°C veya üstüne</strong> çıkarsa klima{" "}
                        <strong>Soğutma ({editComfort.targetTempC}°C)</strong> modunda çalışır.
                      </div>
                    </div>

                    {/* 3. İdeal Sıcaklığa Gelince Kapatma Süresi */}
                    <div className="space-y-2.5 rounded-xl border border-[#C8C4B0]/70 bg-[#F6F1E8]/60 p-4">
                      <div className="text-[11px] font-semibold uppercase tracking-wider text-[#6B6B55]">
                        3. İdeal Sıcaklığa Gelince Klimayı Kapat
                      </div>
                      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                        {(
                          [
                            [0, "Hemen Kapat", "Ulaşınca anında"],
                            [10, "10 dk Sonra", "Ulaştıktan +10 dk"],
                            [20, "20 dk Sonra", "Ulaştıktan +20 dk"],
                            [30, "30 dk Sonra", "Ulaştıktan +30 dk"],
                          ] as const
                        ).map(([mins, title, sub]) => (
                          <button
                            key={mins}
                            type="button"
                            onClick={() =>
                              setEditComfort((prev) => ({ ...prev, offDelayMinutes: mins }))
                            }
                            className={`min-h-[54px] rounded-xl border px-2.5 py-2 text-center transition active:scale-[0.98] cursor-pointer ${
                              editComfort.offDelayMinutes === mins
                                ? "border-[#3B6D11] bg-[#3B6D11] text-white shadow-xs"
                                : "border-[#C8C4B0] bg-white text-[#2C2C1A] hover:bg-[#EAF3DE]"
                            }`}
                          >
                            <div className="text-xs font-bold">{title}</div>
                            <div className="text-[10px] opacity-85">{sub}</div>
                          </button>
                        ))}
                      </div>
                    </div>

                    {/* Save Button */}
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() =>
                        saveComfort(
                          editComfort,
                          `Konfor İklimlendirme kaydedildi (${editComfort.targetTempC}°C ±${editComfort.deviationC}°C · ${
                            editComfort.offDelayMinutes === 0
                              ? "hemen kapat"
                              : `${editComfort.offDelayMinutes} dk sonra kapat`
                          }).`
                        )
                      }
                      className="comus-btn-primary min-h-[48px] w-full text-sm font-semibold"
                    >
                      Konfor Ayarlarını Kaydet
                    </button>

                    {/* Status Card */}
                    {(lastCheckStr || selectedUnit.comfortClimate?.lastActionReason) && (
                      <div className="space-y-1 rounded-xl border border-[#C8C4B0]/70 bg-[#FFFCFA] p-3 text-xs text-[#2C2C1A]">
                        {selectedUnit.comfortClimate?.lastActionReason && (
                          <div className="font-medium text-[#2E590C]">
                            {selectedUnit.comfortClimate.lastActionReason}
                          </div>
                        )}
                        <div className="text-[11px] text-[#6B6B55]">
                          {lastCheckStr ? `Son saatlik kontrol: ${lastCheckStr}` : ""}
                          {lastCheckStr && nextCheckStr ? " · " : ""}
                          {nextCheckStr ? `Sonraki kontrol: ${nextCheckStr}` : ""}
                        </div>
                      </div>
                    )}
                  </div>
                );
              })()}

              {/* TAB 2: Scenarios & Xiaomi BLE Sensors */}
              {detailTab === "scenarios" && (
                <div className="space-y-4">
                  <div className="space-y-3 rounded-xl border border-[#C8C4B0]/70 bg-[#F6F1E8]/60 p-4">
                    <div className="text-[11px] font-semibold uppercase tracking-wider text-[#6B6B55]">
                      Yeni Koşullu Senaryo (EĞER → O ZAMAN)
                    </div>
                    <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                      <input
                        type="text"
                        placeholder="Senaryo adı (isteğe bağlı — boş bırakırsanız otomatik yazılır)"
                        value={scName}
                        onChange={(e) => setScName(e.target.value)}
                        className="comus-input min-h-[44px] sm:col-span-2"
                      />
                      <select
                        value={scTrigger}
                        onChange={(e) => {
                          const nextTrigger = e.target.value as RemoteScenario["triggerType"];
                          setScTrigger(nextTrigger);
                          if (nextTrigger === "temp_below") {
                            setScThresholdText("20");
                            setScActionMode("heat");
                            if (scAction === "ac_off") setScAction("ac_set");
                            setScActionTempText(
                              String(Math.min(Math.max(24, editHvac.minTempC), editHvac.maxTempC))
                            );
                          } else if (nextTrigger === "temp_above") {
                            setScThresholdText("26");
                            setScActionMode("cool");
                            setScActionTempText(
                              String(Math.min(Math.max(22, editHvac.minTempC), editHvac.maxTempC))
                            );
                          } else if (nextTrigger === "humidity_above") {
                            setScThresholdText("70");
                          } else if (nextTrigger === "unoccupied_timeout") {
                            setScThresholdText("45");
                          }
                        }}
                        className="comus-input min-h-[44px]"
                      >
                        <option value="door_open">Kapı / Pencere Açılırsa</option>
                        <option value="door_closed">Kapı / Pencere Kapanırsa</option>
                        <option value="light_dark">Ortam Karanlık Olursa (Işık Sensörü)</option>
                        <option value="light_dim">Ortam Loş Olursa (Işık Sensörü)</option>
                        <option value="light_bright">Ortam Aydınlık Olursa (Işık Sensörü)</option>
                        <option value="temp_above">Sıcaklık Üzerine Çıkarsa (°C)</option>
                        <option value="temp_below">Sıcaklık Altına Düşerse (°C)</option>
                        <option value="humidity_above">Nem Üzerine Çıkarsa (%)</option>
                        <option value="unoccupied_timeout">Boş Oda Süresi Dolunca (dk)</option>
                      </select>
                      {["temp_above", "temp_below", "humidity_above", "unoccupied_timeout"].includes(scTrigger) ? (
                        <div className="flex flex-col gap-1">
                          <label className="text-[10.5px] font-semibold text-[#6B6B55]">
                            {scTrigger === "temp_below"
                              ? "Eşik Sıcaklık (°C altı)"
                              : scTrigger === "temp_above"
                                ? "Eşik Sıcaklık (°C üstü)"
                                : scTrigger === "humidity_above"
                                  ? "Eşik Nem (%)"
                                  : "Süre (dakika)"}
                          </label>
                          <input
                            type="text"
                            inputMode="decimal"
                            value={scThresholdText}
                            onChange={(e) => setScThresholdText(e.target.value)}
                            placeholder={scTrigger === "temp_below" ? "20" : "26"}
                            className="comus-input min-h-[44px]"
                          />
                        </div>
                      ) : bleSensors.length > 0 ? (
                        <select
                          value={scSensorMac}
                          onChange={(e) => setScSensorMac(e.target.value)}
                          className="comus-input min-h-[44px]"
                        >
                          <option value="">Tüm Sensörler (Herhangi biri)</option>
                          {bleSensors.map((s) => {
                            const roleMeta = BLE_SENSOR_ROLES.find(
                              (r) => r.id === (s.role || "balcony_window")
                            );
                            return (
                              <option key={s.id} value={s.id}>
                                {s.name || s.id} ({roleMeta?.badge || "Sensör"})
                              </option>
                            );
                          })}
                        </select>
                      ) : (
                        <div className="flex min-h-[44px] items-center rounded-lg border border-dashed border-[#C8C4B0] bg-[#FFFCFA] px-3 text-xs text-[#6B6B55]">
                          Sensör değişiminde anında tetiklenir
                        </div>
                      )}
                      <select
                        value={scAction}
                        onChange={(e) => {
                          const next = e.target.value as RemoteScenario["actionType"];
                          setScAction(next);
                          if (next === "ac_set") {
                            setScActionMode(scTrigger === "temp_below" ? "heat" : "cool");
                          }
                          if (
                            (next === "custom_device_on" || next === "custom_device_off") &&
                            !scActionCustomDeviceId &&
                            selectedUnit.customDevices?.[0]
                          ) {
                            setScActionCustomDeviceId(selectedUnit.customDevices[0].id);
                          }
                        }}
                        className="comus-input min-h-[44px]"
                      >
                        <option value="ac_off">Klimayı Kapat</option>
                        <option value="ac_set">Klimayı Hedef Dereceye Ayarla</option>
                        <option value="tv_off">TV&apos;yi Kapat</option>
                        <option value="custom_device_on">Özel Cihazı Aç (IR Röle / Aydınlatma / Panjur…)</option>
                        <option value="custom_device_off">Özel Cihazı Kapa (IR Röle / Aydınlatma / Panjur…)</option>
                        <option value="notify_manager">Yöneticiye Bildirim Gönder</option>
                      </select>
                      {scAction === "ac_set" && (
                        <>
                          <div className="flex flex-col gap-1">
                            <label className="text-[10.5px] font-semibold text-[#6B6B55]">
                              Klima Modu
                            </label>
                            <select
                              value={scActionMode}
                              onChange={(e) =>
                                setScActionMode(e.target.value as "cool" | "heat" | "auto")
                              }
                              className="comus-input min-h-[44px]"
                            >
                              <option value="heat">Isıtma (Heat)</option>
                              <option value="cool">Soğutma (Cool)</option>
                              <option value="auto">Otomatik (Auto)</option>
                            </select>
                          </div>
                          <div className="flex flex-col gap-1">
                            <label className="text-[10.5px] font-semibold text-[#6B6B55]">
                              Hedef Derece ({editHvac.minTempC}–{editHvac.maxTempC}°C)
                            </label>
                            <input
                              type="text"
                              inputMode="numeric"
                              value={scActionTempText}
                              onChange={(e) => setScActionTempText(e.target.value)}
                              placeholder="24"
                              className="comus-input min-h-[44px]"
                            />
                          </div>
                        </>
                      )}
                      {(scAction === "custom_device_on" || scAction === "custom_device_off") && (
                        <select
                          value={scActionCustomDeviceId}
                          onChange={(e) => setScActionCustomDeviceId(e.target.value)}
                          className="comus-input min-h-[44px]"
                        >
                          <option value="">Cihaz seçin…</option>
                          {(selectedUnit.customDevices || []).map((d) => (
                            <option key={d.id} value={d.id}>
                              {d.name}
                            </option>
                          ))}
                        </select>
                      )}
                    </div>
                    <button
                      type="button"
                      disabled={
                        busy ||
                        ((scAction === "custom_device_on" || scAction === "custom_device_off") &&
                          !scActionCustomDeviceId)
                      }
                      onClick={() => {
                        const needsThreshold = [
                          "temp_above",
                          "temp_below",
                          "humidity_above",
                          "unoccupied_timeout",
                        ].includes(scTrigger);
                        const parsedThreshold = needsThreshold
                          ? Number(scThresholdText.replace(",", "."))
                          : 0;
                        if (needsThreshold && !Number.isFinite(parsedThreshold)) {
                          toast.error("Geçerli bir eşik değeri girin (örn. 20).");
                          return;
                        }
                        const parsedActionTemp =
                          scAction === "ac_set"
                            ? Math.min(
                                Math.max(Math.round(Number(scActionTempText.replace(",", "."))), 16),
                                30
                              )
                            : null;
                        if (scAction === "ac_set" && !Number.isFinite(parsedActionTemp)) {
                          toast.error("Hedef klima derecesini 16–30°C arasında girin.");
                          return;
                        }
                        const modeTr =
                          scActionMode === "heat"
                            ? "Isıtma"
                            : scActionMode === "cool"
                              ? "Soğutma"
                              : "Otomatik";
                        const autoName =
                          scTrigger === "temp_below"
                            ? `Sıcaklık ${parsedThreshold}°C altı → ${
                                scAction === "ac_set"
                                  ? `Klima ${modeTr} ${parsedActionTemp}°C`
                                  : "Aksiyon"
                              }`
                            : scTrigger === "temp_above"
                              ? `Sıcaklık ${parsedThreshold}°C üstü → ${
                                  scAction === "ac_set"
                                    ? `Klima ${modeTr} ${parsedActionTemp}°C`
                                    : "Aksiyon"
                                }`
                              : scTrigger === "door_open"
                                ? "Kapı/Pencere Açık Senaryosu"
                                : scTrigger === "light_dark"
                                  ? `${scSensorMac ? `${bleSensors.find((b) => b.id === scSensorMac)?.name || scSensorMac} · ` : ""}Karanlık Ortam Senaryosu`
                                  : scTrigger === "light_dim"
                                    ? `${scSensorMac ? `${bleSensors.find((b) => b.id === scSensorMac)?.name || scSensorMac} · ` : ""}Loş Işık Senaryosu`
                                    : scTrigger === "light_bright"
                                      ? `${scSensorMac ? `${bleSensors.find((b) => b.id === scSensorMac)?.name || scSensorMac} · ` : ""}Aydınlık Ortam Senaryosu`
                                      : "Otonom Senaryo";
                        const finalName = scName.trim() || autoName;
                        void runAction("Senaryo kaydedildi.", async () => {
                          await callFn("upsertUnitScenario", {
                            propertyId: selectedPropId,
                            unitId: selectedUnit.id,
                            name: finalName,
                            enabled: true,
                            triggerType: scTrigger,
                            thresholdValue: parsedThreshold,
                            sensorMac:
                              ["door_open", "door_closed", "light_dark", "light_dim", "light_bright"].includes(scTrigger) &&
                              scSensorMac
                                ? scSensorMac
                                : null,
                            actionType: scAction,
                            actionTempC: parsedActionTemp,
                            actionMode: scAction === "ac_set" ? scActionMode : null,
                            actionCustomDeviceId:
                              scAction === "custom_device_on" || scAction === "custom_device_off"
                                ? scActionCustomDeviceId
                                : null,
                          });
                          setScName("");
                        });
                      }}
                      className="comus-btn-primary min-h-[44px]"
                    >
                      Senaryoyu Kaydet
                    </button>
                  </div>

                  <div className="space-y-2">
                    {scenarios.map((sc) => {
                      const sensorNameLabel = sc.sensorMac
                        ? bleSensors.find((b) => b.id === sc.sensorMac)?.name || sc.sensorMac
                        : null;
                      const customDevName = sc.actionCustomDeviceId
                        ? (selectedUnit.customDevices || []).find(
                            (d) => d.id === sc.actionCustomDeviceId
                          )?.name || "Özel Cihaz"
                        : "Özel Cihaz";
                      const trigLabel =
                        sc.triggerType === "temp_below"
                          ? `Ortam sıcaklığı ${sc.thresholdValue}°C altına düşerse`
                          : sc.triggerType === "temp_above"
                            ? `Ortam sıcaklığı ${sc.thresholdValue}°C üzerine çıkarsa`
                            : sc.triggerType === "humidity_above"
                              ? `Ortam nemi %${sc.thresholdValue} üzerine çıkarsa`
                              : sc.triggerType === "unoccupied_timeout"
                                ? `Oda ${sc.thresholdValue} dk boş kalırsa`
                                : sc.triggerType === "door_open"
                                  ? `${sensorNameLabel || "Kapı / Pencere"} açılırsa`
                                  : sc.triggerType === "door_closed"
                                    ? `${sensorNameLabel || "Kapı / Pencere"} kapanırsa`
                                    : sc.triggerType === "light_dark"
                                      ? `${sensorNameLabel ? `${sensorNameLabel}: ` : ""}Ortam karanlık olursa`
                                      : sc.triggerType === "light_dim"
                                        ? `${sensorNameLabel ? `${sensorNameLabel}: ` : ""}Ortam loş olursa`
                                        : sc.triggerType === "light_bright"
                                          ? `${sensorNameLabel ? `${sensorNameLabel}: ` : ""}Ortam aydınlık olursa`
                                          : sc.triggerType;
                      const actLabel =
                        sc.actionType === "ac_set"
                          ? `Klimayı ${
                              sc.actionMode === "heat"
                                ? "Isıtma"
                                : sc.actionMode === "auto"
                                  ? "Otomatik"
                                  : "Soğutma"
                            } modunda ${sc.actionTempC ?? 23}°C'ye ayarla`
                          : sc.actionType === "ac_off"
                            ? "Klimayı Kapat (3x garantili IR)"
                            : sc.actionType === "tv_off"
                              ? "TV'yi Kapat"
                              : sc.actionType === "custom_device_on"
                                ? `${customDevName} → Aç`
                                : sc.actionType === "custom_device_off"
                                  ? `${customDevName} → Kapa`
                                  : sc.actionType === "notify_manager"
                                    ? "Yöneticiye Bildirim Gönder"
                                    : sc.actionType;
                      return (
                        <div
                          key={sc.id}
                          className="flex items-start justify-between gap-2 rounded-xl border border-[#C8C4B0]/80 bg-[#FFFCFA] p-3"
                        >
                          <div className="min-w-0 flex-1 space-y-1.5">
                            <div className="flex flex-wrap items-center gap-1.5">
                              <span className="truncate text-sm font-semibold text-[#2C2C1A]">
                                {sc.name}
                              </span>
                              <span
                                className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${
                                  sc.enabled
                                    ? "bg-[#EAF3DE] text-[#2E590C]"
                                    : "bg-[#EFE9DC] text-[#6B6B55]"
                                }`}
                              >
                                {sc.enabled ? "Aktif" : "Pasif"}
                              </span>
                            </div>
                            <div className="flex flex-col gap-1 text-xs">
                              <div className="flex flex-wrap items-center gap-1.5">
                                <span className="shrink-0 rounded bg-[#EDF2FA] px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-wider text-[#2C3E66]">
                                  EĞER
                                </span>
                                <span className="font-medium text-[#2C2C1A]">{trigLabel}</span>
                              </div>
                              <div className="flex flex-wrap items-center gap-1.5">
                                <span className="shrink-0 rounded bg-[#EAF3DE] px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-wider text-[#2E590C]">
                                  O ZAMAN
                                </span>
                                <span className="font-medium text-[#2E590C]">{actLabel}</span>
                              </div>
                            </div>
                          </div>
                          <button
                            type="button"
                            aria-label="Senaryoyu sil"
                            onClick={() =>
                              void runAction("Senaryo silindi.", async () => {
                                await callFn("deleteUnitScenario", {
                                  propertyId: selectedPropId,
                                  unitId: selectedUnit.id,
                                  scenarioId: sc.id,
                                });
                              })
                            }
                            className="inline-flex min-h-[44px] min-w-[44px] shrink-0 items-center justify-center rounded-lg text-[#B91C1C] hover:bg-[#FEF2F2]"
                          >
                            <Trash2 className="h-4 w-4" />
                          </button>
                        </div>
                      );
                    })}
                  </div>

                  {/* BLE Multi-Sensor Section (BTHome v2 1-Click + Xiaomi BLE · Balkon/Pencere + Hane Giriş Kapısı) */}
                  <div className="space-y-3 rounded-xl border border-[#C8C4B0]/70 bg-[#F6F1E8]/60 p-4">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <div className="text-[11px] font-semibold uppercase tracking-wider text-[#6B6B55]">
                          Kapı / Pencere &amp; Ortam Sensörleri (BTHome v2 · Xiaomi BLE · {bleSensors.length} Eşli)
                        </div>
                        <p className="mt-0.5 text-[11px] text-[#6B6B55]">
                          <strong>BTHome v2</strong> sensörler (Shelly BLU Door/Window vb.) hiçbir uygulama veya BindKey gerektirmeden <strong>1 tıkla</strong> eklenir. Balkon/pencere sensörleri klima kısıtı uygular; <strong>Hane Giriş Kapısı</strong> sensörü klimayı kapatmadan Check-In / Check-Out takibi yapar.
                        </p>
                      </div>
                    </div>

                    {selectedUnit.entranceSummary && (
                      <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[#B8C7E0] bg-[#EDF2FA] px-3 py-2.5 text-xs text-[#2C3E66]">
                        <div className="flex items-center gap-2 font-semibold">
                          <KeyRound className="h-4 w-4 shrink-0" />
                          <span>
                            {selectedUnit.entranceSummary.sensorName} (Check-In / Out Takibi):{" "}
                            {selectedUnit.entranceSummary.state === "closed" ? "Kapalı" : "Açık"}
                          </span>
                        </div>
                        <div className="text-[11px]">
                          Toplam {selectedUnit.entranceSummary.openCount} giriş/çıkış
                          {formatShortTime(selectedUnit.entranceSummary.lastOpenedAt)
                            ? ` · Son açılış: ${formatShortTime(selectedUnit.entranceSummary.lastOpenedAt)}`
                            : ""}
                          {formatShortTime(selectedUnit.entranceSummary.lastClosedAt)
                            ? ` · Son kapanış: ${formatShortTime(selectedUnit.entranceSummary.lastClosedAt)}`
                            : ""}
                        </div>
                      </div>
                    )}

                    {liveHubDoc?.nearbyBleSensors && liveHubDoc.nearbyBleSensors.length > 0 && (() => {
                      const pairedNearby = liveHubDoc.nearbyBleSensors.filter((b) =>
                        bleSensors.some((s) => s.id === b.mac)
                      );
                      const otherNearby = liveHubDoc.nearbyBleSensors.filter(
                        (b) => !bleSensors.some((s) => s.id === b.mac)
                      );
                      return (
                        <div className="space-y-2 rounded-lg border border-[#C0DD97] bg-[#EAF3DE]/60 p-2.5">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <div className="text-[10px] font-semibold uppercase tracking-wider text-[#3B6D11]">
                              {pairedNearby.length > 0
                                ? `Hub ile Eşli BLE Cihazı (${pairedNearby.length})`
                                : "Yakındaki BLE Cihazları"}
                            </div>
                            {otherNearby.length > 0 && (
                              <button
                                type="button"
                                onClick={() => setShowOtherBleDevices((v) => !v)}
                                className="inline-flex min-h-[36px] items-center gap-1 rounded-lg border border-[#3B6D11]/35 bg-white px-2.5 text-[11px] font-semibold text-[#2E590C] hover:bg-[#EAF3DE] transition"
                              >
                                <span>
                                  {showOtherBleDevices
                                    ? "Diğer Cihazları Gizle"
                                    : `Diğer Cihazları Göster (${otherNearby.length})`}
                                </span>
                              </button>
                            )}
                          </div>

                          {pairedNearby.length > 0 && (
                            <div className="flex flex-wrap gap-2">
                              {pairedNearby.map((b) => {
                                const pairedMeta = bleSensors.find((s) => s.id === b.mac);
                                return (
                                  <div
                                    key={b.mac}
                                    className="inline-flex min-h-[40px] flex-wrap items-center gap-1.5 rounded-lg border border-[#3B6D11] bg-[#EAF3DE] px-2.5 py-1 text-[11px] font-medium text-[#3B6D11]"
                                  >
                                    <span className="font-semibold">
                                      {pairedMeta?.name || b.name || b.mac}
                                    </span>
                                    <span className="font-mono text-[10px] opacity-85">{b.mac}</span>
                                    <span className="font-semibold">· Eşli</span>
                                    <span className="text-[10px] text-[#2E590C]">{b.rssi} dBm</span>
                                  </div>
                                );
                              })}
                            </div>
                          )}

                          {showOtherBleDevices && otherNearby.length > 0 && (
                            <div className="space-y-1.5 border-t border-[#C0DD97] pt-2">
                              <div className="text-[10px] font-semibold uppercase tracking-wider text-[#6B6B55]">
                                Diğer Algılanan BLE Cihazları (BTHome sensörleri 1 tıkla ekleyin)
                              </div>
                              <div className="flex flex-wrap gap-2">
                                {otherNearby.map((b) => {
                                  const isBthome =
                                    b.protocol === "bthome" || b.requiresBindkey === false;
                                  return (
                                    <div
                                      key={b.mac}
                                      className="inline-flex min-h-[44px] flex-wrap items-center gap-1.5 rounded-lg border border-[#C0DD97] bg-white px-2.5 py-1.5 text-[11px] font-medium text-[#2C2C1A] transition"
                                    >
                                      <button
                                        type="button"
                                        onClick={() => {
                                          setSensorMac(b.mac);
                                          if (isBthome) setSensorProtocol("bthome");
                                        }}
                                        className="inline-flex min-h-[32px] items-center gap-1.5 text-left"
                                      >
                                        <span className="font-mono">{b.mac}</span>
                                        {b.name && <span className="text-[#3B6D11]">· {b.name}</span>}
                                        {isBthome && (
                                          <span className="rounded bg-[#EAF3DE] px-1.5 py-0.5 text-[10px] font-semibold text-[#2E590C]">
                                            BTHome · Şifresiz
                                          </span>
                                        )}
                                        <span className="text-[10px] text-[#6B6B55]">{b.rssi} dBm</span>
                                      </button>
                                      {selectedUnit.hubMac && (
                                        <button
                                          type="button"
                                          disabled={busy}
                                          onClick={() =>
                                            void runAction(
                                              `${b.name || b.mac} (BTHome v2) 1 tıkla hub'a bağlandı.`,
                                              async () => {
                                                const defaultLabel =
                                                  sensorName.trim() ||
                                                  BLE_SENSOR_ROLES.find((r) => r.id === sensorRole)
                                                    ?.defaultName ||
                                                  "Balkon / Pencere";
                                                await callFn("setXiaomiSensorBindkey", {
                                                  propertyId: selectedPropId,
                                                  unitId: selectedUnit.id,
                                                  sensorMac: b.mac,
                                                  protocol: "bthome",
                                                  bindkey: "",
                                                  sensorName: defaultLabel,
                                                  location: defaultLabel,
                                                  role: sensorRole,
                                                });
                                              }
                                            )
                                          }
                                          className="inline-flex min-h-[34px] items-center gap-1 rounded-md bg-[#3B6D11] px-2.5 text-[11px] font-semibold text-white hover:bg-[#2F580D] disabled:opacity-50"
                                        >
                                          <Plus className="h-3.5 w-3.5" />
                                          <span>{isBthome ? "1 Tıkla Ekle" : "BTHome Ekle"}</span>
                                        </button>
                                      )}
                                    </div>
                                  );
                                })}
                              </div>
                            </div>
                          )}
                        </div>
                      );
                    })()}

                    {/* Protocol Toggle: BTHome v2 (Zero App / Zero BindKey) vs Xiaomi MiBeacon */}
                    <div className="grid grid-cols-2 gap-1.5 rounded-xl border border-[#D8D3C1] bg-[#EFEADF] p-1">
                      <button
                        type="button"
                        onClick={() => setSensorProtocol("bthome")}
                        className={`min-h-[44px] rounded-lg px-3 py-2 text-xs font-semibold transition ${
                          sensorProtocol === "bthome"
                            ? "bg-[#3B6D11] text-white shadow-sm"
                            : "text-[#4A4A38] hover:bg-white/60"
                        }`}
                      >
                        BTHome v2 (BindKey Yok)
                      </button>
                      <button
                        type="button"
                        onClick={() => setSensorProtocol("xiaomi")}
                        className={`min-h-[44px] rounded-lg px-3 py-2 text-xs font-semibold transition ${
                          sensorProtocol === "xiaomi"
                            ? "bg-[#3B6D11] text-white shadow-sm"
                            : "text-[#4A4A38] hover:bg-white/60"
                        }`}
                      >
                        Xiaomi (BindKey Gerekli)
                      </button>
                    </div>

                    <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                      <select
                        value={sensorRole}
                        onChange={(e) => {
                          const nextRole = e.target.value as BleSensorRole;
                          const prevRoleMeta = BLE_SENSOR_ROLES.find((r) => r.id === sensorRole);
                          const nextRoleMeta = BLE_SENSOR_ROLES.find((r) => r.id === nextRole);
                          setSensorRole(nextRole);
                          if (
                            nextRoleMeta &&
                            (!sensorName.trim() || sensorName.trim() === prevRoleMeta?.defaultName)
                          ) {
                            setSensorName(nextRoleMeta.defaultName);
                          }
                        }}
                        className="comus-input min-h-[44px]"
                      >
                        {BLE_SENSOR_ROLES.map((r) => (
                          <option key={r.id} value={r.id}>
                            {r.label}
                          </option>
                        ))}
                      </select>
                      <input
                        type="text"
                        placeholder={
                          BLE_SENSOR_ROLES.find((r) => r.id === sensorRole)?.defaultName ||
                          "Sensör adı"
                        }
                        value={sensorName}
                        onChange={(e) => setSensorName(e.target.value)}
                        className="comus-input min-h-[44px]"
                      />
                      <input
                        type="text"
                        placeholder={
                          sensorProtocol === "bthome"
                            ? "Sensör MAC (örn. B43522FD1A2B)"
                            : "Sensör MAC (E4AAECFADB59)"
                        }
                        value={sensorMac}
                        onChange={(e) => setSensorMac(e.target.value)}
                        className={`comus-input min-h-[44px] ${sensorProtocol === "bthome" ? "sm:col-span-2" : ""}`}
                      />
                      {sensorProtocol === "xiaomi" && (
                        <input
                          type="password"
                          placeholder="32-hex Bindkey"
                          value={sensorBindkey}
                          onChange={(e) => setSensorBindkey(e.target.value)}
                          className="comus-input min-h-[44px]"
                        />
                      )}
                    </div>

                    {sensorProtocol === "bthome" && (
                      <div className="rounded-lg border border-[#C0DD97] bg-[#EAF3DE]/60 px-3 py-2 text-[11px] font-medium text-[#2E590C]">
                        Shelly BLU Door/Window ve standart BTHome v2 sensörler için BindKey veya üretici uygulaması gerekmez — sensör pilini takıp MAC seçerek 1 tıkla bağlayın.
                      </div>
                    )}

                    <button
                      type="button"
                      disabled={
                        busy ||
                        !selectedUnit.hubMac ||
                        sensorMac.replace(/[^A-Fa-f0-9]/g, "").length < 12 ||
                        (sensorProtocol === "xiaomi" &&
                          sensorBindkey.replace(/[^A-Fa-f0-9]/g, "").length < 32)
                      }
                      onClick={() =>
                        void runAction(
                          sensorProtocol === "bthome"
                            ? "BTHome v2 sensörü 1 tıkla hub'a eşlendi (BindKey gerekmez)."
                            : "Xiaomi sensörü hub'a canlı olarak eşlendi.",
                          async () => {
                            await callFn("setXiaomiSensorBindkey", {
                              propertyId: selectedPropId,
                              unitId: selectedUnit.id,
                              sensorMac,
                              protocol: sensorProtocol,
                              bindkey: sensorProtocol === "xiaomi" ? sensorBindkey : "",
                              sensorName:
                                sensorName.trim() ||
                                BLE_SENSOR_ROLES.find((r) => r.id === sensorRole)?.defaultName ||
                                "Sensör",
                              location: sensorName.trim() || "Kapı / Pencere",
                              role: sensorRole,
                            });
                            setSensorMac("");
                            setSensorBindkey("");
                          }
                        )
                      }
                      className="comus-btn-primary min-h-[44px]"
                    >
                      <Plus className="h-4 w-4" />
                      <span>
                        {sensorProtocol === "bthome"
                          ? "BTHome Sensörü Hub'a Eşle"
                          : "Xiaomi Sensörü Hub'a Eşle"}
                      </span>
                    </button>
                    {bleSensors.length > 0 && (
                      <div className="space-y-2 pt-1">
                        {bleSensors.map((s) => {
                          const roleMeta = BLE_SENSOR_ROLES.find(
                            (r) => r.id === (s.role || "balcony_window")
                          );
                          const isEntrance = s.role === "entrance_door";
                          const isVasistas = s.role === "vasistas";
                          const isBthome = s.protocol === "bthome";
                          const isOpen = s.door === "open" || s.door === "left_open";
                          const lastTime = formatShortTime(s.lastDoorChangeAt);
                          const isEditing = editingSensorId === s.id;
                          return (
                            <div
                              key={s.id}
                              className={`rounded-xl border px-3 py-2 text-xs font-medium ${
                                isOpen
                                  ? "border-[#E6C4B0] bg-[#F3E3D8] text-[#9C4E24]"
                                  : isEntrance
                                    ? "border-[#B8C7E0] bg-[#EDF2FA] text-[#2C3E66]"
                                    : "border-[#C0DD97] bg-[#EAF3DE] text-[#3B6D11]"
                              }`}
                            >
                              {isEditing ? (
                                <form
                                  className="space-y-2 py-0.5"
                                  onSubmit={(e) => {
                                    e.preventDefault();
                                    const nextName = editingSensorName.trim();
                                    if (!nextName) return;
                                    void runAction(
                                      `${nextName} sensör bilgileri güncellendi.`,
                                      async () => {
                                        await callFn("updateBleSensor", {
                                          propertyId: selectedPropId,
                                          unitId: selectedUnit.id,
                                          sensorMac: s.id,
                                          sensorName: nextName,
                                          role: editingSensorRole,
                                        });
                                        setEditingSensorId(null);
                                      }
                                    );
                                  }}
                                >
                                  <div className="text-[10.5px] font-semibold uppercase tracking-wider opacity-80">
                                    Sensörü Düzenle · <span className="font-mono">{s.id}</span>
                                  </div>
                                  <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                                    <input
                                      type="text"
                                      required
                                      maxLength={80}
                                      value={editingSensorName}
                                      onChange={(e) => setEditingSensorName(e.target.value)}
                                      placeholder="Sensör adı"
                                      className="comus-input min-h-[44px] w-full bg-white text-[#2C2C1A]"
                                    />
                                    <select
                                      value={editingSensorRole}
                                      onChange={(e) =>
                                        setEditingSensorRole(e.target.value as BleSensorRole)
                                      }
                                      className="comus-input min-h-[44px] w-full bg-white text-[#2C2C1A]"
                                    >
                                      {BLE_SENSOR_ROLES.map((r) => (
                                        <option key={r.id} value={r.id}>
                                          {r.label}
                                        </option>
                                      ))}
                                    </select>
                                  </div>
                                  <div className="flex flex-wrap items-center gap-2">
                                    <button
                                      type="submit"
                                      disabled={busy || !editingSensorName.trim()}
                                      className="comus-btn-primary min-h-[44px] px-4 text-xs"
                                    >
                                      <Check className="h-3.5 w-3.5" />
                                      <span>Kaydet</span>
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => setEditingSensorId(null)}
                                      className="inline-flex min-h-[44px] items-center gap-1 rounded-lg border border-[#C8C4B0] bg-white px-4 text-xs font-semibold text-[#2C2C1A]"
                                    >
                                      <X className="h-3.5 w-3.5" />
                                      <span>İptal</span>
                                    </button>
                                  </div>
                                </form>
                              ) : (
                                <div className="flex items-center justify-between gap-2">
                                  <div className="min-w-0 space-y-0.5">
                                    <div className="flex flex-wrap items-center gap-1.5">
                                      {isEntrance ? (
                                        <KeyRound className="h-3.5 w-3.5 shrink-0" />
                                      ) : isOpen ? (
                                        <DoorOpen className="h-3.5 w-3.5 shrink-0" />
                                      ) : (
                                        <DoorClosed className="h-3.5 w-3.5 shrink-0" />
                                      )}
                                      <span className="font-semibold">{s.name || s.id}</span>
                                      <span className="rounded bg-white/75 px-1.5 py-0.5 text-[10px] font-semibold">
                                        {roleMeta?.badge || "Balkon / Pencere"}
                                      </span>
                                      <span className="rounded bg-white/75 px-1.5 py-0.5 text-[10px] font-semibold">
                                        {isBthome ? "BTHome v2" : "Xiaomi"}
                                      </span>
                                    </div>
                                    <div className="flex flex-wrap items-center gap-1.5 text-[11px] opacity-90">
                                      <span>
                                        {s.door === "closed"
                                          ? "Kapalı"
                                          : s.door === "left_open"
                                            ? "Uzun Açık"
                                            : "Açık"}
                                      </span>
                                      {s.light && (
                                        <span>
                                          ·{" "}
                                          {typeof s.illuminanceLux === "number"
                                            ? s.illuminanceLux <= 12
                                              ? `Karanlık (${s.illuminanceLux} lx)`
                                              : s.illuminanceLux < 50
                                                ? `Loş (${s.illuminanceLux} lx)`
                                                : `Aydınlık (${s.illuminanceLux} lx)`
                                            : s.light === "bright"
                                              ? "Aydınlık"
                                              : s.light === "dim"
                                                ? "Loş"
                                                : "Karanlık"}
                                        </span>
                                      )}
                                      {(isVasistas || (typeof s.tiltDeg === "number" && s.tiltDeg > 0)) && (
                                        <span className="font-semibold">
                                          · İvme / Eğim:{" "}
                                          {typeof s.tiltDeg === "number" ? `${s.tiltDeg}°` : "—"}
                                        </span>
                                      )}
                                      {lastTime && <span>· Son hareket {lastTime}</span>}
                                      {typeof s.battery === "number" && <span>· Pil %{s.battery}</span>}
                                    </div>
                                    {(() => {
                                      const h = getBleSignalHealth(s.rssi, s.lastSeen, nowMs, s.protocol);
                                      return (
                                        <div className="flex flex-wrap items-center gap-1.5 text-[10.5px] opacity-95">
                                          <SignalBars level={h.level} tone={h.tone} />
                                          <span className="font-semibold">
                                            BLE {h.label} ({h.range})
                                          </span>
                                          {typeof s.rssi === "number" && <span>· {s.rssi} dBm</span>}
                                          {h.ageLabel && <span>· {h.ageLabel}</span>}
                                        </div>
                                      );
                                    })()}
                                  </div>
                                  <div className="flex shrink-0 items-center gap-1">
                                    <button
                                      type="button"
                                      aria-label={`${s.name || s.id} sensörünü düzenle`}
                                      title="Sensörü düzenle"
                                      disabled={busy}
                                      onClick={() => {
                                        setEditingSensorId(s.id);
                                        setEditingSensorName(s.name || s.id);
                                        setEditingSensorRole((s.role || "balcony_window") as BleSensorRole);
                                      }}
                                      className="inline-flex min-h-[44px] min-w-[44px] shrink-0 items-center justify-center rounded-lg text-[#2C2C1A] hover:bg-white/75"
                                    >
                                      <Pencil className="h-4 w-4" />
                                    </button>
                                    <button
                                      type="button"
                                      aria-label={`${s.name || s.id} sensörünü kaldır`}
                                      title="Sensörü kaldır"
                                      disabled={busy}
                                      onClick={() =>
                                        setConfirmDelete({
                                          kind: "sensor",
                                          id: s.id,
                                          label: s.name || s.id,
                                        })
                                      }
                                      className="inline-flex min-h-[44px] min-w-[44px] shrink-0 items-center justify-center rounded-lg text-[#B91C1C] hover:bg-white/70"
                                    >
                                      <Trash2 className="h-4 w-4" />
                                    </button>
                                  </div>
                                </div>
                              )}
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>
                </div>
              )}

              {/* TAB: Cihaz Tanımla — Custom IR Devices & Physical Remote On/Off Signal Capture */}
              {detailTab === "devices" && (
                <div className="space-y-4">
                  {/* Live Hub IR Learning Indicator Banner */}
                  {liveHubDoc?.state?.irLearningMode && (
                    <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#C1622F] bg-[#FFF4EE] p-3.5">
                      <div className="flex items-center gap-2.5 text-xs font-semibold text-[#9C4E24]">
                        <Radio className="h-4 w-4 animate-pulse shrink-0" />
                        <span>
                          Hub IR Alıcısı Dinliyor ({liveHubDoc.irLearnTarget?.label || "Sinyal"}) — Fiziksel kumandanızı hub&apos;a doğrultup tuşa 1 kez basın…
                        </span>
                      </div>
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() =>
                          void runAction("Sinyal kayıt modu kapatıldı.", async () => {
                            await callFn("sendManagerCommand", {
                              propertyId: selectedPropId,
                              unitId: selectedUnit.id,
                              action: { type: "ir_learn_stop" },
                            });
                          })
                        }
                        className="inline-flex min-h-[38px] items-center gap-1 rounded-lg border border-[#C1622F]/40 bg-white px-3 text-xs font-semibold text-[#9C4E24]"
                      >
                        <X className="h-3.5 w-3.5" />
                        <span>İptal</span>
                      </button>
                    </div>
                  )}

                  {/* Step 1: Add New Custom Device */}
                  <div className="space-y-3 rounded-xl border border-[#C8C4B0]/70 bg-[#F6F1E8]/60 p-4">
                    <div>
                      <div className="text-[11px] font-semibold uppercase tracking-wider text-[#3B6D11]">
                        Yeni IR Cihaz Tanımla (Kütüphane Dışı Kumandalar)
                      </div>
                      <p className="mt-0.5 text-xs text-[#6B6B55]">
                        Cihaz türünü seçip adını belirleyin; ardından fiziksel kumandadan Aç ve Kapa sinyallerini hub&apos;a okutarak Misafir QR PWA kumandasına ekleyin.
                      </p>
                    </div>

                    <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                      {CUSTOM_DEVICE_TYPES.map((t) => (
                        <button
                          key={t.id}
                          type="button"
                          onClick={() => setNewCustomType(t.id)}
                          className={`flex min-h-[44px] items-center justify-center gap-1.5 rounded-xl border px-3 text-xs font-semibold transition ${
                            newCustomType === t.id
                              ? "border-[#3B6D11] bg-[#3B6D11] text-white shadow-xs"
                              : "border-[#C8C4B0] bg-[#FFFCFA] text-[#2C2C1A] hover:bg-[#EAF3DE]"
                          }`}
                        >
                          <CustomDeviceIcon type={t.id} className="h-4 w-4 shrink-0" />
                          <span className="truncate">{t.label}</span>
                        </button>
                      ))}
                    </div>

                    <ToggleLine
                      label="Tek Tuş (Aç / Kapa Aynı Tuş — Yukarı/Aşağı Anahtar)"
                      checked={newCustomSingleButton}
                      onChange={setNewCustomSingleButton}
                    />

                    <form
                      className="flex flex-col gap-2 sm:flex-row"
                      onSubmit={(e) => {
                        e.preventDefault();
                        if (!newCustomName.trim()) return;
                        void runAction("Özel cihaz eklendi. Şimdi kumanda sinyalini kaydedin.", async () => {
                          await callFn("upsertCustomDevice", {
                            propertyId: selectedPropId,
                            unitId: selectedUnit.id,
                            type: newCustomType,
                            name: newCustomName.trim(),
                            singleButton: newCustomSingleButton,
                          });
                          setNewCustomName("");
                        });
                      }}
                    >
                      <input
                        type="text"
                        required
                        maxLength={60}
                        placeholder={
                          CUSTOM_DEVICE_TYPES.find((t) => t.id === newCustomType)?.placeholder ||
                          "Cihaz adını girin…"
                        }
                        value={newCustomName}
                        onChange={(e) => setNewCustomName(e.target.value)}
                        className="comus-input min-h-[44px] flex-1"
                      />
                      <button
                        type="submit"
                        disabled={busy || !newCustomName.trim() || !selectedUnit.hubMac}
                        className="comus-btn-primary min-h-[44px] shrink-0"
                      >
                        <Plus className="h-4 w-4" />
                        <span>Cihaz Ekle</span>
                      </button>
                    </form>
                    {!selectedUnit.hubMac && (
                      <div className="text-xs text-[#9C4E24]">
                        Sinyal kaydetmek için önce bu birime bir IR Hub eşleyin.
                      </div>
                    )}
                  </div>

                  {/* Step 2: Defined Custom Devices List with 1-Tap On/Off Signal Capture */}
                  <div className="space-y-2.5">
                    {(selectedUnit.customDevices || []).length === 0 ? (
                      <div className="rounded-xl border border-dashed border-[#C8C4B0] bg-[#FFFCFA] p-6 text-center text-xs text-[#6B6B55]">
                        Bu birimde henüz özel IR cihaz tanımlanmadı. Yukarıdan TV, Klima, Vantilatör, Şömine, Panjur, Gölgelik veya Diğer seçerek ekleyebilirsiniz.
                      </div>
                    ) : (
                      (selectedUnit.customDevices || []).map((dev) => {
                        const typeMeta = CUSTOM_DEVICE_TYPES.find((t) => t.id === dev.type);
                        const hasOn = Boolean(dev.hasOnSignal || learnedIds.has(dev.onButtonId));
                        const hasOff = Boolean(dev.hasOffSignal || learnedIds.has(dev.offButtonId));
                        const learningOn =
                          Boolean(liveHubDoc?.state?.irLearningMode) &&
                          liveHubDoc?.irLearnTarget?.buttonName === dev.onButtonId;
                        const learningOff =
                          Boolean(liveHubDoc?.state?.irLearningMode) &&
                          liveHubDoc?.irLearnTarget?.buttonName === dev.offButtonId;

                        return (
                          <div
                            key={dev.id}
                            className="space-y-3 rounded-xl border border-[#C8C4B0]/80 bg-[#FFFCFA] p-4"
                          >
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <div className="flex min-w-0 items-center gap-2.5">
                                <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[#EAF3DE] text-[#3B6D11]">
                                  <CustomDeviceIcon type={dev.type} className="h-4 w-4" />
                                </span>
                                <div className="min-w-0">
                                  <div className="truncate text-sm font-semibold text-[#2C2C1A]">
                                    {dev.name}
                                  </div>
                                  <div className="flex flex-wrap items-center gap-1.5 text-[11px] text-[#6B6B55]">
                                    <span>{typeMeta?.label || "Cihaz"}</span>
                                    <span>·</span>
                                    {dev.singleButton ? (
                                      <span className={hasOn ? "font-medium text-[#3B6D11]" : "text-[#9C4E24]"}>
                                        {hasOn ? "Tek Tuş Sinyali Hazır (Yukarı/Aşağı Anahtar)" : "Tek Tuş Kayıtsız"}
                                      </span>
                                    ) : (
                                      <>
                                        <span className={hasOn ? "font-medium text-[#3B6D11]" : "text-[#9C4E24]"}>
                                          {hasOn ? "Aç Sinyali Hazır" : "Aç Kayıtsız"}
                                        </span>
                                        <span>·</span>
                                        <span className={hasOff ? "font-medium text-[#3B6D11]" : "text-[#9C4E24]"}>
                                          {hasOff ? "Kapa Sinyali Hazır" : "Kapa Kayıtsız"}
                                        </span>
                                      </>
                                    )}
                                  </div>
                                </div>
                              </div>

                              <div className="flex items-center gap-1.5">
                                <button
                                  type="button"
                                  disabled={busy}
                                  onClick={() =>
                                    void runAction(
                                      dev.singleButton
                                        ? `${dev.name} çift tuş (Aç/Kapa ayrı) moduna alındı.`
                                        : `${dev.name} tek tuş (yukarı/aşağı anahtar) moduna alındı.`,
                                      async () => {
                                        await callFn("upsertCustomDevice", {
                                          propertyId: selectedPropId,
                                          unitId: selectedUnit.id,
                                          deviceId: dev.id,
                                          type: dev.type,
                                          name: dev.name,
                                          singleButton: !dev.singleButton,
                                        });
                                      }
                                    )
                                  }
                                  className={`min-h-[38px] rounded-lg border px-2.5 text-[11px] font-semibold transition ${
                                    dev.singleButton
                                      ? "border-[#C0DD97] bg-[#EAF3DE] text-[#3B6D11]"
                                      : "border-[#C8C4B0] bg-[#F6F1E8] text-[#6B6B55]"
                                  }`}
                                >
                                  {dev.singleButton ? "Tek Tuş Anahtar ✓" : "Tek Tuş Yap"}
                                </button>
                                <button
                                  type="button"
                                  aria-label={`${dev.name} cihazını sil`}
                                  disabled={busy}
                                  onClick={() =>
                                    void runAction(`${dev.name} silindi.`, async () => {
                                      await callFn("deleteCustomDevice", {
                                        propertyId: selectedPropId,
                                        unitId: selectedUnit.id,
                                        deviceId: dev.id,
                                      });
                                    })
                                  }
                                  className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-lg text-[#B91C1C] hover:bg-[#FEF2F2]"
                                >
                                  <Trash2 className="h-4 w-4" />
                                </button>
                              </div>
                            </div>

                            <div className={`grid grid-cols-1 gap-2 ${dev.singleButton ? "" : "sm:grid-cols-2"}`}>
                              {/* ON (or Single Toggle) Signal Controls */}
                              <div className="flex items-center gap-2 rounded-xl border border-[#C8C4B0]/60 bg-[#F6F1E8]/70 p-2">
                                <button
                                  type="button"
                                  disabled={busy || !selectedUnit.hubMac}
                                  onClick={() =>
                                    void runAction(
                                      dev.singleButton
                                        ? `Hub "${dev.name} Aç/Kapa" tek tuşu için dinliyor. Fiziksel kumandadan tuşa basın.`
                                        : `Hub "${dev.name} Aç" sinyali için dinliyor. Fiziksel kumandadan AÇ tuşuna basın.`,
                                      async () => {
                                        await callFn("sendManagerCommand", {
                                          propertyId: selectedPropId,
                                          unitId: selectedUnit.id,
                                          action: {
                                            type: "ir_learn_start",
                                            buttonName: dev.onButtonId,
                                            category: typeMeta?.category || "other",
                                            label: dev.singleButton ? `${dev.name} Aç/Kapa` : `${dev.name} Aç`,
                                            customDeviceId: dev.id,
                                            customSlot: "on",
                                          },
                                        });
                                      }
                                    )
                                  }
                                  className={`flex min-h-[44px] flex-1 items-center justify-center gap-1.5 rounded-lg px-3 text-xs font-semibold transition ${
                                    learningOn
                                      ? "bg-[#C1622F] text-white animate-pulse"
                                      : hasOn
                                        ? "bg-[#EAF3DE] text-[#3B6D11] border border-[#C0DD97]"
                                        : "bg-[#3B6D11] text-white"
                                  }`}
                                >
                                  <Radio className="h-3.5 w-3.5 shrink-0" />
                                  <span>
                                    {learningOn
                                      ? "Dinleniyor… Tuşa Basın"
                                      : dev.singleButton
                                        ? hasOn
                                          ? "Aç / Kapa Sinyalini Yeniden Kaydet"
                                          : "Aç / Kapa Sinyali Kaydet"
                                        : hasOn
                                          ? "Aç Yeniden Kaydet"
                                          : "Aç Sinyali Kaydet"}
                                  </span>
                                </button>
                                {hasOn && (
                                  <button
                                    type="button"
                                    disabled={busy}
                                    onClick={() =>
                                      void runAction(`${dev.name} testi gönderildi.`, async () => {
                                        await callFn("sendManagerCommand", {
                                          propertyId: selectedPropId,
                                          unitId: selectedUnit.id,
                                          action: {
                                            type: "ir_send_learned",
                                            buttonName: dev.onButtonId,
                                          },
                                        });
                                      })
                                    }
                                    className="comus-btn-ghost min-h-[44px] shrink-0 px-3 text-xs"
                                  >
                                    Test
                                  </button>
                                )}
                              </div>

                              {/* OFF Signal Controls (only for separate On/Off remotes) */}
                              {!dev.singleButton && (
                              <div className="flex items-center gap-2 rounded-xl border border-[#C8C4B0]/60 bg-[#F6F1E8]/70 p-2">
                                <button
                                  type="button"
                                  disabled={busy || !selectedUnit.hubMac}
                                  onClick={() =>
                                    void runAction(
                                      `Hub "${dev.name} Kapa" sinyali için dinliyor. Fiziksel kumandadan KAPA tuşuna basın.`,
                                      async () => {
                                        await callFn("sendManagerCommand", {
                                          propertyId: selectedPropId,
                                          unitId: selectedUnit.id,
                                          action: {
                                            type: "ir_learn_start",
                                            buttonName: dev.offButtonId,
                                            category: typeMeta?.category || "other",
                                            label: `${dev.name} Kapa`,
                                            customDeviceId: dev.id,
                                            customSlot: "off",
                                          },
                                        });
                                      }
                                    )
                                  }
                                  className={`flex min-h-[44px] flex-1 items-center justify-center gap-1.5 rounded-lg px-3 text-xs font-semibold transition ${
                                    learningOff
                                      ? "bg-[#C1622F] text-white animate-pulse"
                                      : hasOff
                                        ? "bg-[#EAF3DE] text-[#3B6D11] border border-[#C0DD97]"
                                        : "bg-[#2C2C1A] text-white"
                                  }`}
                                >
                                  <Radio className="h-3.5 w-3.5 shrink-0" />
                                  <span>
                                    {learningOff
                                      ? "Dinleniyor… Tuşa Basın"
                                      : hasOff
                                        ? "Kapa Yeniden Kaydet"
                                        : "Kapa Sinyali Kaydet"}
                                  </span>
                                </button>
                                {hasOff && (
                                  <button
                                    type="button"
                                    disabled={busy}
                                    onClick={() =>
                                      void runAction(`${dev.name} Kapa testi gönderildi.`, async () => {
                                        await callFn("sendManagerCommand", {
                                          propertyId: selectedPropId,
                                          unitId: selectedUnit.id,
                                          action: {
                                            type: "ir_send_learned",
                                            buttonName: dev.offButtonId,
                                          },
                                        });
                                      })
                                    }
                                    className="comus-btn-ghost min-h-[44px] shrink-0 px-3 text-xs"
                                  >
                                    Test
                                  </button>
                                )}
                              </div>
                              )}
                            </div>

                            {/* Otonom Işık / Çalışma Kuralları (Gün Batımı · Işık Sensörü · Saat Aralığı) */}
                            <div className="space-y-2 rounded-xl border border-[#C0DD97]/80 bg-[#F6F1E8]/70 p-3">
                              <div className="text-[10.5px] font-semibold uppercase tracking-wider text-[#3B6D11]">
                                Otonom Çalışma Kuralları (Gün Batımı · Işık Sensörü · Saat Aralığı)
                              </div>
                              <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                                <button
                                  type="button"
                                  disabled={busy}
                                  onClick={() =>
                                    void runAction(
                                      dev.automation?.sunsetOnEnabled
                                        ? `${dev.name} gün batımı kuralı kapatıldı.`
                                        : `${dev.name} gün batımında otomatik açılacak.`,
                                      async () => {
                                        await callFn("updateCustomDeviceAutomation", {
                                          propertyId: selectedPropId,
                                          unitId: selectedUnit.id,
                                          deviceId: dev.id,
                                          automation: {
                                            sunsetOnEnabled: !dev.automation?.sunsetOnEnabled,
                                            sunsetOffTime: dev.automation?.sunsetOffTime ?? "23:30",
                                            sensorLightAutoEnabled: Boolean(
                                              dev.automation?.sensorLightAutoEnabled
                                            ),
                                            scheduleEnabled: Boolean(dev.automation?.scheduleEnabled),
                                            scheduleStartTime:
                                              dev.automation?.scheduleStartTime ?? "18:00",
                                            scheduleEndTime:
                                              dev.automation?.scheduleEndTime ?? "23:30",
                                          },
                                        });
                                      }
                                    )
                                  }
                                  className={`min-h-[42px] rounded-lg border px-2.5 text-xs font-semibold transition ${
                                    dev.automation?.sunsetOnEnabled
                                      ? "border-[#3B6D11] bg-[#3B6D11] text-white"
                                      : "border-[#C8C4B0] bg-white text-[#2C2C1A]"
                                  }`}
                                >
                                  Gün Batımında Aç {dev.automation?.sunsetOnEnabled ? "✓" : ""}
                                </button>
                                <button
                                  type="button"
                                  disabled={busy}
                                  onClick={() =>
                                    void runAction(
                                      dev.automation?.sensorLightAutoEnabled
                                        ? `${dev.name} ışık sensörü kuralı kapatıldı.`
                                        : `${dev.name} karanlıkta açılıp aydınlıkta kapanacak.`,
                                      async () => {
                                        await callFn("updateCustomDeviceAutomation", {
                                          propertyId: selectedPropId,
                                          unitId: selectedUnit.id,
                                          deviceId: dev.id,
                                          automation: {
                                            sunsetOnEnabled: Boolean(
                                              dev.automation?.sunsetOnEnabled
                                            ),
                                            sunsetOffTime: dev.automation?.sunsetOffTime ?? "23:30",
                                            sensorLightAutoEnabled:
                                              !dev.automation?.sensorLightAutoEnabled,
                                            scheduleEnabled: Boolean(dev.automation?.scheduleEnabled),
                                            scheduleStartTime:
                                              dev.automation?.scheduleStartTime ?? "18:00",
                                            scheduleEndTime:
                                              dev.automation?.scheduleEndTime ?? "23:30",
                                          },
                                        });
                                      }
                                    )
                                  }
                                  className={`min-h-[42px] rounded-lg border px-2.5 text-xs font-semibold transition ${
                                    dev.automation?.sensorLightAutoEnabled
                                      ? "border-[#3B6D11] bg-[#3B6D11] text-white"
                                      : "border-[#C8C4B0] bg-white text-[#2C2C1A]"
                                  }`}
                                >
                                  Işık Sensörü {dev.automation?.sensorLightAutoEnabled ? "✓" : ""}
                                </button>
                                <button
                                  type="button"
                                  disabled={busy}
                                  onClick={() =>
                                    void runAction(
                                      dev.automation?.scheduleEnabled
                                        ? `${dev.name} saat aralığı kapatıldı.`
                                        : `${dev.name} saat aralığı (${dev.automation?.scheduleStartTime || "18:00"}–${dev.automation?.scheduleEndTime || "23:30"}) açıldı.`,
                                      async () => {
                                        await callFn("updateCustomDeviceAutomation", {
                                          propertyId: selectedPropId,
                                          unitId: selectedUnit.id,
                                          deviceId: dev.id,
                                          automation: {
                                            sunsetOnEnabled: Boolean(
                                              dev.automation?.sunsetOnEnabled
                                            ),
                                            sunsetOffTime: dev.automation?.sunsetOffTime ?? "23:30",
                                            sensorLightAutoEnabled: Boolean(
                                              dev.automation?.sensorLightAutoEnabled
                                            ),
                                            scheduleEnabled: !dev.automation?.scheduleEnabled,
                                            scheduleStartTime:
                                              dev.automation?.scheduleStartTime ?? "18:00",
                                            scheduleEndTime:
                                              dev.automation?.scheduleEndTime ?? "23:30",
                                          },
                                        });
                                      }
                                    )
                                  }
                                  className={`min-h-[42px] rounded-lg border px-2.5 text-xs font-semibold transition ${
                                    dev.automation?.scheduleEnabled
                                      ? "border-[#3B6D11] bg-[#3B6D11] text-white"
                                      : "border-[#C8C4B0] bg-white text-[#2C2C1A]"
                                  }`}
                                >
                                  Saat ({dev.automation?.scheduleStartTime || "18:00"}–
                                  {dev.automation?.scheduleEndTime || "23:30"}){" "}
                                  {dev.automation?.scheduleEnabled ? "✓" : ""}
                                </button>
                              </div>
                              <div className="grid grid-cols-1 gap-2 pt-1 sm:grid-cols-3">
                                <div>
                                  <label className="comus-label !mb-1">Gün Batımı Kapanış</label>
                                  <input
                                    type="time"
                                    disabled={busy}
                                    value={dev.automation?.sunsetOffTime || "23:30"}
                                    onChange={(e) => {
                                      const val = e.target.value;
                                      if (!val) return;
                                      void runAction(
                                        `${dev.name} gün batımı kapanış saati güncellendi.`,
                                        async () => {
                                          await callFn("updateCustomDeviceAutomation", {
                                            propertyId: selectedPropId,
                                            unitId: selectedUnit.id,
                                            deviceId: dev.id,
                                            automation: {
                                              sunsetOnEnabled: Boolean(dev.automation?.sunsetOnEnabled),
                                              sunsetOffTime: val,
                                              sensorLightAutoEnabled: Boolean(dev.automation?.sensorLightAutoEnabled),
                                              scheduleEnabled: Boolean(dev.automation?.scheduleEnabled),
                                              scheduleStartTime: dev.automation?.scheduleStartTime ?? "18:00",
                                              scheduleEndTime: dev.automation?.scheduleEndTime ?? "23:30",
                                            },
                                          });
                                        }
                                      );
                                    }}
                                    className="comus-input min-h-[44px]"
                                  />
                                </div>
                                <div>
                                  <label className="comus-label !mb-1">Program Başlangıç</label>
                                  <input
                                    type="time"
                                    disabled={busy}
                                    value={dev.automation?.scheduleStartTime || "18:00"}
                                    onChange={(e) => {
                                      const val = e.target.value;
                                      if (!val) return;
                                      void runAction(
                                        `${dev.name} başlangıç saati güncellendi.`,
                                        async () => {
                                          await callFn("updateCustomDeviceAutomation", {
                                            propertyId: selectedPropId,
                                            unitId: selectedUnit.id,
                                            deviceId: dev.id,
                                            automation: {
                                              sunsetOnEnabled: Boolean(dev.automation?.sunsetOnEnabled),
                                              sunsetOffTime: dev.automation?.sunsetOffTime ?? "23:30",
                                              sensorLightAutoEnabled: Boolean(dev.automation?.sensorLightAutoEnabled),
                                              scheduleEnabled: Boolean(dev.automation?.scheduleEnabled),
                                              scheduleStartTime: val,
                                              scheduleEndTime: dev.automation?.scheduleEndTime ?? "23:30",
                                            },
                                          });
                                        }
                                      );
                                    }}
                                    className="comus-input min-h-[44px]"
                                  />
                                </div>
                                <div>
                                  <label className="comus-label !mb-1">Program Bitiş</label>
                                  <input
                                    type="time"
                                    disabled={busy}
                                    value={dev.automation?.scheduleEndTime || "23:30"}
                                    onChange={(e) => {
                                      const val = e.target.value;
                                      if (!val) return;
                                      void runAction(
                                        `${dev.name} bitiş saati güncellendi.`,
                                        async () => {
                                          await callFn("updateCustomDeviceAutomation", {
                                            propertyId: selectedPropId,
                                            unitId: selectedUnit.id,
                                            deviceId: dev.id,
                                            automation: {
                                              sunsetOnEnabled: Boolean(dev.automation?.sunsetOnEnabled),
                                              sunsetOffTime: dev.automation?.sunsetOffTime ?? "23:30",
                                              sensorLightAutoEnabled: Boolean(dev.automation?.sensorLightAutoEnabled),
                                              scheduleEnabled: Boolean(dev.automation?.scheduleEnabled),
                                              scheduleStartTime: dev.automation?.scheduleStartTime ?? "18:00",
                                              scheduleEndTime: val,
                                            },
                                          });
                                        }
                                      );
                                    }}
                                    className="comus-input min-h-[44px]"
                                  />
                                </div>
                              </div>
                              {dev.automation?.lastAutoReason && (
                                <div className="rounded-lg border border-[#C8C4B0]/60 bg-[#FFFCFA] px-2.5 py-1.5 text-[11px] text-[#6B6B55]">
                                  Son otonom işlem: <strong className="text-[#2C2C1A]">{dev.automation.lastAutoReason}</strong>
                                  {dev.automation.lastAutoAt
                                    ? ` · ${formatRelativeAge(dev.automation.lastAutoAt, nowMs).label || ""}`
                                    : ""}
                                </div>
                              )}
                            </div>
                          </div>
                        );
                      })
                    )}
                  </div>
                </div>
              )}

              {/* TAB 3: Tasmota 192.168.1.109 Hub, IR Library & Simple Signal Recorder */}
              {detailTab === "hardware" && (
                <div className="space-y-4">
                  {/* Live Hub Diagnostics Snapshot */}
                  {selectedUnit.hubMac && (() => {
                    const online = Boolean(liveHubDoc?.online);
                    const age = formatRelativeAge(
                      liveHubDoc?.lastSeen ?? liveHubDoc?.updatedAt ?? null,
                      nowMs
                    );
                    const ip = liveHubDoc?.localIp || liveHubDoc?.ip || null;
                    const up = formatUptime(liveHubDoc?.uptimeSec ?? liveHubDoc?.uptime);
                    return (
                      <div className="grid grid-cols-2 gap-2 rounded-xl border border-[#C0DD97] bg-[#EAF3DE]/60 p-3 text-xs sm:grid-cols-4">
                        <div className="min-w-0">
                          <div className="text-[10px] uppercase text-[#6B6B55]">Durum</div>
                          <div className={`font-bold ${online ? "text-[#3B6D11]" : "text-[#9C4E24]"}`}>
                            {online ? "Çevrimiçi" : "Çevrimdışı"}
                          </div>
                        </div>
                        <div className="min-w-0">
                          <div className="text-[10px] uppercase text-[#6B6B55]">Wi-Fi / Son Paket</div>
                          <div className="truncate font-semibold text-[#2C2C1A]">
                            {typeof liveHubDoc?.rssi === "number" ? `${liveHubDoc.rssi} dBm` : "—"}
                            {age.label ? ` · ${age.label}` : ""}
                          </div>
                        </div>
                        <div className="min-w-0">
                          <div className="text-[10px] uppercase text-[#6B6B55]">Firmware / IP</div>
                          <div className="truncate font-semibold text-[#2C2C1A]">
                            {liveHubDoc?.firmwareVersion || "—"}
                            {ip ? ` · ${ip}` : ""}
                          </div>
                        </div>
                        <div className="min-w-0">
                          <div className="text-[10px] uppercase text-[#6B6B55]">Çalışma / IR</div>
                          <div className="truncate font-semibold text-[#2C2C1A]">
                            {up ? `${up} · ` : ""}
                            {learnedCount} kayıtlı tuş
                          </div>
                        </div>
                      </div>
                    );
                  })()}

                  <div className="space-y-3 rounded-xl border border-[#C8C4B0]/70 bg-[#F6F1E8]/60 p-4">
                    <div className="text-[11px] font-semibold uppercase tracking-wider text-[#6B6B55]">
                      Lerlink ESP32-C3 / Tasmota Hub Eşleme
                    </div>
                    <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                      <select
                        value={hubMode}
                        onChange={(e) => setHubMode(e.target.value as "tasmota" | "purely_firmware")}
                        className="comus-input min-h-[44px]"
                      >
                        <option value="tasmota">Tasmota HTTP / Berry</option>
                        <option value="purely_firmware">Purely Native Firmware</option>
                      </select>
                      <input
                        type="text"
                        value={hubMacInput}
                        onChange={(e) => setHubMacInput(e.target.value)}
                        placeholder="9C:CC:01:61:56:C4"
                        className="comus-input min-h-[44px]"
                      />
                      <input
                        type="text"
                        value={hubIpInput}
                        onChange={(e) => setHubIpInput(e.target.value)}
                        placeholder="192.168.1.109"
                        className="comus-input min-h-[44px]"
                      />
                    </div>
                    <button
                      type="button"
                      disabled={busy || hubMacInput.length < 12}
                      onClick={() =>
                        void runAction("Hub birime eşlendi.", async () => {
                          const res = await callFn<
                            Record<string, unknown>,
                            { hubAuthToken: string }
                          >("registerHubToUnit", {
                            propertyId: selectedPropId,
                            unitId: selectedUnit.id,
                            hubMac: hubMacInput,
                            deviceName: `${selectedUnit.name} Hub`,
                            hubMode,
                            localIp: hubIpInput,
                          });
                          setIssuedHubToken(res.hubAuthToken);
                        })
                      }
                      className="comus-btn-primary min-h-[44px]"
                    >
                      Hub&apos;ı Birime Eşle
                    </button>
                    {issuedHubToken && (
                      <div className="rounded-lg bg-[#EDE8DE] p-3 text-xs">
                        <div className="font-semibold text-[#6B6B55]">hubToken (Tasmota purely_config.json):</div>
                        <code className="mt-1 block break-all">{issuedHubToken}</code>
                      </div>
                    )}
                  </div>

                  <div className="space-y-3 rounded-xl border border-[#C8C4B0]/70 bg-[#F6F1E8]/60 p-4">
                    <div className="text-[11px] font-semibold uppercase tracking-wider text-[#6B6B55]">
                      Hazır TV IR Kütüphanesi (17 Tuş)
                    </div>
                    <div className="flex flex-wrap gap-2">
                      <select
                        value={tvBrandId}
                        onChange={(e) => setTvBrandId(e.target.value)}
                        className="comus-input min-h-[44px] flex-1"
                      >
                        {TV_BRANDS.map((b) => (
                          <option key={b.id} value={b.id}>{b.label}</option>
                        ))}
                      </select>
                      <button
                        type="button"
                        disabled={busy || !selectedUnit.hubMac}
                        onClick={() =>
                          void runAction("TV IR kütüphanesi (17 tuş) yüklendi.", async () => {
                            await callFn("applyTvIrPreset", {
                              propertyId: selectedPropId,
                              unitId: selectedUnit.id,
                              brandId: tvBrandId,
                            });
                          })
                        }
                        className="comus-btn-primary min-h-[44px]"
                      >
                        Kütüphaneyi Uygula
                      </button>
                    </div>
                  </div>

                  <div className="space-y-3 rounded-xl border border-[#C8C4B0]/70 bg-[#F6F1E8]/60 p-4">
                    <div className="text-[11px] font-semibold uppercase tracking-wider text-[#6B6B55]">
                      Basit Sinyal Kayıt Ekranı (Kütüphanede Olmayan Kumandalar · {learnedCount} Kayıtlı Tuş)
                    </div>
                    <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                      <select
                        value={recCategory}
                        onChange={(e) => setRecCategory(e.target.value as "tv" | "ac" | "other")}
                        className="comus-input min-h-[44px]"
                      >
                        <option value="tv">TV</option>
                        <option value="ac">Klima</option>
                        <option value="other">Diğer</option>
                      </select>
                      <input
                        type="text"
                        placeholder="Tuş kodu (tv_hdmi1)"
                        value={recBtnId}
                        onChange={(e) => setRecBtnId(e.target.value)}
                        className="comus-input min-h-[44px]"
                      />
                      <input
                        type="text"
                        placeholder="Görünen ad (HDMI 1)"
                        value={recBtnLabel}
                        onChange={(e) => setRecBtnLabel(e.target.value)}
                        className="comus-input min-h-[44px]"
                      />
                    </div>
                    <div className="flex flex-wrap gap-2">
                      <button
                        type="button"
                        disabled={busy || !selectedUnit.hubMac}
                        onClick={() =>
                          void runAction(
                            "Hub sinyal kayıt moduna alındı. Fiziki kumandadan tuşa basın.",
                            async () => {
                              await callFn("sendManagerCommand", {
                                propertyId: selectedPropId,
                                unitId: selectedUnit.id,
                                action: {
                                  type: "ir_learn_start",
                                  buttonName: recBtnId,
                                  category: recCategory,
                                  label: recBtnLabel,
                                },
                              });
                            }
                          )
                        }
                        className="comus-btn-terracotta min-h-[44px]"
                      >
                        <Radio className="h-4 w-4" />
                        <span>Hub&apos;da Sinyal Kaydet</span>
                      </button>

                      <input
                        type="text"
                        placeholder="Protokol"
                        value={recProto}
                        onChange={(e) => setRecProto(e.target.value)}
                        className="comus-input min-h-[44px] w-24"
                      />
                      <input
                        type="text"
                        placeholder="Hex (0x20DF10EF)"
                        value={recHex}
                        onChange={(e) => setRecHex(e.target.value)}
                        className="comus-input min-h-[44px] flex-1"
                      />
                      <button
                        type="button"
                        disabled={busy || !selectedUnit.hubMac || !recHex.trim()}
                        onClick={() =>
                          void runAction("Özel IR sinyali kaydedildi.", async () => {
                            await callFn("saveCustomIrCode", {
                              propertyId: selectedPropId,
                              unitId: selectedUnit.id,
                              buttonName: recBtnId,
                              label: recBtnLabel,
                              category: recCategory,
                              protocol: recProto,
                              bits: 32,
                              data: recHex.trim(),
                            });
                            setRecHex("");
                          })
                        }
                        className="comus-btn-ghost min-h-[44px]"
                      >
                        Kaydet
                      </button>
                    </div>
                  </div>

                  {/* Captured / Learned Signals List in Hardware Tab */}
                  {learnedSignals.length > 0 && (
                    <div className="space-y-2 rounded-xl border border-[#C8C4B0]/70 bg-[#F6F1E8]/60 p-4">
                      <div className="text-[11px] font-semibold uppercase tracking-wider text-[#6B6B55]">
                        Kayıtlı / Yakalanan IR Sinyalleri ({learnedSignals.length})
                      </div>
                      <div className="max-h-[260px] space-y-1.5 overflow-y-auto pr-1">
                        {learnedSignals.map((sig) => (
                          <div
                            key={sig.id}
                            className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[#C8C4B0]/60 bg-[#FFFCFA] px-3 py-2 text-xs"
                          >
                            <div className="min-w-0 flex flex-wrap items-center gap-1.5">
                              <span className="font-semibold text-[#2C2C1A]">{sig.label}</span>
                              <span className="font-mono text-[10.5px] text-[#6B6B55]">({sig.id})</span>
                              {sig.protocol && (
                                <span className="rounded bg-[#EAF3DE] px-1.5 py-0.5 text-[10px] font-bold text-[#3B6D11]">
                                  {sig.protocol}
                                  {sig.bits ? ` · ${sig.bits}b` : ""}
                                </span>
                              )}
                              {sig.data && (
                                <code className="font-mono text-[10.5px] text-[#2C2C1A]">{sig.data}</code>
                              )}
                            </div>
                            <div className="flex items-center gap-2">
                              {sig.learnedAtMs && (
                                <span className="text-[10.5px] text-[#6B6B55]">
                                  {formatDateTimeShort(sig.learnedAtMs)}
                                </span>
                              )}
                              <button
                                type="button"
                                disabled={busy}
                                onClick={() =>
                                  void runAction(`${sig.label} testi gönderildi.`, async () => {
                                    await callFn("sendManagerCommand", {
                                      propertyId: selectedPropId,
                                      unitId: selectedUnit.id,
                                      action: { type: "ir_send_learned", buttonName: sig.id },
                                    });
                                  })
                                }
                                className="comus-btn-ghost min-h-[38px] px-2.5 text-[11px]"
                              >
                                Test
                              </button>
                            </div>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              )}

              {/* TAB 4: Guest QR Window & Per-Unit PWA Customizer */}
              {detailTab === "pwa_qr" && (
                <div className="min-w-0 max-w-full space-y-4">
                  <div className="min-w-0 max-w-full space-y-3 overflow-hidden rounded-xl border border-[#C8C4B0]/70 bg-[#F6F1E8]/60 p-4">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="text-[11px] font-semibold uppercase tracking-wider text-[#6B6B55]">
                        Check-In / Check-Out QR Kumanda Erişimi
                      </div>
                      {selectedUnit.guestAccess?.active && (
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() =>
                            void runAction("Kumanda erişimi kilitlendi ve cihazlar kapatıldı.", async () => {
                              await callFn("revokeGuestAccess", {
                                propertyId: selectedPropId,
                                unitId: selectedUnit.id,
                                powerOffDevices: true,
                              });
                              syncUnitLinkToPurelyIstanbulRoom(null, false);
                            })
                          }
                          className="comus-btn-terracotta min-h-[44px]"
                        >
                          <Lock className="h-4 w-4" />
                          <span>Erişimi Hemen Kilitle</span>
                        </button>
                      )}
                    </div>

                    {selectedUnit.guestAccess?.active && selectedUnit.guestAccess.qrUrl && (
                      <div className="flex min-w-0 max-w-full flex-wrap items-center justify-between gap-2 rounded-lg border border-[#C0DD97] bg-[#EAF3DE] p-3">
                        <div className="min-w-0 flex-1 space-y-0.5">
                          <div className="text-[10px] font-semibold uppercase tracking-wider text-[#3B6D11]">
                            Aktif Konaklama Kumanda Oturum Linki (Mevcut Oda QR&apos;ına Bağlı)
                          </div>
                          <code className="block break-all text-xs">{selectedUnit.guestAccess.qrUrl}</code>
                        </div>
                        <button
                          type="button"
                          onClick={() => {
                            if (!navigator.clipboard) {
                              toast.error("Panoya kopyalama bu tarayıcıda desteklenmiyor.");
                              return;
                            }
                            void navigator.clipboard
                              .writeText(selectedUnit.guestAccess?.qrUrl || "")
                              .then(() => {
                                setCopiedUrl(true);
                                setTimeout(() => setCopiedUrl(false), 1800);
                              })
                              .catch(() => toast.error("Bağlantı kopyalanamadı."));
                          }}
                          className="comus-btn-primary min-h-[44px] shrink-0"
                        >
                          {copiedUrl ? <Check className="h-4 w-4" /> : <Copy className="h-4 w-4" />}
                          <span>{copiedUrl ? "Kopyalandı" : "Kopyala"}</span>
                        </button>
                      </div>
                    )}

                    <div className="grid min-w-0 max-w-full grid-cols-1 gap-2.5 sm:grid-cols-2">
                      <input
                        type="text"
                        placeholder="Misafir Adı Soyadı"
                        value={guestName}
                        onChange={(e) => setGuestName(e.target.value)}
                        className="comus-input min-h-[44px] w-full min-w-0 max-w-full"
                      />
                      <input
                        type="text"
                        placeholder="Rezervasyon Kodu"
                        value={reservationCode}
                        onChange={(e) => setReservationCode(e.target.value)}
                        className="comus-input min-h-[44px] w-full min-w-0 max-w-full"
                      />
                      <div className="min-w-0 max-w-full space-y-1">
                        <label className="block text-[10.5px] font-semibold text-[#6B6B55]">
                          Check-In Tarihi &amp; Saati
                        </label>
                        <input
                          type="datetime-local"
                          value={checkInLocal}
                          onChange={(e) => setCheckInLocal(e.target.value)}
                          className="comus-input block min-h-[44px] w-full min-w-0 max-w-full box-border appearance-none text-left [&::-webkit-date-and-time-value]:text-left"
                        />
                      </div>
                      <div className="min-w-0 max-w-full space-y-1">
                        <label className="block text-[10.5px] font-semibold text-[#6B6B55]">
                          Check-Out Tarihi &amp; Saati
                        </label>
                        <input
                          type="datetime-local"
                          value={checkOutLocal}
                          onChange={(e) => setCheckOutLocal(e.target.value)}
                          className="comus-input block min-h-[44px] w-full min-w-0 max-w-full box-border appearance-none text-left [&::-webkit-date-and-time-value]:text-left"
                        />
                      </div>
                    </div>
                    <button
                      type="button"
                      disabled={busy || !selectedUnit.hubMac}
                      onClick={() => {
                        const checkInDate = new Date(checkInLocal);
                        const checkOutDate = new Date(checkOutLocal);
                        if (
                          Number.isNaN(checkInDate.getTime()) ||
                          Number.isNaN(checkOutDate.getTime())
                        ) {
                          toast.error("Lütfen geçerli Check-In ve Check-Out tarihleri seçin.");
                          return;
                        }
                        if (checkOutDate.getTime() <= checkInDate.getTime()) {
                          toast.error("Check-Out tarihi Check-In tarihinden sonra olmalıdır.");
                          return;
                        }
                        void runAction("QR kumanda erişimi oluşturuldu ve odaya bağlandı.", async () => {
                          const res = await callFn<
                            Record<string, unknown>,
                            { qrUrl: string }
                          >("issueGuestAccess", {
                            propertyId: selectedPropId,
                            unitId: selectedUnit.id,
                            guestName: guestName.trim() || "Misafir",
                            reservationCode: reservationCode.trim() || "PURELY",
                            checkInIso: checkInDate.toISOString(),
                            checkOutIso: checkOutDate.toISOString(),
                          });
                          syncUnitLinkToPurelyIstanbulRoom(res.qrUrl, true);
                        });
                      }}
                      className="comus-btn-primary min-h-[44px]"
                    >
                      QR Oturumu Oluştur &amp; Odaya Aktifleştir
                    </button>
                  </div>

                  {/* Per-Unit PWA Appearance & Restrictions */}
                  <div className="space-y-3 rounded-xl border border-[#C8C4B0]/70 bg-[#F6F1E8]/60 p-4">
                    <div className="text-[11px] font-semibold uppercase tracking-wider text-[#6B6B55]">
                      Birim Bazlı Misafir PWA Sınırları &amp; Görünüm
                    </div>
                    <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                      <input
                        type="text"
                        value={editPwa.hotelTitle}
                        onChange={(e) => setEditPwa({ ...editPwa, hotelTitle: e.target.value })}
                        placeholder="PWA Başlığı"
                        className="comus-input min-h-[44px]"
                      />
                      <select
                        value={editPwa.cityName}
                        onChange={(e) => {
                          const c = CITY_PRESETS.find((x) => x.name === e.target.value);
                          if (c) {
                            setEditPwa({ ...editPwa, cityName: c.name, latitude: c.lat, longitude: c.lon });
                          }
                        }}
                        className="comus-input min-h-[44px]"
                      >
                        {CITY_PRESETS.map((c) => (
                          <option key={c.name} value={c.name}>Hava Durumu: {c.name}</option>
                        ))}
                      </select>
                    </div>
                    <ToggleLine
                      label="Canlı Hava Durumu Kartı"
                      checked={editPwa.showWeather}
                      onChange={(v) => setEditPwa({ ...editPwa, showWeather: v })}
                    />
                    <ToggleLine
                      label="Ortam Sıcaklık & Nem Kartı"
                      checked={editPwa.showClimateCard}
                      onChange={(v) => setEditPwa({ ...editPwa, showClimateCard: v })}
                    />
                    <ToggleLine
                      label="Check-Out Geri Sayım Kartı"
                      checked={editPwa.showCheckoutCard}
                      onChange={(v) => setEditPwa({ ...editPwa, showCheckoutCard: v })}
                    />
                    <ToggleLine
                      label="TV Kumanda Sekmesi Aktif"
                      checked={editPwa.enableTvTab}
                      onChange={(v) => setEditPwa({ ...editPwa, enableTvTab: v })}
                    />
                    <ToggleLine
                      label="Klima Kumanda Sekmesi Aktif"
                      checked={editPwa.enableAcTab}
                      onChange={(v) => setEditPwa({ ...editPwa, enableAcTab: v })}
                    />

                    <button
                      type="button"
                      disabled={busy || (!editPwa.enableTvTab && !editPwa.enableAcTab)}
                      onClick={() =>
                        void runAction("Misafir PWA sınırları kaydedildi.", async () => {
                          await callFn("updateUnitPwaConfig", {
                            propertyId: selectedPropId,
                            unitId: selectedUnit.id,
                            pwaConfig: editPwa,
                          });
                        })
                      }
                      className="comus-btn-primary min-h-[44px] w-full"
                    >
                      PWA Arayüz Sınırlarını Kaydet
                    </button>
                  </div>
                </div>
              )}
            </>
          )}
        </div>
      </div>

      {/* Property-Wide & Unit Real Energy Savings Card (% + kWh, no TL price input) */}
      {(() => {
        const totals = units.reduce(
          (acc, u) => {
            const s = u.energySavings;
            if (!s) return acc;
            return {
              kwh: acc.kwh + (Number(s.estimatedSavedKwh) || 0),
              door: acc.door + (Number(s.doorAutoOffCount) || 0),
              unoccupied: acc.unoccupied + (Number(s.unoccupiedAutoOffCount) || 0),
              checkout: acc.checkout + (Number(s.checkoutAutoOffCount) || 0),
              timer: acc.timer + (Number(s.timerAutoOffCount) || 0),
              scenario: acc.scenario + (Number(s.scenarioAutoOffCount) || 0),
              clamp: acc.clamp + (Number(s.guardrailClampCount) || 0),
              interventions: acc.interventions + (Number(s.totalInterventions) || 0),
            };
          },
          { kwh: 0, door: 0, unoccupied: 0, checkout: 0, timer: 0, scenario: 0, clamp: 0, interventions: 0 }
        );
        const unitCount = Math.max(1, units.length);
        const calcSavedPct = (savedKwh: number, count: number) => {
          if (savedKwh <= 0) return 0;
          const baseline = count * 14.4;
          return Math.min(45, Math.max(1, Math.round((savedKwh / (savedKwh + baseline)) * 100)));
        };
        const propertySavedPct = calcSavedPct(totals.kwh, unitCount);
        const unitKwh = Number(selectedUnit?.energySavings?.estimatedSavedKwh) || 0;
        const unitSavedPct = calcSavedPct(unitKwh, 1);

        return (
          <div className="comus-card space-y-3">
            <div>
              <div className="text-[10px] font-semibold uppercase tracking-widest text-[#3B6D11]">
                Akıllı Kumanda &amp; Senaryo Enerji Tasarrufu
              </div>
              <div className="text-xs text-[#6B6B55]">
                Gerçek otonom kapatma, zamanlayıcı ve sıcaklık kısıtı müdahalelerinden elde edilen enerji tasarrufu
              </div>
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              <div className="rounded-xl border border-[#C0DD97] bg-[#EAF3DE] p-3.5">
                <div className="text-[10px] font-semibold uppercase tracking-wider text-[#3B6D11]">
                  Ortalama Tasarruf (Mülk)
                </div>
                <div className="mt-1 flex items-baseline gap-2">
                  <span className="text-2xl font-bold text-[#2C2C1A]">
                    %{propertySavedPct}
                  </span>
                  <span className="text-sm font-semibold text-[#3B6D11]">
                    {totals.kwh.toFixed(2)} kWh
                  </span>
                </div>
                <div className="mt-0.5 text-[11px] text-[#3B6D11]">
                  {totals.kwh > 0
                    ? `Enerji sarfiyatından %${propertySavedPct} tasarruf edildi · ${totals.interventions} müdahale`
                    : "0 müdahale · senaryo bekleniyor"}
                </div>
              </div>

              <div className="rounded-xl border border-[#C8C4B0] bg-[#F6F1E8] p-3.5">
                <div className="text-[10px] font-semibold uppercase tracking-wider text-[#6B6B55]">
                  Seçili Birim ({selectedUnit ? `Oda ${selectedUnit.roomNumber}` : "—"})
                </div>
                <div className="mt-1 flex items-baseline gap-2">
                  <span className="text-2xl font-bold text-[#2C2C1A]">
                    %{unitSavedPct}
                  </span>
                  <span className="text-sm font-semibold text-[#3B6D11]">
                    {unitKwh.toFixed(2)} kWh
                  </span>
                </div>
                <div className="mt-0.5 text-[11px] text-[#6B6B55]">
                  {unitKwh > 0
                    ? `Enerji sarfiyatından %${unitSavedPct} tasarruf edildi`
                    : "Henüz birim tasarruf kaydı yok"}
                </div>
              </div>

              <div className="rounded-xl border border-[#C8C4B0] bg-[#FFFCFA] p-3.5 text-[11px] text-[#6B6B55] space-y-1">
                <div className="text-[10px] font-semibold uppercase tracking-wider text-[#6B6B55]">
                  Müdahale Dağılımı
                </div>
                <div className="flex justify-between"><span>Kapı/Pencere Açık Kapatma:</span><strong className="text-[#2C2C1A]">{totals.door}</strong></div>
                <div className="flex justify-between"><span>Boş Oda / Check-Out:</span><strong className="text-[#2C2C1A]">{totals.unoccupied + totals.checkout}</strong></div>
                <div className="flex justify-between"><span>15–90 dk Oto Kapatma:</span><strong className="text-[#2C2C1A]">{totals.timer}</strong></div>
                <div className="flex justify-between"><span>Senaryo &amp; Derece Kısıtı:</span><strong className="text-[#2C2C1A]">{totals.scenario + totals.clamp}</strong></div>
              </div>
            </div>

            {totals.interventions === 0 && (
              <p className="text-[11px] text-[#6B6B55]">
                Henüz otonom kapatma veya kısıt kaydı oluşmadı; kapı sensörü, check-out, senaryolar veya 15–90 dk otomatik kapatma tetiklendikçe gerçek kWh ve yüzde (%) enerji tasarrufu burada anlık olarak birikecektir.
              </p>
            )}
          </div>
        );
      })()}

      {/* Açılır Pencere: Mülk / Birim Ekle (Tüm otel birimleri buradan seçilir) */}
      {roomPickerOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="room-picker-title"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 p-4 backdrop-blur-[2px]"
          onClick={() => setRoomPickerOpen(false)}
        >
          <div
            className="w-full max-w-md rounded-2xl border border-[#C8C4B0] bg-[#FFFCFA] p-5 shadow-2xl space-y-4 max-h-[85vh] overflow-y-auto"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-3">
              <div>
                <div className="text-[10px] font-semibold uppercase tracking-widest text-[#3B6D11]">
                  {targetHotel?.name || "PurelyIstanbul"} · Birim Seçimi
                </div>
                <h3 id="room-picker-title" className="comus-serif mt-0.5 text-xl text-[#2C2C1A]">
                  Mülk / Birim Ekle
                </h3>
                <p className="mt-0.5 text-xs text-[#6B6B55]">
                  Sensör ve kumanda yönetimine eklemek istediğiniz birimi seçin.
                </p>
              </div>
              <button
                type="button"
                aria-label="Pencereyi kapat"
                onClick={() => setRoomPickerOpen(false)}
                className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-[#C8C4B0] bg-[#F6F1E8] text-[#2C2C1A] hover:bg-[#EDE8DE]"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {hotels.length > 1 && (
              <select
                value={linkHotelId}
                onChange={(e) => {
                  const nextH = hotels.find((h) => h.id === e.target.value);
                  setLinkHotelId(e.target.value);
                  setLinkRoomId(nextH?.rooms?.[0]?.id ?? "");
                }}
                className="comus-input min-h-[44px]"
              >
                {hotels.map((h) => (
                  <option key={h.id} value={h.id}>
                    {h.name}
                  </option>
                ))}
              </select>
            )}

            {targetHotel && targetHotel.rooms && targetHotel.rooms.length > 0 ? (
              <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
                {targetHotel.rooms.map((r) => {
                  const matched = units.find(
                    (u) => u.roomNumber.trim().toLowerCase() === r.number.trim().toLowerCase()
                  );
                  const isSelected = Boolean(matched && matched.id === selectedUnit?.id);
                  return (
                    <button
                      key={r.id}
                      type="button"
                      disabled={busy}
                      onClick={() => void selectOrCreateHotelRoomUnit(r)}
                      className={`flex min-h-[48px] flex-col items-center justify-center rounded-xl border px-3 py-2 text-center text-xs font-semibold transition ${
                        isSelected
                          ? "border-[#3B6D11] bg-[#3B6D11] text-white"
                          : matched
                            ? "border-[#C0DD97] bg-[#EAF3DE] text-[#3B6D11] hover:bg-[#DCF0C2]"
                            : "border-[#C8C4B0] bg-[#F6F1E8] text-[#2C2C1A] hover:bg-[#EAF3DE]"
                      }`}
                    >
                      <span>Oda {r.number}</span>
                      {matched && (
                        <span className="mt-0.5 text-[10px] font-normal opacity-85">
                          {matched.hubMac ? "Hub Bağlı" : "Ekli"}
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>
            ) : (
              <div className="rounded-xl border border-dashed border-[#C8C4B0] bg-[#F6F1E8] p-5 text-center text-xs text-[#6B6B55]">
                Bu otel için tanımlı oda bulunamadı.
              </div>
            )}
          </div>
        </div>
      )}

      {/* Silme Onay Penceresi (Mülk / Birim / Sensör) */}
      {confirmDelete && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="confirm-delete-title"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 p-4 backdrop-blur-[2px]"
          onClick={() => setConfirmDelete(null)}
        >
          <div
            className="w-full max-w-sm rounded-2xl border border-[#C8C4B0] bg-[#FFFCFA] p-5 shadow-2xl space-y-4"
            onClick={(e) => e.stopPropagation()}
          >
            <div>
              <h3 id="confirm-delete-title" className="comus-serif text-lg font-semibold text-[#2C2C1A]">
                Silme Onayı
              </h3>
              <p className="mt-1 text-xs text-[#6B6B55]">
                <strong>{confirmDelete.label}</strong>{" "}
                {confirmDelete.kind === "property"
                  ? "mülkünü silmek istediğinize emin misiniz?"
                  : confirmDelete.kind === "unit"
                    ? "birimini silmek istediğinize emin misiniz?"
                    : "sensörünü bu hub'dan kaldırmak istediğinize emin misiniz?"}
              </p>
              {confirmDelete.warning && (
                <p className="mt-2 rounded-lg border border-[#E6C4B0] bg-[#FFF4EE] px-3 py-2 text-xs font-medium text-[#9C4E24]">
                  {confirmDelete.warning}
                </p>
              )}
            </div>
            <div className="flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setConfirmDelete(null)}
                className="comus-btn-ghost min-h-[44px] px-4 text-xs"
              >
                Vazgeç
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={() => void executeConfirmedDelete()}
                className="inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-xl bg-[#B91C1C] px-4 text-xs font-semibold text-white hover:bg-[#991B1B]"
              >
                <Trash2 className="h-3.5 w-3.5" />
                <span>Evet, Sil</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

function ToggleLine({
  label,
  checked,
  onChange,
}: {
  label: string;
  checked: boolean;
  onChange: (v: boolean) => void;
}) {
  return (
    <div className="flex items-center justify-between gap-3">
      <span className="text-xs sm:text-sm text-[#2C2C1A]">{label}</span>
      <button
        type="button"
        role="switch"
        aria-checked={checked}
        onClick={() => onChange(!checked)}
        className={`relative inline-flex h-7 w-12 shrink-0 cursor-pointer items-center rounded-full transition-colors ${
          checked ? "bg-[#3B6D11]" : "bg-[#C8C4B0]"
        }`}
      >
        <span
          className={`inline-block h-5 w-5 rounded-full bg-[#FFFCFA] shadow transition-transform ${
            checked ? "translate-x-6" : "translate-x-1"
          }`}
        />
      </button>
    </div>
  );
}

function toLocalInput(d: Date): string {
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}
