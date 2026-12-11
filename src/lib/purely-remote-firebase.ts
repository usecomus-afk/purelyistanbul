import { getApps, initializeApp, type FirebaseApp } from "firebase/app";
import { getAuth, type Auth } from "firebase/auth";
import { getFirestore, type Firestore } from "firebase/firestore";
import { getFunctions, type Functions } from "firebase/functions";

const REMOTE_HUB_APP_NAME = "purely-remote-hub";
const REMOTE_HUB_GUEST_APP_NAME = "purely-remote-hub-guest";

const remoteHubConfig = {
  apiKey: process.env.NEXT_PUBLIC_PURELY_REMOTE_API_KEY || "",
  authDomain:
    process.env.NEXT_PUBLIC_PURELY_REMOTE_AUTH_DOMAIN ||
    "purely-remote-hub.firebaseapp.com",
  projectId:
    process.env.NEXT_PUBLIC_PURELY_REMOTE_PROJECT_ID || "purely-remote-hub",
  storageBucket:
    process.env.NEXT_PUBLIC_PURELY_REMOTE_STORAGE_BUCKET ||
    "purely-remote-hub.firebasestorage.app",
  messagingSenderId:
    process.env.NEXT_PUBLIC_PURELY_REMOTE_MESSAGING_SENDER_ID || "198612834010",
  appId:
    process.env.NEXT_PUBLIC_PURELY_REMOTE_APP_ID ||
    "1:198612834010:web:983de4e60341efbd51b7e3",
};

export const isPurelyRemoteConfigured = Boolean(
  remoteHubConfig.apiKey && remoteHubConfig.projectId && remoteHubConfig.appId
);

export const PURELY_REMOTE_PWA_BASE_URL =
  process.env.NEXT_PUBLIC_PURELY_REMOTE_PWA_URL ||
  "https://purely-remote-hub.web.app";

export function getPurelyRemoteApp(): FirebaseApp {
  const existing = getApps().find((a) => a.name === REMOTE_HUB_APP_NAME);
  return existing ?? initializeApp(remoteHubConfig, REMOTE_HUB_APP_NAME);
}

export function getPurelyRemoteAuth(): Auth {
  return getAuth(getPurelyRemoteApp());
}

export function getPurelyRemoteDb(): Firestore {
  return getFirestore(getPurelyRemoteApp());
}

export function getPurelyRemoteFunctions(): Functions {
  return getFunctions(
    getPurelyRemoteApp(),
    process.env.NEXT_PUBLIC_PURELY_REMOTE_REGION || "europe-west3"
  );
}

/**
 * Isolated guest Firebase App so previewing or using GuestRemoteTab never overwrites
 * a manager's PurelyRemoteHub SSO session on the same device.
 */
export function getPurelyRemoteGuestApp(): FirebaseApp {
  const existing = getApps().find((a) => a.name === REMOTE_HUB_GUEST_APP_NAME);
  return existing ?? initializeApp(remoteHubConfig, REMOTE_HUB_GUEST_APP_NAME);
}

export function getPurelyRemoteGuestAuth(): Auth {
  return getAuth(getPurelyRemoteGuestApp());
}

export function getPurelyRemoteGuestDb(): Firestore {
  return getFirestore(getPurelyRemoteGuestApp());
}

export function getPurelyRemoteGuestFunctions(): Functions {
  return getFunctions(
    getPurelyRemoteGuestApp(),
    process.env.NEXT_PUBLIC_PURELY_REMOTE_REGION || "europe-west3"
  );
}
