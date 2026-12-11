"use client";

import { useEffect, useMemo, useState } from "react";
import { ExternalLink, Loader2, Lock, Snowflake, Tv } from "lucide-react";
import type { Hotel, Language } from "@/lib/types";

interface GuestRemoteTabProps {
  hotel: Hotel;
  roomNumber: string;
  lang: Language;
}

const REMOTE_COPY: Record<
  Language,
  {
    title: string;
    subtitle: string;
    loading: string;
    lockedTitle: string;
    lockedBody: string;
    openFullscreen: string;
  }
> = {
  tr: {
    title: "Oda TV & Klima Kumandası",
    subtitle: "Odanızdaki klima ve TV'yi doğrudan kontrol edin",
    loading: "Akıllı kumanda bağlanıyor…",
    lockedTitle: "Akıllı Kumanda Aktif Değil",
    lockedBody:
      "Bu birim için akıllı TV/Klima kumandası henüz aktif edilmemiş veya check-out saatiniz dolmuş. Destek için resepsiyonla iletişime geçebilirsiniz.",
    openFullscreen: "Tam ekranda aç",
  },
  en: {
    title: "In-Room TV & AC Remote",
    subtitle: "Control your room climate and television directly",
    loading: "Connecting smart room remote…",
    lockedTitle: "Smart Remote Unavailable",
    lockedBody:
      "Smart TV & AC control is either not enabled for this unit yet or your check-out time has passed. Please contact reception for assistance.",
    openFullscreen: "Open full screen",
  },
  de: {
    title: "TV- & Klima-Fernbedienung",
    subtitle: "Steuern Sie Klimaanlage und Fernseher direkt im Zimmer",
    loading: "Fernbedienung wird verbunden…",
    lockedTitle: "Fernbedienung nicht aktiv",
    lockedBody:
      "Die Steuerung ist für dieses Zimmer derzeit nicht aktiv oder Ihre Check-out-Zeit ist abgelaufen.",
    openFullscreen: "Im Vollbild öffnen",
  },
  fr: {
    title: "Télécommande TV & Clim",
    subtitle: "Contrôlez directement la climatisation et la télévision",
    loading: "Connexion à la télécommande…",
    lockedTitle: "Télécommande indisponible",
    lockedBody:
      "Le contrôle TV et climatisation n'est pas actif pour cette unité ou votre heure de départ est dépassée.",
    openFullscreen: "Ouvrir en plein écran",
  },
  ru: {
    title: "Пульт ТВ и Кондиционера",
    subtitle: "Управляйте климатом и телевизором прямо из номера",
    loading: "Подключение пульта…",
    lockedTitle: "Пульт недоступен",
    lockedBody:
      "Управление ТВ и кондиционером для этого номера не активировано или время выезда истекло.",
    openFullscreen: "Открыть на весь экран",
  },
  ar: {
    title: "التحكم بالتلفاز والتكييف",
    subtitle: "تحكم بمكيف الغرفة والتلفاز مباشرة من هاتفك",
    loading: "جارٍ الاتصال بجهاز التحكم…",
    lockedTitle: "جهاز التحكم غير متاح",
    lockedBody:
      "التحكم الذكي غير مفعل لهذه الوحدة حالياً أو انتهى وقت المغادرة.",
    openFullscreen: "فتح بملء الشاشة",
  },
};

function normalizeRoomKey(raw: string): string {
  return raw
    .trim()
    .toLowerCase()
    .replace(/^(oda|room|suite|suit|birim|unit)[\s\-_#:]*/i, "")
    .trim();
}

function buildEmbedAndStandalone(rawUrl: string | null | undefined): {
  embedUrl: string | null;
  standaloneUrl: string | null;
} {
  if (!rawUrl) return { embedUrl: null, standaloneUrl: null };
  try {
    const parsed = new URL(rawUrl.trim());
    if (parsed.protocol !== "https:" && parsed.hostname !== "localhost") {
      return { embedUrl: null, standaloneUrl: null };
    }
    const standalone = parsed.toString();
    parsed.searchParams.set("embed", "1");
    return { embedUrl: parsed.toString(), standaloneUrl: standalone };
  } catch {
    return { embedUrl: null, standaloneUrl: null };
  }
}

export function GuestRemoteTab({ hotel, roomNumber, lang }: GuestRemoteTabProps) {
  const [loaded, setLoaded] = useState(false);
  const [resolving, setResolving] = useState(true);
  const [resolvedQrUrl, setResolvedQrUrl] = useState<string | null | undefined>(undefined);
  const copy = REMOTE_COPY[lang] || REMOTE_COPY.en;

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

  // Mevcut basılı oda QR kodu (/stay/{hotelId}/{roomNumber}) değişmeden,
  // sunucudan o birimin güncel PurelyRemoteHub oturumunu canlı olarak çöz.
  useEffect(() => {
    let cancelled = false;
    setResolving(true);
    setLoaded(false);

    const hotelId = (hotel?.id || "").trim();
    const roomKey = (roomNumber || "").trim();
    if (!hotelId || !roomKey) {
      setResolvedQrUrl(null);
      setResolving(false);
      return;
    }

    (async () => {
      try {
        const res = await fetch(
          `/api/remote-hub/room-session?hotelId=${encodeURIComponent(hotelId)}&roomId=${encodeURIComponent(roomKey)}`,
          { cache: "no-store" }
        );
        if (!res.ok) {
          if (!cancelled) setResolvedQrUrl(undefined);
          return;
        }
        const data = (await res.json()) as {
          success?: boolean;
          active?: boolean;
          qrUrl?: string | null;
        };
        if (!cancelled) {
          setResolvedQrUrl(data.active && data.qrUrl ? data.qrUrl : null);
        }
      } catch {
        // Ağ hatasında yerel oda bağlantısına düş
        if (!cancelled) setResolvedQrUrl(undefined);
      } finally {
        if (!cancelled) setResolving(false);
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [hotel?.id, roomNumber]);

  const { embedUrl, standaloneUrl } = useMemo(() => {
    if (resolvedQrUrl !== undefined) {
      return buildEmbedAndStandalone(resolvedQrUrl);
    }
    const link = matchedRoom?.remoteHub;
    if (!link?.enabled || !link.activeQrUrl) {
      return { embedUrl: null, standaloneUrl: null };
    }
    return buildEmbedAndStandalone(link.activeQrUrl);
  }, [resolvedQrUrl, matchedRoom]);

  return (
    <section className="w-full max-w-full pb-28">
      <div className="mb-3 flex items-center justify-between gap-2 px-1">
        <div className="min-w-0">
          <h2 className="font-luxury-serif text-[20px] sm:text-[22px] font-semibold tracking-[0.03em] text-[#141414]">
            {copy.title}
          </h2>
          <p className="font-luxury-sans text-xs text-[#5C4938]">
            {hotel.name} · {roomNumber} — {copy.subtitle}
          </p>
        </div>
        <div className="flex shrink-0 items-center gap-1.5 text-[#8E7252]">
          <Tv className="h-4 w-4" aria-hidden="true" />
          <Snowflake className="h-4 w-4" aria-hidden="true" />
        </div>
      </div>

      {resolving ? (
        <div className="luxury-service-card rounded-[24px] p-10 text-center space-y-3">
          <Loader2 className="mx-auto h-6 w-6 animate-spin text-[#1F4A2E]" />
          <p className="font-luxury-sans text-xs font-medium text-[#5C4938]">
            {copy.loading}
          </p>
        </div>
      ) : !embedUrl ? (
        <div className="luxury-service-card rounded-[24px] p-6 text-center space-y-3">
          <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-[#F3E3D8] text-[#9C4E24]">
            <Lock className="h-5 w-5" aria-hidden="true" />
          </div>
          <h3 className="font-luxury-serif text-lg font-semibold text-[#141414]">
            {copy.lockedTitle}
          </h3>
          <p className="font-luxury-sans text-xs leading-relaxed text-[#5C4938]">
            {copy.lockedBody}
          </p>
        </div>
      ) : (
        <div className="relative overflow-hidden rounded-[24px] border border-[rgba(230,185,75,0.45)] bg-[#F4F1EA] shadow-[0_10px_30px_rgba(32,26,18,0.1)]">
          {!loaded && (
            <div className="absolute inset-0 z-10 flex flex-col items-center justify-center gap-2.5 bg-[#F4F1EA] text-xs font-medium text-[#686860]">
              <Loader2 className="h-6 w-6 animate-spin text-[#1F4A2E]" />
              <span>{copy.loading}</span>
            </div>
          )}

          <iframe
            title={copy.title}
            src={embedUrl}
            onLoad={() => setLoaded(true)}
            allow="vibration"
            className="block h-[76dvh] min-h-[580px] w-full border-0 bg-[#F4F1EA]"
          />

          {standaloneUrl && (
            <div className="flex justify-center border-t border-[#DDD8CC] bg-[#F4F1EA] py-2">
              <a
                href={standaloneUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex min-h-[44px] items-center gap-1.5 px-3 text-xs font-medium text-[#1F4A2E] underline-offset-4 hover:underline"
              >
                <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
                <span>{copy.openFullscreen}</span>
              </a>
            </div>
          )}
        </div>
      )}
    </section>
  );
}
