import { doc, getDoc, runTransaction } from "firebase/firestore";
import type { DocumentData, Firestore, Transaction } from "firebase/firestore";
import { applyEvents } from "../learning/engine";
import type { EngineCtx } from "../learning/engine";
import { addDays } from "../learning/day";
import { emptyState } from "../learning/types";
import type { DayDoc, LearningEvent, LearningState } from "../learning/types";
import { markSynced, pending, quarantine } from "../local/queue";
import type { LearningStore } from "../local/store";
import { dayPath, learningPath } from "./paths";

// Firestore is reached only through `src/firebase/` and this module is itself loaded lazily
// (its static `firebase/firestore` import must not land in the main bundle).

export interface FlushResult {
  /** Events newly scored into Firestore. */
  applied: number;
  /** Events whose id was already in the remote day's eventIds (sent before, ack lost). */
  skippedDuplicates: number;
  /** Events too old for the rules' day window; removed from the queue, never written. */
  droppedTooOld: number;
  /** Events the server permanently rejected; moved to this device's quarantine, never retried. */
  quarantined: number;
}

export interface SyncDeps {
  db: Firestore;
  uid: string;
  store: LearningStore;
}

export interface Sync {
  flush(): Promise<FlushResult>;
  pull(): Promise<void>;
  /** Installs the triggers; returns stop(). */
  start(): () => void;
}

/** At most this many events per transaction (≤ 200 day docs + 1 learning doc < 500 writes). */
export const BATCH_SIZE = 200;
/** The rules accept day ids in [now − 800 d, now + 2 d]; stay a day inside the lower edge. */
export const MAX_AGE_DAYS = 799;
export const MAX_AHEAD_DAYS = 2;
export const FLUSH_EVERY_MS = 60_000;
/**
 * While sync is in "error" (every write rejected), background retries back off exponentially
 * from FLUSH_EVERY_MS up to this cap, so a tab left open can't burn the project's shared Spark
 * read quota. Going online, a new answer or "Try again" still flush immediately.
 */
export const ERROR_BACKOFF_MAX_MS = 60 * 60_000;
/**
 * Per-flush budget for poison handling (Spark read quota is shared by the whole project). When a
 * flush has quarantined this many events, or has seen this many rejected transactions, it stops:
 * the rest stay pending, the status is "error", and the next flush (or "Try again") resumes.
 * A real poison event costs about 2·log2(200) ≈ 16 rejected transactions, so a few such events
 * still sync in one flush, while a mass rejection costs at most ~60 transactions per flush.
 */
export const QUARANTINE_BUDGET_PER_FLUSH = 20;
export const REJECTED_TX_BUDGET_PER_FLUSH = 60;
export const FLUSH_AT_PENDING = 10;
const DEBOUNCE_MS = 300;

const STATE_KEYS = [
  "schemaVersion",
  "words",
  "bookmarks",
  "xpTotal",
  "streak",
  "activity",
  "matchingBest",
  "updatedAt",
] as const satisfies readonly (keyof LearningState)[];

const DAY_KEYS = [
  "day",
  "xp",
  "sessions",
  "answers",
  "wordDaily",
  "matchingWrong",
  "eventIds",
] as const satisfies readonly (keyof DayDoc)[];

const ZERO: FlushResult = { applied: 0, skippedDuplicates: 0, droppedTooOld: 0, quarantined: 0 };

/** Codes that retrying cannot fix: surface them as "error". Everything else is "offline". */
const FATAL_CODES = new Set(["permission-denied", "unauthenticated", "invalid-argument"]);

/**
 * Codes that, once the transaction's READS succeeded, can only mean the server refuses what this
 * batch writes (a rules validation, a reserved field name, a document over the size limit). The
 * reads need the same `isOwner` as the writes, so an account-level denial (unverified or signed
 * out) fails at the reads and is never blamed on the events. "unauthenticated" is always
 * account-level.
 */
const CONTENT_CODES = new Set(["permission-denied", "invalid-argument"]);

/**
 * The probe transaction (an unchanged rewrite of the current docs) was rejected too: the cause is
 * the account or the rules, not the events. Carries the Firestore code, so it reports as "error".
 */
class SystemicRejection extends Error {
  constructor(
    readonly code: string,
    readonly original: unknown,
  ) {
    super(`sync: writes are rejected for every event (${code}); nothing quarantined`);
  }
}

/** The flush spent its poison-handling budget: stop, keep the rest pending, report "error". */
class BudgetExhausted extends Error {
  readonly code = "budget-exhausted";
  constructor(what: string) {
    super(`sync: stopped after ${what}; the remaining events stay pending`);
  }
}

/** A batch the server permanently rejects because of its content: bisect it, quarantine singles. */
class BatchRejected extends Error {
  constructor(
    readonly code: string,
    readonly original: unknown,
  ) {
    super(`batch rejected: ${code}`);
  }
}

/**
 * Firestore rejects `undefined`; drop such keys (deeply) instead of writing them.
 * Chosen over `ignoreUndefinedProperties` so the guarantee holds for any Firestore instance.
 */
export function stripUndefined<T>(value: T): T {
  if (Array.isArray(value)) return value.map((v: unknown) => stripUndefined(v)) as T;
  if (value !== null && typeof value === "object") {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      if (v !== undefined) out[k] = stripUndefined(v);
    }
    return out as T;
  }
  return value;
}

function pick<K extends string>(src: Record<string, unknown>, keys: readonly K[]): Record<K, unknown> {
  const out = {} as Record<K, unknown>;
  for (const k of keys) if (src[k] !== undefined) out[k] = src[k];
  return out;
}

function emptyDay(day: string): DayDoc {
  return { day, xp: 0, sessions: 0, answers: 0, wordDaily: {}, matchingWrong: {}, eventIds: [] };
}

function toState(data: DocumentData | undefined): LearningState {
  return data ? ({ ...emptyState(), ...pick(data, STATE_KEYS) } as LearningState) : emptyState();
}

/** The DayDoc part of a remote day doc (its `events` history stays out of the engine). */
function toDay(day: string, data: DocumentData | undefined): DayDoc {
  return data ? ({ ...emptyDay(day), ...pick(data, DAY_KEYS), day } as DayDoc) : emptyDay(day);
}

function utcToday(now = Date.now()): string {
  return new Date(now).toISOString().slice(0, 10);
}

function errorCode(err: unknown): string {
  if (err && typeof err === "object" && "code" in err && typeof err.code === "string") return err.code;
  return "unknown";
}

interface BatchOutcome {
  applied: number;
  skipped: number;
  state: LearningState;
  days: Record<string, DayDoc>;
}

export function createSync({ db, uid, store }: SyncDeps): Sync {
  const learningRef = doc(db, learningPath(uid));
  const dayRef = (day: string) => doc(db, dayPath(uid, day));

  /**
   * One transaction: read learning + the batch's days (+ today), apply, write. Rejects with
   * BatchRejected when the failure is caused by the batch's content (see CONTENT_CODES); any
   * other error (network, account-level) passes through unchanged.
   */
  async function commitBatch(batch: LearningEvent[], today: string): Promise<BatchOutcome> {
    const days = [...new Set([...batch.map((e) => e.day), today])].sort();
    let readsOk = false;
    try {
      // The callback may run several times (contention); only the committed run's result is returned.
      return await runTransaction(db, async (tx) => {
        readsOk = false;
        const learnSnap = await tx.get(learningRef);
        const daySnaps = await Promise.all(days.map((d) => tx.get(dayRef(d))));
        readsOk = true;
        try {
          return applyAndWrite(tx, batch, days, learnSnap.data(), daySnaps.map((d) => d.data()));
        } catch (err) {
          // Thrown after the reads by our own code or by the SDK's write validation (e.g. a
          // reserved "__x__" field name): deterministic for this content; retrying cannot help.
          const code = errorCode(err);
          // An error without a Firestore code is our own (an engine bug): say so in the row's reason.
          throw new BatchRejected(code === "unknown" ? "client-error" : code, err);
        }
      });
    } catch (err) {
      if (err instanceof BatchRejected) throw err;
      const code = errorCode(err);
      if (readsOk && CONTENT_CODES.has(code)) throw new BatchRejected(code, err);
      throw err;
    }
  }

  /** The transaction body after the reads: apply the batch, queue the writes, return the outcome. */
  function applyAndWrite(
    tx: Transaction,
    batch: LearningEvent[],
    days: string[],
    learnData: DocumentData | undefined,
    dayData: (DocumentData | undefined)[],
  ): BatchOutcome {
    const ctxDays: Record<string, DayDoc> = {};
    const history: Record<string, unknown[]> = {};
    days.forEach((d, i) => {
      const data = dayData[i];
      ctxDays[d] = toDay(d, data);
      history[d] = Array.isArray(data?.events) ? (data.events as unknown[]) : [];
    });
    const ctx: EngineCtx = {
      state: toState(learnData),
      days: ctxDays,
      dailyGoalXp: store.getSnapshot().dailyGoalXp,
    };

    // applyEvents skips every id already in days[ev.day].eventIds: that is the dedupe.
    const next = applyEvents(ctx, batch).ctx;

    const byId = new Map(batch.map((e) => [e.id, e]));
    let applied = 0;
    for (const d of days) {
      const before = ctxDays[d]?.eventIds.length ?? 0;
      const after = next.days[d];
      if (!after || after.eventIds.length === before) continue;
      const added = after.eventIds.slice(before).map((id) => byId.get(id));
      applied += added.length;
      tx.set(
        dayRef(d),
        stripUndefined({ ...pick(after as unknown as Record<string, unknown>, DAY_KEYS), events: [...(history[d] ?? []), ...added] }),
      );
    }
    if (applied > 0) {
      tx.set(learningRef, stripUndefined(pick(next.state as unknown as Record<string, unknown>, STATE_KEYS)));
    }
    return { applied, skipped: batch.length - applied, state: next.state, days: next.days };
  }

  /**
   * One transaction that rewrites the CURRENT learning doc (and today's day doc, if it exists)
   * unchanged, i.e. a write that no event can have broken. If even this is rejected with a
   * FATAL code (or fails the SDK's validation), every event would be rejected: the problem is
   * account- or rules-level (or the remote doc is already invalid), so nothing may be quarantined.
   * A missing learning doc is probed by writing an empty state (what the first commit would
   * create anyway). Transient failures propagate as themselves ("offline").
   */
  async function probeWritable(today: string): Promise<void> {
    try {
      await runTransaction(db, async (tx) => {
        const learnSnap = await tx.get(learningRef);
        const daySnap = await tx.get(dayRef(today));
        // The same normalised shapes a real commit writes (toState/toDay + pick), so the probe
        // passes exactly when a commit of an innocent event would.
        tx.set(learningRef, stripUndefined(pick(toState(learnSnap.data()) as unknown as Record<string, unknown>, STATE_KEYS)));
        if (daySnap.exists()) {
          const data = daySnap.data();
          const events = Array.isArray(data.events) ? (data.events as unknown[]) : [];
          tx.set(dayRef(today), stripUndefined({ ...pick(toDay(today, data) as unknown as Record<string, unknown>, DAY_KEYS), events }));
        }
      });
    } catch (err) {
      const code = errorCode(err);
      if (FATAL_CODES.has(code)) throw new SystemicRejection(code, err);
      throw err;
    }
  }

  /** Mutable progress of one flush; earlier commits stay real when a later step throws. */
  interface FlushProgress {
    /** Set once the probe transaction succeeded in this flush (at most one probe per flush). */
    probed: boolean;
    /** Transactions rejected for their content in this flush (the bisection's failed nodes). */
    rejectedTx: number;
    result: FlushResult;
    /** The remote state after the latest committed transaction. */
    state: LearningState | null;
    seenDays: Record<string, DayDoc>;
  }

  /**
   * Commits `batch`. When the server rejects its content, bisects it (left half first, so events
   * still apply in queue order) down to single events and quarantines each single event that is
   * still rejected. A rejected single event leaves the pending queue at once, so it is never
   * retried in this flush (nor automatically later). Transactions: one per node of the bisection
   * tree, so at most 2n − 1 for a batch of n, about 2·k·log2(n) when k events are poisoned.
   * Network and account-level errors propagate and stop the flush (the events stay pending).
   */
  async function commitOrBisect(batch: LearningEvent[], today: string, p: FlushProgress): Promise<void> {
    let out: BatchOutcome;
    try {
      out = await commitBatch(batch, today);
    } catch (err) {
      if (!(err instanceof BatchRejected)) throw err;
      p.rejectedTx++;
      // Before anything is quarantined, prove that the account can write at all. Done at the
      // first rejection of the flush, so a systemic failure costs one probe and no bisection.
      if (!p.probed) {
        await probeWritable(today); // throws SystemicRejection: the flush stops, nothing quarantined
        p.probed = true;
      }
      if (p.rejectedTx >= REJECTED_TX_BUDGET_PER_FLUSH) throw new BudgetExhausted(`${p.rejectedTx} rejected transactions`);
      const [only] = batch;
      if (batch.length === 1 && only) {
        if (p.result.quarantined >= QUARANTINE_BUDGET_PER_FLUSH) throw new BudgetExhausted(`${p.result.quarantined} quarantined events`);
        console.warn(`sync: the server rejected event ${only.id} (${err.code}); kept on this device, not synced`, err.original);
        p.result.quarantined += await quarantine([only.id], uid, err.code);
        return;
      }
      const mid = Math.ceil(batch.length / 2);
      await commitOrBisect(batch.slice(0, mid), today, p);
      await commitOrBisect(batch.slice(mid), today, p);
      return;
    }
    // Only after the commit. Duplicates are already in Firestore, so they are synced too.
    // A crash before this line re-sends the batch, and the eventIds dedupe skips it.
    await markSynced(batch.map((e) => e.id));
    p.result.applied += out.applied;
    p.result.skippedDuplicates += out.skipped;
    p.state = out.state;
    Object.assign(p.seenDays, out.days);
  }

  /** Remote learning + today, as pull() reads them. Throws on failure. */
  async function readRemoteBase(): Promise<{ state: LearningState; days: Record<string, DayDoc> }> {
    const today = store.getSnapshot().today;
    const [learnSnap, daySnap] = await Promise.all([getDoc(learningRef), getDoc(dayRef(today))]);
    return { state: toState(learnSnap.data()), days: { [today]: toDay(today, daySnap.data()) } };
  }

  /**
   * Brings the store up to date after a flush. With a commit, the committed remote state is the
   * new base. Without one, a flush that still changed the queue (dropped or quarantined events)
   * must refresh the counts, or pendingCount stays high and the 60 s interval keeps re-flushing.
   * After a quarantine (when `online`) the remote base is re-read too, so the rejected events'
   * local effect leaves the display; if that read fails, only the counts are refreshed.
   */
  async function settle(p: FlushProgress, online: boolean): Promise<void> {
    if (p.state) {
      await store.setBase({ state: p.state, days: p.seenDays });
      return;
    }
    if (online && p.result.quarantined > 0) {
      try {
        await store.setBase(await readRemoteBase());
        return;
      } catch {
        // fall through to the local refresh
      }
    }
    if (p.result.quarantined > 0 || p.result.droppedTooOld > 0) await store.refreshCounts();
  }

  async function doFlush(): Promise<FlushResult> {
    const p: FlushProgress = { probed: false, rejectedTx: 0, result: { ...ZERO }, state: null, seenDays: {} };
    if (typeof navigator !== "undefined" && navigator.onLine === false) {
      store.setSyncStatus("offline");
      return p.result;
    }
    let warned = false;
    try {
      for (;;) {
        const nowDay = utcToday();
        const oldest = addDays(nowDay, -MAX_AGE_DAYS);
        const newest = addDays(nowDay, MAX_AHEAD_DAYS);
        const queued = await pending(uid);

        const tooOld = queued.filter((e) => e.day < oldest);
        if (tooOld.length > 0) {
          if (!warned) {
            console.warn(`sync: dropping ${tooOld.length} event(s) dated before ${oldest}; they cannot be stored`);
            warned = true;
          }
          await markSynced(tooOld.map((e) => e.id));
          p.result.droppedTooOld += tooOld.length;
        }
        // Future-dated events (device clock ahead) stay queued until their day is in range.
        const ready = queued.filter((e) => e.day >= oldest && e.day <= newest);
        if (ready.length === 0) break;

        // Unless an error propagates, every event of the batch leaves the pending queue here
        // (synced or quarantined), so the loop always makes progress.
        await commitOrBisect(ready.slice(0, BATCH_SIZE), store.getSnapshot().today, p);
      }
      await settle(p, true);
      store.setSyncStatus(store.getSnapshot().pendingCount > 0 ? "pending" : "synced");
      return p.result;
    } catch (err) {
      reportFailure(err, "flush");
      // Partial progress (earlier commits, drops, quarantines) is real: report it.
      await settle(p, false).catch(() => undefined);
      return { ...p.result };
    }
  }

  function reportFailure(err: unknown, what: string): void {
    const code = errorCode(err);
    if (FATAL_CODES.has(code) || err instanceof BudgetExhausted) {
      // One log per failed flush (a SystemicRejection carries the probe's original error).
      console.error(`sync: ${what} failed: ${code}`, err instanceof SystemicRejection ? err.original : err);
      store.setSyncStatus("error");
    } else {
      store.setSyncStatus("offline");
    }
  }

  async function doPull(): Promise<void> {
    try {
      const today = store.getSnapshot().today;
      const [learnSnap, daySnap] = await Promise.all([getDoc(learningRef), getDoc(dayRef(today))]);
      await store.setBase({
        state: toState(learnSnap.data()),
        days: { [today]: toDay(today, daySnap.data()) },
      });
    } catch (err) {
      reportFailure(err, "pull");
    }
  }

  // Flushes and pulls run one at a time. A flush requested while another one waits to run
  // joins it, so a burst of triggers while a flush runs causes exactly one more flush.
  let tail: Promise<unknown> = Promise.resolve();
  let queuedFlush: Promise<FlushResult> | null = null;

  function enqueueRun<T>(fn: () => Promise<T>): Promise<T> {
    const run = tail.then(fn, fn);
    tail = run.catch(() => undefined);
    return run;
  }

  function flush(): Promise<FlushResult> {
    if (queuedFlush) return queuedFlush;
    const run: Promise<FlushResult> = enqueueRun(() => {
      if (queuedFlush === run) queuedFlush = null;
      return doFlush();
    });
    queuedFlush = run;
    return run;
  }

  function pull(): Promise<void> {
    return enqueueRun(doPull);
  }

  function start(): () => void {
    let stopped = false;
    let debounce: ReturnType<typeof setTimeout> | undefined;
    const trigger = (): void => {
      if (stopped || debounce !== undefined) return;
      debounce = setTimeout(() => {
        debounce = undefined;
        if (!stopped) void flush().then(noteOutcome, noteOutcome);
      }, DEBOUNCE_MS);
    };

    // Background back-off (ERROR_BACKOFF_MAX_MS): consecutive "error" flushes push the next
    // interval retry out; any other outcome resets it.
    let errorStreak = 0;
    let retryAt = 0;
    const noteOutcome = (): void => {
      if (store.getSnapshot().syncStatus === "error") {
        errorStreak += 1;
        retryAt = Date.now() + Math.min(FLUSH_EVERY_MS * 2 ** (errorStreak - 1), ERROR_BACKOFF_MAX_MS);
      } else {
        errorStreak = 0;
        retryAt = 0;
      }
    };

    void pull()
      .then(() => (stopped ? undefined : flush()))
      .then(noteOutcome, noteOutcome);

    const onOnline = (): void => {
      errorStreak = 0;
      retryAt = 0;
      trigger();
    };
    // Best effort only: correctness never depends on this request completing.
    const onVisibility = (): void => {
      if (!stopped && document.visibilityState === "hidden") void flush();
    };
    if (typeof window !== "undefined") window.addEventListener("online", onOnline);
    if (typeof document !== "undefined") document.addEventListener("visibilitychange", onVisibility);

    const interval = setInterval(() => {
      if (store.getSnapshot().pendingCount > 0 && Date.now() >= retryAt) trigger();
    }, FLUSH_EVERY_MS);

    let lastCount = store.getSnapshot().pendingCount;
    const unsubscribe = store.subscribe(() => {
      const count = store.getSnapshot().pendingCount;
      const grew = count > lastCount;
      lastCount = count;
      if (!grew || stopped) return;
      if (count >= FLUSH_AT_PENDING) {
        trigger();
        return;
      }
      // Session end: the newest pending event is a session event.
      void pending(uid)
        .then((list) => {
          if (list[list.length - 1]?.kind === "session") trigger();
        })
        .catch(() => undefined);
    });

    return () => {
      stopped = true;
      if (debounce !== undefined) clearTimeout(debounce);
      debounce = undefined;
      clearInterval(interval);
      unsubscribe();
      if (typeof window !== "undefined") window.removeEventListener("online", onOnline);
      if (typeof document !== "undefined") document.removeEventListener("visibilitychange", onVisibility);
    };
  }

  return { flush, pull, start };
}
