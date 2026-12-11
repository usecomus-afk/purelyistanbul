/**
 * SUNUCU TARAFI PurelyRemoteHub (`purely-remote-hub`) Admin SDK yardımcısı.
 * Hiçbir istemci ("use client") bileşeninden import edilmemelidir.
 *
 * Cloud Run / Firebase App Hosting'de yerleşik servis hesabı (ADC / Workload Identity)
 * üzerinden zero-key IAM `signBlob` ile `purely-remote-hub` için Custom Token üretir
 * ve ilgili birimlerin canlı `guestAccess` oturumunu salt-okunur olarak sorgular.
 */
import { applicationDefault, getApps, initializeApp, type App } from 'firebase-admin/app';
import { getAuth, type Auth } from 'firebase-admin/auth';
import { getFirestore, type Firestore } from 'firebase-admin/firestore';

const REMOTE_APP_NAME = 'purely-remote-hub-admin';

let cachedApp: App | null | undefined;

function getRemoteProjectId(): string {
  return (
    process.env.PURELY_REMOTE_PROJECT_ID ||
    process.env.NEXT_PUBLIC_PURELY_REMOTE_PROJECT_ID ||
    'purely-remote-hub'
  ).trim();
}

function getRemoteSignerServiceAccount(): string {
  return (
    process.env.PURELY_REMOTE_SIGNER_SA ||
    `firebase-adminsdk-fbsvc@${getRemoteProjectId()}.iam.gserviceaccount.com`
  ).trim();
}

function initPurelyRemoteAdminApp(): App | null {
  if (cachedApp !== undefined) return cachedApp;

  const existing = getApps().find((a) => a.name === REMOTE_APP_NAME);
  if (existing) {
    cachedApp = existing;
    return cachedApp;
  }

  const hasAdc = Boolean(
    process.env.GOOGLE_APPLICATION_CREDENTIALS ||
      process.env.K_SERVICE ||
      process.env.FIREBASE_CONFIG
  );

  if (!hasAdc) {
    cachedApp = null;
    return null;
  }

  try {
    cachedApp = initializeApp(
      {
        credential: applicationDefault(),
        projectId: getRemoteProjectId(),
        serviceAccountId: getRemoteSignerServiceAccount(),
      },
      REMOTE_APP_NAME
    );
  } catch (err) {
    console.warn('[purely-remote-admin] Başlatılamadı:', err);
    cachedApp = null;
  }

  return cachedApp;
}

export function getPurelyRemoteAdminAuthOrNull(): Auth | null {
  const a = initPurelyRemoteAdminApp();
  return a ? getAuth(a) : null;
}

export function getPurelyRemoteAdminDbOrNull(): Firestore | null {
  const a = initPurelyRemoteAdminApp();
  return a ? getFirestore(a) : null;
}

export function getPurelyRemoteDefaultManagerUid(): string {
  return (
    process.env.PURELY_REMOTE_SSO_UID || '2HqTdRcP9uTHb5kaKQLollovxl93'
  ).trim();
}
