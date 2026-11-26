import type { TermId } from "../content/types";

export type { TermId, TopicId } from "../content/types";

export type DistributiveOmit<T, K extends PropertyKey> = T extends unknown ? Omit<T, K> : never;

export type Status = "new" | "learning" | "familiar" | "mastered";
export type GameId = "flashcards" | "choice" | "matching" | "typing";

export type AnswerResult =
  | { game: "flashcards"; rating: "again" | "hard" | "good" }
  | { game: "choice"; correct: boolean; comboStep: number }
  | { game: "matching"; outcome: "first-try" | "wrong"; othersLeft: number; comboStep: number }
  | {
      game: "typing";
      outcome: "first-try" | "after-fix" | "after-hint" | "wrong";
      comboStep: number;
    };

export interface EventBase {
  id: string;
  deviceId: string;
  seq: number;
  at: number;
  day: string;
  sessionId: string;
}

export type LearningEvent = EventBase &
  (
    | { kind: "answer"; termId: TermId; result: AnswerResult }
    | { kind: "session"; game: GameId; matchingTimeMs?: number; matchingKey?: string }
    | { kind: "bookmark"; termId: TermId; on: boolean }
  );

export interface WordState {
  score: number;
  status: Status;
  typedUnaided: boolean;
  due: string | null;
  lastSeen: number | null;
  recent: (0 | 1)[];
}

export interface DayDoc {
  day: string;
  xp: number;
  sessions: number;
  answers: number;
  wordDaily: Record<TermId, { plus: number; minus: number }>;
  /** key: `${sessionId}:${termId}` */
  matchingWrong: Record<string, true>;
  eventIds: string[];
}

export interface LearningState {
  schemaVersion: 1;
  words: Record<TermId, WordState>;
  bookmarks: TermId[];
  xpTotal: number;
  streak: { current: number; best: number; lastActiveDate: string | null };
  activity: Record<string, number>;
  matchingBest: Record<string, number>;
  updatedAt: number;
}

export function emptyState(): LearningState {
  return {
    schemaVersion: 1,
    words: {},
    bookmarks: [],
    xpTotal: 0,
    streak: { current: 0, best: 0, lastActiveDate: null },
    activity: {},
    matchingBest: {},
    updatedAt: 0,
  };
}
