import type { Auth } from "firebase/auth";
import type { Firestore } from "firebase/firestore";
import { firebaseConfig, emulatorsEnabled } from "./config";

export interface FirebaseHandles {
  auth: Auth;
  db: Firestore;
}

let pending: Promise<FirebaseHandles | null> | null = null;

async function init(): Promise<FirebaseHandles | null> {
  const config = firebaseConfig();
  if (!config) return null;
  try {
    const [{ initializeApp }, { getAuth, connectAuthEmulator }, { getFirestore, connectFirestoreEmulator }] =
      await Promise.all([import("firebase/app"), import("firebase/auth"), import("firebase/firestore")]);
    const app = initializeApp(config);
    const auth = getAuth(app);
    const db = getFirestore(app);
    if (emulatorsEnabled()) {
      connectAuthEmulator(auth, "http://127.0.0.1:9099", { disableWarnings: true });
      connectFirestoreEmulator(db, "127.0.0.1", 8080);
    }
    return { auth, db };
  } catch (err) {
    console.warn("Firebase unavailable; continuing as guest.", err);
    return null;
  }
}

/** Lazily loads Firebase. Resolves null when unconfigured or on any failure; never throws. */
export function getFirebase(): Promise<FirebaseHandles | null> {
  if (!pending) {
    const attempt = init().then((h) => {
      // Only a success is memoised; a failure clears the cache so the next call retries.
      if (!h && pending === attempt) pending = null;
      return h;
    });
    pending = attempt;
  }
  return pending;
}

export function resetFirebaseForTests(): void {
  pending = null;
}
