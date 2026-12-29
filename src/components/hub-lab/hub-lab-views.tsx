"use client";

import { useMemo, useState } from "react";
import {
  AlertCircle,
  Check,
  CheckCircle2,
  Copy,
  DoorClosed,
  DoorOpen,
  Download,
  Loader2,
  Pencil,
  Plus,
  Radio,
  Search,
  Send,
  ShieldCheck,
  Trash2,
  X,
} from "lucide-react";
import { toast } from "sonner";
import {
  AC_BRANDS,
  BLE_ROLES,
  TV_BRANDS,
  downloadTextFile,
  formatAge,
  formatDateTime,
  getBleHealth,
  redactSecrets,
  type BleSensorProtocol,
  type BleSensorRole,
  type HvacFanSpeed,
  type HvacMode,
  type LabAutonomyConfig,
  type LabBleSensor,
  type LabComfortConfig,
  type LabCommandLog,
  type LabHubDoc,
  type LabHvacConfig,
  type LabLearnedSignal,
  type LabScenario,
  type LabSensorEvent,
  type LabSessionEvent,
  type LabUnit,
} from "./hub-lab-types";

export function SignalBars({
  level,
  tone,
}: {
  level: 0 | 1 | 2 | 3 | 4;
  tone: "ok" | "warn" | "err";
}) {
  const color =
    tone === "ok" ? "bg-[#4ADE80]" : tone === "warn" ? "bg-[#F59E0B]" : "bg-[#F87171]";
  return (
    <span className="inline-flex h-3 items-end gap-[2px] shrink-0" aria-hidden="true">
      {[1, 2, 3, 4].map((b) => (
        <span
          key={b}
          className={`w-[3px] rounded-xs ${b <= level ? color : "bg-[#2C313D]"}`}
          style={{ height: `${b * 25}%` }}
        />
      ))}
    </span>
  );
}

/* =========================================================
   TAB 2: OLAYLAR (Sensor Events + Hub Commands + Live Session)
   ========================================================= */
export function EventsView({
  unit,
  sensors,
  sensorEvents,
  sensorEventsLoading,
  sensorEventsError,
  commands,
  commandsError,
  sessionEvents,
  onClearSession,
  nowMs,
}: {
  unit: LabUnit;
  sensors: LabBleSensor[];
  sensorEvents: LabSensorEvent[];
  sensorEventsLoading: boolean;
  sensorEventsError: string | null;
  commands: LabCommandLog[];
  commandsError: string | null;
  sessionEvents: LabSessionEvent[];
  onClearSession: () => void;
  nowMs: number;
}) {
  const [sub, setSub] = useState<"sensors" | "commands" | "session">("sensors");
  const [typeFilter, setTypeFilter] = useState<"all" | "door" | "light">("door");
  const [macFilter, setMacFilter] = useState("all");
  const [cmdFilter, setCmdFilter] = useState<"all" | "ok" | "failed">("all");
  const [search, setSearch] = useState("");

  const q = search.trim().toLowerCase();

  const filteredSensorEvents = useMemo(
    () =>
      sensorEvents.filter((ev) => {
        if (typeFilter !== "all" && ev.type !== typeFilter) return false;
        if (macFilter !== "all" && ev.sensorMac !== macFilter) return false;
        if (q) {
          const hay = `${ev.sensorName} ${ev.sensorMac} ${ev.type} ${ev.value}`.toLowerCase();
          if (!hay.includes(q)) return false;
        }
        return true;
      }),
    [sensorEvents, typeFilter, macFilter, q]
  );

  const filteredCommands = useMemo(
    () =>
      commands.filter((c) => {
        const isOk = c.status === "done" && c.hubAcked !== false;
        if (cmdFilter === "ok" && !isOk) return false;
        if (cmdFilter === "failed" && isOk) return false;
        if (q) {
          const hay = `${c.type} ${c.source} ${c.error || ""} ${JSON.stringify(c.payload || {})}`.toLowerCase();
          if (!hay.includes(q)) return false;
        }
        return true;
      }),
    [commands, cmdFilter, q]
  );

  const exportCsv = () => {
    const stamp = new Date().toISOString().slice(0, 10);
    if (sub === "sensors") {
      if (filteredSensorEvents.length === 0) return;
      const rows = [
        "UTC,Sensor,MAC,Rol,Tur,Deger",
        ...filteredSensorEvents.map((e) =>
          [
            e.tsMs ? new Date(e.tsMs).toISOString() : "",
            `"${e.sensorName.replace(/"/g, '""')}"`,
            e.sensorMac,
            e.role,
            e.type,
            e.value,
          ].join(",")
        ),
      ];
      downloadTextFile(`hub-lab-sensor-${unit.roomNumber}-${stamp}.csv`, `\uFEFF${rows.join("\n")}`, "text/csv;charset=utf-8;");
      toast.success("Sensör olayları CSV indirildi.");
    } else if (sub === "commands") {
      if (filteredCommands.length === 0) return;
      const rows = [
        "UTC,Tur,Kaynak,Durum,Ack,Deneme,RTT_ms,Hata,Payload",
        ...filteredCommands.map((c) =>
          [
            c.createdAtMs ? new Date(c.createdAtMs).toISOString() : "",
            c.type,
            c.source,
            c.status,
            String(c.hubAcked ?? ""),
            String(c.attempts ?? ""),
            String(c.roundtripMs ?? ""),
            `"${(c.error || "").replace(/"/g, '""')}"`,
            `"${JSON.stringify(c.payload || {}).replace(/"/g, '""')}"`,
          ].join(",")
        ),
      ];
      downloadTextFile(`hub-lab-commands-${unit.roomNumber}-${stamp}.csv`, `\uFEFF${rows.join("\n")}`, "text/csv;charset=utf-8;");
      toast.success("Komut geçmişi CSV indirildi.");
    } else {
      if (sessionEvents.length === 0) return;
      const rows = [
        "UTC,Kaynak,Olay,Detay",
        ...sessionEvents.map((s) =>
          [
            new Date(s.atMs).toISOString(),
            s.source,
            `"${s.label.replace(/"/g, '""')}"`,
            `"${s.detail.replace(/"/g, '""')}"`,
          ].join(",")
        ),
      ];
      downloadTextFile(`hub-lab-session-${unit.roomNumber}-${stamp}.csv`, `\uFEFF${rows.join("\n")}`, "text/csv;charset=utf-8;");
      toast.success("Oturum akışı CSV indirildi.");
    }
  };

  return (
    <div className="space-y-4">
      {/* Sub Tabs */}
      <div className="grid grid-cols-3 gap-2">
        {(
          [
            ["sensors", `Sensör (${sensorEvents.length})`],
            ["commands", `Komut (${commands.length})`],
            ["session", `Canlı (${sessionEvents.length})`],
          ] as const
        ).map(([key, label]) => (
          <button
            key={key}
            type="button"
            onClick={() => setSub(key)}
            className={`min-h-[44px] rounded-xl border px-2 text-xs font-semibold transition ${
              sub === key
                ? "border-[#C9A227] bg-[#C9A227]/15 text-[#F2EFE8]"
                : "border-[#2C313D] bg-[#12141A] text-[#8B909A] hover:text-[#F2EFE8]"
            }`}
          >
            {label}
          </button>
        ))}
      </div>

      {/* Filters + Export */}
      <div className="flex flex-col gap-2 rounded-2xl border border-[#2C313D] bg-[#12141A] p-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="relative flex-1 min-w-0">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#8B909A]" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Sensör, komut, hata veya hex ara…"
            className="min-h-[44px] w-full rounded-xl border border-[#2C313D] bg-[#0B0C0F] pl-9 pr-3 text-sm text-[#F2EFE8] placeholder:text-[#8B909A]/70 focus:border-[#C9A227] focus:outline-none"
          />
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={exportCsv}
            className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl border border-[#2C313D] bg-[#171A22] px-3 text-xs font-semibold text-[#F2EFE8] hover:border-[#C9A227]"
          >
            <Download className="h-3.5 w-3.5 text-[#C9A227]" />
            <span>CSV İndir</span>
          </button>
          {sub === "session" && (
            <button
              type="button"
              disabled={sessionEvents.length === 0}
              onClick={onClearSession}
              className="inline-flex min-h-[44px] items-center rounded-xl border border-[#2C313D] bg-[#171A22] px-3 text-xs font-semibold text-[#8B909A] hover:text-[#F2EFE8] disabled:opacity-40"
            >
              Temizle
            </button>
          )}
        </div>
      </div>

      {/* Sensor Persistent Events */}
      {sub === "sensors" && (
        <div className="space-y-3 rounded-2xl border border-[#2C313D] bg-[#12141A] p-4">
          <div className="flex flex-wrap items-center gap-2">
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
                onClick={() => setTypeFilter(k)}
                className={`min-h-[40px] rounded-lg border px-3 text-xs font-semibold transition ${
                  typeFilter === k
                    ? "border-[#C9A227] bg-[#C9A227] text-[#0B0C0F]"
                    : "border-[#2C313D] bg-[#171A22] text-[#8B909A]"
                }`}
              >
                {lbl}
              </button>
            ))}
            {sensors.length > 0 && (
              <select
                aria-label="Sensör filtresi"
                value={macFilter}
                onChange={(e) => setMacFilter(e.target.value)}
                className="min-h-[40px] rounded-lg border border-[#2C313D] bg-[#0B0C0F] px-3 text-xs text-[#F2EFE8] focus:border-[#C9A227] focus:outline-none"
              >
                <option value="all">Tüm Sensörler</option>
                {sensors.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name || s.id} ({s.id})
                  </option>
                ))}
              </select>
            )}
          </div>

          {sensorEventsError && (
            <div className="rounded-xl border border-[#F87171]/40 bg-[#F87171]/10 px-3 py-2 text-xs text-[#FCA5A5]">
              {sensorEventsError}
            </div>
          )}

          {sensorEventsLoading && sensorEvents.length === 0 ? (
            <div className="flex items-center justify-center gap-2 py-8 text-xs text-[#8B909A]">
              <Loader2 className="h-4 w-4 animate-spin text-[#C9A227]" />
              <span>Kalıcı sensör geçmişi yükleniyor…</span>
            </div>
          ) : filteredSensorEvents.length === 0 ? (
            <div className="rounded-xl border border-dashed border-[#2C313D] py-8 text-center text-xs text-[#8B909A]">
              Filtreye uygun sensör sinyali bulunamadı.
            </div>
          ) : (
            <div className="max-h-[60vh] space-y-1.5 overflow-y-auto pr-1">
              {filteredSensorEvents.map((ev) => {
                const isDoor = ev.type === "door";
                const isOpen = ev.value === "open" || ev.value === "left_open";
                const valTr = isDoor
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
                return (
                  <div
                    key={ev.id}
                    className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#2C313D]/80 bg-[#171A22] px-3 py-2.5 text-xs"
                  >
                    <div className="flex min-w-0 flex-wrap items-center gap-2">
                      {isDoor ? (
                        isOpen ? (
                          <DoorOpen className="h-4 w-4 shrink-0 text-[#F59E0B]" />
                        ) : (
                          <DoorClosed className="h-4 w-4 shrink-0 text-[#4ADE80]" />
                        )
                      ) : null}
                      <span className="font-mono text-[11px] text-[#F2EFE8]">
                        {formatDateTime(ev.tsMs)}
                      </span>
                      <span
                        className={`rounded-md px-2 py-0.5 text-[10px] font-bold uppercase ${
                          isDoor
                            ? isOpen
                              ? "bg-[#F59E0B]/20 text-[#FBBF24]"
                              : "bg-[#4ADE80]/15 text-[#4ADE80]"
                            : "bg-[#60A5FA]/15 text-[#93C5FD]"
                        }`}
                      >
                        {valTr}
                      </span>
                      <span className="truncate font-semibold text-[#F2EFE8]">{ev.sensorName}</span>
                      <span className="font-mono text-[10px] text-[#8B909A]">{ev.sensorMac}</span>
                    </div>
                    <span className="text-[11px] text-[#8B909A]">
                      {formatAge(ev.tsMs, nowMs).label}
                    </span>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* Hub Outgoing Commands */}
      {sub === "commands" && (
        <div className="space-y-3 rounded-2xl border border-[#2C313D] bg-[#12141A] p-4">
          <div className="flex flex-wrap gap-2">
            {(
              [
                ["all", "Tümü"],
                ["ok", "Başarılı (ACK)"],
                ["failed", "Hatalı / Timeout"],
              ] as const
            ).map(([k, lbl]) => (
              <button
                key={k}
                type="button"
                onClick={() => setCmdFilter(k)}
                className={`min-h-[40px] rounded-lg border px-3 text-xs font-semibold transition ${
                  cmdFilter === k
                    ? "border-[#C9A227] bg-[#C9A227] text-[#0B0C0F]"
                    : "border-[#2C313D] bg-[#171A22] text-[#8B909A]"
                }`}
              >
                {lbl}
              </button>
            ))}
          </div>

          {commandsError && (
            <div className="rounded-xl border border-[#F87171]/40 bg-[#F87171]/10 px-3 py-2 text-xs text-[#FCA5A5]">
              {commandsError}
            </div>
          )}

          {filteredCommands.length === 0 ? (
            <div className="rounded-xl border border-dashed border-[#2C313D] py-8 text-center text-xs text-[#8B909A]">
              Komut kaydı bulunamadı.
            </div>
          ) : (
            <div className="max-h-[60vh] space-y-2 overflow-y-auto pr-1">
              {filteredCommands.map((c) => {
                const isOk = c.status === "done" && c.hubAcked !== false;
                const p = c.payload || {};
                const summary =
                  c.type === "ir_hvac"
                    ? p.power === false
                      ? "Klima KAPAT"
                      : `Klima ${String(p.mode || "").toUpperCase()} ${p.tempC ?? ""}°C`
                    : typeof p.buttonName === "string"
                      ? `${p.buttonName}${typeof p.data === "string" ? ` · ${p.data}` : ""}`
                      : c.type;
                return (
                  <div
                    key={c.id}
                    className={`space-y-1 rounded-xl border p-3 text-xs ${
                      isOk
                        ? "border-[#2C313D] bg-[#171A22]"
                        : "border-[#F87171]/40 bg-[#F87171]/10"
                    }`}
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex min-w-0 flex-wrap items-center gap-2">
                        <span className="font-mono text-[11px] text-[#8B909A]">
                          {formatDateTime(c.createdAtMs)}
                        </span>
                        <span
                          className={`rounded-md px-2 py-0.5 text-[10px] font-bold uppercase ${
                            isOk
                              ? "bg-[#4ADE80]/15 text-[#4ADE80]"
                              : "bg-[#F87171]/25 text-[#FCA5A5]"
                          }`}
                        >
                          {isOk ? "ACK OK" : c.status}
                        </span>
                        <span className="rounded-md border border-[#2C313D] bg-[#0B0C0F] px-1.5 py-0.5 font-mono text-[10px] text-[#C9A227]">
                          {c.source}
                        </span>
                        <span className="font-semibold text-[#F2EFE8]">{summary}</span>
                      </div>
                      <span className="font-mono text-[10.5px] text-[#8B909A]">
                        {typeof c.roundtripMs === "number" ? `${c.roundtripMs} ms` : ""}
                        {typeof c.attempts === "number" ? ` · ${c.attempts}x` : ""}
                        {c.transport ? ` · ${c.transport}` : ""}
                      </span>
                    </div>
                    {c.error && (
                      <div className="break-words text-[11px] text-[#FCA5A5]">{c.error}</div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* Session Live Stream */}
      {sub === "session" && (
        <div className="space-y-2 rounded-2xl border border-[#2C313D] bg-[#12141A] p-4">
          <p className="text-[11px] text-[#8B909A]">
            Bu PWA açıkken algılanan gerçek zamanlı hub/sensör geçişleri (sayfa yenilenince sıfırlanır).
          </p>
          {sessionEvents.length === 0 ? (
            <div className="rounded-xl border border-dashed border-[#2C313D] py-8 text-center text-xs text-[#8B909A]">
              Henüz canlı geçiş yakalanmadı. Balkon kapısını açıp kapatarak test edebilirsiniz.
            </div>
          ) : (
            <div className="max-h-[60vh] space-y-1.5 overflow-y-auto pr-1">
              {sessionEvents.map((ev) => (
                <div
                  key={ev.id}
                  className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#2C313D]/80 bg-[#171A22] px-3 py-2 text-xs"
                >
                  <div className="flex min-w-0 flex-wrap items-center gap-2">
                    <span className="font-mono text-[10.5px] text-[#8B909A]">
                      {formatDateTime(ev.atMs)}
                    </span>
                    <span
                      className={`rounded px-1.5 py-0.5 text-[10px] font-bold uppercase ${
                        ev.tone === "ok"
                          ? "bg-[#4ADE80]/15 text-[#4ADE80]"
                          : ev.tone === "warn"
                            ? "bg-[#F59E0B]/20 text-[#FBBF24]"
                            : ev.tone === "err"
                              ? "bg-[#F87171]/25 text-[#FCA5A5]"
                              : "bg-[#60A5FA]/15 text-[#93C5FD]"
                      }`}
                    >
                      {ev.source}
                    </span>
                    <span className="font-semibold text-[#F2EFE8]">{ev.label}</span>
                  </div>
                  <span className="break-words text-[11px] text-[#8B909A]">{ev.detail}</span>
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}

/* =========================================================
   TAB 3: IR LAB (Capture, Library, Raw Inspector, Presets)
   ========================================================= */
export function IrLabView({
  propertyId,
  unit,
  hubDoc,
  learned,
  busy,
  callFn,
  runAction,
}: {
  propertyId: string;
  unit: LabUnit;
  hubDoc: LabHubDoc | null;
  learned: LabLearnedSignal[];
  busy: boolean;
  callFn: <TReq, TRes = Record<string, unknown>>(name: string, payload: TReq) => Promise<TRes>;
  runAction: (msg: string, work: () => Promise<void>) => Promise<void>;
}) {
  const [btnId, setBtnId] = useState("test_btn");
  const [btnLabel, setBtnLabel] = useState("Test Sinyali");
  const [category, setCategory] = useState<"tv" | "ac" | "other">("other");
  const [proto, setProto] = useState("NEC");
  const [hex, setHex] = useState("");
  const [bits, setBits] = useState(32);
  const [tvBrand, setTvBrand] = useState("lg");
  const [search, setSearch] = useState("");
  const [openRawId, setOpenRawId] = useState<string | null>(null);

  const isLearning = Boolean(hubDoc?.state?.irLearningMode);
  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return learned;
    return learned.filter((s) =>
      `${s.label} ${s.id} ${s.protocol || ""} ${s.data || ""} ${s.category}`.toLowerCase().includes(q)
    );
  }, [learned, search]);

  const copyText = (text: string, label: string) => {
    if (!navigator.clipboard) {
      toast.error("Pano kopyalama desteklenmiyor.");
      return;
    }
    void navigator.clipboard
      .writeText(text)
      .then(() => toast.success(`${label} kopyalandı.`))
      .catch(() => toast.error("Kopyalama başarısız."));
  };

  return (
    <div className="space-y-4">
      {/* IR Receiver Status & Passive Listening Honesty Note */}
      <div className="space-y-3 rounded-2xl border border-[#2C313D] bg-[#12141A] p-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-xs font-bold uppercase tracking-wider text-[#C9A227]">
                IR Alıcı Durumu
              </span>
              <span
                className={`rounded-md px-2 py-0.5 text-[10px] font-bold uppercase ${
                  isLearning
                    ? "animate-pulse bg-[#F59E0B] text-[#0B0C0F]"
                    : "bg-[#2C313D] text-[#8B909A]"
                }`}
              >
                {isLearning
                  ? `Aktif Dinliyor · ${hubDoc?.irLearnTarget?.label || "Sinyal"}`
                  : "Öğrenme Modu Kapalı"}
              </span>
            </div>
            <p className="mt-1.5 text-xs leading-relaxed text-[#8B909A]">
              Mevcut hub firmware&apos;i ve arka uç yalnızca <code className="text-[#F2EFE8]">learned</code> koleksiyonunu kaydediyor; sürekli 7/24 pasif IR dinleme (`ir_events`) henüz backend/Tasmota tarafında tanımlı değil. Aşağıdan anlık yakalama başlatabilir ve kayıtlı tüm IR kodlarını inceleyip test edebilirsiniz.
            </p>
          </div>
          {isLearning ? (
            <button
              type="button"
              disabled={busy}
              onClick={() =>
                void runAction("IR dinleme durduruldu.", async () => {
                  await callFn("sendManagerCommand", {
                    propertyId,
                    unitId: unit.id,
                    action: { type: "ir_learn_stop" },
                  });
                })
              }
              className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl bg-[#F87171] px-4 text-xs font-bold text-[#0B0C0F]"
            >
              <X className="h-4 w-4" />
              <span>Dinlemeyi Durdur</span>
            </button>
          ) : (
            <button
              type="button"
              disabled={busy || !unit.hubMac}
              onClick={() =>
                void runAction(
                  "Hub IR alıcısı dinliyor. Kumandadan tuşa basın.",
                  async () => {
                    await callFn("sendManagerCommand", {
                      propertyId,
                      unitId: unit.id,
                      action: {
                        type: "ir_learn_start",
                        buttonName: btnId.trim() || "test_btn",
                        label: btnLabel.trim() || "Test Sinyali",
                        category,
                      },
                    });
                  }
                )
              }
              className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl bg-[#C9A227] px-4 text-xs font-bold text-[#0B0C0F] disabled:opacity-40"
            >
              <Radio className="h-4 w-4" />
              <span>Sinyal Yakalamayı Başlat</span>
            </button>
          )}
        </div>

        <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
          <input
            type="text"
            value={btnId}
            onChange={(e) => setBtnId(e.target.value)}
            placeholder="Tuş ID (ör. ac_test_off)"
            className="min-h-[44px] rounded-xl border border-[#2C313D] bg-[#0B0C0F] px-3 font-mono text-xs text-[#F2EFE8] focus:border-[#C9A227] focus:outline-none"
          />
          <input
            type="text"
            value={btnLabel}
            onChange={(e) => setBtnLabel(e.target.value)}
            placeholder="Görünen ad"
            className="min-h-[44px] rounded-xl border border-[#2C313D] bg-[#0B0C0F] px-3 text-xs text-[#F2EFE8] focus:border-[#C9A227] focus:outline-none"
          />
          <select
            value={category}
            onChange={(e) => setCategory(e.target.value as "tv" | "ac" | "other")}
            className="min-h-[44px] rounded-xl border border-[#2C313D] bg-[#0B0C0F] px-3 text-xs text-[#F2EFE8] focus:border-[#C9A227] focus:outline-none"
          >
            <option value="other">Kategori: Diğer</option>
            <option value="ac">Kategori: Klima</option>
            <option value="tv">Kategori: TV</option>
          </select>
        </div>

        {/* Manual Hex Save */}
        <div className="grid grid-cols-2 gap-2 border-t border-[#2C313D]/80 pt-3 sm:grid-cols-4">
          <input
            type="text"
            value={proto}
            onChange={(e) => setProto(e.target.value)}
            placeholder="Protokol (NEC)"
            className="min-h-[44px] rounded-xl border border-[#2C313D] bg-[#0B0C0F] px-3 font-mono text-xs text-[#F2EFE8]"
          />
          <input
            type="number"
            min={8}
            max={256}
            value={bits}
            onChange={(e) => setBits(Number(e.target.value) || 32)}
            placeholder="Bits"
            className="min-h-[44px] rounded-xl border border-[#2C313D] bg-[#0B0C0F] px-3 font-mono text-xs text-[#F2EFE8]"
          />
          <input
            type="text"
            value={hex}
            onChange={(e) => setHex(e.target.value)}
            placeholder="Hex (0x20DF10EF)"
            className="min-h-[44px] rounded-xl border border-[#2C313D] bg-[#0B0C0F] px-3 font-mono text-xs text-[#F2EFE8]"
          />
          <button
            type="button"
            disabled={busy || !unit.hubMac || !hex.trim()}
            onClick={() =>
              void runAction("Manuel IR sinyali kaydedildi.", async () => {
                await callFn("saveCustomIrCode", {
                  propertyId,
                  unitId: unit.id,
                  buttonName: btnId.trim() || "custom_ir",
                  label: btnLabel.trim() || btnId.trim(),
                  category,
                  protocol: proto.trim() || "NEC",
                  bits,
                  data: hex.trim(),
                });
                setHex("");
              })
            }
            className="min-h-[44px] rounded-xl border border-[#2C313D] bg-[#171A22] px-3 text-xs font-semibold text-[#F2EFE8] hover:border-[#C9A227] disabled:opacity-40"
          >
            Manuel Hex Kaydet
          </button>
        </div>
      </div>

      {/* TV Library Preset */}
      <div className="flex flex-col gap-2 rounded-2xl border border-[#2C313D] bg-[#12141A] p-4 sm:flex-row sm:items-center">
        <select
          value={tvBrand}
          onChange={(e) => setTvBrand(e.target.value)}
          className="min-h-[44px] flex-1 rounded-xl border border-[#2C313D] bg-[#0B0C0F] px-3 text-xs text-[#F2EFE8]"
        >
          {TV_BRANDS.map((b) => (
            <option key={b.id} value={b.id}>
              {b.label}
            </option>
          ))}
        </select>
        <button
          type="button"
          disabled={busy || !unit.hubMac}
          onClick={() =>
            void runAction("TV IR kütüphanesi (17 tuş) uygulandı.", async () => {
              await callFn("applyTvIrPreset", {
                propertyId,
                unitId: unit.id,
                brandId: tvBrand,
              });
            })
          }
          className="min-h-[44px] rounded-xl border border-[#2C313D] bg-[#171A22] px-4 text-xs font-semibold text-[#F2EFE8] hover:border-[#C9A227] disabled:opacity-40"
        >
          TV Hazır Kütüphane Yükle
        </button>
      </div>

      {/* Learned IR Signals List */}
      <div className="space-y-3 rounded-2xl border border-[#2C313D] bg-[#12141A] p-4">
        <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
          <div className="text-xs font-bold uppercase tracking-wider text-[#F2EFE8]">
            Kayıtlı / Yakalanan Sinyaller ({filtered.length}/{learned.length})
          </div>
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="İsim, protokol, hex ara…"
            className="min-h-[40px] w-full rounded-xl border border-[#2C313D] bg-[#0B0C0F] px-3 text-xs text-[#F2EFE8] sm:w-64"
          />
        </div>

        {filtered.length === 0 ? (
          <div className="rounded-xl border border-dashed border-[#2C313D] py-8 text-center text-xs text-[#8B909A]">
            Kayıtlı IR sinyali bulunamadı.
          </div>
        ) : (
          <div className="max-h-[55vh] space-y-2 overflow-y-auto pr-1">
            {filtered.map((sig) => {
              const rawOpen = openRawId === sig.id;
              return (
                <div
                  key={sig.id}
                  className="space-y-2 rounded-xl border border-[#2C313D] bg-[#171A22] p-3 text-xs"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="min-w-0 space-y-1">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="font-semibold text-[#F2EFE8]">{sig.label}</span>
                        <span className="rounded bg-[#0B0C0F] px-1.5 py-0.5 text-[10px] font-bold uppercase text-[#8B909A]">
                          {sig.category}
                        </span>
                        {sig.protocol && (
                          <span className="rounded bg-[#C9A227]/20 px-1.5 py-0.5 font-mono text-[10px] font-bold text-[#C9A227]">
                            {sig.protocol}
                            {sig.bits ? ` · ${sig.bits}b` : ""}
                          </span>
                        )}
                        {sig.data && (
                          <button
                            type="button"
                            onClick={() => copyText(sig.data || "", "Hex")}
                            className="inline-flex items-center gap-1 rounded bg-[#0B0C0F] px-1.5 py-0.5 font-mono text-[10.5px] text-[#4ADE80] hover:bg-[#2C313D]"
                          >
                            <span>{sig.data}</span>
                            <Copy className="h-3 w-3" />
                          </button>
                        )}
                      </div>
                      <div className="font-mono text-[10.5px] text-[#8B909A]">
                        {sig.id} · {formatDateTime(sig.learnedAtMs)}
                      </div>
                    </div>
                    <div className="flex shrink-0 items-center gap-1.5">
                      {sig.rawString && (
                        <button
                          type="button"
                          onClick={() => setOpenRawId(rawOpen ? null : sig.id)}
                          className="min-h-[40px] rounded-lg border border-[#2C313D] bg-[#0B0C0F] px-2.5 text-[11px] font-semibold text-[#8B909A] hover:text-[#F2EFE8]"
                        >
                          {rawOpen ? "Raw Gizle" : "Raw"}
                        </button>
                      )}
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() =>
                          void runAction(`${sig.label} sinyali gönderildi.`, async () => {
                            await callFn("sendManagerCommand", {
                              propertyId,
                              unitId: unit.id,
                              action: { type: "ir_send_learned", buttonName: sig.id },
                            });
                          })
                        }
                        className="inline-flex min-h-[40px] items-center gap-1 rounded-lg bg-[#C9A227] px-3 text-[11px] font-bold text-[#0B0C0F] disabled:opacity-40"
                      >
                        <Send className="h-3.5 w-3.5" />
                        <span>Gönder</span>
                      </button>
                    </div>
                  </div>
                  {rawOpen && sig.rawString && (
                    <div className="space-y-1">
                      <pre className="max-h-28 overflow-auto break-all whitespace-pre-wrap rounded-lg border border-[#2C313D] bg-[#0B0C0F] p-2 font-mono text-[10px] text-[#F2EFE8]">
                        {sig.rawString}
                      </pre>
                      <button
                        type="button"
                        onClick={() => copyText(sig.rawString || "", "Raw sinyal")}
                        className="inline-flex min-h-[36px] items-center gap-1 rounded-lg border border-[#2C313D] bg-[#0B0C0F] px-2.5 text-[10.5px] font-semibold text-[#C9A227]"
                      >
                        <Copy className="h-3 w-3" />
                        <span>Raw Kopyala</span>
                      </button>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}

/* =========================================================
   TAB 4: YAPILANDIR (Hub, BLE Sensors, Guardrails, Comfort, Scenarios)
   ========================================================= */
export function ConfigView({
  propertyId,
  unit,
  hubDoc,
  sensors,
  scenarios,
  busy,
  callFn,
  runAction,
  nowMs,
}: {
  propertyId: string;
  unit: LabUnit;
  hubDoc: LabHubDoc | null;
  sensors: LabBleSensor[];
  scenarios: LabScenario[];
  busy: boolean;
  callFn: <TReq, TRes = Record<string, unknown>>(name: string, payload: TReq) => Promise<TRes>;
  runAction: (msg: string, work: () => Promise<void>) => Promise<void>;
  nowMs: number;
}) {
  const [section, setSection] = useState<"sensors" | "policies" | "comfort" | "scenarios" | "hub">("sensors");

  // Hub bind state
  const [hubMac, setHubMac] = useState(unit.hubMac || "");
  const [hubIp, setHubIp] = useState(hubDoc?.localIp || hubDoc?.ip || "");
  const [hubMode, setHubMode] = useState<"tasmota" | "purely_firmware">(
    hubDoc?.hubMode === "purely_firmware" ? "purely_firmware" : "tasmota"
  );
  const [issuedToken, setIssuedToken] = useState<string | null>(null);

  // BLE sensor state
  const [protocol, setProtocol] = useState<BleSensorProtocol>("bthome");
  const [role, setRole] = useState<BleSensorRole>("balcony_window");
  const [sensorName, setSensorName] = useState("Balkon Kapısı");
  const [sensorMac, setSensorMac] = useState("");
  const [bindkey, setBindkey] = useState("");
  const [editSensorId, setEditSensorId] = useState<string | null>(null);
  const [editSensorName, setEditSensorName] = useState("");
  const [editSensorRole, setEditSensorRole] = useState<BleSensorRole>("balcony_window");

  // Guardrails & autonomy
  const [hvac, setHvac] = useState<LabHvacConfig>(unit.hvacConfig);
  const [autonomy, setAutonomy] = useState<LabAutonomyConfig>(unit.autonomy);
  const [comfort, setComfort] = useState<LabComfortConfig>(
    unit.comfortClimate ?? { enabled: false, targetTempC: 24, deviationC: 1, offDelayMinutes: 0 }
  );

  // Scenarios
  const [scName, setScName] = useState("");
  const [scTrigger, setScTrigger] = useState<LabScenario["triggerType"]>("door_open");
  const [scThreshold, setScThreshold] = useState("24");
  const [scSensorMac, setScSensorMac] = useState("");
  const [scAction, setScAction] = useState<LabScenario["actionType"]>("ac_off");
  const [scActionTemp, setScActionTemp] = useState("24");
  const [scActionMode, setScActionMode] = useState<"cool" | "heat" | "auto">("heat");

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap gap-2">
        {(
          [
            ["sensors", `Sensörler (${sensors.length})`],
            ["policies", "Kısıt & Otonomi"],
            ["comfort", "Konfor İklim"],
            ["scenarios", `Senaryolar (${scenarios.length})`],
            ["hub", "Hub Eşleme"],
          ] as const
        ).map(([k, lbl]) => (
          <button
            key={k}
            type="button"
            onClick={() => setSection(k)}
            className={`min-h-[44px] rounded-xl border px-3 text-xs font-semibold transition ${
              section === k
                ? "border-[#C9A227] bg-[#C9A227]/15 text-[#F2EFE8]"
                : "border-[#2C313D] bg-[#12141A] text-[#8B909A]"
            }`}
          >
            {lbl}
          </button>
        ))}
      </div>

      {/* SECTION: BLE SENSORS */}
      {section === "sensors" && (
        <div className="space-y-4">
          {hubDoc?.nearbyBleSensors && hubDoc.nearbyBleSensors.length > 0 && (
            <div className="space-y-2 rounded-2xl border border-[#2C313D] bg-[#12141A] p-4">
              <div className="text-xs font-bold uppercase tracking-wider text-[#C9A227]">
                Yakındaki BLE Cihazları ({hubDoc.nearbyBleSensors.length})
              </div>
              <div className="flex flex-wrap gap-2">
                {hubDoc.nearbyBleSensors.map((b) => {
                  const paired = sensors.some((s) => s.id === b.mac);
                  const isBthome = b.protocol === "bthome" || b.requiresBindkey === false;
                  return (
                    <div
                      key={b.mac}
                      className={`inline-flex min-h-[44px] flex-wrap items-center gap-2 rounded-xl border px-3 py-1.5 text-xs ${
                        paired
                          ? "border-[#4ADE80]/40 bg-[#4ADE80]/10 text-[#4ADE80]"
                          : "border-[#2C313D] bg-[#171A22] text-[#F2EFE8]"
                      }`}
                    >
                      <button
                        type="button"
                        onClick={() => {
                          setSensorMac(b.mac);
                          if (isBthome) setProtocol("bthome");
                        }}
                        className="font-mono"
                      >
                        {b.mac}
                      </button>
                      <span className="text-[#8B909A]">{b.rssi} dBm</span>
                      {paired ? (
                        <span className="text-[10px] font-bold uppercase">Eşli</span>
                      ) : isBthome ? (
                        <button
                          type="button"
                          disabled={busy || !unit.hubMac}
                          onClick={() =>
                            void runAction(`${b.mac} (BTHome) eklendi.`, async () => {
                              await callFn("setXiaomiSensorBindkey", {
                                propertyId,
                                unitId: unit.id,
                                sensorMac: b.mac,
                                protocol: "bthome",
                                bindkey: "",
                                sensorName: sensorName.trim() || "Balkon Kapısı",
                                location: sensorName.trim() || "Balkon Kapısı",
                                role,
                              });
                            })
                          }
                          className="rounded-lg bg-[#C9A227] px-2.5 py-1 text-[10.5px] font-bold text-[#0B0C0F]"
                        >
                          1 Tıkla Ekle
                        </button>
                      ) : null}
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {/* Pair Form */}
          <div className="space-y-3 rounded-2xl border border-[#2C313D] bg-[#12141A] p-4">
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => setProtocol("bthome")}
                className={`min-h-[44px] rounded-xl border text-xs font-semibold ${
                  protocol === "bthome"
                    ? "border-[#C9A227] bg-[#C9A227] text-[#0B0C0F]"
                    : "border-[#2C313D] bg-[#171A22] text-[#8B909A]"
                }`}
              >
                BTHome v2 (BindKey Yok)
              </button>
              <button
                type="button"
                onClick={() => setProtocol("xiaomi")}
                className={`min-h-[44px] rounded-xl border text-xs font-semibold ${
                  protocol === "xiaomi"
                    ? "border-[#C9A227] bg-[#C9A227] text-[#0B0C0F]"
                    : "border-[#2C313D] bg-[#171A22] text-[#8B909A]"
                }`}
              >
                Xiaomi (BindKey)
              </button>
            </div>
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              <select
                value={role}
                onChange={(e) => setRole(e.target.value as BleSensorRole)}
                className="min-h-[44px] rounded-xl border border-[#2C313D] bg-[#0B0C0F] px-3 text-xs text-[#F2EFE8]"
              >
                {BLE_ROLES.map((r) => (
                  <option key={r.id} value={r.id}>
                    {r.label}
                  </option>
                ))}
              </select>
              <input
                type="text"
                value={sensorName}
                onChange={(e) => setSensorName(e.target.value)}
                placeholder="Sensör adı"
                className="min-h-[44px] rounded-xl border border-[#2C313D] bg-[#0B0C0F] px-3 text-xs text-[#F2EFE8]"
              />
              <input
                type="text"
                value={sensorMac}
                onChange={(e) => setSensorMac(e.target.value)}
                placeholder="MAC (ör. FC4D6A389AE2)"
                className={`min-h-[44px] rounded-xl border border-[#2C313D] bg-[#0B0C0F] px-3 font-mono text-xs text-[#F2EFE8] ${
                  protocol === "bthome" ? "sm:col-span-2" : ""
                }`}
              />
              {protocol === "xiaomi" && (
                <input
                  type="password"
                  value={bindkey}
                  onChange={(e) => setBindkey(e.target.value)}
                  placeholder="32-hex BindKey"
                  className="min-h-[44px] rounded-xl border border-[#2C313D] bg-[#0B0C0F] px-3 font-mono text-xs text-[#F2EFE8]"
                />
              )}
            </div>
            <button
              type="button"
              disabled={
                busy ||
                !unit.hubMac ||
                sensorMac.replace(/[^A-Fa-f0-9]/g, "").length < 12 ||
                (protocol === "xiaomi" && bindkey.replace(/[^A-Fa-f0-9]/g, "").length < 32)
              }
              onClick={() =>
                void runAction("Sensör hub'a eşlendi.", async () => {
                  await callFn("setXiaomiSensorBindkey", {
                    propertyId,
                    unitId: unit.id,
                    sensorMac,
                    protocol,
                    bindkey: protocol === "xiaomi" ? bindkey : "",
                    sensorName: sensorName.trim() || "Sensör",
                    location: sensorName.trim() || "Sensör",
                    role,
                  });
                  setSensorMac("");
                  setBindkey("");
                })
              }
              className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl bg-[#C9A227] px-4 text-xs font-bold text-[#0B0C0F] disabled:opacity-40"
            >
              <Plus className="h-4 w-4" />
              <span>Sensörü Eşle</span>
            </button>
          </div>

          {/* Paired Sensors Management */}
          <div className="space-y-2">
            {sensors.map((s) => {
              const h = getBleHealth(s.rssi, s.lastSeen, nowMs);
              const isEdit = editSensorId === s.id;
              return (
                <div
                  key={s.id}
                  className="rounded-2xl border border-[#2C313D] bg-[#12141A] p-3.5 text-xs"
                >
                  {isEdit ? (
                    <div className="space-y-2">
                      <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                        <input
                          type="text"
                          value={editSensorName}
                          onChange={(e) => setEditSensorName(e.target.value)}
                          className="min-h-[44px] rounded-xl border border-[#2C313D] bg-[#0B0C0F] px-3 text-xs text-[#F2EFE8]"
                        />
                        <select
                          value={editSensorRole}
                          onChange={(e) => setEditSensorRole(e.target.value as BleSensorRole)}
                          className="min-h-[44px] rounded-xl border border-[#2C313D] bg-[#0B0C0F] px-3 text-xs text-[#F2EFE8]"
                        >
                          {BLE_ROLES.map((r) => (
                            <option key={r.id} value={r.id}>
                              {r.label}
                            </option>
                          ))}
                        </select>
                      </div>
                      <div className="flex gap-2">
                        <button
                          type="button"
                          disabled={busy || !editSensorName.trim()}
                          onClick={() =>
                            void runAction("Sensör güncellendi.", async () => {
                              await callFn("updateBleSensor", {
                                propertyId,
                                unitId: unit.id,
                                sensorMac: s.id,
                                sensorName: editSensorName.trim(),
                                role: editSensorRole,
                              });
                              setEditSensorId(null);
                            })
                          }
                          className="min-h-[44px] rounded-xl bg-[#C9A227] px-4 text-xs font-bold text-[#0B0C0F]"
                        >
                          Kaydet
                        </button>
                        <button
                          type="button"
                          onClick={() => setEditSensorId(null)}
                          className="min-h-[44px] rounded-xl border border-[#2C313D] bg-[#171A22] px-4 text-xs text-[#F2EFE8]"
                        >
                          İptal
                        </button>
                      </div>
                    </div>
                  ) : (
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="min-w-0 space-y-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-semibold text-[#F2EFE8]">{s.name || s.id}</span>
                          <span className="font-mono text-[10.5px] text-[#8B909A]">{s.id}</span>
                          <span className="rounded bg-[#171A22] px-1.5 py-0.5 text-[10px] font-bold text-[#C9A227]">
                            {s.protocol === "bthome" ? "BTHome v2" : s.protocol === "xiaomi" ? "Xiaomi" : "BLE"}
                          </span>
                        </div>
                        <div className="flex flex-wrap items-center gap-2 text-[11px] text-[#8B909A]">
                          <SignalBars level={h.level} tone={h.tone} />
                          <span>
                            {h.label} ({h.range}) · {typeof s.rssi === "number" ? `${s.rssi} dBm` : "—"} · {h.ageLabel}
                          </span>
                        </div>
                      </div>
                      <div className="flex items-center gap-1">
                        <button
                          type="button"
                          aria-label="Sensörü düzenle"
                          onClick={() => {
                            setEditSensorId(s.id);
                            setEditSensorName(s.name || s.id);
                            setEditSensorRole((s.role || "balcony_window") as BleSensorRole);
                          }}
                          className="inline-flex h-11 w-11 items-center justify-center rounded-xl border border-[#2C313D] bg-[#171A22] text-[#F2EFE8]"
                        >
                          <Pencil className="h-4 w-4" />
                        </button>
                        <button
                          type="button"
                          aria-label="Sensörü kaldır"
                          disabled={busy}
                          onClick={() => {
                            if (!window.confirm(`${s.name || s.id} sensörünü kaldırmak istiyor musunuz?`)) return;
                            void runAction("Sensör kaldırıldı.", async () => {
                              await callFn("removeXiaomiSensor", {
                                propertyId,
                                unitId: unit.id,
                                sensorMac: s.id,
                              });
                            });
                          }}
                          className="inline-flex h-11 w-11 items-center justify-center rounded-xl border border-[#F87171]/40 bg-[#F87171]/10 text-[#F87171]"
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
        </div>
      )}

      {/* SECTION: GUARDRAILS & AUTONOMY */}
      {section === "policies" && (
        <div className="space-y-4 rounded-2xl border border-[#2C313D] bg-[#12141A] p-4 text-xs">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-[10.5px] uppercase tracking-wider text-[#8B909A]">
                Klima Markası (IRhvac)
              </label>
              <select
                value={hvac.vendor}
                onChange={(e) => setHvac({ ...hvac, vendor: e.target.value })}
                className="min-h-[44px] w-full rounded-xl border border-[#2C313D] bg-[#0B0C0F] px-3 text-xs text-[#F2EFE8]"
              >
                {AC_BRANDS.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.label}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="mb-1 block text-[10.5px] uppercase tracking-wider text-[#8B909A]">
                Maks. Fan Hızı
              </label>
              <select
                value={hvac.maxFanSpeed}
                onChange={(e) => setHvac({ ...hvac, maxFanSpeed: e.target.value as HvacFanSpeed })}
                className="min-h-[44px] w-full rounded-xl border border-[#2C313D] bg-[#0B0C0F] px-3 text-xs text-[#F2EFE8]"
              >
                <option value="low">Düşük</option>
                <option value="medium">Orta</option>
                <option value="high">Yüksek</option>
                <option value="max">Maksimum</option>
              </select>
            </div>
            <div>
              <label className="mb-1 block text-[10.5px] uppercase tracking-wider text-[#8B909A]">
                Min °C
              </label>
              <input
                type="number"
                min={16}
                max={hvac.maxTempC}
                value={hvac.minTempC}
                onChange={(e) => setHvac({ ...hvac, minTempC: Number(e.target.value) })}
                className="min-h-[44px] w-full rounded-xl border border-[#2C313D] bg-[#0B0C0F] px-3 text-xs text-[#F2EFE8]"
              />
            </div>
            <div>
              <label className="mb-1 block text-[10.5px] uppercase tracking-wider text-[#8B909A]">
                Maks °C
              </label>
              <input
                type="number"
                min={hvac.minTempC}
                max={30}
                value={hvac.maxTempC}
                onChange={(e) => setHvac({ ...hvac, maxTempC: Number(e.target.value) })}
                className="min-h-[44px] w-full rounded-xl border border-[#2C313D] bg-[#0B0C0F] px-3 text-xs text-[#F2EFE8]"
              />
            </div>
          </div>

          <div className="space-y-2 border-t border-[#2C313D] pt-3">
            <div className="text-[10.5px] uppercase tracking-wider text-[#8B909A]">
              İzin Verilen Modlar
            </div>
            <div className="flex flex-wrap gap-2">
              {(["cool", "heat", "auto", "dry", "fan"] as HvacMode[]).map((m) => {
                const on = hvac.allowedModes.includes(m);
                return (
                  <button
                    key={m}
                    type="button"
                    onClick={() => {
                      const next = on
                        ? hvac.allowedModes.filter((x) => x !== m)
                        : [...hvac.allowedModes, m];
                      if (!next.some((x) => x !== "off")) return;
                      setHvac({ ...hvac, allowedModes: next });
                    }}
                    className={`min-h-[40px] rounded-lg border px-3 font-semibold uppercase ${
                      on
                        ? "border-[#C9A227] bg-[#C9A227] text-[#0B0C0F]"
                        : "border-[#2C313D] bg-[#171A22] text-[#8B909A]"
                    }`}
                  >
                    {m}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="space-y-3 border-t border-[#2C313D] pt-3">
            <DarkToggle
              label={`Kapı/Pencere Açıkken Klimayı Kapat (${autonomy.doorOpenDelaySec} sn)`}
              checked={autonomy.doorOpenAutoOffEnabled}
              onChange={(v) => setAutonomy({ ...autonomy, doorOpenAutoOffEnabled: v })}
            />
            <div className="flex flex-wrap items-center gap-1.5">
              {[10, 30, 60, 120, 180, 300].map((sec) => (
                <button
                  key={sec}
                  type="button"
                  onClick={() => setAutonomy({ ...autonomy, doorOpenDelaySec: sec })}
                  className={`min-h-[38px] rounded-lg border px-2.5 font-mono text-[11px] font-semibold ${
                    autonomy.doorOpenDelaySec === sec
                      ? "border-[#C9A227] bg-[#C9A227] text-[#0B0C0F]"
                      : "border-[#2C313D] bg-[#171A22] text-[#8B909A]"
                  }`}
                >
                  {sec}s
                </button>
              ))}
              <input
                type="number"
                min={0}
                max={600}
                value={autonomy.doorOpenDelaySec}
                onChange={(e) =>
                  setAutonomy({
                    ...autonomy,
                    doorOpenDelaySec: Math.min(600, Math.max(0, Number(e.target.value) || 0)),
                  })
                }
                className="min-h-[38px] w-20 rounded-lg border border-[#2C313D] bg-[#0B0C0F] px-2 font-mono text-xs text-[#F2EFE8]"
              />
            </div>

            <DarkToggle
              label={`Boş Oda Otomatik Kapatma (${autonomy.unoccupiedTimeoutMinutes} dk)`}
              checked={autonomy.unoccupiedAutoOffEnabled}
              onChange={(v) => setAutonomy({ ...autonomy, unoccupiedAutoOffEnabled: v })}
            />
            <DarkToggle
              label="Check-Out Otomatik Kapatma"
              checked={autonomy.checkoutAutoPowerOff}
              onChange={(v) => setAutonomy({ ...autonomy, checkoutAutoPowerOff: v })}
            />
            <DarkToggle
              label="Turbo İzinli"
              checked={hvac.allowTurbo}
              onChange={(v) => setHvac({ ...hvac, allowTurbo: v })}
            />
          </div>

          <button
            type="button"
            disabled={busy}
            onClick={() =>
              void runAction("Kısıt ve otonomi politikaları kaydedildi.", async () => {
                await callFn("updateUnitPolicies", {
                  propertyId,
                  unitId: unit.id,
                  hvacConfig: hvac,
                  autonomy,
                });
              })
            }
            className="min-h-[48px] w-full rounded-xl bg-[#C9A227] text-xs font-bold text-[#0B0C0F] disabled:opacity-40"
          >
            Politikaları Kaydet &amp; Hub&apos;a Gönder
          </button>
        </div>
      )}

      {/* SECTION: COMFORT CLIMATE */}
      {section === "comfort" && (
        <div className="space-y-4 rounded-2xl border border-[#2C313D] bg-[#12141A] p-4 text-xs">
          <DarkToggle
            label="Konfor İklimlendirme (Saatlik Otomatik)"
            checked={comfort.enabled}
            onChange={(v) => setComfort({ ...comfort, enabled: v })}
          />
          <div className="flex flex-wrap gap-1.5">
            {[20, 21, 22, 23, 24, 25, 26].map((deg) => (
              <button
                key={deg}
                type="button"
                onClick={() => setComfort({ ...comfort, targetTempC: deg })}
                className={`min-h-[44px] min-w-[44px] rounded-xl border font-bold ${
                  comfort.targetTempC === deg
                    ? "border-[#C9A227] bg-[#C9A227] text-[#0B0C0F]"
                    : "border-[#2C313D] bg-[#171A22] text-[#F2EFE8]"
                }`}
              >
                {deg}°
              </button>
            ))}
          </div>
          <div className="grid grid-cols-2 gap-2">
            {([1, 2] as const).map((d) => (
              <button
                key={d}
                type="button"
                onClick={() => setComfort({ ...comfort, deviationC: d })}
                className={`min-h-[46px] rounded-xl border font-semibold ${
                  comfort.deviationC === d
                    ? "border-[#C9A227] bg-[#C9A227] text-[#0B0C0F]"
                    : "border-[#2C313D] bg-[#171A22] text-[#8B909A]"
                }`}
              >
                ±{d}°C ({comfort.targetTempC - d}° / {comfort.targetTempC + d}°)
              </button>
            ))}
          </div>
          <div className="grid grid-cols-4 gap-2">
            {([0, 10, 20, 30] as const).map((m) => (
              <button
                key={m}
                type="button"
                onClick={() => setComfort({ ...comfort, offDelayMinutes: m })}
                className={`min-h-[44px] rounded-xl border font-semibold ${
                  comfort.offDelayMinutes === m
                    ? "border-[#C9A227] bg-[#C9A227] text-[#0B0C0F]"
                    : "border-[#2C313D] bg-[#171A22] text-[#8B909A]"
                }`}
              >
                {m === 0 ? "Hemen" : `${m} dk`}
              </button>
            ))}
          </div>
          <button
            type="button"
            disabled={busy}
            onClick={() =>
              void runAction("Konfor iklimlendirme kaydedildi.", async () => {
                await callFn("updateUnitComfortClimate", {
                  propertyId,
                  unitId: unit.id,
                  ...comfort,
                });
              })
            }
            className="min-h-[48px] w-full rounded-xl bg-[#C9A227] text-xs font-bold text-[#0B0C0F] disabled:opacity-40"
          >
            Konfor Ayarlarını Kaydet
          </button>
        </div>
      )}

      {/* SECTION: SCENARIOS */}
      {section === "scenarios" && (
        <div className="space-y-4">
          <div className="space-y-3 rounded-2xl border border-[#2C313D] bg-[#12141A] p-4 text-xs">
            <input
              type="text"
              value={scName}
              onChange={(e) => setScName(e.target.value)}
              placeholder="Senaryo adı"
              className="min-h-[44px] w-full rounded-xl border border-[#2C313D] bg-[#0B0C0F] px-3 text-xs text-[#F2EFE8]"
            />
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              <select
                value={scTrigger}
                onChange={(e) => setScTrigger(e.target.value as LabScenario["triggerType"])}
                className="min-h-[44px] rounded-xl border border-[#2C313D] bg-[#0B0C0F] px-3 text-xs text-[#F2EFE8]"
              >
                <option value="door_open">Kapı/Pencere Açılırsa</option>
                <option value="door_closed">Kapı/Pencere Kapanırsa</option>
                <option value="light_dark">Ortam Karanlık</option>
                <option value="light_dim">Ortam Loş</option>
                <option value="light_bright">Ortam Aydınlık</option>
                <option value="temp_above">Sıcaklık Üstü (°C)</option>
                <option value="temp_below">Sıcaklık Altı (°C)</option>
                <option value="humidity_above">Nem Üstü (%)</option>
                <option value="unoccupied_timeout">Boş Oda (dk)</option>
              </select>
              {["temp_above", "temp_below", "humidity_above", "unoccupied_timeout"].includes(scTrigger) ? (
                <input
                  type="number"
                  value={scThreshold}
                  onChange={(e) => setScThreshold(e.target.value)}
                  className="min-h-[44px] rounded-xl border border-[#2C313D] bg-[#0B0C0F] px-3 text-xs text-[#F2EFE8]"
                />
              ) : (
                <select
                  value={scSensorMac}
                  onChange={(e) => setScSensorMac(e.target.value)}
                  className="min-h-[44px] rounded-xl border border-[#2C313D] bg-[#0B0C0F] px-3 text-xs text-[#F2EFE8]"
                >
                  <option value="">Tüm Sensörler</option>
                  {sensors.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name || s.id}
                    </option>
                  ))}
                </select>
              )}
              <select
                value={scAction}
                onChange={(e) => setScAction(e.target.value as LabScenario["actionType"])}
                className="min-h-[44px] rounded-xl border border-[#2C313D] bg-[#0B0C0F] px-3 text-xs text-[#F2EFE8]"
              >
                <option value="ac_off">Klimayı Kapat</option>
                <option value="ac_set">Klimayı Ayarla</option>
                <option value="tv_off">TV&apos;yi Kapat</option>
                <option value="notify_manager">Bildirim Gönder</option>
              </select>
              {scAction === "ac_set" && (
                <div className="flex gap-2">
                  <select
                    value={scActionMode}
                    onChange={(e) => setScActionMode(e.target.value as "cool" | "heat" | "auto")}
                    className="min-h-[44px] flex-1 rounded-xl border border-[#2C313D] bg-[#0B0C0F] px-2 text-xs text-[#F2EFE8]"
                  >
                    <option value="heat">Isıt</option>
                    <option value="cool">Soğut</option>
                    <option value="auto">Oto</option>
                  </select>
                  <input
                    type="number"
                    min={16}
                    max={30}
                    value={scActionTemp}
                    onChange={(e) => setScActionTemp(e.target.value)}
                    className="min-h-[44px] w-20 rounded-xl border border-[#2C313D] bg-[#0B0C0F] px-2 text-xs text-[#F2EFE8]"
                  />
                </div>
              )}
            </div>
            <button
              type="button"
              disabled={busy}
              onClick={() =>
                void runAction("Senaryo kaydedildi.", async () => {
                  await callFn("upsertUnitScenario", {
                    propertyId,
                    unitId: unit.id,
                    name: scName.trim() || `${scTrigger} → ${scAction}`,
                    enabled: true,
                    triggerType: scTrigger,
                    thresholdValue: Number(scThreshold) || 0,
                    sensorMac: scSensorMac || null,
                    actionType: scAction,
                    actionTempC: scAction === "ac_set" ? Number(scActionTemp) || 24 : null,
                    actionMode: scAction === "ac_set" ? scActionMode : null,
                  });
                  setScName("");
                })
              }
              className="min-h-[44px] rounded-xl bg-[#C9A227] px-4 text-xs font-bold text-[#0B0C0F]"
            >
              Senaryo Ekle
            </button>
          </div>

          <div className="space-y-2">
            {scenarios.map((sc) => (
              <div
                key={sc.id}
                className="flex items-center justify-between gap-2 rounded-2xl border border-[#2C313D] bg-[#12141A] p-3 text-xs"
              >
                <div className="min-w-0">
                  <div className="truncate font-semibold text-[#F2EFE8]">{sc.name}</div>
                  <div className="font-mono text-[10.5px] text-[#8B909A]">
                    {sc.triggerType} ({sc.thresholdValue}) → {sc.actionType}
                    {sc.actionTempC ? ` ${sc.actionTempC}°C` : ""}
                  </div>
                </div>
                <button
                  type="button"
                  aria-label="Senaryoyu sil"
                  disabled={busy}
                  onClick={() =>
                    void runAction("Senaryo silindi.", async () => {
                      await callFn("deleteUnitScenario", {
                        propertyId,
                        unitId: unit.id,
                        scenarioId: sc.id,
                      });
                    })
                  }
                  className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-[#F87171]/40 bg-[#F87171]/10 text-[#F87171]"
                >
                  <Trash2 className="h-4 w-4" />
                </button>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* SECTION: HUB BINDING */}
      {section === "hub" && (
        <div className="space-y-3 rounded-2xl border border-[#2C313D] bg-[#12141A] p-4 text-xs">
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
            <select
              value={hubMode}
              onChange={(e) => setHubMode(e.target.value as "tasmota" | "purely_firmware")}
              className="min-h-[44px] rounded-xl border border-[#2C313D] bg-[#0B0C0F] px-3 text-xs text-[#F2EFE8]"
            >
              <option value="tasmota">Tasmota HTTP / Berry</option>
              <option value="purely_firmware">Purely Native Firmware</option>
            </select>
            <input
              type="text"
              value={hubMac}
              onChange={(e) => setHubMac(e.target.value)}
              placeholder="MAC"
              className="min-h-[44px] rounded-xl border border-[#2C313D] bg-[#0B0C0F] px-3 font-mono text-xs text-[#F2EFE8]"
            />
            <input
              type="text"
              value={hubIp}
              onChange={(e) => setHubIp(e.target.value)}
              placeholder="Yerel IP (192.168.1.109)"
              className="min-h-[44px] rounded-xl border border-[#2C313D] bg-[#0B0C0F] px-3 font-mono text-xs text-[#F2EFE8]"
            />
          </div>
          <button
            type="button"
            disabled={busy || hubMac.length < 12}
            onClick={() =>
              void runAction("Hub birime eşlendi.", async () => {
                const res = await callFn<Record<string, unknown>, { hubAuthToken: string }>(
                  "registerHubToUnit",
                  {
                    propertyId,
                    unitId: unit.id,
                    hubMac,
                    deviceName: `${unit.name} Hub`,
                    hubMode,
                    localIp: hubIp,
                  }
                );
                setIssuedToken(res.hubAuthToken);
              })
            }
            className="min-h-[44px] rounded-xl bg-[#C9A227] px-4 text-xs font-bold text-[#0B0C0F] disabled:opacity-40"
          >
            Hub&apos;ı Yeniden Eşle / Token Üret
          </button>
          {issuedToken && (
            <div className="space-y-1.5 rounded-xl border border-[#F59E0B]/50 bg-[#F59E0B]/10 p-3">
              <div className="font-semibold text-[#FBBF24]">
                Tek seferlik hubAuthToken (gizli tutun):
              </div>
              <code className="block break-all font-mono text-[11px] text-[#F2EFE8]">
                {issuedToken}
              </code>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

/* =========================================================
   TAB 5: HAM VERİ (Developer JSON Inspector & Diagnostics)
   ========================================================= */
export function InspectorView({
  unit,
  hubDoc,
  sensors,
  learned,
  commands,
  scenarios,
  nowMs,
}: {
  unit: LabUnit;
  hubDoc: LabHubDoc | null;
  sensors: LabBleSensor[];
  learned: LabLearnedSignal[];
  commands: LabCommandLog[];
  scenarios: LabScenario[];
  nowMs: number;
}) {
  const [target, setTarget] = useState<"hub" | "unit" | "ble" | "learned" | "commands" | "scenarios">("hub");
  const [copied, setCopied] = useState(false);

  const payloadObj = useMemo(() => {
    const raw =
      target === "hub"
        ? hubDoc?.raw ?? null
        : target === "unit"
          ? unit.raw ?? null
          : target === "ble"
            ? sensors.map((s) => ({ id: s.id, ...(s.raw || {}) }))
            : target === "learned"
              ? learned.map((l) => ({ id: l.id, ...(l.raw || {}) }))
              : target === "commands"
                ? commands.map((c) => ({ id: c.id, ...(c.raw || {}) }))
                : scenarios;
    return redactSecrets(raw);
  }, [target, hubDoc, unit, sensors, learned, commands, scenarios]);

  const jsonText = useMemo(() => JSON.stringify(payloadObj, null, 2), [payloadObj]);

  const hubAge = formatAge(hubDoc?.lastSeen ?? hubDoc?.updatedAt ?? null, nowMs);
  const failedCmds = commands.filter((c) => c.status !== "done" || c.hubAcked === false).length;
  const rtts = commands
    .map((c) => c.roundtripMs)
    .filter((v): v is number => typeof v === "number" && Number.isFinite(v));
  const avgRtt = rtts.length > 0 ? Math.round(rtts.reduce((a, b) => a + b, 0) / rtts.length) : null;

  const checks = [
    {
      label: "Hub Canlı Heartbeat (<120 sn)",
      ok: Boolean(hubDoc?.online && hubAge.ageSec !== null && hubAge.ageSec <= 120),
      detail: hubDoc?.online ? `Son paket: ${hubAge.label}` : "Çevrimdışı",
    },
    {
      label: "BLE Sensör Tazeliği (<5 dk)",
      ok: sensors.length > 0 && sensors.every((s) => !getBleHealth(s.rssi, s.lastSeen, nowMs).stale),
      detail:
        sensors.length === 0
          ? "Sensör eşli değil"
          : `${sensors.filter((s) => !getBleHealth(s.rssi, s.lastSeen, nowMs).stale).length}/${sensors.length} taze`,
    },
    {
      label: "Düşük Pil Kontrolü (≥%20)",
      ok: sensors.every((s) => typeof s.battery !== "number" || s.battery >= 20),
      detail: sensors.map((s) => `${s.name || s.id}: ${s.battery ?? "—"}%`).join(" · ") || "—",
    },
    {
      label: "Son Komut ACK Sağlığı",
      ok: commands.length > 0 && failedCmds === 0,
      detail:
        commands.length === 0
          ? "Komut kaydı yok"
          : `${commands.length - failedCmds}/${commands.length} OK${avgRtt ? ` · Ort ${avgRtt} ms` : ""}`,
    },
  ];

  const downloadBundle = () => {
    const bundle = redactSecrets({
      exportedAt: new Date().toISOString(),
      hubMac: unit.hubMac,
      unit: unit.raw ?? unit,
      device: hubDoc?.raw ?? null,
      ble: sensors.map((s) => ({ id: s.id, ...(s.raw || {}) })),
      learned: learned.map((l) => ({ id: l.id, ...(l.raw || {}) })),
      commands: commands.map((c) => ({ id: c.id, ...(c.raw || {}) })),
      scenarios,
    });
    downloadTextFile(
      `purely-hub-lab-bundle-${unit.roomNumber}-${new Date().toISOString().slice(0, 10)}.json`,
      JSON.stringify(bundle, null, 2),
      "application/json"
    );
    toast.success("Tam tanı paketi (JSON) indirildi. Gizli anahtarlar maskelendi.");
  };

  return (
    <div className="space-y-4">
      {/* Live Diagnostics Summary */}
      <div className="space-y-3 rounded-2xl border border-[#2C313D] bg-[#12141A] p-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-[#C9A227]">
            <ShieldCheck className="h-4 w-4" />
            <span>Otomatik Sistem Tanılama</span>
          </div>
          <button
            type="button"
            onClick={downloadBundle}
            className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl bg-[#C9A227] px-3 text-xs font-bold text-[#0B0C0F]"
          >
            <Download className="h-3.5 w-3.5" />
            <span>Tanı Paketi (.json)</span>
          </button>
        </div>
        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
          {checks.map((c) => (
            <div
              key={c.label}
              className="flex items-start gap-2 rounded-xl border border-[#2C313D] bg-[#171A22] p-3 text-xs"
            >
              {c.ok ? (
                <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-[#4ADE80]" />
              ) : (
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-[#F59E0B]" />
              )}
              <div className="min-w-0">
                <div className="font-semibold text-[#F2EFE8]">{c.label}</div>
                <div className="break-words text-[11px] text-[#8B909A]">{c.detail}</div>
              </div>
            </div>
          ))}
        </div>
      </div>

      {/* Redacted JSON Viewer */}
      <div className="space-y-3 rounded-2xl border border-[#2C313D] bg-[#12141A] p-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap gap-1.5">
            {(
              [
                ["hub", "device"],
                ["unit", "unit"],
                ["ble", "ble"],
                ["learned", "learned"],
                ["commands", "commands"],
                ["scenarios", "scenarios"],
              ] as const
            ).map(([k, lbl]) => (
              <button
                key={k}
                type="button"
                onClick={() => setTarget(k)}
                className={`min-h-[38px] rounded-lg border px-2.5 font-mono text-[11px] font-semibold ${
                  target === k
                    ? "border-[#C9A227] bg-[#C9A227] text-[#0B0C0F]"
                    : "border-[#2C313D] bg-[#171A22] text-[#8B909A]"
                }`}
              >
                {lbl}
              </button>
            ))}
          </div>
          <button
            type="button"
            onClick={() => {
              if (!navigator.clipboard) return;
              void navigator.clipboard.writeText(jsonText).then(() => {
                setCopied(true);
                setTimeout(() => setCopied(false), 1500);
                toast.success("JSON panoya kopyalandı (hassas anahtarlar maskeli).");
              });
            }}
            className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg border border-[#2C313D] bg-[#171A22] px-3 text-[11px] font-semibold text-[#F2EFE8]"
          >
            {copied ? <Check className="h-3.5 w-3.5 text-[#4ADE80]" /> : <Copy className="h-3.5 w-3.5" />}
            <span>{copied ? "Kopyalandı" : "JSON Kopyala"}</span>
          </button>
        </div>

        <pre className="max-h-[58vh] overflow-auto rounded-xl border border-[#2C313D] bg-[#0B0C0F] p-3 font-mono text-[11px] leading-relaxed text-[#E5E7EB]">
          {jsonText}
        </pre>
        <p className="text-[10.5px] text-[#8B909A]">
          Güvenlik gereği <code className="text-[#C9A227]">bindkey</code>, <code className="text-[#C9A227]">token</code>, <code className="text-[#C9A227]">secret</code> ve benzeri alanlar otomatik olarak <code className="text-[#F2EFE8]">[REDACTED]</code> şeklinde maskelenir.
        </p>
      </div>
    </div>
  );
}

function DarkToggle({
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
      <span className="text-xs text-[#F2EFE8]">{label}</span>
      <button
        type="button"
        role="switch"
        aria-checked={checked}
        onClick={() => onChange(!checked)}
        className={`relative inline-flex h-7 w-12 shrink-0 cursor-pointer items-center rounded-full border transition-colors ${
          checked ? "border-[#C9A227] bg-[#C9A227]" : "border-[#2C313D] bg-[#171A22]"
        }`}
      >
        <span
          className={`inline-block h-5 w-5 rounded-full bg-[#0B0C0F] shadow transition-transform ${
            checked ? "translate-x-6" : "translate-x-1"
          }`}
        />
      </button>
    </div>
  );
}
