import { describe, expect, it } from "vitest";
import { applyEvent, applyEvents, statusOf } from "../../src/learning/engine";
import type { EngineCtx } from "../../src/learning/engine";
import { emptyState } from "../../src/learning/types";
import type {
  AnswerResult,
  LearningEvent,
  TermId,
  WordState,
} from "../../src/learning/types";

const T = "term-a" as TermId;
const U = "term-b" as TermId;

let n = 0;
function ans(
  termId: TermId,
  result: AnswerResult,
  o: { day?: string; sessionId?: string; at?: number; id?: string } = {},
): LearningEvent {
  n += 1;
  return {
    id: o.id ?? `e${n}`,
    deviceId: "d1",
    seq: n,
    at: o.at ?? n,
    day: o.day ?? "2026-01-10",
    sessionId: o.sessionId ?? "s1",
    kind: "answer",
    termId,
    result,
  };
}

function ctxWith(words: Record<string, Partial<WordState>> = {}): EngineCtx {
  const state = emptyState();
  for (const [k, w] of Object.entries(words)) {
    state.words[k as TermId] = {
      score: 0,
      status: "learning",
      typedUnaided: false,
      due: null,
      lastSeen: null,
      recent: [],
      ...w,
    };
  }
  return { state, days: {}, dailyGoalXp: 60 };
}

const typing = (
  outcome: "first-try" | "after-fix" | "after-hint" | "wrong",
): AnswerResult => ({
  game: "typing",
  outcome,
  comboStep: 0,
});
const flash = (rating: "again" | "hard" | "good"): AnswerResult => ({
  game: "flashcards",
  rating,
});
const matchFirst = (othersLeft: number): AnswerResult => ({
  game: "matching",
  outcome: "first-try",
  othersLeft,
  comboStep: 0,
});
const matchWrong: AnswerResult = {
  game: "matching",
  outcome: "wrong",
  othersLeft: 3,
  comboStep: 0,
};

describe("mastery", () => {
  it("typing first-try on a new word gives +15 and status learning", () => {
    const out = applyEvent(ctxWith(), ans(T, typing("first-try")));
    expect(out.applied).toBe(true);
    expect(out.masteryDelta).toBe(15);
    expect(out.statusBefore).toBe("new");
    expect(out.statusAfter).toBe("learning");
    expect(out.ctx.state.words[T]?.score).toBe(15);
    expect(out.ctx.state.words[T]?.status).toBe("learning");
  });

  it("flashcard again gives -3 but score never below 0", () => {
    const a = applyEvent(
      ctxWith({ [T]: { score: 10 } }),
      ans(T, flash("again")),
    );
    expect(a.masteryDelta).toBe(-3);
    expect(a.ctx.state.words[T]?.score).toBe(7);
    const b = applyEvent(
      ctxWith({ [T]: { score: 2 } }),
      ans(T, flash("again")),
    );
    expect(b.ctx.state.words[T]?.score).toBe(0);
    expect(b.masteryDelta).toBe(-2);
    const c = applyEvent(ctxWith(), ans(T, flash("again")));
    expect(c.ctx.state.words[T]?.score).toBe(0);
    expect(c.ctx.state.words[T]?.status).toBe("learning");
  });

  it("score 100 without typedUnaided stays familiar", () => {
    const out = applyEvent(
      ctxWith({ [T]: { score: 97, typedUnaided: false } }),
      ans(T, flash("good")),
    );
    expect(out.ctx.state.words[T]?.score).toBe(100);
    expect(out.statusAfter).toBe("familiar");
  });

  it("typing after-fix does not set typedUnaided", () => {
    const out = applyEvent(ctxWith(), ans(T, typing("after-fix")));
    expect(out.ctx.state.words[T]?.typedUnaided).toBe(false);
    const hint = applyEvent(ctxWith(), ans(T, typing("after-hint")));
    expect(hint.ctx.state.words[T]?.typedUnaided).toBe(false);
  });

  it("typing first-try sets typedUnaided and score>=80 becomes mastered", () => {
    const out = applyEvent(
      ctxWith({ [T]: { score: 70 } }),
      ans(T, typing("first-try")),
    );
    expect(out.ctx.state.words[T]?.typedUnaided).toBe(true);
    expect(out.ctx.state.words[T]?.score).toBe(85);
    expect(out.statusAfter).toBe("mastered");
    // never resets
    const later = applyEvent(out.ctx, ans(T, typing("wrong")));
    expect(later.ctx.state.words[T]?.typedUnaided).toBe(true);
  });

  it("matching first-try with othersLeft 7 gives +5, with othersLeft 2 gives +2, last pair (0) gives 0", () => {
    expect(applyEvent(ctxWith(), ans(T, matchFirst(7))).masteryDelta).toBe(5);
    expect(applyEvent(ctxWith(), ans(T, matchFirst(2))).masteryDelta).toBe(2);
    const last = applyEvent(ctxWith(), ans(T, matchFirst(0)));
    expect(last.masteryDelta).toBe(0);
    expect(last.ctx.state.words[T]).toBeUndefined();
  });

  it("matching wrong twice for the same word in one session subtracts 5 once", () => {
    const start = ctxWith({ [T]: { score: 30 } });
    const a = applyEvent(start, ans(T, matchWrong));
    expect(a.masteryDelta).toBe(-5);
    const b = applyEvent(a.ctx, ans(T, matchWrong));
    expect(b.masteryDelta).toBe(0);
    expect(b.ctx.state.words[T]?.score).toBe(25);
    // another session penalises again
    const c = applyEvent(b.ctx, ans(T, matchWrong, { sessionId: "s2" }));
    expect(c.masteryDelta).toBe(-5);
  });

  it("daily plus cap: four typing first-tries in one day add exactly +20", () => {
    let ctx = ctxWith();
    const deltas: number[] = [];
    for (let i = 0; i < 4; i++) {
      const out = applyEvent(ctx, ans(T, typing("first-try")));
      deltas.push(out.masteryDelta);
      ctx = out.ctx;
    }
    expect(deltas).toEqual([15, 5, 0, 0]);
    expect(ctx.state.words[T]?.score).toBe(20);
    expect(ctx.days["2026-01-10"]?.wordDaily[T]).toEqual({
      plus: 20,
      minus: 0,
    });
    // next day the cap resets
    const next = applyEvent(
      ctx,
      ans(T, typing("first-try"), { day: "2026-01-11" }),
    );
    expect(next.masteryDelta).toBe(15);
  });

  it("daily minus cap: three wrong answers subtract at most -20", () => {
    let ctx = ctxWith({ [T]: { score: 60 } });
    const deltas: number[] = [];
    for (let i = 0; i < 3; i++) {
      const out = applyEvent(ctx, ans(T, typing("wrong")));
      deltas.push(out.masteryDelta);
      ctx = out.ctx;
    }
    expect(deltas).toEqual([-10, -10, 0]);
    expect(ctx.state.words[T]?.score).toBe(40);
    expect(ctx.days["2026-01-10"]?.wordDaily[T]).toEqual({
      plus: 0,
      minus: 20,
    });
  });
});

describe("spaced repetition", () => {
  it("new word gets due = day + 1 after a correct answer", () => {
    const out = applyEvent(ctxWith(), ans(T, typing("first-try")));
    expect(out.ctx.state.words[T]?.due).toBe("2026-01-11");
  });

  it("practising before due keeps the existing due date", () => {
    const ctx = ctxWith({
      [T]: { score: 50, status: "familiar", due: "2026-01-15" },
    });
    const out = applyEvent(ctx, ans(T, flash("good")));
    expect(out.ctx.state.words[T]?.due).toBe("2026-01-15");
  });

  it("wrong answer or again sets due = event day", () => {
    const ctx = ctxWith({
      [T]: { score: 50, status: "familiar", due: "2026-01-15" },
    });
    expect(
      applyEvent(ctx, ans(T, typing("wrong"))).ctx.state.words[T]?.due,
    ).toBe("2026-01-10");
    expect(
      applyEvent(ctx, ans(T, flash("again"))).ctx.state.words[T]?.due,
    ).toBe("2026-01-10");
  });

  it("due word answered correctly as mastered gets day + 7", () => {
    const ctx = ctxWith({
      [T]: { score: 70, status: "familiar", due: "2026-01-10" },
    });
    const out = applyEvent(ctx, ans(T, typing("first-try")));
    expect(out.statusAfter).toBe("mastered");
    expect(out.ctx.state.words[T]?.due).toBe("2026-01-17");
  });

  it("due word answered correctly as familiar gets day + 3", () => {
    const ctx = ctxWith({
      [T]: { score: 50, status: "familiar", due: "2026-01-10" },
    });
    const out = applyEvent(ctx, ans(T, flash("good")));
    expect(out.statusAfter).toBe("familiar");
    expect(out.ctx.state.words[T]?.due).toBe("2026-01-13");
  });

  it("recent keeps the last 3 results; matching last pair records nothing", () => {
    let ctx = ctxWith();
    const seq: AnswerResult[] = [
      flash("good"),
      flash("again"),
      flash("hard"),
      flash("good"),
    ];
    for (const r of seq) ctx = applyEvent(ctx, ans(T, r)).ctx;
    expect(ctx.state.words[T]?.recent).toEqual([0, 1, 1]);

    const before = ctx.state.words[T]!;
    const last = applyEvent(ctx, ans(T, matchFirst(0), { at: 9999 }));
    const w = last.ctx.state.words[T]!;
    expect(w.recent).toEqual([0, 1, 1]);
    expect(w.score).toBe(before.score);
    expect(w.due).toBe(before.due);
    expect(w.lastSeen).toBe(9999);
  });

  it("matching last pair on an unseen word leaves it new", () => {
    const out = applyEvent(ctxWith(), ans(T, matchFirst(0)));
    expect(out.ctx.state.words[T]).toBeUndefined();
    expect(out.statusAfter).toBe("new");
  });
});

describe("engine plumbing", () => {
  it("applying the same event id twice is a no-op (applied=false)", () => {
    const ev = ans(T, typing("first-try"), { id: "same" });
    const first = applyEvent(ctxWith(), ev);
    const second = applyEvent(first.ctx, ev);
    expect(second.applied).toBe(false);
    expect(second.xp).toBe(0);
    expect(second.masteryDelta).toBe(0);
    expect(second.ctx).toBe(first.ctx);
    expect(first.ctx.days["2026-01-10"]?.eventIds).toEqual(["same"]);
    expect(first.ctx.days["2026-01-10"]?.answers).toBe(1);
  });

  it("does not mutate the input ctx", () => {
    const ctx = ctxWith({ [T]: { score: 10, recent: [1] } });
    const snapshot = structuredClone(ctx);
    applyEvent(ctx, ans(T, typing("first-try")));
    applyEvent(ctx, ans(U, matchWrong));
    expect(ctx).toEqual(snapshot);
  });

  it("session and bookmark events only record their id", () => {
    const base = {
      deviceId: "d1",
      seq: 1,
      at: 1,
      day: "2026-01-10",
      sessionId: "s1",
    };
    const s = applyEvent(ctxWith(), {
      ...base,
      id: "s",
      kind: "session",
      game: "typing",
    });
    expect(s.applied).toBe(true);
    expect(s.ctx.days["2026-01-10"]?.eventIds).toEqual(["s"]);
    const b = applyEvent(s.ctx, {
      ...base,
      id: "b",
      kind: "bookmark",
      termId: T,
      on: true,
    });
    expect(b.applied).toBe(true);
    expect(b.ctx.days["2026-01-10"]?.eventIds).toEqual(["s", "b"]);
    expect(b.ctx.state.words).toEqual({});
  });

  it("applyEvents sorts by (at, deviceId, seq) and skips duplicates", () => {
    const e1 = { ...ans(T, flash("good")), at: 5, seq: 2, id: "x1" };
    const e2 = { ...ans(T, flash("again")), at: 5, seq: 1, id: "x2" };
    const e3 = { ...ans(T, flash("good")), at: 1, seq: 9, id: "x3" };
    const input = [e1, e2, e3, e1];
    const { ctx, outcomes } = applyEvents(ctxWith(), input);
    expect(input[0]).toBe(e1);
    expect(outcomes.map((o) => o.applied)).toEqual([true, true, true, false]);
    // order: x3 (good), x2 (again), x1 (good)
    expect(ctx.state.words[T]?.recent).toEqual([1, 0, 1]);
    expect(ctx.state.words[T]?.score).toBe(6 - 3 + 6);
  });

  it("statusOf follows thresholds", () => {
    const w = (score: number, typedUnaided: boolean): WordState => ({
      score,
      status: "learning",
      typedUnaided,
      due: null,
      lastSeen: null,
      recent: [],
    });
    expect(statusOf(w(39, true))).toBe("learning");
    expect(statusOf(w(40, false))).toBe("familiar");
    expect(statusOf(w(80, false))).toBe("familiar");
    expect(statusOf(w(80, true))).toBe("mastered");
  });
});
