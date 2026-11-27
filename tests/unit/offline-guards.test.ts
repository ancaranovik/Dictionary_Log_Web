import "fake-indexeddb/auto";
import { IDBFactory } from "fake-indexeddb";
import { beforeEach, describe, expect, it, vi } from "vitest";

// Offline, the Firestore SDK would answer getDocs from its cache (possibly empty or partial). The
// deletion purge and the export must read from the SERVER and stop when it can't be reached.

const fs = vi.hoisted(() => ({
  getDocFromServer: vi.fn(),
  getDocsFromServer: vi.fn(),
  deleteDoc: vi.fn(),
  writeBatch: vi.fn(),
  getDocs: vi.fn(),
}));
const au = vi.hoisted(() => ({ reauthenticateWithCredential: vi.fn(), deleteUser: vi.fn() }));

vi.mock("firebase/firestore", () => ({
  collection: (_db: unknown, path: string) => ({ path }),
  doc: (_db: unknown, path: string) => ({ path }),
  query: (c: unknown) => c,
  limit: () => undefined,
  ...fs,
}));
vi.mock("firebase/auth", () => ({
  EmailAuthProvider: { credential: () => ({}) },
  GoogleAuthProvider: class {},
  reauthenticateWithPopup: vi.fn(),
  ...au,
}));

const { closeDb } = await import("../../src/local/db");
const { readDeletionMarker, setPendingDeletion, finishLocalWipe } = await import("../../src/local/wipe");
const { deleteAccount, purgeRemote } = await import("../../src/firebase/deleteAccount");
const { readRemoteEvents } = await import("../../src/firebase/history");
const { exportData } = await import("../../src/data/exportImport");
const { createLearningStore } = await import("../../src/local/store");
const { pending } = await import("../../src/local/queue");

const offline = () => Object.assign(new Error("Failed to get document from server"), { code: "unavailable" });

const user = {
  uid: "u1",
  email: "u1@example.com",
  providerData: [{ providerId: "password" }],
  getIdTokenResult: vi.fn<(force?: boolean) => Promise<{ claims: Record<string, unknown> }>>(() => Promise.resolve({ claims: { email_verified: true } as Record<string, unknown> })),
};
const handles = { auth: { currentUser: user }, db: {} } as never;

beforeEach(async () => {
  vi.clearAllMocks();
  await closeDb();
  globalThis.indexedDB = new IDBFactory();
  au.reauthenticateWithCredential.mockResolvedValue(undefined);
});

describe("offline guards", () => {
  it("deletion stops before any delete when the server can't be reached (no marker, queue kept)", async () => {
    const store = await createLearningStore("u1", { timeZone: "UTC" });
    await store.record({ kind: "answer", sessionId: "s", termId: "aisle" as never, result: { game: "choice", correct: true, comboStep: 0 } } as never);
    store.dispose();
    fs.getDocFromServer.mockRejectedValue(offline());

    await expect(deleteAccount({ password: "pw", handles })).rejects.toMatchObject({ code: "network" });
    expect(fs.deleteDoc).not.toHaveBeenCalled();
    expect(fs.writeBatch).not.toHaveBeenCalled();
    expect(au.deleteUser).not.toHaveBeenCalled();
    expect(fs.getDocs).not.toHaveBeenCalled(); // never the cache
    expect(await readDeletionMarker()).toBeNull();
    expect(await pending("u1")).toHaveLength(1);
  });

  it("a purge whose server query fails deletes nothing", async () => {
    fs.getDocsFromServer.mockRejectedValue(offline());
    await expect(purgeRemote({} as never, "u1")).rejects.toMatchObject({ code: "network" });
    expect(fs.deleteDoc).not.toHaveBeenCalled();
    expect(fs.writeBatch).not.toHaveBeenCalled();
  });

  it("export reports offline instead of producing a partial file", async () => {
    fs.getDocsFromServer.mockRejectedValue(offline());
    await expect(readRemoteEvents({} as never, "u1")).rejects.toMatchObject({ code: "offline" });
    const store = await createLearningStore("u1", { timeZone: "UTC" });
    await expect(
      exportData({ owner: "u1", prefs: store.getSnapshot(), remoteEvents: () => readRemoteEvents({} as never, "u1") }),
    ).rejects.toMatchObject({ code: "offline" });
    store.dispose();
    expect(fs.getDocs).not.toHaveBeenCalled();
  });

  it("a deletion cut short after the auth user was deleted is wiped locally at the next start, signed in or not", async () => {
    const store = await createLearningStore("u1", { timeZone: "UTC" });
    await store.setPrefs({ dailyGoalXp: 120 });
    await store.record({ kind: "answer", sessionId: "s", termId: "aisle" as never, result: { game: "choice", correct: true, comboStep: 0 } } as never);
    store.dispose();
    await setPendingDeletion("u1", "auth-deleted");

    expect(await finishLocalWipe()).toBe("u1");
    expect(await pending("u1")).toHaveLength(0);
    expect(await readDeletionMarker()).toBeNull();
    // A "started" marker is left for the signed-in resume path.
    await setPendingDeletion("u2");
    expect(await finishLocalWipe()).toBeNull();
    expect(await readDeletionMarker()).toEqual({ uid: "u2", stage: "started" });
  });

  it("marks the deletion auth-deleted before the local wipe", async () => {
    fs.getDocFromServer.mockResolvedValue({});
    fs.getDocsFromServer.mockResolvedValue({ empty: true, docs: [], size: 0 });
    fs.deleteDoc.mockResolvedValue(undefined);
    const stages: unknown[] = [];
    au.deleteUser.mockImplementation(async () => {
      stages.push(await readDeletionMarker());
    });
    await deleteAccount({ password: "pw", handles });
    expect(stages).toEqual([{ uid: "u1", stage: "started" }]);
    expect(user.getIdTokenResult).toHaveBeenCalledWith(true); // fresh claims before skipping a purge
    expect(await readDeletionMarker()).toBeNull();
  });
});

describe("unverified accounts and token refresh", () => {
  it("an unverified email account skips the server preflight and the purge, then deletes the user and wipes local data", async () => {
    const store = await createLearningStore("u1", { timeZone: "UTC" });
    await store.setPrefs({ dailyGoalXp: 120 });
    await store.record({ kind: "answer", sessionId: "s", termId: "aisle" as never, result: { game: "choice", correct: true, comboStep: 0 } } as never);
    store.dispose();
    user.getIdTokenResult.mockResolvedValueOnce({ claims: { email_verified: false, firebase: { sign_in_provider: "password" } } });
    au.deleteUser.mockResolvedValue(undefined);

    await deleteAccount({ password: "pw", handles });
    expect(user.getIdTokenResult).toHaveBeenCalledWith(true);
    expect(fs.getDocFromServer).not.toHaveBeenCalled();
    expect(fs.getDocsFromServer).not.toHaveBeenCalled();
    expect(fs.deleteDoc).not.toHaveBeenCalled();
    expect(au.deleteUser).toHaveBeenCalledOnce();
    expect(await pending("u1")).toHaveLength(0);
    expect(await readDeletionMarker()).toBeNull();
  });

  it("a token refresh that fails offline is the 'network' (offline) error, and nothing changes", async () => {
    user.getIdTokenResult.mockRejectedValueOnce(Object.assign(new Error("net"), { code: "auth/network-request-failed" }));
    await expect(deleteAccount({ password: "pw", handles })).rejects.toMatchObject({ code: "network" });
    expect(au.deleteUser).not.toHaveBeenCalled();
    expect(await readDeletionMarker()).toBeNull();
  });
});
