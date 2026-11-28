import "fake-indexeddb/auto";
import { IDBFactory } from "fake-indexeddb";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { closeDb } from "../../src/local/db";
import { getDeviceId } from "../../src/local/device";
import {
  allEvents,
  enqueue,
  markSynced,
  pending,
  quarantine,
  quarantined,
  quarantinedCount,
  reassignOwner,
  releaseQuarantine,
} from "../../src/local/queue";
import { createLearningStore } from "../../src/local/store";
import type { LearningEvent } from "../../src/learning/types";

type NewEvent = Parameters<typeof enqueue>[0];

function ev(at = 1000, termId = "t1"): NewEvent {
  return {
    at,
    day: "2026-11-27",
    sessionId: "s1",
    kind: "bookmark",
    termId: termId as never,
    on: true,
  } as NewEvent;
}

beforeEach(() => {
  globalThis.indexedDB = new IDBFactory();
});

afterEach(async () => {
  await closeDb();
});

describe("event queue", () => {
  it("enqueued event survives closing and reopening the db", async () => {
    const saved = await enqueue(ev(), "guest");
    await closeDb();
    const list = await pending("guest");
    expect(list).toHaveLength(1);
    expect(list[0]).toEqual(saved);
  });

  it("ids are unique across 1,000 enqueues", async () => {
    const out: LearningEvent[] = [];
    for (let i = 0; i < 1000; i++) out.push(await enqueue(ev(i), "guest"));
    expect(new Set(out.map((e) => e.id)).size).toBe(1000);
  }, 60_000);

  it("seq is strictly increasing even with 50 concurrent enqueue calls", async () => {
    const out = await Promise.all(Array.from({ length: 50 }, (_, i) => enqueue(ev(i), "guest")));
    const seqs = out.map((e) => e.seq);
    expect(new Set(seqs).size).toBe(50);
    expect(new Set(out.map((e) => e.deviceId)).size).toBe(1);
    expect(await pending("guest")).toHaveLength(50);
    const sorted = [...seqs].sort((a, b) => a - b);
    sorted.forEach((s, i) => {
      if (i > 0) expect(s).toBe(sorted[i - 1]! + 1);
    });
  });

  it("deviceId is stable across reopen", async () => {
    const a = await getDeviceId();
    await closeDb();
    const b = await getDeviceId();
    expect(b).toBe(a);
    const e = await enqueue(ev(), "guest");
    expect(e.deviceId).toBe(a);
  });

  it("markSynced removes only the given ids", async () => {
    const a = await enqueue(ev(1), "guest");
    const b = await enqueue(ev(2), "guest");
    const c = await enqueue(ev(3), "guest");
    await markSynced([a.id, c.id]);
    const left = await pending("guest");
    expect(left.map((e) => e.id)).toEqual([b.id]);
  });

  it("reassignOwner moves guest events to the uid", async () => {
    await enqueue(ev(1), "guest");
    await enqueue(ev(2), "guest");
    await enqueue(ev(3), "other");
    const n = await reassignOwner("guest", "uid1");
    expect(n).toBe(2);
    expect(await pending("guest")).toHaveLength(0);
    expect(await pending("uid1")).toHaveLength(2);
    expect(await pending("other")).toHaveLength(1);
  });

  it("pending only returns the given owner's events", async () => {
    await enqueue(ev(1), "guest");
    await enqueue(ev(2), "uidA");
    await enqueue(ev(3), "uidB");
    expect(await pending("uidA")).toHaveLength(1);
    expect(await allEvents("uidB")).toHaveLength(1);
    expect(await pending("nobody")).toHaveLength(0);
  });

  it("pending is ordered by at then seq", async () => {
    const late = await enqueue(ev(500), "guest");
    const early1 = await enqueue(ev(100), "guest");
    const early2 = await enqueue(ev(100), "guest");
    const list = await pending("guest");
    expect(list.map((e) => e.id)).toEqual([early1.id, early2.id, late.id]);
  });

  it("quarantine moves an owner's rows out of pending, keeps them, and never touches other owners", async () => {
    const a = await enqueue(ev(1), "uidA");
    const b = await enqueue(ev(2), "uidA");
    const other = await enqueue(ev(3), "uidB");
    await quarantine([a.id, other.id], "uidA"); // other.id belongs to uidB: left alone
    expect((await pending("uidA")).map((e) => e.id)).toEqual([b.id]);
    expect((await quarantined("uidA")).map((e) => e.id)).toEqual([a.id]);
    expect(await quarantinedCount("uidA")).toBe(1);
    expect(await pending("uidB")).toHaveLength(1);
    expect(await quarantinedCount("uidB")).toBe(0);
    // markSynced for an id that was quarantined does not happen by accident: the row is still there.
    expect(await quarantined("uidA")).toHaveLength(1);
  });

  it("the store snapshot reports quarantinedCount", async () => {
    const a = await enqueue(ev(1), "uidA");
    await enqueue(ev(2), "uidA");
    await quarantine([a.id], "uidA");
    const store = await createLearningStore("uidA", { timeZone: "UTC" });
    expect(store.getSnapshot().quarantinedCount).toBe(1);
    expect(store.getSnapshot().pendingCount).toBe(1);
    store.dispose();
  });

  it("releaseQuarantine moves only that owner's quarantined rows back to pending", async () => {
    const a = await enqueue(ev(1), "uidA");
    const b = await enqueue(ev(2), "uidB");
    await quarantine([a.id], "uidA");
    await quarantine([b.id], "uidB");
    expect(await releaseQuarantine("uidA")).toBe(2 - 1);
    expect((await pending("uidA")).map((e) => e.id)).toEqual([a.id]);
    expect(await quarantinedCount("uidA")).toBe(0);
    expect(await quarantinedCount("uidB")).toBe(1);
    expect(await releaseQuarantine("uidA")).toBe(0);
  });
});
