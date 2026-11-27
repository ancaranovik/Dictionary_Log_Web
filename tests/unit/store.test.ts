import "fake-indexeddb/auto";
import { IDBFactory } from "fake-indexeddb";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { closeDb, openDb } from "../../src/local/db";
import { markSynced, pending } from "../../src/local/queue";
import { createLearningStore } from "../../src/local/store";
import type { NewEvent } from "../../src/local/store";
import { applyEvents } from "../../src/learning/engine";
import { emptyState } from "../../src/learning/types";
import { SCORING } from "../../src/learning/scoring.config";

const T0 = Date.UTC(2026, 10, 27, 12, 0, 0);
const HCM = "Asia/Ho_Chi_Minh";

function answer(termId = "t1", good = true): NewEvent {
  return {
    sessionId: "s1",
    kind: "answer",
    termId: termId as never,
    result: { game: "choice", correct: good, comboStep: 0 },
  } as NewEvent;
}

function clock(start = T0) {
  let t = start;
  return {
    now: () => t,
    tick: (ms = 1000) => {
      t += ms;
    },
  };
}

beforeEach(() => {
  globalThis.indexedDB = new IDBFactory();
});

afterEach(async () => {
  vi.restoreAllMocks();
  await closeDb();
});

describe("learning store", () => {
  it("record persists the event before resolving", async () => {
    const log: string[] = [];
    const origPut = IDBObjectStore.prototype.put;
    vi.spyOn(IDBObjectStore.prototype, "put").mockImplementation(function (
      this: IDBObjectStore,
      ...args: Parameters<IDBObjectStore["put"]>
    ) {
      if (this.name === "events") {
        this.transaction.addEventListener("complete", () => log.push("events committed"));
      }
      return origPut.apply(this, args);
    });
    const store = await createLearningStore("guest", { timeZone: HCM, now: clock().now });
    await store.record(answer());
    log.push("record resolved");
    expect(log.indexOf("events committed")).toBeGreaterThanOrEqual(0);
    expect(log.indexOf("events committed")).toBeLessThan(log.indexOf("record resolved"));
    expect(await pending("guest")).toHaveLength(1);
  });

  it("state after reload equals state before", async () => {
    const c = clock();
    const a = await createLearningStore("guest", { timeZone: HCM, now: c.now });
    for (let i = 0; i < 5; i++) {
      await a.record(answer(`t${i % 3}`, i % 2 === 0));
      c.tick();
    }
    const before = a.getSnapshot();
    await closeDb();
    const b = await createLearningStore("guest", { timeZone: HCM, now: c.now });
    const after = b.getSnapshot();
    expect(after.state).toEqual(before.state);
    expect(after.days).toEqual(before.days);
    expect(after.state.xpTotal).toBeGreaterThan(0);
    expect(after.pendingCount).toBe(5);
  });

  it("state is rebuilt from events when the snapshot is lost", async () => {
    const c = clock();
    const a = await createLearningStore("guest", { timeZone: HCM, now: c.now });
    await a.record(answer("t1"));
    c.tick();
    await a.record(answer("t2"));
    const before = a.getSnapshot();
    const db = await openDb();
    await db.clear("snapshot");
    await closeDb();
    const b = await createLearningStore("guest", { timeZone: HCM, now: c.now });
    expect(b.getSnapshot().state).toEqual(before.state);
  });

  it("setBase with remote state re-applies only events not in remote eventIds", async () => {
    const c = clock();
    const store = await createLearningStore("uidA", { timeZone: HCM, now: c.now });
    for (const id of ["t1", "t2", "t3"]) {
      await store.record(answer(id));
      c.tick();
    }
    const all = await pending("uidA");
    expect(all).toHaveLength(3);
    const ctx0 = { state: emptyState(), days: {}, dailyGoalXp: SCORING.dailyGoalDefault };
    const remote = applyEvents(ctx0, all.slice(0, 2)).ctx;
    // The sync service has uploaded and deleted the first two.
    await markSynced(all.slice(0, 2).map((e) => e.id));
    await store.setBase({ state: remote.state, days: remote.days });
    const expected = applyEvents(ctx0, all).ctx;
    const snap = store.getSnapshot();
    expect(snap.state).toEqual(expected.state);
    expect(snap.pendingCount).toBe(1);
  });

  it("setBase does not double-apply events already in remote even if still queued", async () => {
    const store = await createLearningStore("uidA", { timeZone: HCM, now: clock().now });
    await store.record(answer("t1"));
    const xp = store.getSnapshot().state.xpTotal;
    const all = await pending("uidA");
    const ctx0 = { state: emptyState(), days: {}, dailyGoalXp: 60 };
    const remote = applyEvents(ctx0, all).ctx;
    await store.setBase({ state: remote.state, days: remote.days });
    expect(store.getSnapshot().state.xpTotal).toBe(xp);
  });

  it("today follows the account time zone, not the device", async () => {
    // 2026-11-27T20:00Z is already Nov 28 in Ho Chi Minh, still Nov 27 in Honolulu.
    const at = Date.UTC(2026, 10, 27, 20, 0, 0);
    const vn = await createLearningStore("uidVn", { timeZone: HCM, now: () => at });
    const hi = await createLearningStore("uidHi", { timeZone: "Pacific/Honolulu", now: () => at });
    expect(vn.getSnapshot().today).toBe("2026-11-28");
    expect(hi.getSnapshot().today).toBe("2026-11-27");
    await vn.record(answer());
    expect((await pending("uidVn"))[0]?.day).toBe("2026-11-28");
    await hi.record(answer());
    expect((await pending("uidHi"))[0]?.day).toBe("2026-11-27");
  });

  it("stores for different owners never see each other's data", async () => {
    const c = clock();
    const a = await createLearningStore("uidA", { timeZone: HCM, dailyGoalXp: 120, now: c.now });
    await a.record(answer("t1"));
    await closeDb();
    const b = await createLearningStore("uidB", { now: c.now });
    expect(b.getSnapshot().state).toEqual(emptyState());
    expect(b.getSnapshot().pendingCount).toBe(0);
    expect(b.getSnapshot().dailyGoalXp).toBe(SCORING.dailyGoalDefault);
    const g = await createLearningStore("guest", { timeZone: HCM, now: c.now });
    expect(g.getSnapshot().state).toEqual(emptyState());
    const a2 = await createLearningStore("uidA", { now: c.now });
    expect(a2.getSnapshot().state.xpTotal).toBeGreaterThan(0);
    expect(a2.getSnapshot().dailyGoalXp).toBe(120);
    expect(a2.getSnapshot().timeZone).toBe(HCM);
  });

  it("getSnapshot returns the same reference until a change", async () => {
    const store = await createLearningStore("guest", { timeZone: HCM, now: clock().now });
    const s1 = store.getSnapshot();
    expect(store.getSnapshot()).toBe(s1);
    const cb = vi.fn();
    const off = store.subscribe(cb);
    await store.record(answer());
    expect(cb).toHaveBeenCalled();
    const s2 = store.getSnapshot();
    expect(s2).not.toBe(s1);
    expect(store.getSnapshot()).toBe(s2);
    await store.setDailyGoal(120);
    const s3 = store.getSnapshot();
    expect(s3).not.toBe(s2);
    expect(s3.dailyGoalXp).toBe(120);
    off();
    cb.mockClear();
    await store.record(answer("t2"));
    expect(cb).not.toHaveBeenCalled();
  });

  it("snapshot rolls over at local midnight", async () => {
    const c = clock(Date.UTC(2026, 10, 27, 16, 59, 0)); // 23:59 in Ho Chi Minh
    const store = await createLearningStore("guest", { timeZone: HCM, now: c.now });
    const s1 = store.getSnapshot();
    expect(s1.today).toBe("2026-11-27");
    expect(store.getSnapshot()).toBe(s1);
    c.tick(2 * 60_000);
    const s2 = store.getSnapshot();
    expect(s2).not.toBe(s1);
    expect(s2.today).toBe("2026-11-28");
    expect(store.getSnapshot()).toBe(s2);
  });

  it("syncStatus: guest is always guest; accounts follow pending and setSyncStatus", async () => {
    const c = clock();
    const g = await createLearningStore("guest", { timeZone: HCM, now: c.now });
    expect(g.getSnapshot().syncStatus).toBe("guest");
    g.setSyncStatus("synced");
    expect(g.getSnapshot().syncStatus).toBe("guest");
    const a = await createLearningStore("uidA", { timeZone: HCM, now: c.now });
    expect(a.getSnapshot().syncStatus).toBe("synced");
    await a.record(answer());
    expect(a.getSnapshot().syncStatus).toBe("pending");
    a.setSyncStatus("offline");
    expect(a.getSnapshot().syncStatus).toBe("offline");
    // A success returns the status to pendingCount, so a later answer shows "pending" again.
    await markSynced((await pending("uidA")).map((e) => e.id));
    await a.setBase({ state: emptyState(), days: {} });
    a.setSyncStatus("synced");
    expect(a.getSnapshot().syncStatus).toBe("synced");
    await a.record(answer());
    expect(a.getSnapshot().syncStatus).toBe("pending");
  });

  it("setTimeZone and setDailyGoal persist as preferences", async () => {
    const a = await createLearningStore("uidA", { timeZone: "Pacific/Honolulu", now: clock().now });
    await a.setTimeZone(HCM);
    await a.setDailyGoal(200);
    await closeDb();
    const b = await createLearningStore("uidA", { now: clock().now });
    expect(b.getSnapshot().timeZone).toBe(HCM);
    expect(b.getSnapshot().dailyGoalXp).toBe(200);
  });

  it("a failing snapshot save does not fail record", async () => {
    const store = await createLearningStore("guest", { timeZone: HCM, now: clock().now });
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    const origPut = IDBObjectStore.prototype.put;
    vi.spyOn(IDBObjectStore.prototype, "put").mockImplementation(function (
      this: IDBObjectStore,
      ...args: Parameters<IDBObjectStore["put"]>
    ) {
      if (this.name === "snapshot") throw new Error("boom");
      return origPut.apply(this, args);
    });
    const out = await store.record(answer());
    expect(out.applied).toBe(true);
    expect(await pending("guest")).toHaveLength(1);
  });
});
