import { applyEvent, applyEvents } from "../learning/engine";
import type { ApplyOutcome, EngineCtx } from "../learning/engine";
import { SCORING } from "../learning/scoring.config";
import { canonicalTimeZone, localDay } from "../learning/day";
import { emptyState } from "../learning/types";
import type { DayDoc, DistributiveOmit, LearningEvent, LearningState } from "../learning/types";
import { openDb } from "./db";
import type { Owner } from "./db";
import { enqueue, pending } from "./queue";

export type SyncStatus = "guest" | "synced" | "pending" | "offline" | "error" | "unverified";

/** What the UI hands over; `at` and `day` are filled by the store. */
export type NewEvent = DistributiveOmit<LearningEvent, "id" | "deviceId" | "seq" | "day" | "at">;

export interface Base {
  state: LearningState;
  days: Record<string, DayDoc>;
}

export interface LearningSnapshot extends Base {
  today: string;
  dailyGoalXp: number;
  timeZone: string;
  pendingCount: number;
  syncStatus: SyncStatus;
}

export interface LearningStore {
  getSnapshot(): LearningSnapshot;
  subscribe(cb: () => void): () => void;
  record(e: NewEvent): Promise<ApplyOutcome>;
  setBase(remote: Base): Promise<void>;
  setTimeZone(tz: string): Promise<void>;
  setDailyGoal(xp: number): Promise<void>;
  setSyncStatus(s: SyncStatus): void;
}

export interface StoreOptions {
  timeZone?: string;
  dailyGoalXp?: number;
  now?: () => number;
}

interface Prefs {
  timeZone: string;
  dailyGoalXp: number;
}

const prefsKey = (owner: Owner): string => `prefs:${owner}`;
const snapshotKey = (owner: Owner): string => `learning:${owner}`;

function deviceTimeZone(): string {
  const device = new Intl.DateTimeFormat().resolvedOptions().timeZone;
  const supported =
    typeof Intl.supportedValuesOf === "function" ? Intl.supportedValuesOf("timeZone") : [];
  return canonicalTimeZone(device, supported);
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

export async function createLearningStore(
  owner: Owner,
  opts: StoreOptions = {},
): Promise<LearningStore> {
  const now = opts.now ?? Date.now;
  const stored = await readPrefs(owner);
  let timeZone = opts.timeZone ?? stored.timeZone ?? deviceTimeZone();
  let dailyGoalXp = opts.dailyGoalXp ?? stored.dailyGoalXp ?? SCORING.dailyGoalDefault;
  if (
    (opts.timeZone !== undefined && opts.timeZone !== stored.timeZone) ||
    (opts.dailyGoalXp !== undefined && opts.dailyGoalXp !== stored.dailyGoalXp)
  ) {
    await writePrefs(owner, { timeZone, dailyGoalXp });
  }

  const base = await readBase(owner);
  const pendingEvents = await pending(owner);
  let derived: EngineCtx = applyEvents({ ...base, dailyGoalXp }, pendingEvents).ctx;
  let pendingCount = pendingEvents.length;
  let remoteStatus: SyncStatus | null = null;

  const listeners = new Set<() => void>();
  let cached: LearningSnapshot | null = null;

  const statusNow = (): SyncStatus => {
    if (owner === "guest") return "guest";
    if (remoteStatus) return remoteStatus;
    return pendingCount > 0 ? "pending" : "synced";
  };

  const build = (): LearningSnapshot => ({
    state: derived.state,
    days: derived.days,
    today: localDay(now(), timeZone),
    dailyGoalXp,
    timeZone,
    pendingCount,
    syncStatus: statusNow(),
  });

  const invalidate = (): void => {
    cached = build();
    for (const cb of [...listeners]) cb();
  };

  async function saveSnapshot(): Promise<void> {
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

  return {
    getSnapshot() {
      if (!cached || cached.today !== localDay(now(), timeZone)) cached = build();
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
        const day = localDay(at, timeZone);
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
        derived = applyEvents({ ...remote, dailyGoalXp }, rest).ctx;
        pendingCount = rest.length;
        await saveSnapshot();
        invalidate();
      });
    },

    async setTimeZone(tz) {
      timeZone = tz;
      derived = { ...derived, dailyGoalXp };
      await writePrefs(owner, { timeZone, dailyGoalXp });
      invalidate();
    },

    async setDailyGoal(xp) {
      dailyGoalXp = xp;
      derived = { ...derived, dailyGoalXp };
      await writePrefs(owner, { timeZone, dailyGoalXp });
      invalidate();
    },

    setSyncStatus(s) {
      remoteStatus = s;
      invalidate();
    },
  };
}
