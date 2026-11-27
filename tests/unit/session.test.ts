import "fake-indexeddb/auto";
import { IDBFactory } from "fake-indexeddb";
import { beforeEach, describe, expect, it } from "vitest";
import { closeDb } from "../../src/local/db";
import { pending } from "../../src/local/queue";
import { createLearningStore, type LearningStore } from "../../src/local/store";
import { createSession, decodeConfig, encodeConfig, isCorrect, type SessionConfig } from "../../src/games/session";

let store: LearningStore;
const cfg: SessionConfig = { game: "choice", source: { kind: "all" }, count: 5, choiceType: "mixed" };

beforeEach(async () => {
  await closeDb();
  globalThis.indexedDB = new IDBFactory();
  store = await createLearningStore("guest", { timeZone: "Asia/Ho_Chi_Minh" });
});

describe("session", () => {
  it("combo resets on a wrong answer", async () => {
    const s = createSession(store, cfg, ["tare", "berth", "quay", "duty"]);
    await s.answer("tare", { game: "choice", correct: true });
    await s.answer("berth", { game: "choice", correct: true });
    expect(s.combo).toBe(2);
    await s.answer("quay", { game: "choice", correct: false });
    expect(s.combo).toBe(0);
    expect(s.bestCombo).toBe(2);
  });

  it("comboStep passed to events equals consecutive corrects before this answer", async () => {
    const s = createSession(store, cfg, ["tare", "berth", "quay", "duty"]);
    await s.answer("tare", { game: "choice", correct: true });
    await s.answer("berth", { game: "choice", correct: true });
    await s.answer("quay", { game: "choice", correct: false });
    await s.answer("duty", { game: "choice", correct: true });
    const steps = (await pending("guest")).map((e) => (e.kind === "answer" && "comboStep" in e.result ? e.result.comboStep : -1));
    expect(steps).toEqual([0, 1, 2, 0]);
  });

  it("finish records exactly one session event", async () => {
    const s = createSession(store, cfg, ["tare"]);
    await s.answer("tare", { game: "choice", correct: true });
    await s.finish();
    await s.finish(); // idempotent
    const sessions = (await pending("guest")).filter((e) => e.kind === "session");
    expect(sessions).toHaveLength(1);
    expect(sessions[0]).toMatchObject({ game: "choice", sessionId: s.sessionId });
  });

  it("answer awaits persistence before returning", async () => {
    const s = createSession(store, cfg, ["tare"]);
    const outcome = await s.answer("tare", { game: "choice", correct: true });
    expect(outcome.applied).toBe(true);
    expect(await pending("guest")).toHaveLength(1);
    expect(s.xp).toBe(outcome.xp);
  });

  it("flashcard ratings do not touch the combo", async () => {
    const s = createSession(store, { game: "flashcards", source: { kind: "all" }, count: 5 }, ["tare", "berth"]);
    await s.answer("tare", { game: "flashcards", rating: "good" });
    expect(s.combo).toBe(0);
  });

  it("isCorrect classifies every game result", () => {
    expect(isCorrect({ game: "choice", correct: true, comboStep: 0 })).toBe(true);
    expect(isCorrect({ game: "matching", outcome: "wrong", othersLeft: 2, comboStep: 0 })).toBe(false);
    expect(isCorrect({ game: "typing", outcome: "after-hint", comboStep: 0 })).toBe(true);
    expect(isCorrect({ game: "flashcards", rating: "again" })).toBe(false);
  });

  it("config survives a URL round trip and rejects garbage", () => {
    expect(decodeConfig(encodeConfig(cfg))).toEqual(cfg);
    expect(decodeConfig("not-base64!!")).toBeNull();
    expect(decodeConfig(encodeConfig({ ...cfg, count: 7 as never }))).toBeNull();
  });
});
