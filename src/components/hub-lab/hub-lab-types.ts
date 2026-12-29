import type { Timestamp } from "firebase/firestore";

export type HvacMode = "off" | "cool" | "heat" | "auto" | "dry" | "fan";
export type HvacFanSpeed = "auto" | "min" | "low" | "medium" | "high" | "max";
export type BleSensorRole = "balcony_window" | "entrance_door" | "vasistas" | "other";
export type BleSensorProtocol = "bthome" | "xiaomi";
export type LabTab = "live" | "events" | "ir" | "config" | "inspector";

export interface LabProperty {
  id: string;
  name: string;
  ownerUid: string;
}

export interface LabHvacConfig {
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

export interface LabAutonomyConfig {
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

export interface LabComfortConfig {
  enabled: boolean;
  targetTempC: number;
  deviationC: 1 | 2;
  offDelayMinutes: 0 | 10 | 20 | 30;
  lastCheckAtMs?: number | null;
  lastActionMode?: "cool" | "heat" | "off" | null;
  lastActionReason?: string | null;
  lastActionAtMs?: number | null;
}

export interface LabUnit {
  id: string;
  name: string;
  roomNumber: string;
  hubMac: string | null;
  hvacConfig: LabHvacConfig;
  tvConfig?: { brand: string; power: boolean; learnedButtons?: string[] };
  autonomy: LabAutonomyConfig;
  comfortClimate?: LabComfortConfig;
  climateState?: {
    temperature: number | null;
    humidity: number | null;
    dewPoint: number | null;
    updatedAt?: Timestamp | string | number | null;
  };
  doorSummary?: { anyOpen: boolean; sensorCount: number };
  guestAccess?: { active: boolean; guestName?: string | null; reservationCode?: string | null };
  lastAutonomyAction?: { type: string; reason: string };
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
  raw?: Record<string, unknown>;
}

export interface NearbyBleDevice {
  mac: string;
  rssi: number;
  name?: string | null;
  protocol?: BleSensorProtocol;
  requiresBindkey?: boolean;
  lastSeen?: Timestamp | string | number | null;
}

export interface LabHubDoc {
  online?: boolean;
  rssi?: number | null;
  firmwareVersion?: string | null;
  localIp?: string | null;
  ip?: string | null;
  hubMode?: string | null;
  model?: string | null;
  uptimeSec?: number | null;
  uptime?: string | number | null;
  freeHeap?: number | null;
  lastSeen?: Timestamp | string | number | null;
  updatedAt?: Timestamp | string | number | null;
  state?: {
    irLearningMode?: boolean;
    temperature?: number | null;
    humidity?: number | null;
    dewPoint?: number | null;
    acPower?: boolean;
    acTemp?: number | null;
    acMode?: string | null;
    tvPower?: boolean;
    lastActivityAt?: string | null;
  };
  irLearnTarget?: {
    buttonName?: string;
    label?: string;
  } | null;
  nearbyBleSensors?: NearbyBleDevice[];
  guardrails?: Record<string, unknown>;
  raw?: Record<string, unknown>;
}

export interface LabBleSensor {
  id: string;
  name?: string;
  location?: string;
  model?: string;
  role?: BleSensorRole;
  protocol?: BleSensorProtocol;
  door: "open" | "closed" | "left_open";
  light?: "bright" | "dim" | "dark" | null;
  illuminanceLux?: number | null;
  tiltDeg?: number | null;
  battery?: number | null;
  rssi?: number | null;
  lastSeen?: Timestamp | string | number | null;
  lightUpdatedAt?: Timestamp | string | number | null;
  lastDoorChangeAt?: Timestamp | string | number | null;
  raw?: Record<string, unknown>;
}

export interface LabSensorEvent {
  id: string;
  sensorMac: string;
  sensorName: string;
  role: BleSensorRole;
  type: string;
  value: string;
  tsMs: number | null;
}

export interface LabLearnedSignal {
  id: string;
  label: string;
  category: "tv" | "ac" | "other";
  protocol?: string | null;
  bits?: number | null;
  data?: string | null;
  rawString?: string | null;
  learnedAtMs: number | null;
  raw?: Record<string, unknown>;
}

export interface LabCommandLog {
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
  raw?: Record<string, unknown>;
}

export interface LabScenario {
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
    | "unoccupied_timeout";
  thresholdValue: number;
  sensorMac?: string | null;
  actionType: "ac_off" | "ac_set" | "tv_off" | "notify_manager" | "custom_device_on" | "custom_device_off";
  actionTempC?: number | null;
  actionMode?: HvacMode | null;
}

export interface LabSessionEvent {
  id: string;
  atMs: number;
  source: "hub" | "sensor" | "climate" | "hvac" | "tv" | "autonomy" | "ir";
  label: string;
  detail: string;
  tone: "ok" | "warn" | "err" | "info";
}

export const AC_BRANDS = [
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

export const TV_BRANDS = [
  { id: "lg", label: "LG TV (NEC · 17 Tuş)" },
  { id: "samsung", label: "Samsung TV (17 Tuş)" },
  { id: "sony", label: "Sony Bravia (SIRC · 17 Tuş)" },
  { id: "philips", label: "Philips TV (RC6 · 17 Tuş)" },
  { id: "vestel", label: "Vestel / Regal / Toshiba TR (RC5 · 17 Tuş)" },
  { id: "arcelik_beko", label: "Arçelik / Beko / Grundig (RC5 · 17 Tuş)" },
  { id: "tcl", label: "TCL / Android TV (NEC · 17 Tuş)" },
] as const;

export const BLE_ROLES: { id: BleSensorRole; label: string; short: string; defaultName: string }[] = [
  { id: "balcony_window", label: "Balkon / Teras / Pencere (Klima Kısıtı)", short: "Balkon / Pencere", defaultName: "Balkon Kapısı" },
  { id: "entrance_door", label: "Hane Giriş Kapısı (Giriş/Çıkış Takibi)", short: "Giriş Kapısı", defaultName: "Giriş Kapısı" },
  { id: "vasistas", label: "Vasistas / Eğimli Pencere (Eğim Açısı)", short: "Vasistas", defaultName: "Vasistas" },
  { id: "other", label: "Diğer Kapı / Alan", short: "Diğer", defaultName: "Sensör" },
];

export function toMillis(val?: Timestamp | string | number | null): number | null {
  if (val === null || val === undefined) return null;
  if (typeof val === "number") return Number.isFinite(val) ? val : null;
  if (typeof val === "string") {
    const parsed = Date.parse(val);
    return Number.isFinite(parsed) ? parsed : null;
  }
  if (typeof val === "object" && typeof (val as Timestamp).toMillis === "function") {
    try {
      return (val as Timestamp).toMillis();
    } catch {
      return null;
    }
  }
  return null;
}

export function formatAge(val: Timestamp | string | number | null | undefined, nowMs: number): {
  ageSec: number | null;
  label: string;
} {
  const ms = toMillis(val ?? null);
  if (ms === null) return { ageSec: null, label: "—" };
  const ageSec = Math.max(0, Math.round((nowMs - ms) / 1000));
  if (ageSec < 60) return { ageSec, label: `${ageSec} sn önce` };
  if (ageSec < 3600) return { ageSec, label: `${Math.floor(ageSec / 60)} dk önce` };
  if (ageSec < 86400) return { ageSec, label: `${Math.floor(ageSec / 3600)} sa önce` };
  return { ageSec, label: `${Math.floor(ageSec / 86400)} gün önce` };
}

export function formatDateTime(ms: number | null): string {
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

export function formatUptime(raw?: string | number | null): string | null {
  if (raw === null || raw === undefined) return null;
  if (typeof raw === "string") return raw.trim() || null;
  if (!Number.isFinite(raw) || raw < 0) return null;
  const s = Math.floor(raw);
  const d = Math.floor(s / 86400);
  const h = Math.floor((s % 86400) / 3600);
  const m = Math.floor((s % 3600) / 60);
  if (d > 0) return `${d}g ${h}sa ${m}dk`;
  if (h > 0) return `${h}sa ${m}dk`;
  return `${m}dk`;
}

export function getBleHealth(
  rssi?: number | null,
  lastSeen?: Timestamp | string | number | null,
  nowMs: number = Date.now()
): { level: 0 | 1 | 2 | 3 | 4; label: string; range: string; tone: "ok" | "warn" | "err"; stale: boolean; ageLabel: string } {
  const { ageSec, label: ageLabel } = formatAge(lastSeen ?? null, nowMs);
  if (ageSec !== null && ageSec > 300) {
    return { level: 0, label: "Sinyal Yok", range: "Kopuk (>5 dk)", tone: "err", stale: true, ageLabel };
  }
  if (typeof rssi !== "number") {
    return { level: 0, label: "Bekleniyor", range: "—", tone: "warn", stale: false, ageLabel };
  }
  if (rssi >= -55) return { level: 4, label: "Mükemmel", range: "~0–2 m", tone: "ok", stale: false, ageLabel };
  if (rssi >= -68) return { level: 3, label: "Çok İyi", range: "~2–5 m", tone: "ok", stale: false, ageLabel };
  if (rssi >= -78) return { level: 2, label: "Orta", range: "~5–9 m", tone: "warn", stale: false, ageLabel };
  if (rssi >= -88) return { level: 1, label: "Zayıf", range: "~9–14 m", tone: "warn", stale: false, ageLabel };
  return { level: 0, label: "Menzil Dışı", range: ">14 m", tone: "err", stale: false, ageLabel };
}

const SECRET_KEY_RE = /bindkey|token|secret|password|apikey|tokenhash|auth/i;

export function redactSecrets(input: unknown, depth = 0): unknown {
  if (depth > 8 || input === null || input === undefined) return input;
  if (typeof input === "object" && typeof (input as Timestamp).toDate === "function") {
    try {
      return (input as Timestamp).toDate().toISOString();
    } catch {
      return String(input);
    }
  }
  if (Array.isArray(input)) {
    return input.map((item) => redactSecrets(item, depth + 1));
  }
  if (typeof input === "object") {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(input as Record<string, unknown>)) {
      out[k] = SECRET_KEY_RE.test(k) ? "[REDACTED]" : redactSecrets(v, depth + 1);
    }
    return out;
  }
  return input;
}

export function downloadTextFile(filename: string, content: string, mime: string) {
  const blob = new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}
