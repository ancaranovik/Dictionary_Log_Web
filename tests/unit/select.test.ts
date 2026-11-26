import { describe, expect, it } from "vitest";
import { loadContent } from "../../src/content/load";
import { choiceOptions, isDue, isWeak, seededRng, selectWords } from "../../src/learning/select";
import { displayStreak, masteryCounts } from "../../src/learning/stats";
import { emptyState } from "../../src/learning/types";
import type { LearningState, WordState } from "../../src/learning/types";

const content = loadContent();
const today = "2026-02-10";
const ids = content.terms.map((t) => t.id);
const id = (i: number): string => ids[i] as string;

function w(p: Partial<WordState> = {}): WordState {
  return { score: 50, status: "familiar", typedUnaided: false, due: null, lastSeen: 1, recent: [1], ...p };
}
function stateWith(words: Record<string, WordState>, extra: Partial<LearningState> = {}): LearningState {
  return { ...emptyState(), words, ...extra };
}

describe("isDue / isWeak", () => {
  it("isDue handles undefined, null due, past, today and future", () => {
    expect(isDue(undefined, today)).toBe(false);
    expect(isDue(w({ due: null }), today)).toBe(false);
    expect(isDue(w({ due: "2026-02-09" }), today)).toBe(true);
    expect(isDue(w({ due: today }), today)).toBe(true);
    expect(isDue(w({ due: "2026-02-11" }), today)).toBe(false);
  });
  it("isWeak: undefined is not weak; a 0 in recent or score < 40 is weak", () => {
    expect(isWeak(undefined)).toBe(false);
    expect(isWeak(w({ score: 40, recent: [1, 1, 1] }))).toBe(false);
    expect(isWeak(w({ score: 39, recent: [1] }))).toBe(true);
    expect(isWeak(w({ score: 90, recent: [1, 0, 1] }))).toBe(true);
  });
});

describe("selectWords", () => {
  it("smart mix of 10 puts the most-overdue first, then recent mistakes, and includes at most 2 new words", () => {
    const words: Record<string, WordState> = {
      [id(0)]: w({ due: "2026-02-05", score: 30 }),
      [id(1)]: w({ due: "2026-02-08", score: 20 }),
      [id(2)]: w({ due: "2026-02-05", score: 10 }),
      [id(3)]: w({ recent: [1, 0], lastSeen: 100, due: "2026-03-01" }),
      [id(4)]: w({ recent: [0], lastSeen: 200, due: "2026-03-01" }),
    };
    for (let i = 5; i < 12; i++) words[id(i)] = w({ score: 70 + i, due: "2026-03-01" });
    const out = selectWords(content, stateWith(words), today, { kind: "smart" }, 10, seededRng(1));
    expect(out).toHaveLength(10);
    expect(out.slice(0, 5)).toEqual([id(2), id(0), id(1), id(4), id(3)]);
    expect(new Set(out).size).toBe(10);
    const newCount = out.filter((x) => !words[x]).length;
    expect(newCount).toBeLessThanOrEqual(2);
    // step 3 adds exactly floor(10 * 0.2) new words right after the mistakes
    expect(newCount).toBe(2);
    expect(out.slice(5, 7).every((x) => !words[x])).toBe(true);
    // fill uses the lowest-scoring remaining practised word first
    expect(out[7]).toBe(id(5));
  });
  it("smart mix caps new words at floor(n * 0.2) while practised words are available", () => {
    const words: Record<string, WordState> = {};
    for (let i = 0; i < 20; i++) words[id(i)] = w({ score: 50 + i, due: "2026-03-01" });
    const out = selectWords(content, stateWith(words), today, { kind: "smart" }, 10, seededRng(1));
    expect(out).toHaveLength(10);
    expect(out.filter((x) => !words[x]).length).toBe(2);
  });
  it("smart mix tops up with more new words when practised words run out", () => {
    const out = selectWords(content, emptyState(), today, { kind: "smart" }, 10, seededRng(2));
    expect(out).toHaveLength(10);
    expect(new Set(out).size).toBe(10);
  });
  it("smart with 'all' returns every term without duplicates", () => {
    const out = selectWords(content, emptyState(), today, { kind: "smart" }, "all", seededRng(3));
    expect(out).toHaveLength(ids.length);
    expect(new Set(out).size).toBe(ids.length);
  });
  it("weak source returns only weak words", () => {
    const words = { [id(0)]: w({ score: 10 }), [id(1)]: w({ score: 90 }), [id(2)]: w({ recent: [0] }) };
    const out = selectWords(content, stateWith(words), today, { kind: "weak" }, "all", seededRng(1));
    expect([...out].sort()).toEqual([id(0), id(2)].sort());
  });
  it("saved source returns bookmarks", () => {
    const st = stateWith({}, { bookmarks: [id(3), id(7)] });
    const out = selectWords(content, st, today, { kind: "saved" }, "all", seededRng(1));
    expect([...out].sort()).toEqual([id(3), id(7)].sort());
  });
  it("topic source stays in topic", () => {
    const out = selectWords(content, emptyState(), today, { kind: "topic", topic: "ports" }, "all", seededRng(1));
    expect(out.length).toBeGreaterThan(0);
    expect(out.every((x) => content.byId[x]?.topic === "ports")).toBe(true);
  });
  it("count limits and 'all' returns every matching word", () => {
    expect(selectWords(content, emptyState(), today, { kind: "all" }, 5, seededRng(1))).toHaveLength(5);
    expect(selectWords(content, emptyState(), today, { kind: "all" }, "all", seededRng(1))).toHaveLength(ids.length);
  });
  it("is deterministic for a seed", () => {
    const a = selectWords(content, emptyState(), today, { kind: "all" }, 10, seededRng(9));
    const b = selectWords(content, emptyState(), today, { kind: "all" }, 10, seededRng(9));
    expect(a).toEqual(b);
  });
});

describe("choiceOptions", () => {
  it("for demurrage includes detention and 4 unique ids including demurrage", () => {
    for (let s = 0; s < 20; s++) {
      const o = choiceOptions(content, "demurrage", seededRng(s));
      expect(o).toHaveLength(4);
      expect(new Set(o).size).toBe(4);
      expect(o).toContain("demurrage");
      expect(o).toContain("detention");
    }
  });
  it("returns 4 unique ids including the target for a term without pairs", () => {
    const o = choiceOptions(content, "advalorem", seededRng(4));
    expect(o).toHaveLength(4);
    expect(new Set(o).size).toBe(4);
    expect(o).toContain("advalorem");
  });
});

describe("displayStreak / masteryCounts", () => {
  const st = (last: string | null, cur = 5): LearningState =>
    stateWith({}, { streak: { current: cur, best: cur, lastActiveDate: last } });
  it("displayStreak is 0 when last active was two days ago", () => {
    expect(displayStreak(st("2026-02-08"), today)).toBe(0);
  });
  it("displayStreak keeps the streak for today or yesterday, 0 when never active", () => {
    expect(displayStreak(st(today), today)).toBe(5);
    expect(displayStreak(st("2026-02-09"), today)).toBe(5);
    expect(displayStreak(st(null), today)).toBe(0);
  });
  it("masteryCounts counts per status with absent words as new", () => {
    const state = stateWith({
      a: w({ score: 10 }),
      b: w({ score: 50 }),
      c: w({ score: 90, typedUnaided: true }),
      d: w({ score: 90, typedUnaided: false }),
    });
    expect(masteryCounts(state, ["a", "b", "c", "d", "zzz"])).toEqual({
      new: 1,
      learning: 1,
      familiar: 2,
      mastered: 1,
    });
  });
});
