import "fake-indexeddb/auto";
import { IDBFactory } from "fake-indexeddb";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// Firestore is never reached when a flush only drops events: a mocked SDK proves it.
vi.mock("firebase/firestore", () => ({
  doc: vi.fn(() => ({})),
  getDoc: vi.fn(async () => ({ data: () => undefined })),
  runTransaction: vi.fn(async () => {
    throw new Error("no transaction expected");
  }),
}));

import { runTransaction } from "firebase/firestore";
import type { Firestore } from "firebase/firestore";
import { addDays } from "../../src/learning/day";
import { closeDb } from "../../src/local/db";
import { enqueue, pending } from "../../src/local/queue";
import { createLearningStore } from "../../src/local/store";
import { MAX_AGE_DAYS, createSync } from "../../src/firebase/sync";

const UID = "alice";

beforeEach(() => {
  globalThis.indexedDB = new IDBFactory();
});

afterEach(async () => {
  vi.restoreAllMocks();
  await closeDb();
});

describe("a flush that only drops events", () => {
  it("refreshes pendingCount and the status, so the interval stops re-triggering", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    const old = addDays(new Date().toISOString().slice(0, 10), -(MAX_AGE_DAYS + 5));
    for (let i = 0; i < 3; i++) {
      await enqueue({ kind: "bookmark", sessionId: "s", termId: `t${i}` as never, on: true, day: old, at: Date.now() } as never, UID);
    }
    const store = await createLearningStore(UID, { timeZone: "UTC" });
    expect(store.getSnapshot().pendingCount).toBe(3);
    expect(store.getSnapshot().syncStatus).toBe("pending");

    const sync = createSync({ db: {} as Firestore, uid: UID, store });
    const res = await sync.flush();

    expect(res.droppedTooOld).toBe(3);
    expect(vi.mocked(runTransaction)).not.toHaveBeenCalled();
    expect(await pending(UID)).toHaveLength(0);
    expect(store.getSnapshot().pendingCount).toBe(0);
    expect(store.getSnapshot().syncStatus).toBe("synced");
    store.dispose();
  });
});
