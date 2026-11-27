import "fake-indexeddb/auto";
import { IDBFactory } from "fake-indexeddb";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { closeDb } from "../../src/local/db";
import { createLearningStore, type LearningStore } from "../../src/local/store";
import { createSettingsSaver, TimeZoneLockedError, TimeZoneOfflineError, type ProfileWrite } from "../../src/screens/Settings/settingsSaver";

let store: LearningStore;

beforeEach(async () => {
  await closeDb();
  globalThis.indexedDB = new IDBFactory();
  store = await createLearningStore("u1", { timeZone: "UTC" });
});

afterEach(() => {
  store.dispose();
  vi.useRealTimers();
});

type Call = { p: ProfileWrite; tz: boolean; resolve(): void; reject(e: unknown): void };

/** A profile writer whose calls stay pending until the test settles them (a hanging network). */
function hangingWriter() {
  const calls: Call[] = [];
  const state = { online: false };
  const writeProfile = (p: ProfileWrite, opts: { timezoneChanged: boolean }) =>
    new Promise<void>((resolve, reject) => {
      calls.push({ p, tz: opts.timezoneChanged, resolve, reject });
      if (state.online) resolve();
    });
  return { calls, writeProfile, state };
}

describe("settings saver (verified account)", () => {
  it("a hanging profile write applies the change on this device, reports pending, and never blocks later saves", async () => {
    const w = hangingWriter();
    const saver = createSettingsSaver({ store, writeProfile: w.writeProfile, displayName: "Lan", timeoutMs: 30 });

    await expect(saver.save({ dailyGoalXp: 120 })).resolves.toBe("pending");
    expect(store.getSnapshot().dailyGoalXp).toBe(120); // applied right away
    await expect(saver.save({ uiLanguage: "vi" })).resolves.toBe("pending"); // not blocked by the first
    expect(store.getSnapshot().uiLanguage).toBe("vi");
    // Every write is the FULL profile with the latest values.
    expect(w.calls.map((c) => c.p)).toEqual([
      { displayName: "Lan", uiLanguage: expect.any(String), translationLanguage: "vi", timezone: "UTC", dailyGoalXp: 120 },
      { displayName: "Lan", uiLanguage: "vi", translationLanguage: "vi", timezone: "UTC", dailyGoalXp: 120 },
    ]);

    // Back online: the next save is acknowledged.
    w.state.online = true;
    await expect(saver.save({ dailyGoalXp: 30 })).resolves.toBe("saved");
  });

  it("a rejected profile write is reported (the caller shows saveFailed)", async () => {
    const saver = createSettingsSaver({ store, writeProfile: () => Promise.reject(Object.assign(new Error("no"), { code: "permission-denied" })), timeoutMs: 30 });
    await expect(saver.save({ dailyGoalXp: 200 })).rejects.toThrow("no");
  });

  it("uses the latest known display name, not the one the saver was made with", async () => {
    const w = hangingWriter();
    const saver = createSettingsSaver({ store, writeProfile: w.writeProfile, displayName: "Old", timeoutMs: 10 });
    await saver.save({}, { displayName: "New" });
    await saver.save({ dailyGoalXp: 30 });
    saver.setKnownName("Server");
    await saver.save({ dailyGoalXp: 60 });
    expect(w.calls.map((c) => c.p.displayName)).toEqual(["New", "New", "Server"]);
  });

  it("a time-zone change that times out changes nothing here, and applies if it commits later", async () => {
    const w = hangingWriter();
    const committed = vi.fn();
    const saver = createSettingsSaver({ store, writeProfile: w.writeProfile, timeoutMs: 30, onZoneCommitted: committed });

    await expect(saver.changeTimeZone("Asia/Ho_Chi_Minh")).rejects.toBeInstanceOf(TimeZoneOfflineError);
    expect(store.getSnapshot().timeZone).toBe("UTC"); // local and remote still agree
    expect(w.calls[0]).toMatchObject({ tz: true, p: { timezone: "Asia/Ho_Chi_Minh" } });

    // Later saves still work while the zone change is unresolved.
    await expect(saver.save({ dailyGoalXp: 200 })).resolves.toBe("pending");

    w.calls[0]!.resolve(); // the transaction committed after all
    await vi.waitFor(() => expect(store.getSnapshot().timeZone).toBe("Asia/Ho_Chi_Minh"));
    expect(committed).toHaveBeenCalledOnce();
  });

  it("a zone change the rules reject (24 h) is a TimeZoneLockedError; other failures are offline", async () => {
    const denied = createSettingsSaver({ store, writeProfile: () => Promise.reject(Object.assign(new Error("x"), { code: "permission-denied" })) });
    await expect(denied.changeTimeZone("Europe/Paris")).rejects.toBeInstanceOf(TimeZoneLockedError);
    const down = createSettingsSaver({ store, writeProfile: () => Promise.reject(Object.assign(new Error("x"), { code: "unavailable" })) });
    await expect(down.changeTimeZone("Europe/Paris")).rejects.toBeInstanceOf(TimeZoneOfflineError);
    expect(store.getSnapshot().timeZone).toBe("UTC");
  });
});
