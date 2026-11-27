import type { ApplyOutcome } from "../learning/engine";
import type { Status } from "../learning/types";
import type { TermId } from "../content/types";

export interface WordMove {
  termId: TermId;
  delta: number;
  from: Status;
  to: Status;
}

const RANK: Record<Status, number> = { new: 0, learning: 1, familiar: 2, mastered: 3 };

/** Net mastery change per word in a session: words whose score changed, level-ups first, then gains, then losses. */
export function summariseMoves(answers: { termId: TermId; outcome: ApplyOutcome }[]): WordMove[] {
  const byTerm = new Map<TermId, WordMove>();
  for (const { termId, outcome } of answers) {
    if (!outcome.applied) continue;
    const prev = byTerm.get(termId);
    const from = (prev?.from ?? outcome.statusBefore ?? "new") as Status;
    const to = (outcome.statusAfter ?? prev?.to ?? from) as Status;
    byTerm.set(termId, { termId, delta: (prev?.delta ?? 0) + outcome.masteryDelta, from, to });
  }
  const score = (m: WordMove) => (RANK[m.to] > RANK[m.from] ? 2 : m.delta > 0 ? 1 : 0);
  return [...byTerm.values()].filter((m) => m.delta !== 0).sort((a, b) => score(b) - score(a) || b.delta - a.delta);
}
