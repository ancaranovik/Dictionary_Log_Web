import "fake-indexeddb/auto";
import { IDBFactory } from "fake-indexeddb";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { initializeTestEnvironment, type RulesTestEnvironment } from "@firebase/rules-unit-testing";
import { doc, getDoc, setDoc, terminate, type Firestore } from "firebase/firestore";
import { addDays } from "../../src/learning/day";
import { emptyState, type DayDoc, type LearningEvent, type LearningState } from "../../src/learning/types";
import type { LearningStore, NewEvent } from "../../src/local/store";

// Poison-batch quarantine (Task 6.1): an event the server permanently rejects is isolated by
// bisecting its batch, moved out of the pending queue, kept locally and reported. Everything
// else still syncs exactly once. Emulator only (demo-lgx).

const UID = "alice";

// Counts every runTransaction the sync makes (pass-through: behaviour is unchanged).
const tx = vi.hoisted(() => ({ count: 0 }));
vi.mock("firebase/firestore", async (importOriginal) => {
  const real = await importOriginal<typeof import("firebase/firestore")>();
  return {
    ...real,
    runTransaction: ((...args: Parameters<typeof real.runTransaction>) => {
      tx.count++;
      return real.runTransaction(...args);
    }) as typeof real.runTransaction,
  };
});

let env: RulesTestEnvironment;
/**
 * A second emulator-only project (demo- prefix: never a real one) whose rules allow every read
 * and deny every write: a rules/app mismatch that would reject EVERY event, not one bad event.
 */
let readOnlyEnv: RulesTestEnvironment;
const READ_ONLY_RULES = `rules_version = '2';
service cloud.firestore {
  match /databases/{database}/documents {
    match /{document=**} {
      allow read: if true;
      allow write: if false;
    }
  }
}`;

beforeAll(async () => {
  env = await initializeTestEnvironment({
    projectId: "demo-lgx",
    firestore: { rules: readFileSync(resolve(__dirname, "../../firestore.rules"), "utf8"), host: "127.0.0.1", port: 8080 },
  });
  readOnlyEnv = await initializeTestEnvironment({
    projectId: "demo-lgx-readonly",
    firestore: { rules: READ_ONLY_RULES, host: "127.0.0.1", port: 8080 },
  });
});

beforeEach(async () => {
  await env.clearFirestore();
  await readOnlyEnv.clearFirestore();
});

afterAll(async () => {
  await env.cleanup();
  await readOnlyEnv.cleanup();
});

function verifiedDb(uid = UID): Firestore {
  return env.authenticatedContext(uid, { email_verified: true }).firestore() as unknown as Firestore;
}

const utcToday = (): string => new Date().toISOString().slice(0, 10);

// A "device" is a fresh module graph bound to a fresh IDBFactory (see tests/sync/sync.test.ts).
interface Device {
  db: Firestore;
  store: LearningStore;
  sync: ReturnType<typeof import("../../src/firebase/sync").createSync>;
  queue: typeof import("../../src/local/queue");
  wipe: typeof import("../../src/local/wipe");
  exportImport: typeof import("../../src/data/exportImport");
  close(): Promise<void>;
}

const devices: Device[] = [];

async function makeDevice(db: Firestore = verifiedDb()): Promise<Device> {
  globalThis.indexedDB = new IDBFactory();
  vi.resetModules();
  const dbm = await import("../../src/local/db");
  await dbm.openDb();
  const queue = await import("../../src/local/queue");
  const wipe = await import("../../src/local/wipe");
  const exportImport = await import("../../src/data/exportImport");
  const storeM = await import("../../src/local/store");
  const syncM = await import("../../src/firebase/sync");
  const store = await storeM.createLearningStore(UID, { timeZone: "UTC" });
  const sync = syncM.createSync({ db, uid: UID, store });
  const dev: Device = {
    db,
    store,
    sync,
    queue,
    wipe,
    exportImport,
    async close() {
      store.dispose();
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

function choice(termId: string): NewEvent {
  return { kind: "answer", sessionId: "s1", termId: termId as never, result: { game: "choice", correct: true, comboStep: 1 } } as NewEvent;
}

/** A session event whose matchingKey is a reserved Firestore field name: the learning-doc write can never succeed. */
function poisoned(): NewEvent {
  return { kind: "session", sessionId: "s1", game: "matching", matchingTimeMs: 12_000, matchingKey: "__bad__" } as NewEvent;
}

let tick = 0;
function onDay(dev: Device, day: string, e: NewEvent): Promise<LearningEvent> {
  // Distinct, increasing `at` keeps the queue order equal to the enqueue order.
  return dev.queue.enqueue({ ...e, day, at: Date.now() + ++tick } as Parameters<Device["queue"]["enqueue"]>[0], UID);
}

async function readLearning(db: Firestore): Promise<LearningState | undefined> {
  return (await getDoc(doc(db, `users/${UID}/state/learning`))).data() as LearningState | undefined;
}

async function readDay(db: Firestore, day: string): Promise<(DayDoc & { events: LearningEvent[] }) | undefined> {
  return (await getDoc(doc(db, `users/${UID}/days/${day}`))).data() as (DayDoc & { events: LearningEvent[] }) | undefined;
}

describe("poison-batch quarantine", () => {
  it("one poisoned event in a batch of 50: 49 sync, 1 is quarantined, status is not stuck, the next flush is a no-op", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    const dev = await makeDevice();
    const today = utcToday();
    let bad: LearningEvent | undefined;
    for (let i = 0; i < 50; i++) {
      const ev = await onDay(dev, today, i === 19 ? poisoned() : choice(`t${i}`));
      if (i === 19) bad = ev;
    }
    await dev.store.setBase({ state: emptyState(), days: {} });
    expect(dev.store.getSnapshot().pendingCount).toBe(50);

    const res = await dev.sync.flush();

    expect(res.applied).toBe(49);
    expect(res.quarantined).toBe(1);
    expect(await dev.queue.pending(UID)).toHaveLength(0);
    const q = await dev.queue.quarantined(UID);
    expect(q.map((e) => e.id)).toEqual([bad?.id]);
    const snap = dev.store.getSnapshot();
    expect(snap.pendingCount).toBe(0);
    expect(snap.quarantinedCount).toBe(1);
    expect(snap.syncStatus).toBe("synced");

    const remoteDay = await readDay(dev.db, today);
    expect(remoteDay?.eventIds).toHaveLength(49);
    expect(remoteDay?.eventIds).not.toContain(bad?.id);
    expect((await readLearning(dev.db))?.matchingBest ?? {}).not.toHaveProperty("__bad__");

    // Never retried automatically: the next flush has nothing to do.
    expect(await dev.sync.flush()).toEqual({ applied: 0, skippedDuplicates: 0, droppedTooOld: 0, quarantined: 0 });
    expect(await dev.queue.quarantined(UID)).toHaveLength(1);
    expect((await readDay(dev.db, today))?.eventIds).toHaveLength(49);
  });

  it("a full day doc: at most one more event commits, the rest are quarantined, other days still sync", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    const dev = await makeDevice();
    const today = utcToday();
    const full = addDays(today, -3);
    const seededIds = Array.from({ length: 2999 }, (_, i) => `seed-${i}`);
    await env.withSecurityRulesDisabled(async (ctx) => {
      const adb = ctx.firestore() as unknown as Firestore;
      await setDoc(doc(adb, `users/${UID}/days/${full}`), {
        day: full,
        xp: 0,
        sessions: 0,
        answers: 2999,
        wordDaily: {},
        matchingWrong: {},
        eventIds: seededIds,
        events: seededIds.map((id) => ({ id })),
      });
    });

    const forFull = [];
    for (let i = 0; i < 3; i++) forFull.push(await onDay(dev, full, choice(`f${i}`)));
    const later = [];
    for (let i = 0; i < 4; i++) later.push(await onDay(dev, addDays(today, -1 - (i % 2)), choice(`o${i}`)));

    const res = await dev.sync.flush();

    const remoteFull = await readDay(dev.db, full);
    expect(remoteFull?.eventIds.length).toBeLessThanOrEqual(3000);
    const committedFull = forFull.filter((e) => remoteFull?.eventIds.includes(e.id));
    expect(committedFull.length).toBeLessThanOrEqual(1);
    const q = (await dev.queue.quarantined(UID)).map((e) => e.id).sort();
    expect(q).toEqual(forFull.filter((e) => !committedFull.includes(e)).map((e) => e.id).sort());
    expect(res.quarantined).toBe(3 - committedFull.length);

    // Later events for other days are not blocked.
    for (const d of [addDays(today, -1), addDays(today, -2)]) {
      const r = await readDay(dev.db, d);
      expect(r?.eventIds).toEqual(later.filter((e) => e.day === d).map((e) => e.id));
    }
    expect(await dev.queue.pending(UID)).toHaveLength(0);
    expect(dev.store.getSnapshot().syncStatus).toBe("synced");
    expect(dev.store.getSnapshot().quarantinedCount).toBe(q.length);
  });

  it("a transient failure is not quarantined: events stay pending and the status is offline", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    const dev = await makeDevice();
    for (let i = 0; i < 5; i++) await dev.store.record(choice(`t${i}`));
    await onDay(dev, utcToday(), poisoned());

    const running = dev.sync.flush();
    await terminate((dev.db as unknown as { _delegate?: Firestore })._delegate ?? dev.db);
    await running;

    expect(await dev.queue.quarantined(UID)).toHaveLength(0);
    expect(await dev.queue.pending(UID)).toHaveLength(6);
    expect(dev.store.getSnapshot().syncStatus).toBe("offline");
    expect(dev.store.getSnapshot().quarantinedCount).toBe(0);
  });

  it("an account-level rejection (unverified token) quarantines nothing and reports error", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const unverified = env.authenticatedContext(UID, { email_verified: false }).firestore() as unknown as Firestore;
    const dev = await makeDevice(unverified);
    for (let i = 0; i < 4; i++) await dev.store.record(choice(`t${i}`));

    const res = await dev.sync.flush();

    expect(res).toEqual({ applied: 0, skippedDuplicates: 0, droppedTooOld: 0, quarantined: 0 });
    expect(await dev.queue.pending(UID)).toHaveLength(4);
    expect(await dev.queue.quarantined(UID)).toHaveLength(0);
    expect(dev.store.getSnapshot().syncStatus).toBe("error");
  });

  it("a systemic rejection (rules deny every write, reads work) quarantines nothing: events stay pending, status error, one log", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    const err = vi.spyOn(console, "error").mockImplementation(() => {});
    const db = readOnlyEnv.authenticatedContext(UID, { email_verified: true }).firestore() as unknown as Firestore;
    const dev = await makeDevice(db);
    for (let i = 0; i < 6; i++) await dev.store.record(choice(`t${i}`));
    await onDay(dev, utcToday(), poisoned());
    await dev.store.refreshCounts();

    const res = await dev.sync.flush();

    expect(res).toEqual({ applied: 0, skippedDuplicates: 0, droppedTooOld: 0, quarantined: 0 });
    expect(await dev.queue.quarantined(UID)).toHaveLength(0);
    expect(await dev.queue.pending(UID)).toHaveLength(7);
    expect(dev.store.getSnapshot().syncStatus).toBe("error");
    expect(dev.store.getSnapshot().quarantinedCount).toBe(0);
    expect(err.mock.calls.filter((c) => String(c[0]).startsWith("sync:"))).toHaveLength(1);
  });

  it("releasing the quarantine retries the events: good ones sync, a still-bad one is quarantined again", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    const dev = await makeDevice();
    const today = utcToday();
    const good = await onDay(dev, today, choice("t1"));
    const bad = await onDay(dev, today, poisoned());
    // As if an earlier failure had quarantined both.
    await dev.queue.quarantine([good.id, bad.id], UID);
    await dev.store.refreshCounts();
    expect(dev.store.getSnapshot().quarantinedCount).toBe(2);

    expect(await dev.queue.releaseQuarantine(UID)).toBe(2);
    expect((await dev.queue.pending(UID)).map((e) => e.id)).toEqual([good.id, bad.id]);
    const res = await dev.sync.flush();

    expect(res.applied).toBe(1);
    expect(res.quarantined).toBe(1);
    expect((await readDay(dev.db, today))?.eventIds).toEqual([good.id]);
    expect((await dev.queue.quarantined(UID)).map((e) => e.id)).toEqual([bad.id]);
    expect(dev.store.getSnapshot().quarantinedCount).toBe(1);
    expect(dev.store.getSnapshot().pendingCount).toBe(0);
  });

  it("every event rejected while the probe passes: the flush stops at its budget, the rest stay pending, status error", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    const err = vi.spyOn(console, "error").mockImplementation(() => {});
    const { QUARANTINE_BUDGET_PER_FLUSH, REJECTED_TX_BUDGET_PER_FLUSH } = await import("../../src/firebase/sync");
    const dev = await makeDevice();
    const today = utcToday();
    const full = addDays(today, -4);
    const ids = Array.from({ length: 3000 }, (_, i) => `seed-${i}`);
    await env.withSecurityRulesDisabled(async (ctx) => {
      const adb = ctx.firestore() as unknown as Firestore;
      await setDoc(doc(adb, `users/${UID}/days/${full}`), { day: full, eventIds: ids, events: ids.map((id) => ({ id })) });
    });
    // 60 events for a day doc that is already full: each one is rejected; the probe (an
    // unchanged rewrite of learning + today) still passes.
    for (let i = 0; i < 60; i++) await onDay(dev, full, choice(`f${i}`));
    await dev.store.refreshCounts();

    tx.count = 0;
    const res = await dev.sync.flush();
    const used = tx.count;

    expect(res.applied).toBe(0);
    expect(res.quarantined).toBe(QUARANTINE_BUDGET_PER_FLUSH);
    expect(await dev.queue.quarantined(UID)).toHaveLength(QUARANTINE_BUDGET_PER_FLUSH);
    expect(await dev.queue.pending(UID)).toHaveLength(60 - QUARANTINE_BUDGET_PER_FLUSH);
    // Rejected commits + the commits made + one probe.
    expect(used).toBeLessThanOrEqual(REJECTED_TX_BUDGET_PER_FLUSH + 2);
    expect(dev.store.getSnapshot().syncStatus).toBe("error");
    expect(dev.store.getSnapshot().pendingCount).toBe(60 - QUARANTINE_BUDGET_PER_FLUSH);
    expect(err.mock.calls.filter((c) => String(c[0]).startsWith("sync:"))).toHaveLength(1);

    // The next flush resumes where this one stopped (bounded again).
    tx.count = 0;
    expect((await dev.sync.flush()).quarantined).toBe(QUARANTINE_BUDGET_PER_FLUSH);
    expect(tx.count).toBeLessThanOrEqual(REJECTED_TX_BUDGET_PER_FLUSH + 2);
  });

  it("quarantined events are included in the export", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    const dev = await makeDevice();
    const today = utcToday();
    const good = await onDay(dev, today, choice("t1"));
    const bad = await onDay(dev, today, poisoned());
    await dev.sync.flush();
    expect((await dev.queue.quarantined(UID)).map((e) => e.id)).toEqual([bad.id]);

    const blob = await dev.exportImport.exportData({
      owner: UID,
      prefs: dev.store.getSnapshot(),
      remoteEvents: async () => (await readDay(dev.db, today))?.events ?? [],
    });
    const file = JSON.parse(await dev.exportImport.readBlobText(blob)) as { events: LearningEvent[] };
    expect(file.events.map((e) => e.id).sort()).toEqual([good.id, bad.id].sort());
  });

  it("clearing an owner's data (account deletion, sign-out wipe) removes its quarantined rows; other owners keep theirs", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    const dev = await makeDevice();
    await onDay(dev, utcToday(), poisoned());
    await dev.sync.flush();
    await dev.queue.enqueue({ kind: "session", sessionId: "s", game: "choice", day: utcToday(), at: Date.now() } as never, "bob");
    await dev.queue.quarantine([(await dev.queue.pending("bob"))[0]?.id ?? ""], "bob");
    expect(await dev.queue.quarantined(UID)).toHaveLength(1);

    await dev.wipe.deleteOwnerEvents(UID);
    expect(await dev.queue.quarantined(UID)).toHaveLength(0);
    expect(await dev.queue.quarantined("bob")).toHaveLength(1);

    await dev.wipe.clearOwnerData("bob");
    expect(await dev.queue.quarantined("bob")).toHaveLength(0);
  });
});
