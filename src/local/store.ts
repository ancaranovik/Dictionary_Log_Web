import { applyEvent, applyEvents } from "../learning/engine";
import type { ApplyOutcome, EngineCtx } from "../learning/engine";
import { SCORING } from "../learning/scoring.config";
import { TZ_ALIASES, localDay, runtimeTimeZone } from "../learning/day";
import { emptyState } from "../learning/types";
import type { DayDoc, DistributiveOmit, LearningEvent, LearningState } from "../learning/types";
import { openDb } from "./db";
import type { Owner } from "./db";
import { enqueue, pending, quarantinedCount } from "./queue";

export type SyncStatus = "guest" | "synced" | "pending" | "offline" | "error" | "unverified";

/** What the UI hands over; `at` and `day` are filled by the store. */
export type NewEvent = DistributiveOmit<LearningEvent, "id" | "deviceId" | "seq" | "day" | "at">;

export interface Base {
  state: LearningState;
  days: Record<string, DayDoc>;
}

export type UiLanguage = "en" | "vi";
export type TranslationLanguage = "vi" | "none";

export interface Prefs {
  timeZone: string;
  dailyGoalXp: number;
  uiLanguage: UiLanguage;
  translationLanguage: TranslationLanguage;
  /** False until the learner confirms a language (drives the first-run language prompt). */
  languageChosen: boolean;
}

export interface LearningSnapshot extends Base, Prefs {
  today: string;
  pendingCount: number;
  /** Events the server permanently rejected: kept on this device (and exported), never synced. */
  quarantinedCount: number;
  syncStatus: SyncStatus;
}

export interface LearningStore {
  getSnapshot(): LearningSnapshot;
  subscribe(cb: () => void): () => void;
  record(e: NewEvent): Promise<ApplyOutcome>;
  setBase(remote: Base): Promise<void>;
  /**
   * Re-reads pendingCount and quarantinedCount from the queue (after a flush that changed the
   * queue without a new remote base: it only dropped or quarantined events). State is unchanged.
   */
  refreshCounts(): Promise<void>;
  /** Serialised; canonicalises the time zone and rejects an invalid one without changing state. */
  setPrefs(patch: Partial<Prefs>): Promise<void>;
  setTimeZone(tz: string): Promise<void>;
  setDailyGoal(xp: number): Promise<void>;
  /** "offline"/"error"/... override the status; "synced"/"pending" return it to pendingCount. */
  setSyncStatus(s: SyncStatus): void;
  /** Stops the midnight timer. */
  dispose(): void;
}

export interface StoreOptions {
  timeZone?: string;
  dailyGoalXp?: number;
  now?: () => number;
}

const prefsKey = (owner: Owner): string => `prefs:${owner}`;
const snapshotKey = (owner: Owner): string => `learning:${owner}`;

function deviceTimeZone(): string {
  return new Intl.DateTimeFormat().resolvedOptions().timeZone;
}

/**
 * The canonical IANA name to STORE (project rule): legacy aliases such as "Asia/Saigon" become
 * "Asia/Ho_Chi_Minh" even when the runtime's own zone list only knows the legacy name.
 * Throws RangeError for a zone Intl cannot use under any spelling (see runtimeTimeZone).
 */
function validTimeZone(tz: string): string {
  runtimeTimeZone(tz); // throws RangeError if no spelling of the zone is usable here
  return TZ_ALIASES[tz] ?? tz;
}

function defaultUiLanguage(): UiLanguage {
  return typeof navigator !== "undefined" && navigator.language?.toLowerCase().startsWith("vi") ? "vi" : "en";
}

/** Milliseconds from `at` until the next local midnight in `timeZone` (plus a small margin). */
function msUntilNextMidnight(at: number, timeZone: string): number {
  const today = localDay(at, timeZone);
  let lo = at;
  let hi = at + 26 * 3600_000;
  while (hi - lo > 1000) {
    const mid = Math.floor((lo + hi) / 2);
    if (localDay(mid, timeZone) === today) lo = mid;
    else hi = mid;
  }
  return hi - at + 50;
}

async function readBase(owner: Owner): Promise<Base> {
  try {
    const db = await openDb();
    const raw = (await db.get("snapshot", snapshotKey(owner))) as Partial<Base> | undefined;
    if (raw?.state && raw.days) return { state: raw.state, days: raw.days };
  } catch (err) {
    console.error("learning snapshot unreadable; rebuilding from events", err);
  }
  return { state: emptyState(), days: {} };
}

async function readPrefs(owner: Owner): Promise<Partial<Prefs>> {
  const db = await openDb();
  return ((await db.get("meta", prefsKey(owner))) as Partial<Prefs> | undefined) ?? {};
}

async function writePrefs(owner: Owner, prefs: Prefs): Promise<void> {
  const db = await openDb();
  await db.put("meta", prefs, prefsKey(owner));
}

/** Drops an owner's cached learning snapshot. Queued events stay; they are the source of truth. */
export async function clearSnapshot(owner: Owner): Promise<void> {
  const db = await openDb();
  await db.delete("snapshot", snapshotKey(owner));
}

/**
 * Sign-out on a shared computer: removes an account's cached snapshot and preferences. Its
 * still-unsynced queue rows stay (they sync at the next sign-in, when the store re-derives from
 * the remote state + pending events). Dispose that owner's store first, so nothing rewrites them.
 */
export async function clearOwnerCache(owner: Owner): Promise<void> {
  const db = await openDb();
  const tx = db.transaction(["snapshot", "meta"], "readwrite");
  await Promise.all([tx.objectStore("snapshot").delete(snapshotKey(owner)), tx.objectStore("meta").delete(prefsKey(owner))]);
  await tx.done;
}

export async function createLearningStore(
  owner: Owner,
  opts: StoreOptions = {},
): Promise<LearningStore> {
  const now = opts.now ?? Date.now;
  const stored = await readPrefs(owner);
  let prefs: Prefs = {
    timeZone: validTimeZone(opts.timeZone ?? stored.timeZone ?? deviceTimeZone()),
    dailyGoalXp: opts.dailyGoalXp ?? stored.dailyGoalXp ?? SCORING.dailyGoalDefault,
    uiLanguage: stored.uiLanguage ?? defaultUiLanguage(),
    translationLanguage: stored.translationLanguage ?? "vi",
    languageChosen: stored.languageChosen ?? false,
  };
  if (
    (opts.timeZone !== undefined && prefs.timeZone !== stored.timeZone) ||
    (opts.dailyGoalXp !== undefined && opts.dailyGoalXp !== stored.dailyGoalXp)
  ) {
    await writePrefs(owner, prefs);
  }

  const base = await readBase(owner);
  const pendingEvents = await pending(owner);
  let derived: EngineCtx = applyEvents({ ...base, dailyGoalXp: prefs.dailyGoalXp }, pendingEvents).ctx;
  let pendingCount = pendingEvents.length;
  let quarantined = owner === "guest" ? 0 : await quarantinedCount(owner);
  let remoteStatus: SyncStatus | null = null;

  const listeners = new Set<() => void>();
  let cached: LearningSnapshot | null = null;
  /** After dispose() the cache (snapshot, prefs) is never written again; events still are. */
  let disposed = false;

  const statusNow = (): SyncStatus => {
    if (owner === "guest") return "guest";
    if (remoteStatus) return remoteStatus;
    return pendingCount > 0 ? "pending" : "synced";
  };

  const build = (): LearningSnapshot => ({
    state: derived.state,
    days: derived.days,
    ...prefs,
    today: localDay(now(), prefs.timeZone),
    pendingCount,
    quarantinedCount: quarantined,
    syncStatus: statusNow(),
  });

  const invalidate = (): void => {
    cached = build();
    for (const cb of [...listeners]) cb();
  };

  // Mounted screens must roll over to the new learning day at local midnight.
  let midnightTimer: ReturnType<typeof setTimeout> | undefined;
  const scheduleMidnight = (): void => {
    if (midnightTimer !== undefined) clearTimeout(midnightTimer);
    midnightTimer = setTimeout(() => {
      invalidate();
      scheduleMidnight();
    }, msUntilNextMidnight(now(), prefs.timeZone));
  };
  scheduleMidnight();

  async function saveSnapshot(): Promise<void> {
    if (disposed) return;
    try {
      const db = await openDb();
      await db.put("snapshot", { state: derived.state, days: derived.days }, snapshotKey(owner));
    } catch (err) {
      // Events remain the source of truth; the snapshot is only a cache.
      console.error("learning snapshot save failed", err);
    }
  }

  // record/setBase read-modify-write shared state, so run them one at a time.
  let chain: Promise<unknown> = Promise.resolve();
  const serial = <T>(fn: () => Promise<T>): Promise<T> => {
    const run = chain.then(fn, fn);
    chain = run.catch(() => undefined);
    return run;
  };

  const api: LearningStore = {
    getSnapshot() {
      if (!cached || cached.today !== localDay(now(), prefs.timeZone)) cached = build();
      return cached;
    },

    subscribe(cb) {
      listeners.add(cb);
      return () => {
        listeners.delete(cb);
      };
    },

    record(e) {
      return serial(async () => {
        const at = now();
        const day = localDay(at, prefs.timeZone);
        const saved = await enqueue({ ...e, at, day } as Parameters<typeof enqueue>[0], owner);
        const outcome = applyEvent(derived, saved);
        derived = outcome.ctx;
        pendingCount += 1;
        await saveSnapshot();
        invalidate();
        return outcome;
      });
    },

    setBase(remote) {
      return serial(async () => {
        const rest = await pending(owner);
        derived = applyEvents({ ...remote, dailyGoalXp: prefs.dailyGoalXp }, rest).ctx;
        pendingCount = rest.length;
        if (owner !== "guest") quarantined = await quarantinedCount(owner);
        await saveSnapshot();
        invalidate();
      });
    },

    refreshCounts() {
      return serial(async () => {
        pendingCount = (await pending(owner)).length;
        if (owner !== "guest") quarantined = await quarantinedCount(owner);
        invalidate();
      });
    },

    setPrefs(patch) {
      return serial(async () => {
        const next: Prefs = { ...prefs, ...patch };
        if (patch.timeZone !== undefined) next.timeZone = validTimeZone(patch.timeZone);
        if (!disposed) await writePrefs(owner, next); // persist first: memory never runs ahead of disk
        const zoneChanged = next.timeZone !== prefs.timeZone;
        prefs = next;
        derived = { ...derived, dailyGoalXp: prefs.dailyGoalXp };
        invalidate();
        if (zoneChanged) scheduleMidnight();
      });
    },

    setTimeZone(tz) {
      return api.setPrefs({ timeZone: tz });
    },

    setDailyGoal(xp) {
      return api.setPrefs({ dailyGoalXp: xp });
    },

    setSyncStatus(s) {
      // "synced"/"pending" clear the override: they follow pendingCount from then on,
      // so a later record() shows "pending" again. Failures stick until the next success.
      remoteStatus = s === "synced" || s === "pending" ? null : s;
      invalidate();
    },

    dispose() {
      disposed = true;
      if (midnightTimer !== undefined) clearTimeout(midnightTimer);
      midnightTimer = undefined;
    },
  };
  return api;
}
