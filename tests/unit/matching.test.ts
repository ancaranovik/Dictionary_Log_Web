import { describe, expect, it } from "vitest";
import { attempt, createBoard, isComplete } from "../../src/games/matching/board";
import { seededRng } from "../../src/learning/select";

describe("matching board", () => {
  const ids = ["tare", "berth", "quay", "duty"];

  it("othersLeft equals remaining unmatched pairs minus one at the moment of a first-try match", () => {
    let b = createBoard(ids, seededRng(1));
    let r = attempt(b, "tare", "tare");
    expect(r.event).toEqual({ outcome: "first-try", othersLeft: 3 });
    b = r.board;
    r = attempt(b, "berth", "berth");
    expect(r.event).toEqual({ outcome: "first-try", othersLeft: 2 });
    b = attempt(attempt(r.board, "quay", "quay").board, "duty", "duty").board;
    expect(isComplete(b)).toBe(true);
  });

  it("the last pair reports othersLeft 0", () => {
    let b = createBoard(["tare", "berth"], seededRng(2));
    b = attempt(b, "tare", "tare").board;
    expect(attempt(b, "berth", "berth").event).toEqual({ outcome: "first-try", othersLeft: 0 });
  });

  it("a pair first tried wrong is not first-try later", () => {
    let b = createBoard(ids, seededRng(3));
    const wrong = attempt(b, "tare", "berth");
    expect(wrong.correct).toBe(false);
    expect(wrong.event).toEqual({ outcome: "wrong", othersLeft: 3 });
    b = wrong.board;
    const later = attempt(b, "tare", "tare");
    expect(later.correct).toBe(true);
    expect(later.event).toBeNull(); // no mastery signal after a miss
  });

  it("records only the first wrong per term", () => {
    let b = createBoard(ids, seededRng(4));
    b = attempt(b, "tare", "berth").board;
    expect(attempt(b, "tare", "quay").event).toBeNull();
  });

  it("does not mutate the previous board and ignores already-matched tiles", () => {
    const b = createBoard(ids, seededRng(5));
    const next = attempt(b, "tare", "tare").board;
    expect(b.matched.size).toBe(0);
    expect(attempt(next, "tare", "tare").event).toBeNull();
  });
});
