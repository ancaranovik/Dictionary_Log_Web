import { describe, expect, it } from "vitest";
import { summariseMoves } from "../../src/games/moves";
import type { ApplyOutcome } from "../../src/learning/engine";

const o = (delta: number, before: string, after: string, applied = true) =>
  ({ applied, xp: 0, masteryDelta: delta, statusBefore: before, statusAfter: after }) as unknown as ApplyOutcome;

describe("summary moves", () => {
  it("summary lists only words whose score changed, with signed deltas", () => {
    const moves = summariseMoves([
      { termId: "tare", outcome: o(15, "new", "learning") },
      { termId: "berth", outcome: o(0, "familiar", "familiar") },
      { termId: "quay", outcome: o(-8, "learning", "learning") },
      { termId: "tare", outcome: o(5, "learning", "learning") },
    ]);
    expect(moves).toEqual([
      { termId: "tare", delta: 20, from: "new", to: "learning" },
      { termId: "quay", delta: -8, from: "learning", to: "learning" },
    ]);
  });

  it("ignores events that were not applied", () => {
    expect(summariseMoves([{ termId: "tare", outcome: o(15, "new", "learning", false) }])).toEqual([]);
  });

  it("orders level-ups first, then gains, then losses", () => {
    const moves = summariseMoves([
      { termId: "a", outcome: o(-8, "learning", "learning") },
      { termId: "b", outcome: o(8, "familiar", "familiar") },
      { termId: "c", outcome: o(15, "familiar", "mastered") },
    ]);
    expect(moves.map((m) => m.termId)).toEqual(["c", "b", "a"]);
  });
});
