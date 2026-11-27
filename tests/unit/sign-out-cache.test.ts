import "fake-indexeddb/auto";
import { IDBFactory } from "fake-indexeddb";
import { beforeEach, describe, expect, it } from "vitest";
import { closeDb, openDb } from "../../src/local/db";
import { markSynced, pending } from "../../src/local/queue";
import { clearOwnerCache, createLearningStore, type NewEvent } from "../../src/local/store";

const choice = (termId: string): NewEvent =>
  ({ kind: "answer", sessionId: "s", termId: termId as never, result: { game: "choice", correct: true, comboStep: 0 } }) as NewEvent;

beforeEach(async () => {
  await closeDb();
  globalThis.indexedDB = new IDBFactory();
});

describe("sign-out cache cleanup", () => {
  it("removes the account's snapshot and prefs, keeps its unsynced events and every other owner's data", async () => {
    const account = await createLearningStore("u1", { timeZone: "UTC" });
    await account.setPrefs({ dailyGoalXp: 120, uiLanguage: "vi", languageChosen: true });
    await account.record(choice("a"));
    await account.record(choice("b"));
    const [synced] = await pending("u1");
    await markSynced([synced!.id]); // one event already reached Firestore
    const guest = await createLearningStore("guest", { timeZone: "UTC" });
    await guest.record(choice("g"));

    account.dispose();
    await clearOwnerCache("u1");

    const db = await openDb();
    expect(await db.get("snapshot", "learning:u1")).toBeUndefined();
    expect(await db.get("meta", "prefs:u1")).toBeUndefined();
    expect((await pending("u1")).map((e) => ("termId" in e ? e.termId : null))).toEqual(["b"]);
    expect(await db.get("snapshot", "learning:guest")).toBeDefined();
    expect(await db.get("meta", "prefs:guest")).toBeDefined();
    expect(await pending("guest")).toHaveLength(1);

    // Next sign-in: default prefs, state re-derived from the unsynced events only (pull adds the rest).
    const again = await createLearningStore("u1", { timeZone: "UTC" });
    expect(again.getSnapshot().dailyGoalXp).toBe(60);
    expect(again.getSnapshot().pendingCount).toBe(1);
    expect(Object.keys(again.getSnapshot().state.words)).toEqual(["b"]);
    again.dispose();
    guest.dispose();
  });

  it("a disposed store no longer writes its snapshot or prefs (a late sync result cannot restore them)", async () => {
    const account = await createLearningStore("u2", { timeZone: "UTC" });
    await account.record(choice("a"));
    account.dispose();
    await clearOwnerCache("u2");
    await account.setBase({ state: account.getSnapshot().state, days: {} });
    await account.setPrefs({ dailyGoalXp: 200 });
    await account.record(choice("late")); // an answer recorded during the swap still lands in the queue
    const db = await openDb();
    expect(await db.get("snapshot", "learning:u2")).toBeUndefined();
    expect(await db.get("meta", "prefs:u2")).toBeUndefined();
    expect(await pending("u2")).toHaveLength(2);
  });
});
