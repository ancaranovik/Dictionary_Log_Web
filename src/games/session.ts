import type { ApplyOutcome } from "../learning/engine";
import { summariseMoves, type WordMove } from "./moves";
import type { Source } from "../learning/select";
import type { AnswerResult, DistributiveOmit, GameId } from "../learning/types";
import type { TermId, TopicId } from "../content/types";
import type { LearningStore } from "../local/store";

export type ChoiceType = "mixed" | "term-vn" | "def-term" | "term-def";
export type SessionCount = 5 | 10 | 20 | "all";

export interface SessionConfig {
  game: GameId;
  source: Source;
  count: SessionCount;
  choiceType?: ChoiceType;
  flashFront?: "term" | "meaning";
  matchingPairs?: 4 | 6 | 8;
}

/** What a game reports; the session adds comboStep itself. */
export type AnswerInput = DistributiveOmit<AnswerResult, "comboStep">;

export interface SessionResult {
  sessionId: string;
  config: SessionConfig;
  /** Net mastery change per word (kept small: this travels in router history state). */
  moves: WordMove[];
  answered: number;
  correct: number;
  xp: number;
  bestCombo: number;
  matchingTimeMs?: number;
  newBest?: boolean;
}

export function isCorrect(r: AnswerResult | AnswerInput): boolean {
  switch (r.game) {
    case "flashcards":
      return r.rating !== "again";
    case "choice":
      return r.correct;
    case "matching":
      return r.outcome === "first-try";
    case "typing":
      return r.outcome !== "wrong";
  }
}

/**
 * One play session: injects comboStep (consecutive correct answers before this one), awaits persistence of
 * every answer through the store, and records exactly one session event at the end.
 */
export function createSession(store: LearningStore, config: SessionConfig, words: TermId[]) {
  const sessionId = crypto.randomUUID();
  const outcomes: ApplyOutcome[] = [];
  const answers: { termId: TermId; outcome: ApplyOutcome }[] = [];
  let combo = 0;
  let bestCombo = 0;
  let xp = 0;
  let correct = 0;
  let finished: Promise<SessionResult> | null = null;

  return {
    sessionId,
    config,
    words,
    get combo() {
      return combo;
    },
    get bestCombo() {
      return bestCombo;
    },
    get xp() {
      return xp;
    },
    get correct() {
      return correct;
    },
    get outcomes(): readonly ApplyOutcome[] {
      return outcomes;
    },

    async answer(termId: TermId, input: AnswerInput): Promise<ApplyOutcome> {
      const result = (input.game === "flashcards" ? input : { ...input, comboStep: combo }) as AnswerResult;
      const outcome = await store.record({ kind: "answer", termId, sessionId, result });
      outcomes.push(outcome);
      answers.push({ termId, outcome });
      xp += outcome.xp;
      if (input.game !== "flashcards") {
        combo = isCorrect(input) ? combo + 1 : 0;
        bestCombo = Math.max(bestCombo, combo);
      }
      if (isCorrect(input)) correct += 1;
      return outcome;
    },

    /** Idempotent: a second call returns the first result. */
    finish(extra: { matchingTimeMs?: number; matchingKey?: string } = {}): Promise<SessionResult> {
      finished ??= (async () => {
        const before = store.getSnapshot().state.matchingBest[extra.matchingKey ?? ""];
        const outcome = await store.record({ kind: "session", game: config.game, sessionId, ...extra });
        xp += outcome.xp;
        const newBest = extra.matchingTimeMs !== undefined && (before === undefined || extra.matchingTimeMs < before);
        return { sessionId, config, moves: summariseMoves(answers), answered: outcomes.length, correct, xp, bestCombo, matchingTimeMs: extra.matchingTimeMs, newBest };
      })();
      return finished;
    },
  };
}

export type Session = ReturnType<typeof createSession>;

// ---------- URL encoding (base64url JSON), validated on decode ----------

const GAMES: GameId[] = ["flashcards", "choice", "matching", "typing"];
const COUNTS: SessionCount[] = [5, 10, 20, "all"];
const TOPICS: TopicId[] = ["customs", "ports", "warehouse", "road", "cargo", "docs"];
const CHOICE: ChoiceType[] = ["mixed", "term-vn", "def-term", "term-def"];

export function encodeConfig(cfg: SessionConfig): string {
  const bytes = new TextEncoder().encode(JSON.stringify(cfg));
  let bin = "";
  bytes.forEach((b) => (bin += String.fromCharCode(b)));
  return btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

export function decodeConfig(s: string): SessionConfig | null {
  try {
    const bin = atob(s.replace(/-/g, "+").replace(/_/g, "/"));
    const raw = JSON.parse(new TextDecoder().decode(Uint8Array.from(bin, (c) => c.charCodeAt(0)))) as Record<string, unknown>;
    const src = raw.source as { kind?: string; topic?: string } | undefined;
    const sourceOk =
      !!src &&
      (["all", "smart", "weak", "saved"].includes(src.kind ?? "") || (src.kind === "topic" && TOPICS.includes(src.topic as TopicId)));
    if (!GAMES.includes(raw.game as GameId) || !COUNTS.includes(raw.count as SessionCount) || !sourceOk) return null;
    if (raw.choiceType !== undefined && !CHOICE.includes(raw.choiceType as ChoiceType)) return null;
    if (raw.flashFront !== undefined && !["term", "meaning"].includes(raw.flashFront as string)) return null;
    if (raw.matchingPairs !== undefined && ![4, 6, 8].includes(raw.matchingPairs as number)) return null;
    return raw as unknown as SessionConfig;
  } catch {
    return null;
  }
}
