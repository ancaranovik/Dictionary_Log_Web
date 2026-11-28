import "fake-indexeddb/auto";
import { IDBFactory } from "fake-indexeddb";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// Every write is rejected (e.g. rules or stale claims): the background interval must back off,
// or one tab left open burns the project's shared Spark read quota all day (final review I1).
vi.mock("firebase/firestore", () => ({
  doc: vi.fn(() => ({})),
  getDoc: vi.fn(async () => ({ data: () => undefined })),
  runTransaction: vi.fn(async () => {
    throw Object.assign(new Error("denied"), { code: "permission-denied" });
  }),
}));

import { runTransaction } from "firebase/firestore";
import type { Firestore } from "firebase/firestore";
import { closeDb } from "../../src/local/db";
import { enqueue } from "../../src/local/queue";
import { createLearningStore } from "../../src/local/store";
import { createSync, ERROR_BACKOFF_MAX_MS, FLUSH_EVERY_MS } from "../../src/firebase/sync";

const UID = "alice";
const HOUR = 3600_000;

beforeEach(() => {
  globalThis.indexedDB = new IDBFactory();
  vi.spyOn(console, "error").mockImplementation(() => {});
  vi.spyOn(console, "warn").mockImplementation(() => {});
});

afterEach(async () => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.mocked(runTransaction).mockClear();
  await closeDb();
});

/** Advances fake time in small steps, so IndexedDB (real event-loop turns) keeps up. */
async function step(ms: number): Promise<void> {
  for (let t = 0; t < ms; t += 100) await vi.advanceTimersByTimeAsync(100);
}

async function setup() {
  const day = new Date().toISOString().slice(0, 10);
  await enqueue({ kind: "bookmark", sessionId: "s", termId: "demurrage" as never, on: true, day, at: Date.now() } as never, UID);
  const store = await createLearningStore(UID, { timeZone: "UTC" });
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "setInterval", "clearInterval", "Date"] });
  const sync = createSync({ db: {} as Firestore, uid: UID, store });
  const stop = sync.start();
  for (let i = 0; i < 20 && store.getSnapshot().syncStatus !== "error"; i++) await vi.advanceTimersByTimeAsync(1000);
  expect(store.getSnapshot().syncStatus).toBe("error");
  return { store, stop };
}

describe("background sync while every write is rejected", () => {
  it("backs off exponentially instead of retrying every minute", async () => {
    const { store, stop } = await setup();
    vi.mocked(runTransaction).mockClear();

    await vi.advanceTimersByTimeAsync(HOUR);
    const flushesPerHourWithoutBackoff = HOUR / FLUSH_EVERY_MS; // 60, each costing ≥ 2 transactions
    // Retries after 1, 2, 4, 8, 16, 32 minutes: about 6 attempts, not 60.
    expect(vi.mocked(runTransaction).mock.calls.length).toBeLessThanOrEqual(14);
    expect(vi.mocked(runTransaction).mock.calls.length).toBeLessThan(flushesPerHourWithoutBackoff);

    // Steady state: no more than one attempt per ERROR_BACKOFF_MAX_MS.
    vi.mocked(runTransaction).mockClear();
    await vi.advanceTimersByTimeAsync(3 * ERROR_BACKOFF_MAX_MS);
    expect(vi.mocked(runTransaction).mock.calls.length).toBeLessThanOrEqual(3 * 2 + 2);
    expect(store.getSnapshot().syncStatus).toBe("error");

    stop();
    store.dispose();
  });

  it("coming back online retries right away and resets the back-off", async () => {
    const { store, stop } = await setup();
    await vi.advanceTimersByTimeAsync(HOUR); // deep into back-off
    vi.mocked(runTransaction).mockClear();

    window.dispatchEvent(new Event("online"));
    await step(2000);
    expect(vi.mocked(runTransaction)).toHaveBeenCalled();

    // Reset: the next background retry is one interval away again, not an hour.
    vi.mocked(runTransaction).mockClear();
    await step(2 * FLUSH_EVERY_MS + 1000);
    expect(vi.mocked(runTransaction)).toHaveBeenCalled();

    stop();
    store.dispose();
  });
});
