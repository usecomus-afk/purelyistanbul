import { NextResponse } from 'next/server';
import { getAdminDbOrNull } from '@/lib/firebase-admin';
import { rateLimit } from '@/lib/api-auth';
import { getPurelyRemoteAdminDbOrNull } from '@/lib/purely-remote-admin';

interface StoredRemoteHub {
  enabled?: boolean;
  propertyId?: string;
  unitId?: string;
  hubMac?: string;
  activeQrUrl?: string;
}

interface StoredRoom {
  id?: string;
  number?: string;
  remoteHub?: StoredRemoteHub;
}

function normalizeRoomKey(raw: string): string {
  return raw
    .trim()
    .toLowerCase()
    .replace(/^(oda|room|suite|suit|birim|unit)[\s\-_#:]*/i, '')
    .trim();
}

function sanitizeHttpsUrl(raw: unknown): string | null {
  if (typeof raw !== 'string' || !raw.trim()) return null;
  try {
    const parsed = new URL(raw.trim());
    if (parsed.protocol !== 'https:' && parsed.hostname !== 'localhost') return null;
    return parsed.toString();
  } catch {
    return null;
  }
}

function toMillis(ts: unknown): number | null {
  if (!ts) return null;
  if (typeof ts === 'number' && Number.isFinite(ts)) return ts;
  if (typeof ts === 'string') {
    const parsed = Date.parse(ts);
    return Number.isFinite(parsed) ? parsed : null;
  }
  if (typeof ts === 'object' && ts !== null && 'toMillis' in ts && typeof (ts as { toMillis: unknown }).toMillis === 'function') {
    try {
      return (ts as { toMillis: () => number }).toMillis();
    } catch {
      return null;
    }
  }
  return null;
}

/**
 * Mevcut otel oda QR kodları (/stay/{hotelId}/{roomNumber}) değişmeden,
 * misafir "Kumanda" sekmesine tıkladığında o birimin güncel PurelyRemoteHub
 * QR oturumunu canlı olarak çözer (check-in / check-out anında senkronize olur).
 */
export async function GET(req: Request) {
  const limited = rateLimit(req, 'remote-hub-room-session', 120, 15 * 60 * 1000);
  if (limited) return limited;

  const { searchParams } = new URL(req.url);
  const hotelId = (searchParams.get('hotelId') || '').trim();
  const roomId = (searchParams.get('roomId') || '').trim();

  if (!hotelId || !roomId || hotelId.length > 120 || roomId.length > 80) {
    return NextResponse.json(
      { success: false, enabled: false, active: false, qrUrl: null, error: 'Geçersiz oda parametresi.' },
      { status: 400 }
    );
  }

  const xeniosDb = getAdminDbOrNull();
  if (!xeniosDb) {
    return NextResponse.json(
      { success: false, enabled: false, active: false, qrUrl: null, error: 'Veritabanı bağlantısı yok.' },
      { status: 503 }
    );
  }

  try {
    const hotelSnap = await xeniosDb.collection('hotels').doc(hotelId).get();
    if (!hotelSnap.exists) {
      return NextResponse.json(
        { success: true, enabled: false, active: false, qrUrl: null, reason: 'hotel_not_found' },
        { headers: { 'Cache-Control': 'no-store' } }
      );
    }

    const hotelData = hotelSnap.data() as { rooms?: StoredRoom[] } | undefined;
    const rooms = Array.isArray(hotelData?.rooms) ? hotelData.rooms : [];
    const targetExact = roomId.toLowerCase();
    const targetNorm = normalizeRoomKey(roomId);

    const isPreviewRoom =
      targetExact === 'test' ||
      targetExact === 'demo' ||
      targetExact === 'preview' ||
      targetNorm === 'test' ||
      targetNorm === 'demo';

    let matchedRoom = rooms.find((r) => {
      const rNum = (r.number || '').trim().toLowerCase();
      const rId = (r.id || '').trim().toLowerCase();
      return (
        rNum === targetExact ||
        rId === targetExact ||
        (targetNorm.length > 0 &&
          (normalizeRoomKey(rNum) === targetNorm || normalizeRoomKey(rId) === targetNorm))
      );
    });

    // TEST / DEMO önizleme linkinde doğrudan otelin ilk aktif kumandalı odasını aç
    if (!matchedRoom && isPreviewRoom) {
      matchedRoom = rooms.find((r) => Boolean(r.remoteHub?.enabled)) || rooms[0];
    }

    const link = matchedRoom?.remoteHub;
    if (!link?.enabled) {
      return NextResponse.json(
        { success: true, enabled: false, active: false, qrUrl: null, reason: 'room_not_linked' },
        { headers: { 'Cache-Control': 'no-store' } }
      );
    }

    // 1) Öncelik: PurelyRemoteHub Firestore üzerinden birimin CANLI guestAccess durumunu oku.
    //    Böylece check-in yenilendiğinde veya check-out / iptal yapıldığında basılı oda QR kodu
    //    hiç değişmeden yeni oturumu açar veya erişimi otomatik kilitler.
    const remoteDb = getPurelyRemoteAdminDbOrNull();
    if (remoteDb && link.propertyId && link.unitId) {
      try {
        const unitSnap = await remoteDb
          .collection('properties')
          .doc(link.propertyId)
          .collection('units')
          .doc(link.unitId)
          .get();

        if (unitSnap.exists) {
          const unitData = unitSnap.data() as {
            name?: string;
            roomNumber?: string;
            guestAccess?: {
              active?: boolean;
              qrUrl?: string | null;
              validUntil?: unknown;
            };
          };
          const ga = unitData.guestAccess;
          const validUntilMs = toMillis(ga?.validUntil);
          const notExpired = validUntilMs === null || validUntilMs > Date.now();
          const liveUrl = ga?.active && notExpired ? sanitizeHttpsUrl(ga.qrUrl) : null;

          return NextResponse.json(
            {
              success: true,
              enabled: true,
              active: Boolean(liveUrl),
              qrUrl: liveUrl,
              unitName: unitData.name || null,
              roomNumber: unitData.roomNumber || matchedRoom?.number || roomId,
              source: 'live',
              reason: liveUrl ? null : 'inactive_or_expired',
            },
            { headers: { 'Cache-Control': 'no-store' } }
          );
        }
      } catch (remoteErr) {
        console.warn('[remote-hub/room-session] Canlı unit okuma uyarısı, fallback kullanılıyor:', remoteErr);
      }
    }

    // 2) Fallback: Oda kaydındaki son aktif URL
    const fallbackUrl = sanitizeHttpsUrl(link.activeQrUrl);
    return NextResponse.json(
      {
        success: true,
        enabled: true,
        active: Boolean(fallbackUrl),
        qrUrl: fallbackUrl,
        roomNumber: matchedRoom?.number || roomId,
        source: 'cached_room_link',
        reason: fallbackUrl ? null : 'no_active_qr',
      },
      { headers: { 'Cache-Control': 'no-store' } }
    );
  } catch (err) {
    console.error('[remote-hub/room-session] Hata:', err);
    return NextResponse.json(
      { success: false, enabled: false, active: false, qrUrl: null, error: 'Oda kumanda bilgisi okunamadı.' },
      { status: 500 }
    );
  }
}
