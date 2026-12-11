import { NextResponse } from 'next/server';
import { getAdminEmail, rateLimit, verifyIdToken } from '@/lib/api-auth';
import {
  getPurelyRemoteAdminAuthOrNull,
  getPurelyRemoteDefaultManagerUid,
} from '@/lib/purely-remote-admin';

const ALLOWED_ROLES = new Set(['admin', 'pilot', 'hotel_manager']);

/**
 * PurelyAdmin (/admin) veya Otel Yönetim Paneli (/hotel-portal) oturumu zaten açık olan
 * yetkili yöneticiler için ikinci şifre sormadan `purely-remote-hub` Firebase Custom Token üretir.
 */
export async function POST(req: Request) {
  const limited = rateLimit(req, 'remote-hub-sso', 30, 15 * 60 * 1000);
  if (limited) return limited;

  const decoded = await verifyIdToken(req);
  if (!decoded || decoded.firebase?.sign_in_provider === 'anonymous') {
    return NextResponse.json(
      { success: false, error: 'Önce PurelyAdmin veya Otel Yönetim Paneli oturumu açılmalıdır.' },
      { status: 401 }
    );
  }

  const role = typeof decoded.role === 'string' ? decoded.role : '';
  const email = (decoded.email || '').trim().toLowerCase();
  const isKnownAdminEmail =
    email === getAdminEmail() ||
    email === 'eanilaslan@gmail.com' ||
    email === 'anilaslan@usecomus.com' ||
    email === 'hi@usecomus.com';

  if (!ALLOWED_ROLES.has(role) && !isKnownAdminEmail) {
    return NextResponse.json(
      { success: false, error: 'PurelyRemoteHub erişimi için yönetici yetkisi gerekir.' },
      { status: 403 }
    );
  }

  const remoteAuth = getPurelyRemoteAdminAuthOrNull();
  if (!remoteAuth) {
    return NextResponse.json(
      { success: false, error: 'Sunucu SSO köprüsü yapılandırılmamış.' },
      { status: 503 }
    );
  }

  try {
    const targetUid = getPurelyRemoteDefaultManagerUid();
    const customToken = await remoteAuth.createCustomToken(targetUid, {
      role: 'manager',
      ssoSource: 'purelyistanbul',
      staffEmail: email || undefined,
    });

    return NextResponse.json(
      {
        success: true,
        customToken,
        uid: targetUid,
      },
      {
        headers: {
          'Cache-Control': 'no-store, no-cache, must-revalidate',
        },
      }
    );
  } catch (err) {
    console.error('[remote-hub/sso-token] Custom token üretilemedi:', err);
    return NextResponse.json(
      { success: false, error: 'Otomatik oturum köprüsü oluşturulamadı.' },
      { status: 500 }
    );
  }
}
