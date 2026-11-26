import { describe, expect, it } from "vitest";
import { applyEvent, applyEvents } from "../../src/learning/engine";
import type { EngineCtx } from "../../src/learning/engine";
import { emptyState } from "../../src/learning/types";
import type { AnswerResult, LearningEvent, TermId } from "../../src/learning/types";

const T = "term-a" as TermId;
const U = "term-b" as TermId;

let n = 0;
function base(day: string, at?: number) {
  n += 1;
  return { id: `x${n}`, deviceId: "d1", seq: n, at: at ?? n, day, sessionId: "s1" };
}
const ans = (termId: TermId, result: AnswerResult, day = "2026-01-10"): LearningEvent => ({
  ...base(day),
  kind: "answer",
  termId,
  result,
});
const session = (
  day: string,
  extra: { matchingTimeMs?: number; matchingKey?: string } = {},
): LearningEvent => ({ ...base(day), kind: "session", game: "matching", ...extra });
const bookmark = (termId: TermId, on: boolean, at?: number): LearningEvent => ({
  ...base("2026-01-10", at),
  kind: "bookmark",
  termId,
  on,
});
const fresh = (): EngineCtx => ({ state: emptyState(), days: {}, dailyGoalXp: 60 });
const choice = (correct: boolean, comboStep: number): AnswerResult => ({
  game: "choice",
  correct,
  comboStep,
});
const typed = (
  outcome: "first-try" | "after-fix" | "after-hint" | "wrong",
  comboStep = 0,
): AnswerResult => ({ game: "typing", outcome, comboStep });

describe("XP", () => {
  it("choice correct with comboStep 0 gives 10 XP, comboStep 3 gives 16, comboStep 9 gives 20 (bonus capped at +10)", () => {
    expect(applyEvent(fresh(), ans(T, choice(true, 0))).xp).toBe(10);
    expect(applyEvent(fresh(), ans(T, choice(true, 3))).xp).toBe(16);
    expect(applyEvent(fresh(), ans(T, choice(true, 9))).xp).toBe(20);
  });

  it("typing correct gives 15 + combo bonus", () => {
    expect(applyEvent(fresh(), ans(T, typed("first-try", 0))).xp).toBe(15);
    expect(applyEvent(fresh(), ans(T, typed("after-fix", 2))).xp).toBe(19);
    expect(applyEvent(fresh(), ans(T, typed("after-hint", 20))).xp).toBe(25);
  });

  it("flashcard any rating gives 5 XP", () => {
    for (const rating of ["again", "hard", "good"] as const) {
      expect(applyEvent(fresh(), ans(T, { game: "flashcards", rating })).xp).toBe(5);
    }
  });

  it("wrong answers give 0 XP", () => {
    expect(applyEvent(fresh(), ans(T, choice(false, 5))).xp).toBe(0);
    expect(applyEvent(fresh(), ans(T, typed("wrong", 5))).xp).toBe(0);
    expect(
      applyEvent(
        fresh(),
        ans(T, { game: "matching", outcome: "wrong", othersLeft: 3, comboStep: 5 }),
      ).xp,
    ).toBe(0);
  });

  it("matching first-try earns XP even for the last pair", () => {
    const m = (othersLeft: number): AnswerResult => ({
      game: "matching",
      outcome: "first-try",
      othersLeft,
      comboStep: 1,
    });
    expect(applyEvent(fresh(), ans(T, m(3))).xp).toBe(12);
    const last = applyEvent(fresh(), ans(T, m(0)));
    expect(last.xp).toBe(12);
    expect(last.masteryDelta).toBe(0);
    expect(last.ctx.state.xpTotal).toBe(12);
  });

  it("activity[day] accumulates XP", () => {
    const { ctx } = applyEvents(fresh(), [
      ans(T, choice(true, 0)),
      ans(U, { game: "flashcards", rating: "good" }),
      ans(T, choice(true, 0), "2026-01-11"),
    ]);
    expect(ctx.state.activity["2026-01-10"]).toBe(15);
    expect(ctx.state.activity["2026-01-11"]).toBe(10);
    expect(ctx.days["2026-01-10"]?.xp).toBe(15);
    expect(ctx.state.xpTotal).toBe(25);
  });

  it("activity keeps only the newest 800 days", () => {
    const ctx = fresh();
    for (let i = 0; i < 805; i++) {
      const d = new Date(Date.UTC(2020, 0, 1) + i * 86_400_000).toISOString().slice(0, 10);
      ctx.state.activity[d] = 1;
    }
    const out = applyEvent(ctx, ans(T, choice(true, 0), "2026-01-10")).ctx.state.activity;
    const keys = Object.keys(out).sort();
    expect(keys.length).toBe(800);
    expect(keys).toContain("2026-01-10");
    expect(keys).not.toContain("2020-01-01");
  });
});

describe("sessions", () => {
  it("session event gives 20 XP and increments days[day].sessions", () => {
    const out = applyEvent(fresh(), session("2026-01-10"));
    expect(out.xp).toBe(20);
    expect(out.ctx.days["2026-01-10"]?.sessions).toBe(1);
    expect(out.ctx.state.xpTotal).toBe(20);
  });

  it("matching session with a new best time for its key gives +30 and stores matchingBest", () => {
    const a = applyEvent(fresh(), session("2026-01-10", { matchingTimeMs: 9000, matchingKey: "k" }));
    expect(a.xp).toBe(50);
    expect(a.ctx.state.matchingBest["k"]).toBe(9000);
    const b = applyEvent(a.ctx, session("2026-01-10", { matchingTimeMs: 9000, matchingKey: "k" }));
    expect(b.xp).toBe(20);
    const c = applyEvent(b.ctx, session("2026-01-10", { matchingTimeMs: 8000, matchingKey: "k" }));
    expect(c.xp).toBe(50);
    expect(c.ctx.state.matchingBest["k"]).toBe(8000);
  });
});

describe("session idempotency", () => {
  it("re-applying the same session event is a no-op (no extra XP, sessions or streak change)", () => {
    const ev = session("2026-01-10");
    const a = applyEvent(fresh(), ev);
    expect(a.applied).toBe(true);
    const b = applyEvent(a.ctx, ev);
    expect(b.applied).toBe(false);
    expect(b.xp).toBe(0);
    expect(b.ctx.state.xpTotal).toBe(a.ctx.state.xpTotal);
    expect(b.ctx.state.streak).toEqual(a.ctx.state.streak);
    expect(b.ctx.days["2026-01-10"]?.sessions).toBe(1);
    expect(b.ctx.days["2026-01-10"]?.xp).toBe(a.ctx.days["2026-01-10"]?.xp);
  });
});

describe("streak", () => {
  it("streak: first session sets current 1; next-day session 2; same-day session unchanged; gap of 2 days resets to 1; best keeps max", () => {
    let ctx = applyEvent(fresh(), session("2026-01-10")).ctx;
    expect(ctx.state.streak).toEqual({ current: 1, best: 1, lastActiveDate: "2026-01-10" });
    ctx = applyEvent(ctx, session("2026-01-11")).ctx;
    expect(ctx.state.streak.current).toBe(2);
    ctx = applyEvent(ctx, session("2026-01-11")).ctx;
    expect(ctx.state.streak.current).toBe(2);
    ctx = applyEvent(ctx, session("2026-01-13")).ctx;
    expect(ctx.state.streak).toEqual({ current: 1, best: 2, lastActiveDate: "2026-01-13" });
  });

  it("streak: an event day earlier than lastActiveDate (timezone moved west) counts as lastActiveDate, no double count", () => {
    let ctx = applyEvent(fresh(), session("2026-01-10")).ctx;
    ctx = applyEvent(ctx, session("2026-01-11")).ctx;
    ctx = applyEvent(ctx, session("2026-01-10")).ctx;
    expect(ctx.state.streak).toEqual({ current: 2, best: 2, lastActiveDate: "2026-01-11" });
  });

  it("answers do not touch the streak", () => {
    const out = applyEvent(fresh(), ans(T, choice(true, 0)));
    expect(out.ctx.state.streak.current).toBe(0);
  });
});

describe("daily caps across midnight", () => {
  it("answers either side of midnight use separate daily caps", () => {
    const day1 = [1, 2, 3].map(() => ans(T, typed("first-try"), "2026-01-10"));
    const day2 = [1, 2, 3].map(() => ans(T, typed("first-try"), "2026-01-11"));
    const first = applyEvents(fresh(), day1).ctx;
    expect(first.state.words[T]?.score).toBe(20);
    const both = applyEvents(first, day2).ctx;
    expect(both.state.words[T]?.score).toBe(40);
  });
});

describe("bookmarks", () => {
  it("bookmark on/off events toggle bookmarks idempotently", () => {
    let ctx = fresh();
    ctx = applyEvent(ctx, bookmark(T, true)).ctx;
    ctx = applyEvent(ctx, bookmark(T, true)).ctx;
    ctx = applyEvent(ctx, bookmark(U, true)).ctx;
    expect(ctx.state.bookmarks).toEqual([T, U]);
    ctx = applyEvent(ctx, bookmark(T, false)).ctx;
    ctx = applyEvent(ctx, bookmark(T, false)).ctx;
    expect(ctx.state.bookmarks).toEqual([U]);
  });

  it("updatedAt takes the max and duplicates are not re-applied", () => {
    const ev = bookmark(T, true, 500);
    const a = applyEvent(fresh(), ev);
    expect(a.ctx.state.updatedAt).toBe(500);
    const b = applyEvent(a.ctx, bookmark(U, true, 100));
    expect(b.ctx.state.updatedAt).toBe(500);
    expect(applyEvent(b.ctx, ev).applied).toBe(false);
  });
});
