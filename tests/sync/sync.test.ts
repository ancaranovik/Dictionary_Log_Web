import "fake-indexeddb/auto";
import { IDBFactory } from "fake-indexeddb";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { initializeTestEnvironment, type RulesTestEnvironment } from "@firebase/rules-unit-testing";
import { doc, getDoc, terminate, type Firestore } from "firebase/firestore";
import { applyEvents, type EngineCtx } from "../../src/learning/engine";
import { addDays } from "../../src/learning/day";
import { emptyState, type DayDoc, type LearningEvent, type LearningState } from "../../src/learning/types";
import type { LearningStore, NewEvent } from "../../src/local/store";
import type { FlushResult } from "../../src/firebase/sync";

const UID = "alice";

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

/** One signed-in, verified Firestore client of the learner (its own app instance). */
function verifiedDb(uid = UID): Firestore {
  return env.authenticatedContext(uid, { email_verified: true }).firestore() as unknown as Firestore;
}

const utcToday = (): string => new Date().toISOString().slice(0, 10);

// --- devices ----------------------------------------------------------------
//
// One node process has one module registry and one global `indexedDB`. The local
// db module caches its connection, and the queue/store/sync modules import it
// directly, so a "device" is a FRESH module graph (vi.resetModules) whose db
// module opened its connection against a FRESH IDBFactory. Once opened, every
// queue/store call of that graph goes through that connection, so two devices
// can run concurrently without sharing a queue, a deviceId or a seq counter.
// `firebase/*` is external to Vitest's registry, so both graphs share the SDK.

interface Device {
  db: Firestore;
  store: LearningStore;
  sync: ReturnType<typeof import("../../src/firebase/sync").createSync>;
  queue: typeof import("../../src/local/queue");
  /** Writes a raw queue row (to restore an event with its original id). */
  putRaw(ev: LearningEvent): Promise<void>;
  close(): Promise<void>;
}

const devices: Device[] = [];

async function makeDevice(db: Firestore = verifiedDb()): Promise<Device> {
  globalThis.indexedDB = new IDBFactory();
  vi.resetModules();
  const dbm = await import("../../src/local/db");
  const idb = await dbm.openDb(); // binds this graph to this factory
  const queue = await import("../../src/local/queue");
  const storeM = await import("../../src/local/store");
  const syncM = await import("../../src/firebase/sync");
  const store = await storeM.createLearningStore(UID, { timeZone: "UTC" });
  const sync = syncM.createSync({ db, uid: UID, store });
  const dev: Device = {
    db,
    store,
    sync,
    queue,
    async putRaw(ev) {
      await idb.put("events", { id: ev.id, event: ev, owner: UID });
    },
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

// --- events -----------------------------------------------------------------

function typing(termId: string, outcome: "first-try" | "wrong" = "first-try"): NewEvent {
  return {
    kind: "answer",
    sessionId: "s1",
    termId: termId as never,
    result: { game: "typing", outcome, comboStep: 0 },
  } as NewEvent;
}

function choice(termId: string, correct = true): NewEvent {
  return {
    kind: "answer",
    sessionId: "s1",
    termId: termId as never,
    result: { game: "choice", correct, comboStep: 1 },
  } as NewEvent;
}

function sessionEnd(): NewEvent {
  return { kind: "session", sessionId: "s1", game: "choice" } as NewEvent;
}

/** Enqueue straight into the queue with an explicit day (store.record always uses "today"). */
function onDay(dev: Device, day: string, e: NewEvent, at = Date.now()): Promise<LearningEvent> {
  return dev.queue.enqueue({ ...e, day, at } as Parameters<Device["queue"]["enqueue"]>[0], UID);
}

// --- remote reads -----------------------------------------------------------

async function readLearning(db: Firestore): Promise<LearningState | undefined> {
  const snap = await getDoc(doc(db, `users/${UID}/state/learning`));
  return snap.data() as LearningState | undefined;
}

type RemoteDay = DayDoc & { events: LearningEvent[] };

async function readDay(db: Firestore, day: string): Promise<RemoteDay | undefined> {
  const snap = await getDoc(doc(db, `users/${UID}/days/${day}`));
  return snap.data() as RemoteDay | undefined;
}

function freshCtx(): EngineCtx {
  return { state: emptyState(), days: {}, dailyGoalXp: 60 };
}

function withoutEvents(d: RemoteDay | undefined): DayDoc | undefined {
  if (!d) return d;
  const rest: Partial<RemoteDay> = { ...d };
  delete rest.events;
  return rest as DayDoc;
}

// --- tests ------------------------------------------------------------------

describe("sync service", () => {
  it("single device: 12 events flush into learning and day docs; local queue empties", async () => {
    const dev = await makeDevice();
    const today = dev.store.getSnapshot().today;
    for (let i = 0; i < 11; i++) await dev.store.record(choice(`t${i % 4}`, i % 3 !== 0));
    await dev.store.record(sessionEnd());
    const queued = await dev.queue.pending(UID);
    expect(queued).toHaveLength(12);
    const expected = applyEvents(freshCtx(), queued).ctx;

    const res: FlushResult = await dev.sync.flush();

    expect(res).toEqual({ applied: 12, skippedDuplicates: 0, droppedTooOld: 0, quarantined: 0 });
    expect(await dev.queue.pending(UID)).toHaveLength(0);
    expect(await readLearning(dev.db)).toEqual(expected.state);
    const day = await readDay(dev.db, today);
    expect(withoutEvents(day)).toEqual(expected.days[today]);
    expect(day?.events.map((e) => e.id)).toEqual(expected.days[today]?.eventIds);
    const snap = dev.store.getSnapshot();
    expect(snap.pendingCount).toBe(0);
    expect(snap.syncStatus).toBe("synced");
    expect(snap.state).toEqual(expected.state);
  });

  it("two devices flushing concurrently converge: final score equals applying the union once", async () => {
    const a = await makeDevice(verifiedDb());
    const b = await makeDevice(verifiedDb());
    const today = a.store.getSnapshot().today;
    // Shared words (both devices push toward the daily cap) and device-only words.
    for (let i = 0; i < 6; i++) {
      await a.store.record(typing(`shared${i % 3}`));
      await b.store.record(choice(`shared${i % 3}`));
      await a.store.record(choice(`onlyA${i}`));
      await b.store.record(typing(`onlyB${i}`));
    }
    await a.store.record(sessionEnd());
    await b.store.record(sessionEnd());
    const evA = await a.queue.pending(UID);
    const evB = await b.queue.pending(UID);
    expect(new Set(evA.map((e) => e.deviceId)).size).toBe(1);
    expect(evA[0]?.deviceId).not.toBe(evB[0]?.deviceId);
    const union = applyEvents(freshCtx(), [...evA, ...evB]).ctx;
    const ab = applyEvents(applyEvents(freshCtx(), evA).ctx, evB).ctx;
    const ba = applyEvents(applyEvents(freshCtx(), evB).ctx, evA).ctx;

    const [ra, rb] = await Promise.all([a.sync.flush(), b.sync.flush()]);

    expect(ra.applied + rb.applied).toBe(evA.length + evB.length);
    expect(ra.skippedDuplicates + rb.skippedDuplicates).toBe(0);
    expect(await a.queue.pending(UID)).toHaveLength(0);
    expect(await b.queue.pending(UID)).toHaveLength(0);

    const state = (await readLearning(a.db)) as LearningState;
    const scores = (s: LearningState) =>
      Object.fromEntries(Object.entries(s.words).map(([k, w]) => [k, [w.score, w.status]]));
    expect(scores(state)).toEqual(scores(union.state));
    expect(state.xpTotal).toBe(union.state.xpTotal);
    expect(state.activity).toEqual(union.state.activity);
    expect(state.streak).toEqual(union.state.streak);
    // Every event counted exactly once, in one of the two serial orders.
    expect([ab.state, ba.state]).toContainEqual(state);

    const day = (await readDay(a.db, today)) as RemoteDay;
    const want = union.days[today] as DayDoc;
    expect(day.xp).toBe(want.xp);
    expect(day.answers).toBe(want.answers);
    expect(day.sessions).toBe(want.sessions);
    expect(day.wordDaily).toEqual(want.wordDaily);
    expect([...day.eventIds].sort()).toEqual([...want.eventIds].sort());
    expect(day.events.map((e) => e.id)).toEqual(day.eventIds);
    for (const w of Object.values(day.wordDaily)) expect(w.plus).toBeLessThanOrEqual(20);
  });

  it("flush is idempotent when the first commit succeeded but the client never saw the ack", async () => {
    const dev = await makeDevice();
    const today = dev.store.getSnapshot().today;
    for (let i = 0; i < 7; i++) await dev.store.record(typing(`t${i % 2}`, i % 4 === 0 ? "wrong" : "first-try"));
    const sent = await dev.queue.pending(UID);
    const first = await dev.sync.flush();
    expect(first.applied).toBe(7);
    const learningBefore = await readLearning(dev.db);
    const dayBefore = await readDay(dev.db, today);

    // The commit landed but markSynced never ran: the same rows (same ids) are queued again.
    for (const ev of sent) await dev.putRaw(ev);
    expect(await dev.queue.pending(UID)).toHaveLength(7);
    const second = await dev.sync.flush();

    expect(second).toEqual({ applied: 0, skippedDuplicates: 7, droppedTooOld: 0, quarantined: 0 });
    expect(await dev.queue.pending(UID)).toHaveLength(0);
    expect(await readLearning(dev.db)).toEqual(learningBefore);
    expect(await readDay(dev.db, today)).toEqual(dayBefore);
    expect(dev.store.getSnapshot().state).toEqual(learningBefore);
  });

  it("events from 3 different days update 3 day docs and respect each day's cap", async () => {
    const dev = await makeDevice();
    const t = utcToday();
    const days = [addDays(t, -2), addDays(t, -1), t];
    let at = Date.now() - 3 * 86_400_000;
    for (const day of days) {
      // 3 x +15 on one word per day: capped at +20 per day.
      for (let i = 0; i < 3; i++) await onDay(dev, day, typing("demurrage"), (at += 1000));
      await onDay(dev, day, sessionEnd(), (at += 1000));
    }

    const res = await dev.sync.flush();

    expect(res.applied).toBe(12);
    for (const day of days) {
      const d = (await readDay(dev.db, day)) as RemoteDay;
      expect(d.day).toBe(day);
      expect(d.wordDaily.demurrage).toEqual({ plus: 20, minus: 0 });
      expect(d.answers).toBe(3);
      expect(d.sessions).toBe(1);
      expect(d.eventIds).toHaveLength(4);
      expect(d.events).toHaveLength(4);
    }
    const state = (await readLearning(dev.db)) as LearningState;
    expect(state.words.demurrage?.score).toBe(60);
    expect(state.streak.current).toBe(3);
    expect(await dev.queue.pending(UID)).toHaveLength(0);
  });

  it("network failure leaves events queued and syncStatus offline", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    const dev = await makeDevice();
    for (let i = 0; i < 5; i++) await dev.store.record(choice(`t${i}`));

    const running = dev.sync.flush();
    // The connection goes away mid-flush. (The test context hands out the compat wrapper.)
    await terminate((dev.db as unknown as { _delegate?: Firestore })._delegate ?? dev.db);
    const res = await running;

    expect(res).toEqual({ applied: 0, skippedDuplicates: 0, droppedTooOld: 0, quarantined: 0 });
    expect(await dev.queue.pending(UID)).toHaveLength(5);
    expect(dev.store.getSnapshot().syncStatus).toBe("offline");
    expect(dev.store.getSnapshot().pendingCount).toBe(5);
    expect(await readLearning(verifiedDb())).toBeUndefined();

    // A later flush on a working connection sends them exactly once.
    const other = await makeDevice();
    for (const ev of await dev.queue.pending(UID)) await other.putRaw(ev);
    expect((await other.sync.flush()).applied).toBe(5);
    expect((await readLearning(other.db))?.xpTotal).toBe(5 * 12);
  });

  it("permission-denied sets syncStatus error and keeps events queued", async () => {
    const err = vi.spyOn(console, "error").mockImplementation(() => {});
    const unverified = env.authenticatedContext(UID, { email_verified: false }).firestore() as unknown as Firestore;
    const dev = await makeDevice(unverified);
    await dev.store.record(choice("t1"));

    const res = await dev.sync.flush();

    expect(res.applied).toBe(0);
    expect(dev.store.getSnapshot().syncStatus).toBe("error");
    expect(await dev.queue.pending(UID)).toHaveLength(1);
    expect(err.mock.calls.flat().join(" ")).toContain("permission-denied");
  });

  it("pull applies remote state and re-applies only unsynced local events", async () => {
    const a = await makeDevice(verifiedDb());
    const b = await makeDevice(verifiedDb());
    const today = b.store.getSnapshot().today;
    for (let i = 0; i < 3; i++) await b.store.record(choice(`w${i}`)); // set 1: B, synced
    const set1 = await b.queue.pending(UID);
    await b.sync.flush();
    for (let i = 0; i < 4; i++) await a.store.record(typing(`w${i}`)); // set 3: A, synced
    const set3 = await a.queue.pending(UID);
    await a.sync.flush();
    for (let i = 0; i < 2; i++) await b.store.record(choice(`x${i}`)); // set 2: B, unsynced
    const set2 = await b.queue.pending(UID);
    expect(set2).toHaveLength(2);

    await b.sync.pull();

    const remote = (await readLearning(b.db)) as LearningState;
    const remoteDay = withoutEvents(await readDay(b.db, today)) as DayDoc;
    const expected = applyEvents({ state: remote, days: { [today]: remoteDay }, dailyGoalXp: 60 }, set2).ctx;
    const snap = b.store.getSnapshot();
    expect(snap.state).toEqual(expected.state);
    expect(snap.days[today]).toEqual(expected.days[today]);
    expect(snap.pendingCount).toBe(2);
    // set 1 is counted once (remote), not re-applied from the local queue.
    const once = applyEvents(freshCtx(), [...set1, ...set3, ...set2]).ctx;
    expect(snap.state.xpTotal).toBe(once.state.xpTotal);
    expect(snap.days[today]?.eventIds).toHaveLength(9);
  });

  it("pull with no remote data yields empty state plus local events", async () => {
    const dev = await makeDevice();
    await dev.store.record(choice("t1"));
    await dev.sync.pull();
    const snap = dev.store.getSnapshot();
    expect(snap.state.xpTotal).toBe(12);
    expect(snap.pendingCount).toBe(1);
  });

  it("events older than 799 days are dropped with a warning and not written", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const dev = await makeDevice();
    const t = utcToday();
    const old1 = addDays(t, -800);
    const old2 = addDays(t, -900);
    await onDay(dev, old1, choice("t1"), Date.now() - 800 * 86_400_000);
    await onDay(dev, old2, choice("t2"), Date.now() - 900 * 86_400_000);
    await onDay(dev, addDays(t, -799), choice("t3"), Date.now() - 799 * 86_400_000);
    await onDay(dev, t, choice("t4"));

    const res = await dev.sync.flush();

    expect(res).toEqual({ applied: 2, skippedDuplicates: 0, droppedTooOld: 2, quarantined: 0 });
    expect(warn).toHaveBeenCalledTimes(1);
    expect(await dev.queue.pending(UID)).toHaveLength(0);
    expect(await readDay(dev.db, old1)).toBeUndefined();
    expect(await readDay(dev.db, old2)).toBeUndefined();
    expect(await readDay(dev.db, addDays(t, -799))).toBeDefined();
    const state = (await readLearning(dev.db)) as LearningState;
    expect(Object.keys(state.words).sort()).toEqual(["t3", "t4"]);
  });

  it("events dated beyond the rules' future window stay queued and do not block others", async () => {
    const dev = await makeDevice();
    const t = utcToday();
    await onDay(dev, addDays(t, 5), choice("future"));
    await onDay(dev, t, choice("now"));

    const res = await dev.sync.flush();

    expect(res.applied).toBe(1);
    const left = await dev.queue.pending(UID);
    expect(left.map((e) => e.day)).toEqual([addDays(t, 5)]);
    expect(dev.store.getSnapshot().syncStatus).toBe("pending");
  });

  it("optional undefined fields do not break the write", async () => {
    const dev = await makeDevice();
    const today = dev.store.getSnapshot().today;
    await dev.store.record({
      kind: "session",
      sessionId: "s1",
      game: "matching",
      matchingTimeMs: undefined,
      matchingKey: undefined,
    } as NewEvent);
    const [queued] = await dev.queue.pending(UID);
    expect(queued && "matchingTimeMs" in queued).toBe(true); // the key survives IndexedDB

    const res = await dev.sync.flush();

    expect(res.applied).toBe(1);
    expect(dev.store.getSnapshot().syncStatus).toBe("synced");
    const day = (await readDay(dev.db, today)) as RemoteDay;
    expect(day.sessions).toBe(1);
    expect(day.events[0]).not.toHaveProperty("matchingTimeMs");
  });

  it("more than 200 pending events flush in several transactions", async () => {
    const dev = await makeDevice();
    const t = utcToday();
    let at = Date.now() - 1_000_000;
    for (let i = 0; i < 450; i++) await onDay(dev, t, choice(`w${i % 50}`, i % 5 !== 0), (at += 1));
    const all = await dev.queue.pending(UID);
    const expected = applyEvents(freshCtx(), all).ctx;

    const res = await dev.sync.flush();

    expect(res.applied).toBe(450);
    expect(await dev.queue.pending(UID)).toHaveLength(0);
    expect(await readLearning(dev.db)).toEqual(expected.state);
    const day = (await readDay(dev.db, t)) as RemoteDay;
    expect(day.eventIds).toEqual(expected.days[t]?.eventIds);
    expect(day.events).toHaveLength(450);
  });

  it("a second flush during a running flush waits and then runs once more", async () => {
    const dev = await makeDevice();
    await dev.store.record(choice("t1"));
    const p1 = dev.sync.flush();
    await dev.store.record(choice("t2"));
    const p2 = dev.sync.flush();
    const p3 = dev.sync.flush();
    const [r1, r2, r3] = await Promise.all([p1, p2, p3]);
    expect(r1.applied + r2.applied).toBe(2);
    expect(r3).toBe(r2); // coalesced into the same follow-up run
    expect(await dev.queue.pending(UID)).toHaveLength(0);
    expect((await readLearning(dev.db))?.xpTotal).toBe(24);
  });

  it("start pulls and flushes, flushes after 10 events, and stop removes every trigger", async () => {
    const dev = await makeDevice();
    await dev.store.record(choice("boot"));
    const stop = dev.sync.start();
    await vi.waitFor(async () => expect(await dev.queue.pending(UID)).toHaveLength(0), { timeout: 5000 });

    for (let i = 0; i < 10; i++) await dev.store.record(choice(`t${i}`));
    await vi.waitFor(async () => expect(await dev.queue.pending(UID)).toHaveLength(0), { timeout: 5000 });
    expect((await readLearning(dev.db))?.xpTotal).toBe(11 * 12);

    // A session end flushes even below 10 pending events.
    await dev.store.record(choice("s"));
    await dev.store.record(sessionEnd());
    await vi.waitFor(async () => expect(await dev.queue.pending(UID)).toHaveLength(0), { timeout: 5000 });

    stop();
    for (let i = 0; i < 10; i++) await dev.store.record(choice(`after${i}`));
    await sleep(1200);
    expect(await dev.queue.pending(UID)).toHaveLength(10);
  });
});

function sleep(ms: number): Promise<void> {
  return new Promise((r) => setTimeout(r, ms));
}
