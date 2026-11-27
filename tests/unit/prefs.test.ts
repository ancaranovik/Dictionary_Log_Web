import "fake-indexeddb/auto";
import { IDBFactory } from "fake-indexeddb";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { closeDb } from "../../src/local/db";
import { createLearningStore } from "../../src/local/store";

beforeEach(async () => {
  await closeDb();
  globalThis.indexedDB = new IDBFactory();
});
afterEach(() => vi.useRealTimers());

describe("store preferences", () => {
  it("persists language preferences per owner and notifies", async () => {
    const store = await createLearningStore("guest", { timeZone: "Asia/Ho_Chi_Minh" });
    const cb = vi.fn();
    store.subscribe(cb);
    await store.setPrefs({ uiLanguage: "vi", translationLanguage: "none", languageChosen: true });
    expect(cb).toHaveBeenCalled();
    expect(store.getSnapshot()).toMatchObject({ uiLanguage: "vi", translationLanguage: "none", languageChosen: true });

    await closeDb();
    const again = await createLearningStore("guest");
    expect(again.getSnapshot()).toMatchObject({ uiLanguage: "vi", translationLanguage: "none", languageChosen: true });
    const other = await createLearningStore("uid-b");
    expect(other.getSnapshot().languageChosen).toBe(false);
  });

  it("rejects an invalid time zone and leaves state unchanged", async () => {
    const store = await createLearningStore("guest", { timeZone: "Asia/Ho_Chi_Minh" });
    await expect(store.setPrefs({ timeZone: "Mars/Olympus_Mons" })).rejects.toThrow(RangeError);
    expect(store.getSnapshot().timeZone).toBe("Asia/Ho_Chi_Minh");
  });

  it("canonicalises legacy time zone aliases", async () => {
    const store = await createLearningStore("guest", { timeZone: "UTC" });
    await store.setTimeZone("Asia/Saigon");
    const tz = store.getSnapshot().timeZone;
    expect(["Asia/Ho_Chi_Minh", "Asia/Saigon"]).toContain(tz);
    expect(tz).not.toBe("Asia/Bangkok");
  });

  it("serialises concurrent preference updates (last call wins)", async () => {
    const store = await createLearningStore("guest", { timeZone: "UTC" });
    await Promise.all([store.setDailyGoal(30), store.setDailyGoal(120), store.setDailyGoal(200)]);
    expect(store.getSnapshot().dailyGoalXp).toBe(200);
    await closeDb();
    expect((await createLearningStore("guest")).getSnapshot().dailyGoalXp).toBe(200);
  });

  it("notifies subscribers at local midnight so mounted screens roll over", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    let t = Date.UTC(2026, 10, 27, 16, 59, 0); // 23:59 in Asia/Ho_Chi_Minh
    const store = await createLearningStore("guest", { timeZone: "Asia/Ho_Chi_Minh", now: () => t });
    expect(store.getSnapshot().today).toBe("2026-11-27");
    const cb = vi.fn();
    store.subscribe(cb);
    t += 61_000;
    vi.advanceTimersByTime(61_000);
    expect(cb).toHaveBeenCalled();
    expect(store.getSnapshot().today).toBe("2026-11-28");
    store.dispose();
  });
});
