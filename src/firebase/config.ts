import type { FirebaseOptions } from "firebase/app";

export const EMULATOR_PROJECT_ID = "demo-lgx";

export function emulatorsEnabled(): boolean {
  return import.meta.env.VITE_USE_EMULATORS === "1";
}

/** Firebase options from the environment, or null when the app should stay guest-only. */
export function firebaseConfig(): FirebaseOptions | null {
  const env = import.meta.env;
  if (env.VITE_FIREBASE_API_KEY && env.VITE_FIREBASE_PROJECT_ID) {
    return {
      apiKey: env.VITE_FIREBASE_API_KEY,
      authDomain: env.VITE_FIREBASE_AUTH_DOMAIN,
      projectId: env.VITE_FIREBASE_PROJECT_ID,
      appId: env.VITE_FIREBASE_APP_ID,
    };
  }
  if (emulatorsEnabled()) {
    return {
      apiKey: "demo-key",
      projectId: EMULATOR_PROJECT_ID,
      authDomain: `${EMULATOR_PROJECT_ID}.firebaseapp.com`,
    };
  }
  return null;
}
