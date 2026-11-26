import { SCORING } from "./scoring.config";
import type { ScoringConfig } from "./scoring.config";
import { addDays, dayDiff } from "./day";
import type {
  AnswerResult,
  DayDoc,
  LearningEvent,
  LearningState,
  Status,
  WordState,
} from "./types";

export interface EngineCtx {
  state: LearningState;
  days: Record<string, DayDoc>;
  dailyGoalXp: number;
}

export interface ApplyOutcome {
  ctx: EngineCtx;
  applied: boolean;
  xp: number;
  masteryDelta: number;
  statusBefore?: Status;
  statusAfter?: Status;
}

type AnswerEvent = Extract<LearningEvent, { kind: "answer" }>;
type SessionEvent = Extract<LearningEvent, { kind: "session" }>;
type BookmarkEvent = Extract<LearningEvent, { kind: "bookmark" }>;

export function statusOf(
  w: WordState,
  cfg: ScoringConfig = SCORING,
): Exclude<Status, "new"> {
  if (w.score < cfg.thresholds.learning) return "learning";
  if (w.score >= cfg.thresholds.mastered && w.typedUnaided) return "mastered";
  return "familiar";
}

function emptyDay(day: string): DayDoc {
  return {
    day,
    xp: 0,
    sessions: 0,
    answers: 0,
    wordDaily: {},
    matchingWrong: {},
    eventIds: [],
  };
}

function newWord(): WordState {
  return {
    score: 0,
    status: "learning",
    typedUnaided: false,
    due: null,
    lastSeen: null,
    recent: [],
  };
}

/** Raw (uncapped) score delta for a result. */
function rawDelta(
  result: AnswerResult,
  day: DayDoc,
  matchKey: string,
  cfg: ScoringConfig,
): number {
  switch (result.game) {
    case "flashcards":
      return cfg.flashcards[result.rating];
    case "choice":
      return result.correct ? cfg.choice.correct : cfg.choice.wrong;
    case "matching":
      if (result.outcome === "first-try") {
        return Math.min(cfg.matching.firstTryMax, result.othersLeft);
      }
      return day.matchingWrong[matchKey] ? 0 : cfg.matching.wrong;
    case "typing":
      switch (result.outcome) {
        case "first-try":
          return cfg.typing.firstTry;
        case "after-fix":
          return cfg.typing.afterFix;
        case "after-hint":
          return cfg.typing.afterHint;
        case "wrong":
          return cfg.typing.wrong;
      }
  }
}

/** 1 = correct, 0 = wrong, null = records nothing (matching last pair). */
function recentValue(result: AnswerResult): 0 | 1 | null {
  switch (result.game) {
    case "flashcards":
      return result.rating === "again" ? 0 : 1;
    case "choice":
      return result.correct ? 1 : 0;
    case "matching":
      if (result.outcome === "wrong") return 0;
      return result.othersLeft === 0 ? null : 1;
    case "typing":
      return result.outcome === "wrong" ? 0 : 1;
  }
}

/** Limit a delta by the per-word daily cap, given what was already applied today. */
function capDelta(
  delta: number,
  used: { plus: number; minus: number },
  cfg: ScoringConfig,
): number {
  if (delta > 0)
    return Math.min(
      delta,
      Math.max(0, Math.abs(cfg.dailyCap.plus) - used.plus),
    );
  if (delta < 0)
    return Math.max(
      delta,
      -Math.max(0, Math.abs(cfg.dailyCap.minus) - used.minus),
    );
  return 0;
}

function applyAnswer(
  ctx: EngineCtx,
  ev: AnswerEvent,
  day: DayDoc,
  cfg: ScoringConfig,
): ApplyOutcome {
  const { termId, result } = ev;
  const existing = ctx.state.words[termId];
  const statusBefore: Status = existing ? existing.status : "new";
  const matchKey = `${ev.sessionId}:${termId}`;
  const nextDay: DayDoc = { ...day, answers: day.answers + 1 };

  const recent = recentValue(result);
  if (recent === null) {
    // Last matching pair: solvable by elimination. Only lastSeen changes.
    const words = existing
      ? { ...ctx.state.words, [termId]: { ...existing, lastSeen: ev.at } }
      : ctx.state.words;
    return {
      ctx: {
        ...ctx,
        state: { ...ctx.state, words },
        days: { ...ctx.days, [ev.day]: nextDay },
      },
      applied: true,
      xp: 0,
      masteryDelta: 0,
      statusBefore,
      statusAfter: statusBefore,
    };
  }

  const word = existing ?? newWord();
  const used = day.wordDaily[termId] ?? { plus: 0, minus: 0 };
  const delta = capDelta(rawDelta(result, day, matchKey, cfg), used, cfg);
  const score = Math.max(0, Math.min(100, word.score + delta));
  const masteryDelta = score - word.score;

  nextDay.wordDaily = {
    ...day.wordDaily,
    [termId]: {
      plus: used.plus + Math.max(0, masteryDelta),
      minus: used.minus + Math.max(0, -masteryDelta),
    },
  };
  if (result.game === "matching" && result.outcome === "wrong") {
    nextDay.matchingWrong = { ...day.matchingWrong, [matchKey]: true };
  }

  const typedUnaided =
    word.typedUnaided ||
    (result.game === "typing" && result.outcome === "first-try");
  const scored: WordState = { ...word, score, typedUnaided };
  const statusAfter = statusOf(scored, cfg) as Exclude<Status, "new">;

  const wasDue = !existing || word.due === null || word.due <= ev.day;
  let due = word.due;
  if (recent === 0) due = ev.day;
  else if (wasDue) due = addDays(ev.day, cfg.intervalDays[statusAfter]);

  const updated: WordState = {
    ...scored,
    status: statusAfter,
    due,
    lastSeen: ev.at,
    recent: [...word.recent, recent].slice(-cfg.weak.recentWindow),
  };

  return {
    ctx: {
      ...ctx,
      state: { ...ctx.state, words: { ...ctx.state.words, [termId]: updated } },
      days: { ...ctx.days, [ev.day]: nextDay },
    },
    applied: true,
    xp: 0,
    masteryDelta,
    statusBefore,
    statusAfter,
  };
}

const MAX_ACTIVITY_DAYS = 800;

function comboBonus(comboStep: number, cfg: ScoringConfig): number {
  return Math.min(cfg.bonus.comboMax, comboStep * cfg.bonus.comboPerStep);
}

/** XP measures engagement, not mastery: independent of score changes. */
function answerXp(result: AnswerResult, cfg: ScoringConfig): number {
  switch (result.game) {
    case "flashcards":
      return cfg.xp.flashcardRating;
    case "choice":
      return result.correct
        ? cfg.xp.correct + comboBonus(result.comboStep, cfg)
        : 0;
    case "matching":
      return result.outcome === "first-try"
        ? cfg.xp.correct + comboBonus(result.comboStep, cfg)
        : 0;
    case "typing":
      return result.outcome === "wrong"
        ? 0
        : cfg.xp.typingCorrect + comboBonus(result.comboStep, cfg);
  }
}

function nextStreak(
  streak: LearningState["streak"],
  evDay: string,
): LearningState["streak"] {
  const last = streak.lastActiveDate;
  // An earlier event day (timezone moved west, old device) counts as lastActiveDate.
  const eff = last === null || evDay > last ? evDay : last;
  let current = 1;
  if (last !== null) {
    const d = dayDiff(last, eff);
    if (d === 0) current = streak.current;
    else if (d === 1) current = streak.current + 1;
  }
  return {
    current,
    best: Math.max(streak.best, current),
    lastActiveDate: eff,
  };
}

function applySession(
  ctx: EngineCtx,
  ev: SessionEvent,
  day: DayDoc,
  cfg: ScoringConfig,
): ApplyOutcome {
  let xp = cfg.bonus.sessionComplete;
  let matchingBest = ctx.state.matchingBest;
  if (ev.matchingTimeMs !== undefined && ev.matchingKey !== undefined) {
    const best = matchingBest[ev.matchingKey];
    if (best === undefined || ev.matchingTimeMs < best) {
      matchingBest = { ...matchingBest, [ev.matchingKey]: ev.matchingTimeMs };
      xp += cfg.bonus.matchingBestTime;
    }
  }
  return {
    ctx: {
      ...ctx,
      state: {
        ...ctx.state,
        matchingBest,
        streak: nextStreak(ctx.state.streak, ev.day),
      },
      days: { ...ctx.days, [ev.day]: { ...day, sessions: day.sessions + 1 } },
    },
    applied: true,
    xp,
    masteryDelta: 0,
  };
}

function applyBookmark(
  ctx: EngineCtx,
  ev: BookmarkEvent,
  day: DayDoc,
): ApplyOutcome {
  const has = ctx.state.bookmarks.includes(ev.termId);
  let bookmarks = ctx.state.bookmarks;
  if (ev.on && !has) bookmarks = [...bookmarks, ev.termId];
  else if (!ev.on && has) bookmarks = bookmarks.filter((t) => t !== ev.termId);
  return {
    ctx: {
      ...ctx,
      state: { ...ctx.state, bookmarks },
      days: { ...ctx.days, [ev.day]: day },
    },
    applied: true,
    xp: 0,
    masteryDelta: 0,
  };
}

/** Book XP into the day, the total and the (bounded) activity map; bump updatedAt. */
function settle(out: ApplyOutcome, ev: LearningEvent): ApplyOutcome {
  const { ctx, xp } = out;
  const day = ctx.days[ev.day] as DayDoc;
  let activity = ctx.state.activity;
  if (xp > 0) {
    activity = { ...activity, [ev.day]: (activity[ev.day] ?? 0) + xp };
    const keys = Object.keys(activity).sort();
    if (keys.length > MAX_ACTIVITY_DAYS) {
      const keep = new Set(keys.slice(-MAX_ACTIVITY_DAYS));
      activity = Object.fromEntries(
        Object.entries(activity).filter(([k]) => keep.has(k)),
      );
    }
  }
  return {
    ...out,
    ctx: {
      ...ctx,
      state: {
        ...ctx.state,
        xpTotal: ctx.state.xpTotal + xp,
        activity,
        updatedAt: Math.max(ctx.state.updatedAt, ev.at),
      },
      days: { ...ctx.days, [ev.day]: { ...day, xp: day.xp + xp } },
    },
  };
}

export function applyEvent(
  ctx: EngineCtx,
  ev: LearningEvent,
  cfg: ScoringConfig = SCORING,
): ApplyOutcome {
  const existingDay = ctx.days[ev.day] ?? emptyDay(ev.day);
  if (existingDay.eventIds.includes(ev.id)) {
    return { ctx, applied: false, xp: 0, masteryDelta: 0 };
  }
  const day: DayDoc = {
    ...existingDay,
    eventIds: [...existingDay.eventIds, ev.id],
  };

  switch (ev.kind) {
    case "answer": {
      const out = applyAnswer(ctx, ev, day, cfg);
      return settle({ ...out, xp: answerXp(ev.result, cfg) }, ev);
    }
    case "session":
      return settle(applySession(ctx, ev, day, cfg), ev);
    case "bookmark":
      return settle(applyBookmark(ctx, ev, day), ev);
  }
}

export function applyEvents(
  ctx: EngineCtx,
  evs: LearningEvent[],
  cfg: ScoringConfig = SCORING,
): { ctx: EngineCtx; outcomes: ApplyOutcome[] } {
  const sorted = [...evs].sort(
    (a, b) =>
      a.at - b.at ||
      (a.deviceId < b.deviceId ? -1 : a.deviceId > b.deviceId ? 1 : 0) ||
      a.seq - b.seq,
  );
  let cur = ctx;
  const outcomes: ApplyOutcome[] = [];
  for (const ev of sorted) {
    const out = applyEvent(cur, ev, cfg);
    outcomes.push(out);
    cur = out.ctx;
  }
  return { ctx: cur, outcomes };
}
