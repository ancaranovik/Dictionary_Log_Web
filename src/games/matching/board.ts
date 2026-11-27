import type { TermId } from "../../content/types";

export interface Board {
  left: TermId[];
  right: TermId[];
  matched: ReadonlySet<TermId>;
  /** Terms that had a wrong match this board: never first-try afterwards. */
  missed: ReadonlySet<TermId>;
}

export type MatchEvent = { outcome: "first-try" | "wrong"; othersLeft: number };

function shuffle<T>(xs: T[], rng: () => number): T[] {
  const a = [...xs];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [a[i], a[j]] = [a[j]!, a[i]!];
  }
  return a;
}

export function createBoard(ids: TermId[], rng: () => number = Math.random): Board {
  return { left: shuffle(ids, rng), right: shuffle(ids, rng), matched: new Set(), missed: new Set() };
}

export const isComplete = (b: Board): boolean => b.matched.size === b.left.length;

/**
 * Tries to pair a term (left) with a meaning (right).
 * `event` is what to record for the term: a first-try match (with othersLeft = other unmatched pairs),
 * the term's first wrong match, or null when there is no mastery signal.
 */
export function attempt(board: Board, leftId: TermId, rightId: TermId): { board: Board; correct: boolean; event: MatchEvent | null } {
  if (board.matched.has(leftId) || board.matched.has(rightId)) return { board, correct: false, event: null };
  const othersLeft = board.left.length - board.matched.size - 1;
  if (leftId === rightId) {
    const matched = new Set(board.matched).add(leftId);
    const event: MatchEvent | null = board.missed.has(leftId) ? null : { outcome: "first-try", othersLeft };
    return { board: { ...board, matched }, correct: true, event };
  }
  if (board.missed.has(leftId)) return { board, correct: false, event: null };
  const missed = new Set(board.missed).add(leftId);
  return { board: { ...board, missed }, correct: false, event: { outcome: "wrong", othersLeft } };
}
