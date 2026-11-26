import { dayDiff } from "./day";
import { statusOf } from "./engine";
import type { LearningState, Status, TermId } from "./types";

/** Streak shown in the UI: 0 once a whole day has been missed. */
export function displayStreak(state: LearningState, today: string): number {
  const last = state.streak.lastActiveDate;
  if (last === null) return 0;
  return dayDiff(last, today) <= 1 ? state.streak.current : 0;
}

export function masteryCounts(state: LearningState, ids: TermId[]): Record<Status, number> {
  const counts: Record<Status, number> = { new: 0, learning: 0, familiar: 0, mastered: 0 };
  for (const id of ids) {
    const w = state.words[id];
    counts[w ? statusOf(w) : "new"] += 1;
  }
  return counts;
}
