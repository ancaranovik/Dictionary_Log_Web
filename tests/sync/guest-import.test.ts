import "fake-indexeddb/auto";
import { IDBFactory } from "fake-indexeddb";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { initializeTestEnvironment, type RulesTestEnvironment } from "@firebase/rules-unit-testing";
import { doc, getDoc, type Firestore } from "firebase/firestore";
import { applyEvents, type EngineCtx } from "../../src/learning/engine";
import { emptyState, type DayDoc, type LearningEvent, type LearningState } from "../../src/learning/types";
import type { LearningStore, NewEvent } from "../../src/local/store";

const UID = "bob";

let env: RulesTestEnvironment;

beforeAll(async () => {
  env = await initializeTestEnvironment({
    projectId: "demo-lgx",
    firestore: {
      rules: readFileSync(resolve(__dirname, "../../firestore.rules"), "utf8"),
      host: "127.0.0.1",
      port: 8080,
    },
  });
});

beforeEach(async () => {
  await env.clearFirestore();
});

afterAll(async () => {
  await env.cleanup();
});

function verifiedDb(uid = UID): Firestore {
  return env.authenticatedContext(uid, { email_verified: true }).firestore() as unknown as Firestore;
}

// --- devices ----------------------------------------------------------------
// As in sync.test.ts: a "device" (or a browser profile) is a fresh module graph bound to a
// fresh IDBFactory. Each device has the guest store and the account store of that browser.

interface Device {
  db: Firestore;
  guest: LearningStore;
  account: LearningStore;
  queue: typeof import("../../src/local/queue");
  guestImport: typeof import("../../src/firebase/guestImport");
  sync: ReturnType<typeof import("../../src/firebase/sync").createSync>;
  /** Writes a raw queue row for `owner` (to put the same event, same id, on another device). */
  putRaw(ev: LearningEvent, owner: string): Promise<void>;
  guestSnapshot(): Promise<unknown>;
  close(): Promise<void>;
}

const devices: Device[] = [];

async function makeDevice(db: Firestore = verifiedDb()): Promise<Device> {
  globalThis.indexedDB = new IDBFactory();
  vi.resetModules();
  const dbm = await import("../../src/local/db");
  const idb = await dbm.openDb();
  const queue = await import("../../src/local/queue");
  const storeM = await import("../../src/local/store");
  const syncM = await import("../../src/firebase/sync");
  const guestImport = await import("../../src/firebase/guestImport");
  const guest = await storeM.createLearningStore("guest", { timeZone: "UTC" });
  const account = await storeM.createLearningStore(UID, { timeZone: "UTC" });
  const dev: Device = {
    db,
    guest,
    account,
    queue,
    guestImport,
    sync: syncM.createSync({ db, uid: UID, store: account }),
    async putRaw(ev, owner) {
      await idb.put("events", { id: ev.id, event: ev, owner });
    },
    guestSnapshot: () => idb.get("snapshot", "learning:guest"),
    async close() {
      guest.dispose();
      account.dispose();
      await dbm.closeDb();
    },
  };
  devices.push(dev);
  return dev;
}

afterEach(async () => {
  vi.restoreAllMocks();
  while (devices.length) await devices.pop()?.close();
});

// --- events -----------------------------------------------------------------

function typing(termId: string): NewEvent {
  return { kind: "answer", sessionId: "g1", termId: termId as never, result: { game: "typing", outcome: "first-try", comboStep: 0 } } as NewEvent;
}

function choice(termId: string, correct = true): NewEvent {
  return { kind: "answer", sessionId: "g1", termId: termId as never, result: { game: "choice", correct, comboStep: 1 } } as NewEvent;
}

function sessionEnd(): NewEvent {
  return { kind: "session", sessionId: "g1", game: "choice" } as NewEvent;
}

async function readLearning(db: Firestore): Promise<LearningState | undefined> {
  return (await getDoc(doc(db, `users/${UID}/state/learning`))).data() as LearningState | undefined;
}

async function readDay(db: Firestore, day: string): Promise<(DayDoc & { events: LearningEvent[] }) | undefined> {
  return (await getDoc(doc(db, `users/${UID}/days/${day}`))).data() as (DayDoc & { events: LearningEvent[] }) | undefined;
}

function freshCtx(): EngineCtx {
  return { state: emptyState(), days: {}, dailyGoalXp: 60 };
}

/** Guest play on this device: 3 first-try typings of one word in one day (capped at +20). */
async function playAsGuest(dev: Device): Promise<LearningEvent[]> {
  for (let i = 0; i < 3; i++) await dev.guest.record(typing("demurrage"));
  await dev.guest.record(choice("detention"));
  await dev.guest.record(choice("tare", false));
  await dev.guest.record(sessionEnd());
  return dev.queue.pending("guest");
}

// --- tests ------------------------------------------------------------------

describe("guest import", () => {
  it("guest events replay into a new account with caps recomputed", async () => {
    const dev = await makeDevice();
    const today = dev.account.getSnapshot().today;
    const guestEvents = await playAsGuest(dev);
    expect(guestEvents).toHaveLength(6);
    expect(await dev.guestSnapshot()).toBeDefined();
    const expected = applyEvents(freshCtx(), guestEvents).ctx;

    const res = await dev.guestImport.importGuestProgress({ db: dev.db, uid: UID, store: dev.account, decision: "auto" });

    expect(res).toEqual({ kind: "added", count: 6, flush: { applied: 6, skippedDuplicates: 0, droppedTooOld: 0, quarantined: 0 } });
    // Replayed through the engine, not copied: the daily cap holds on the account too.
    const remote = (await readLearning(dev.db)) as LearningState;
    expect(remote).toEqual(expected.state);
    expect(remote.words.demurrage?.score).toBe(20);
    const day = await readDay(dev.db, today);
    expect(day?.wordDaily.demurrage).toEqual({ plus: 20, minus: 0 });
    expect(day?.events.map((e) => e.id)).toEqual(guestEvents.map((e) => e.id));
    // The events moved: nothing is left under the guest, nothing is pending for the account.
    expect(await dev.queue.pending("guest")).toHaveLength(0);
    expect(await dev.queue.pending(UID)).toHaveLength(0);
    expect(await dev.guestSnapshot()).toBeUndefined();
    expect(dev.account.getSnapshot().state).toEqual(expected.state);
  });

  it("merge into an existing account adds guest events once", async () => {
    // The account already learned on another device today: demurrage +15.
    const other = await makeDevice();
    await other.account.record(typing("demurrage"));
    await other.account.record(sessionEnd());
    const accountEvents = await other.queue.pending(UID);
    await other.sync.flush();
    const before = await readLearning(other.db);

    const dev = await makeDevice();
    const guestEvents = await playAsGuest(dev);

    // An existing learning doc: ask first, never merge silently.
    const ask = await dev.guestImport.importGuestProgress({ db: dev.db, uid: UID, store: dev.account, decision: "auto" });
    expect(ask).toEqual({ kind: "ask", count: 6 });
    expect(await readLearning(dev.db)).toEqual(before);
    expect(await dev.queue.pending("guest")).toHaveLength(6);

    const added = await dev.guestImport.importGuestProgress({ db: dev.db, uid: UID, store: dev.account, decision: "add" });
    expect(added).toEqual({ kind: "added", count: 6, flush: { applied: 6, skippedDuplicates: 0, droppedTooOld: 0, quarantined: 0 } });

    const union = applyEvents(freshCtx(), [...accountEvents, ...guestEvents]).ctx;
    const remote = (await readLearning(dev.db)) as LearningState;
    expect(remote.words.demurrage?.score).toBe(20); // 15 from the account + 5 more, capped for the day
    expect(remote.xpTotal).toBe(union.state.xpTotal);
    expect(remote.words).toEqual(union.state.words);

    // Adding again finds nothing; a re-sent copy of the same events is skipped by id.
    expect(await dev.guestImport.importGuestProgress({ db: dev.db, uid: UID, store: dev.account, decision: "add" })).toEqual({ kind: "none" });
    for (const ev of guestEvents) await dev.putRaw(ev, "guest");
    const again = await dev.guestImport.importGuestProgress({ db: dev.db, uid: UID, store: dev.account, decision: "add" });
    expect(again).toEqual({ kind: "added", count: 6, flush: { applied: 0, skippedDuplicates: 6, droppedTooOld: 0, quarantined: 0 } });
    expect(await readLearning(dev.db)).toEqual(remote);
  });

  it("discard deletes guest events and leaves the account unchanged", async () => {
    const other = await makeDevice();
    await other.account.record(choice("demurrage"));
    await other.sync.flush();
    const before = await readLearning(other.db);
    const today = other.account.getSnapshot().today;
    const dayBefore = await readDay(other.db, today);

    const dev = await makeDevice();
    await playAsGuest(dev);
    await dev.account.record(choice("consignee")); // the account's own unsynced event on this device

    const res = await dev.guestImport.importGuestProgress({ db: dev.db, uid: UID, store: dev.account, decision: "discard" });

    expect(res).toEqual({ kind: "discarded", count: 6 });
    expect(await dev.queue.pending("guest")).toHaveLength(0);
    expect(await dev.guestSnapshot()).toBeUndefined();
    expect(await readLearning(dev.db)).toEqual(before);
    expect(await readDay(dev.db, today)).toEqual(dayBefore);
    expect(await dev.queue.pending(UID)).toHaveLength(1);
  });

  it("guest import twice (e.g. two tabs) does not double count", async () => {
    // Two tabs of one browser share IndexedDB: both run the import at the same moment.
    const dev = await makeDevice();
    const guestEvents = await playAsGuest(dev);
    const expected = applyEvents(freshCtx(), guestEvents).ctx;
    const run = () => dev.guestImport.importGuestProgress({ db: dev.db, uid: UID, store: dev.account, decision: "auto" });
    const [r1, r2] = await Promise.all([run(), run()]);
    const applied = [r1, r2].reduce((n, r) => n + (r.kind === "added" ? r.flush.applied : 0), 0);
    expect(applied).toBe(6);
    expect(await readLearning(dev.db)).toEqual(expected.state);

    // Worst case: two copies of the same guest events (same ids) imported concurrently from
    // two separate queues. The sync's event-id dedupe scores each one once.
    await env.clearFirestore();
    const a = await makeDevice();
    const b = await makeDevice();
    for (const ev of guestEvents) {
      await a.putRaw(ev, "guest");
      await b.putRaw(ev, "guest");
    }
    const [ra, rb] = await Promise.all([
      a.guestImport.importGuestProgress({ db: a.db, uid: UID, store: a.account, decision: "auto" }),
      b.guestImport.importGuestProgress({ db: b.db, uid: UID, store: b.account, decision: "auto" }),
    ]);
    // Whichever tab looked second may see the first tab's learning doc and ask instead.
    const results = [ra, rb];
    for (const r of results) expect(["added", "ask"]).toContain(r.kind);
    for (const [i, r] of results.entries()) {
      if (r.kind === "ask") {
        const d = i === 0 ? a : b;
        results[i] = await d.guestImport.importGuestProgress({ db: d.db, uid: UID, store: d.account, decision: "add" });
      }
    }
    const flushes = results.map((r) => (r.kind === "added" ? r.flush : null));
    expect(flushes.reduce((n, f) => n + (f?.applied ?? 0), 0)).toBe(6);
    expect(flushes.reduce((n, f) => n + (f?.skippedDuplicates ?? 0), 0)).toBe(6);
    const remote = (await readLearning(a.db)) as LearningState;
    expect(remote).toEqual(expected.state);
    expect(remote.words.demurrage?.score).toBe(20);
    const day = await readDay(a.db, a.account.getSnapshot().today);
    expect(day?.eventIds).toHaveLength(6);
    expect(day?.events).toHaveLength(6);
  });

  it("does nothing when this device has no guest events", async () => {
    const dev = await makeDevice();
    expect(await dev.guestImport.importGuestProgress({ db: dev.db, uid: UID, store: dev.account, decision: "auto" })).toEqual({ kind: "none" });
    expect(await readLearning(dev.db)).toBeUndefined();
  });
});
