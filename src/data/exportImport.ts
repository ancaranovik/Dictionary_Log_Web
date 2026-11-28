import { z } from "zod";
import { loadContent } from "../content/load";
import { addDays, localDay } from "../learning/day";
import { emptyState } from "../learning/types";
import type { LearningEvent } from "../learning/types";
import { allEvents, enqueueExisting, pending, quarantined } from "../local/queue";
import type { Owner } from "../local/queue";
import type { LearningStore, Prefs } from "../local/store";

// Learning-data export/import (Task 5.5). No Firebase here: an account's remote history is
// passed in by the caller (`remoteEvents`), which loads it lazily from src/firebase/.

export const EXPORT_FORMAT = "lgx-learning-export";
export const EXPORT_SCHEMA_VERSION = 1;
export const MAX_IMPORT_EVENTS = 20_000;
export const MAX_IMPORT_BYTES = 10 * 1024 * 1024;
/** Clock skew allowed between the exporting device and this one. */
export const FUTURE_SLACK_MS = 5 * 60_000;
/** Same window as the sync (src/firebase/sync.ts MAX_AGE_DAYS / MAX_AHEAD_DAYS): older days can never be stored. */
export const MAX_AGE_DAYS = 799;
export const MAX_AHEAD_DAYS = 2;
/** Kept events per day: a day doc holds at most 3000 events/eventIds (rules) and 1 MiB. */
export const MAX_EVENTS_PER_DAY = 2500;
/** An event's `at` must lie within this many days of its `day` (time zones span about ±14 h). */
export const AT_DAY_SLACK_DAYS = 2;
/** Session ids the app writes besides random UUIDs. */
export const KNOWN_SESSION_IDS: readonly string[] = ["dictionary"];

export interface ExportFileV1 {
  format: typeof EXPORT_FORMAT;
  schemaVersion: 1;
  exportedAt: string;
  profile: { uiLanguage: string; translationLanguage: string; timezone: string; dailyGoalXp: number };
  events: LearningEvent[];
}

export interface ExportSource {
  owner: Owner;
  prefs: Pick<Prefs, "uiLanguage" | "translationLanguage" | "timeZone" | "dailyGoalXp">;
  /** An account's synced history (every days/* doc's `events`); omitted for a guest. */
  remoteEvents?: () => Promise<LearningEvent[]>;
  now?: () => number;
}

export type ImportRejection = "too-large" | "unreadable" | "not-json" | "wrong-format" | "wrong-version" | "newer-version" | "too-many";
export type ParseResult = { ok: true; events: LearningEvent[]; dropped: number } | { ok: false; reason: ImportRejection };

function byAtSeq(a: LearningEvent, b: LearningEvent): number {
  return a.at - b.at || a.seq - b.seq;
}

/** Blob text in every runtime (jsdom's Blob may lack `.text()`). */
export function readBlobText(blob: Blob): Promise<string> {
  if (typeof blob.text === "function") return blob.text();
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(String(r.result));
    r.onerror = () => reject(r.error ?? new Error("read failed"));
    r.readAsText(blob);
  });
}

/** `lgx-learning-<YYYY-MM-DD>.json`, dated in the learner's time zone. */
export function exportFileName(at: number, timeZone: string): string {
  return `lgx-learning-${localDay(at, timeZone)}.json`;
}

/**
 * Guest: this browser's events. Account: the synced history plus still-pending events plus the
 * events the server rejected (quarantined on this device), deduped by id, so nothing is lost.
 */
export async function exportData(src: ExportSource): Promise<Blob> {
  const now = (src.now ?? Date.now)();
  const local = src.owner === "guest" ? await allEvents("guest") : [...(await pending(src.owner)), ...(await quarantined(src.owner))];
  const remote = src.owner !== "guest" && src.remoteEvents ? await src.remoteEvents() : [];
  const byId = new Map<string, LearningEvent>();
  for (const e of [...remote, ...local]) if (!byId.has(e.id)) byId.set(e.id, e);
  const file: ExportFileV1 = {
    format: EXPORT_FORMAT,
    schemaVersion: 1,
    exportedAt: new Date(now).toISOString(),
    profile: {
      uiLanguage: src.prefs.uiLanguage,
      translationLanguage: src.prefs.translationLanguage,
      timezone: src.prefs.timeZone,
      dailyGoalXp: src.prefs.dailyGoalXp,
    },
    events: [...byId.values()].sort(byAtSeq),
  };
  return new Blob([JSON.stringify(file, null, 1)], { type: "application/json" });
}

// ---------- validation ----------
// Strict objects: an unknown key (including "__proto__") fails the event. Lengths are capped so a
// hostile file cannot make us hold huge strings, and zod never recurses into unknown keys.

// Every value that can become a Firestore key or doc content must be exactly what the app itself
// writes, or one bad event would make every later sync fail (no reserved "__x__" names, bounded
// matchingBest keys, bounded day docs).
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const Id = z.string().regex(UUID_RE);
const SessionId = z.string().refine((s) => UUID_RE.test(s) || KNOWN_SESSION_IDS.includes(s));

/** Exactly the keys `matchingKey()` (src/games/matching/MatchingGame.tsx) produces. */
let matchingKeyRe: RegExp | undefined;
function matchingKeyPattern(): RegExp {
  if (!matchingKeyRe) {
    const topics = loadContent().topics.map((t) => t.id.replace(/[^a-z0-9-]/gi, "")).join("|");
    matchingKeyRe = new RegExp(`^(all|smart|weak|saved|topic:(${topics})):(4|6|8)$`);
  }
  return matchingKeyRe;
}
export function isValidMatchingKey(key: string): boolean {
  return matchingKeyPattern().test(key);
}
const Day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const Small = z.number().int().min(0).max(10_000);

const Result = z.discriminatedUnion("game", [
  z.strictObject({ game: z.literal("flashcards"), rating: z.enum(["again", "hard", "good"]) }),
  z.strictObject({ game: z.literal("choice"), correct: z.boolean(), comboStep: Small }),
  z.strictObject({ game: z.literal("matching"), outcome: z.enum(["first-try", "wrong"]), othersLeft: Small, comboStep: Small }),
  z.strictObject({ game: z.literal("typing"), outcome: z.enum(["first-try", "after-fix", "after-hint", "wrong"]), comboStep: Small }),
]);

const base = {
  id: Id,
  deviceId: Id,
  seq: z.number().int().min(0).max(Number.MAX_SAFE_INTEGER),
  at: z.number().int().min(0).max(8.64e15),
  day: Day,
  sessionId: SessionId,
};
const TermIdS = z.string().min(1).max(100);

const EventSchema = z.discriminatedUnion("kind", [
  z.strictObject({ ...base, kind: z.literal("answer"), termId: TermIdS, result: Result }),
  z.strictObject({
    ...base,
    kind: z.literal("session"),
    game: z.enum(["flashcards", "choice", "matching", "typing"]),
    matchingTimeMs: z.number().int().min(0).max(86_400_000).optional(),
    matchingKey: z.string().max(64).refine(isValidMatchingKey).optional(),
  }),
  z.strictObject({ ...base, kind: z.literal("bookmark"), termId: TermIdS, on: z.boolean() }),
]);

const Header = z.strictObject({
  format: z.literal(EXPORT_FORMAT),
  schemaVersion: z.literal(EXPORT_SCHEMA_VERSION),
  exportedAt: z.string().max(64),
  profile: z.unknown(),
  events: z.array(z.unknown()),
});

function isRealDay(day: string): boolean {
  const [y, m, d] = day.split("-").map(Number) as [number, number, number];
  const t = new Date(Date.UTC(y, m - 1, d));
  return t.getUTCFullYear() === y && t.getUTCMonth() === m - 1 && t.getUTCDate() === d;
}

/** A plain copy holding only the schema's fields (zod already stripped nothing: strict). */
function copyEvent(e: z.infer<typeof EventSchema>): LearningEvent {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(e)) {
    if (v === undefined) continue;
    out[k] = v !== null && typeof v === "object" ? { ...(v as object) } : v;
  }
  return out as unknown as LearningEvent;
}

/** `at` within ±2 days of the local `day` it claims (UTC midnight of that date as the anchor). */
function atMatchesDay(at: number, day: string): boolean {
  const [y, m, d] = day.split("-").map(Number) as [number, number, number];
  const start = Date.UTC(y, m - 1, d);
  const slack = AT_DAY_SLACK_DAYS * 86_400_000;
  return at >= start - slack && at < start + 86_400_000 + slack;
}

function own(obj: object, key: string): unknown {
  return Object.prototype.hasOwnProperty.call(obj, key) ? (obj as Record<string, unknown>)[key] : undefined;
}

export interface ParseOptions {
  now?: number;
  /** Known term ids; defaults to the bundled content. */
  termIds?: ReadonlySet<string>;
}

/**
 * Validates an export file. Whole-file rejections: larger than 10 MB (checked before reading),
 * not JSON, wrong format or schema version, more than 20,000 events. Each invalid event (shape,
 * unknown term, timestamp more than 5 min ahead, malformed day, day outside the syncable window)
 * is dropped and counted. Never throws on hostile input.
 */
export async function parseImport(file: Blob, opts: ParseOptions = {}): Promise<ParseResult> {
  if (file.size > MAX_IMPORT_BYTES) return { ok: false, reason: "too-large" };
  let text: string;
  try {
    text = await readBlobText(file);
  } catch {
    return { ok: false, reason: "unreadable" };
  }
  if (text.length > MAX_IMPORT_BYTES) return { ok: false, reason: "too-large" };
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    return { ok: false, reason: "not-json" }; // includes nesting deep enough to overflow the parser
  }
  if (raw === null || typeof raw !== "object" || Array.isArray(raw) || own(raw, "format") !== EXPORT_FORMAT) {
    return { ok: false, reason: "wrong-format" };
  }
  const version = own(raw, "schemaVersion");
  if (version !== EXPORT_SCHEMA_VERSION) {
    const newer = typeof version === "number" && Number.isInteger(version) && version > EXPORT_SCHEMA_VERSION;
    return { ok: false, reason: newer ? "newer-version" : "wrong-version" };
  }
  const events = own(raw, "events");
  if (Array.isArray(events) && events.length > MAX_IMPORT_EVENTS) return { ok: false, reason: "too-many" };
  const header = Header.safeParse(raw);
  if (!header.success) return { ok: false, reason: "wrong-format" };

  const now = opts.now ?? Date.now();
  const termIds = opts.termIds ?? new Set<string>(Object.keys(loadContent().byId));
  const today = new Date(now).toISOString().slice(0, 10);
  const oldest = addDays(today, -MAX_AGE_DAYS);
  const newest = addDays(today, MAX_AHEAD_DAYS);

  const out: LearningEvent[] = [];
  const perDay = new Map<string, number>();
  let dropped = 0;
  for (const item of header.data.events) {
    let parsed: ReturnType<typeof EventSchema.safeParse>;
    try {
      parsed = EventSchema.safeParse(item);
    } catch {
      dropped++;
      continue;
    }
    if (!parsed.success) {
      dropped++;
      continue;
    }
    const e = parsed.data;
    const valid =
      e.at <= now + FUTURE_SLACK_MS &&
      isRealDay(e.day) &&
      e.day >= oldest &&
      e.day <= newest &&
      atMatchesDay(e.at, e.day) &&
      (e.kind === "session" ? e.matchingKey === undefined || e.game === "matching" : termIds.has(e.termId)) &&
      (perDay.get(e.day) ?? 0) < MAX_EVENTS_PER_DAY;
    if (!valid) {
      dropped++;
      continue;
    }
    perDay.set(e.day, (perDay.get(e.day) ?? 0) + 1);
    out.push(copyEvent(e));
  }
  return { ok: true, events: out, dropped };
}

export interface ImportTarget {
  owner: Owner;
  /** The current owner's store; it re-derives so the UI shows the imported progress. */
  store: LearningStore;
  /** Ids already in the account's synced history (counted as duplicates, never re-queued). */
  knownIds?: ReadonlySet<string>;
}

/**
 * Queues the events under the current owner with their original id, deviceId, seq, at and day.
 * The engine and the sync dedupe by id, so importing the same file twice adds nothing.
 */
export async function importEvents(events: readonly LearningEvent[], { owner, store, knownIds }: ImportTarget): Promise<{ added: number; duplicates: number }> {
  const seen = new Set<string>();
  const fresh: LearningEvent[] = [];
  let duplicates = 0;
  for (const e of events) {
    if (seen.has(e.id) || knownIds?.has(e.id)) {
      duplicates++;
      continue;
    }
    seen.add(e.id);
    fresh.push(e);
  }
  const res = await enqueueExisting(fresh, owner);
  if (res.added > 0) {
    if (owner === "guest") {
      // A guest's state is exactly the replay of its queue: rebuild it in (at, seq) order.
      await store.setBase({ state: emptyState(), days: {} });
    } else {
      // An account keeps its remote base; the new pending events are applied on top (the sync
      // replaces this with the server's result after its next flush).
      const snap = store.getSnapshot();
      await store.setBase({ state: snap.state, days: snap.days });
    }
  }
  return { added: res.added, duplicates: duplicates + res.duplicates };
}
