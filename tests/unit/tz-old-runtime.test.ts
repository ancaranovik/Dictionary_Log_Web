import "fake-indexeddb/auto";
import { IDBFactory } from "fake-indexeddb";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { closeDb } from "../../src/local/db";
import { createLearningStore } from "../../src/local/store";

// Final review M1: an older browser (ICU < 72) reports "Europe/Kiev" and rejects "Europe/Kyiv".
// The canonical name is still what we store, but Intl must be given a spelling it accepts,
// and the app (guest mode included) must start.
const RealDTF = Intl.DateTimeFormat;

beforeEach(() => {
  globalThis.indexedDB = new IDBFactory();
  const OldIcu = function (locale?: string | string[], options?: Intl.DateTimeFormatOptions) {
    if (options?.timeZone === "Europe/Kyiv") throw new RangeError("Invalid time zone specified: Europe/Kyiv");
    return new RealDTF(locale, options);
  } as unknown as typeof Intl.DateTimeFormat;
  vi.spyOn(Intl, "DateTimeFormat").mockImplementation(OldIcu as never);
});

afterEach(async () => {
  vi.restoreAllMocks();
  await closeDb();
});

describe("a runtime that only knows the legacy zone name", () => {
  it("starts, stores the canonical name, and computes the local day with the legacy spelling", async () => {
    const at = Date.UTC(2026, 10, 27, 22, 30); // 00:30 on the 28th in Kyiv (UTC+2)
    const store = await createLearningStore("guest", { timeZone: "Europe/Kiev", now: () => at });
    const snap = store.getSnapshot();
    expect(snap.timeZone).toBe("Europe/Kyiv");
    expect(snap.today).toBe("2026-11-28");
    store.dispose();
  });

  it("still rejects a zone no spelling makes valid", async () => {
    await expect(createLearningStore("guest", { timeZone: "Mars/Olympus" })).rejects.toThrow(RangeError);
  });
});
