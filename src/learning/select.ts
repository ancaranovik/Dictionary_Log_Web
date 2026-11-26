import { SCORING } from "./scoring.config";
import type { ScoringConfig } from "./scoring.config";
import { dayDiff } from "./day";
import type { LearningState, TermId, TopicId, WordState } from "./types";
import type { Content } from "../content/types";

export type Source =
  | { kind: "all" }
  | { kind: "smart" }
  | { kind: "weak" }
  | { kind: "saved" }
  | { kind: "topic"; topic: TopicId };

type Rng = () => number;

/** mulberry32: small seedable PRNG returning floats in [0, 1). */
export function seededRng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function shuffle<T>(items: readonly T[], rng: Rng): T[] {
  const a = [...items];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [a[i], a[j]] = [a[j] as T, a[i] as T];
  }
  return a;
}

export function isDue(w: WordState | undefined, today: string): boolean {
  return w !== undefined && w.due !== null && w.due <= today;
}

export function isWeak(w: WordState | undefined, cfg: ScoringConfig = SCORING): boolean {
  return w !== undefined && (w.recent.includes(0) || w.score < cfg.weak.scoreBelow);
}

function smartMix(
  ids: TermId[],
  state: LearningState,
  today: string,
  n: number,
  rng: Rng,
  cfg: ScoringConfig,
): TermId[] {
  const out: TermId[] = [];
  const used = new Set<TermId>();
  const add = (id: TermId): void => {
    if (out.length < n && !used.has(id)) {
      used.add(id);
      out.push(id);
    }
  };
  const word = (id: TermId): WordState | undefined => state.words[id];
  const score = (id: TermId): number => word(id)?.score ?? 0;

  const due = ids
    .filter((id) => isDue(word(id), today))
    .sort((a, b) => {
      const od = dayDiff(word(b)?.due ?? today, today) - dayDiff(word(a)?.due ?? today, today);
      return od !== 0 ? od : score(a) - score(b);
    });
  due.forEach(add);

  ids
    .filter((id) => word(id)?.recent.includes(0))
    .sort((a, b) => (word(b)?.lastSeen ?? 0) - (word(a)?.lastSeen ?? 0))
    .forEach(add);

  const fresh = shuffle(
    ids.filter((id) => !word(id)),
    rng,
  );
  const newCap = Math.floor(n * cfg.smartMixNewShare);
  fresh.slice(0, newCap).forEach(add);

  ids
    .filter((id) => word(id) && !used.has(id))
    .sort((a, b) => score(a) - score(b))
    .forEach(add);
  fresh.forEach(add);
  return out;
}

export function selectWords(
  content: Content,
  state: LearningState,
  today: string,
  source: Source,
  count: 5 | 10 | 20 | "all",
  rng: Rng = Math.random,
): TermId[] {
  const all = content.terms.map((t) => t.id);
  const n = count === "all" ? all.length : count;

  if (source.kind === "smart") return smartMix(all, state, today, n, rng, SCORING);

  let pool: TermId[];
  switch (source.kind) {
    case "all":
      pool = all;
      break;
    case "weak":
      pool = all.filter((id) => isWeak(state.words[id]));
      break;
    case "saved": {
      const saved = new Set(state.bookmarks);
      pool = all.filter((id) => saved.has(id));
      break;
    }
    case "topic":
      pool = content.terms.filter((t) => t.topic === source.topic).map((t) => t.id);
      break;
  }
  return shuffle(pool, rng).slice(0, n);
}

/** Four unique options including termId: pair distractors first, then same topic, then any. */
export function choiceOptions(content: Content, termId: TermId, rng: Rng = Math.random): TermId[] {
  const chosen: TermId[] = [termId];
  const take = (candidates: readonly TermId[]): void => {
    for (const id of shuffle(candidates, rng)) {
      if (chosen.length >= 4) return;
      if (content.byId[id] && !chosen.includes(id)) chosen.push(id);
    }
  };
  take(content.pairOf[termId] ?? []);
  const topic = content.byId[termId]?.topic;
  take(content.terms.filter((t) => t.topic === topic).map((t) => t.id));
  take(content.terms.map((t) => t.id));
  return shuffle(chosen, rng);
}
