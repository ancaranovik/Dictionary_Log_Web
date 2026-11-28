import "fake-indexeddb/auto";
import { IDBFactory } from "fake-indexeddb";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { initializeTestEnvironment, type RulesTestEnvironment } from "@firebase/rules-unit-testing";
import { deleteApp, initializeApp, type FirebaseApp } from "firebase/app";
import {
  connectAuthEmulator,
  createUserWithEmailAndPassword,
  getAuth,
  signInWithEmailAndPassword,
  signOut,
  type Auth,
} from "firebase/auth";
import { collection, connectFirestoreEmulator, doc, getDoc, getDocs, getFirestore, setDoc, type Firestore } from "firebase/firestore";
import { addDays } from "../../src/learning/day";
import { closeDb, openDb } from "../../src/local/db";
import { createLearningStore, type NewEvent } from "../../src/local/store";
import { pending, quarantine, quarantined } from "../../src/local/queue";
import { getPendingDeletion } from "../../src/local/wipe";
import { deleteAccount, purgeRemote, resumePendingDeletion } from "../../src/firebase/deleteAccount";

// Real Auth + Firestore emulators (rules enforced): the user is created with the SDK, its email
// verified through the emulator's admin REST API. Never real Firebase.
const PROJECT = "demo-lgx";
const AUTH = "http://127.0.0.1:9099";
const PASSWORD = "Container42!";

let env: RulesTestEnvironment;
let app: FirebaseApp;
let auth: Auth;
let db: Firestore;
let appNo = 0;

beforeAll(async () => {
  env = await initializeTestEnvironment({
    projectId: PROJECT,
    firestore: { rules: readFileSync(resolve(__dirname, "../../firestore.rules"), "utf8"), host: "127.0.0.1", port: 8080 },
  });
});

beforeEach(async () => {
  await env.clearFirestore();
  await fetch(`${AUTH}/emulator/v1/projects/${PROJECT}/accounts`, { method: "DELETE" });
  await closeDb();
  globalThis.indexedDB = new IDBFactory();
  app = initializeApp({ apiKey: "demo-key", projectId: PROJECT, authDomain: `${PROJECT}.firebaseapp.com` }, `del-${++appNo}`);
  auth = getAuth(app);
  connectAuthEmulator(auth, AUTH, { disableWarnings: true });
  db = getFirestore(app);
  connectFirestoreEmulator(db, "127.0.0.1", 8080);
});

afterEach(async () => {
  await deleteApp(app);
  await closeDb();
});

afterAll(async () => {
  await env.cleanup();
});

/** A signed-in, verified email account (the token carries email_verified, as the rules need). */
async function verifiedUser(email: string): Promise<string> {
  const { user } = await createUserWithEmailAndPassword(auth, email, PASSWORD);
  const res = await fetch(`${AUTH}/identitytoolkit.googleapis.com/v1/projects/${PROJECT}/accounts:update`, {
    method: "POST",
    headers: { Authorization: "Bearer owner", "Content-Type": "application/json" },
    body: JSON.stringify({ localId: user.uid, emailVerified: true }),
  });
  expect(res.ok).toBe(true);
  await user.reload();
  await user.getIdToken(true);
  return user.uid;
}

/** Profile, learning and `days` day docs, written as the owner (through the rules). */
async function seed(uid: string, days: number): Promise<string[]> {
  await setDoc(doc(db, `users/${uid}`), { uiLanguage: "en", translationLanguage: "vi", timezone: "UTC", dailyGoalXp: 60, schemaVersion: 1 });
  await setDoc(doc(db, `users/${uid}/state/learning`), { schemaVersion: 1, xpTotal: 400 });
  const today = new Date().toISOString().slice(0, 10);
  const ids = Array.from({ length: days }, (_, i) => addDays(today, -i));
  await Promise.all(ids.map((d) => setDoc(doc(db, `users/${uid}/days/${d}`), { day: d, xp: 10, eventIds: [`e-${d}`], events: [] })));
  return ids;
}

async function remoteState(uid: string) {
  let out = { profile: false, learning: false, days: 0 };
  await env.withSecurityRulesDisabled(async (ctx) => {
    const adb = ctx.firestore();
    out = {
      profile: (await getDoc(doc(adb, `users/${uid}`))).exists(),
      learning: (await getDoc(doc(adb, `users/${uid}/state/learning`))).exists(),
      days: (await getDocs(collection(adb, `users/${uid}/days`))).size,
    };
  });
  return out;
}

async function authUserExists(uid: string): Promise<boolean> {
  const res = await fetch(`${AUTH}/identitytoolkit.googleapis.com/v1/projects/${PROJECT}/accounts:lookup`, {
    method: "POST",
    headers: { Authorization: "Bearer owner", "Content-Type": "application/json" },
    body: JSON.stringify({ localId: [uid] }),
  });
  const body = (await res.json()) as { users?: unknown[] };
  return (body.users?.length ?? 0) > 0;
}

const choice = (termId: string): NewEvent =>
  ({ kind: "answer", sessionId: "s", termId: termId as never, result: { game: "choice", correct: true, comboStep: 0 } }) as NewEvent;

/** Local data of `uid` on this device: queue rows, cached snapshot and prefs. Plus a guest row. */
async function seedLocal(uid: string): Promise<void> {
  const account = await createLearningStore(uid, { timeZone: "UTC" });
  await account.setPrefs({ dailyGoalXp: 120 });
  await account.record(choice("demurrage"));
  account.dispose();
  const guest = await createLearningStore("guest", { timeZone: "UTC" });
  await guest.record(choice("aisle"));
  guest.dispose();
}

async function localState(uid: string) {
  const idb = await openDb();
  return {
    queued: (await pending(uid)).length,
    snapshot: (await idb.get("snapshot", `learning:${uid}`)) !== undefined,
    prefs: (await idb.get("meta", `prefs:${uid}`)) !== undefined,
    guestQueued: (await pending("guest")).length,
  };
}

describe("account deletion", () => {
  it("deleteAccount removes profile, learning and every day doc (seed 40 days) and the auth user", async () => {
    const uid = await verifiedUser("del@example.com");
    await seed(uid, 40);
    await seedLocal(uid);
    expect(await remoteState(uid)).toEqual({ profile: true, learning: true, days: 40 });
    expect(await localState(uid)).toMatchObject({ queued: 1, snapshot: true, prefs: true });

    await deleteAccount({ password: PASSWORD, handles: { auth, db } });

    expect(await remoteState(uid)).toEqual({ profile: false, learning: false, days: 0 });
    expect(await authUserExists(uid)).toBe(false);
    expect(auth.currentUser).toBeNull();
    expect(await localState(uid)).toEqual({ queued: 0, snapshot: false, prefs: false, guestQueued: 1 });
    expect(await getPendingDeletion()).toBeNull();
  });

  it("deleteAccount also removes the account's quarantined events (and only those)", async () => {
    const uid = await verifiedUser("quarantine@example.com");
    await seed(uid, 2);
    await seedLocal(uid);
    const account = await createLearningStore(uid, { timeZone: "UTC" });
    await account.record(choice("pallet"));
    account.dispose();
    const rows = await pending(uid);
    await quarantine([rows[rows.length - 1]?.id ?? ""], uid);
    expect(await quarantined(uid)).toHaveLength(1);

    await deleteAccount({ password: PASSWORD, handles: { auth, db } });

    expect(await quarantined(uid)).toHaveLength(0);
    expect(await localState(uid)).toEqual({ queued: 0, snapshot: false, prefs: false, guestQueued: 1 });
  });

  it("deletes days in batches of at most 400 until none are left", async () => {
    const uid = await verifiedUser("batch@example.com");
    await seed(uid, 5);
    const sizes: number[] = [];
    await purgeRemote(db, uid, { batchSize: 2, onBatch: (n) => sizes.push(n) });
    expect(sizes).toEqual([2, 2, 1]);
    expect(await remoteState(uid)).toEqual({ profile: false, learning: false, days: 0 });
  });

  it("a wrong password deletes nothing", async () => {
    const uid = await verifiedUser("wrong@example.com");
    await seed(uid, 3);
    await expect(deleteAccount({ password: "nope-nope-nope", handles: { auth, db } })).rejects.toMatchObject({ code: "invalid-credentials" });
    await expect(deleteAccount({ handles: { auth, db } })).rejects.toMatchObject({ code: "password-required" });
    expect(await remoteState(uid)).toEqual({ profile: true, learning: true, days: 3 });
    expect(await authUserExists(uid)).toBe(true);
    expect(await getPendingDeletion()).toBeNull();
  });

  it("an interrupted deletion resumes on the next start", async () => {
    const uid = await verifiedUser("resume@example.com");
    await seed(uid, 12);
    await seedLocal(uid);

    // The first attempt dies right after the marker is written and part of the days are gone.
    await expect(
      deleteAccount({
        password: PASSWORD,
        handles: { auth, db },
        purge: (d, u) => purgeRemote(d, u, { batchSize: 5, onBatch: () => { throw new Error("tab closed"); } }),
      }),
    ).rejects.toThrow("tab closed");
    expect(await getPendingDeletion()).toBe(uid);
    expect((await remoteState(uid)).days).toBe(7);
    expect(await authUserExists(uid)).toBe(true);

    // Next start: a new app instance, signed in again as the same account.
    await signOut(auth);
    await deleteApp(app);
    app = initializeApp({ apiKey: "demo-key", projectId: PROJECT, authDomain: `${PROJECT}.firebaseapp.com` }, `del-${++appNo}`);
    auth = getAuth(app);
    connectAuthEmulator(auth, AUTH, { disableWarnings: true });
    db = getFirestore(app);
    connectFirestoreEmulator(db, "127.0.0.1", 8080);
    await signInWithEmailAndPassword(auth, "resume@example.com", PASSWORD);

    // Another account signed in on this device never touches the marker.
    expect(await resumePendingDeletion({ handles: { auth, db }, uid: "someone-else" })).toBe("none");

    expect(await resumePendingDeletion({ handles: { auth, db }, uid })).toBe("deleted");
    expect(await remoteState(uid)).toEqual({ profile: false, learning: false, days: 0 });
    expect(await authUserExists(uid)).toBe(false);
    expect(await localState(uid)).toEqual({ queued: 0, snapshot: false, prefs: false, guestQueued: 1 });
    expect(await getPendingDeletion()).toBeNull();
  });
});

describe("unverified account deletion", () => {
  it("an unverified email account can delete itself (no remote data, auth user gone, local data wiped)", async () => {
    const { user } = await createUserWithEmailAndPassword(auth, "unverified@example.com", PASSWORD);
    const uid = user.uid;
    await seedLocal(uid);
    expect(await localState(uid)).toMatchObject({ queued: 1, snapshot: true, prefs: true });

    await deleteAccount({ password: PASSWORD, handles: { auth, db } });

    expect(await authUserExists(uid)).toBe(false);
    expect(await remoteState(uid)).toEqual({ profile: false, learning: false, days: 0 });
    expect(await localState(uid)).toEqual({ queued: 0, snapshot: false, prefs: false, guestQueued: 1 });
    expect(await getPendingDeletion()).toBeNull();
  });
});
