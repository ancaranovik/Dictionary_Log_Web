import type { LearningStore, Prefs, TranslationLanguage, UiLanguage } from "../../local/store";

/** What a profile write needs (the FULL profile: the rules want every required key). */
export interface ProfileWrite {
  displayName: string | null;
  uiLanguage: UiLanguage;
  translationLanguage: TranslationLanguage;
  timezone: string;
  dailyGoalXp: number;
}

export interface SaverDeps {
  store: Pick<LearningStore, "getSnapshot" | "setPrefs">;
  /**
   * Writes the profile; resolves on the server's ack. `timezoneChanged` writes must never be queued
   * offline (a transaction): they either commit with the server's time or fail.
   */
  writeProfile(p: ProfileWrite, opts: { timezoneChanged: boolean }): Promise<void>;
  /** The display name known when the saver is made; later updates go through setKnownName(). */
  displayName?: string | null;
  /** After a time-zone change committed (possibly late): re-read the server's stamp. */
  onZoneCommitted?(): void;
  timeoutMs?: number;
}

export const SAVE_TIMEOUT_MS = 8000;

export class TimeZoneLockedError extends Error {
  constructor(cause?: unknown) {
    super("time zone changed less than 24 hours ago", cause === undefined ? undefined : { cause });
    this.name = "TimeZoneLockedError";
  }
}

/** The zone change could not reach the server in time; nothing changed on this device. */
export class TimeZoneOfflineError extends Error {
  constructor(cause?: unknown) {
    super("time zone change needs a connection", cause === undefined ? undefined : { cause });
    this.name = "TimeZoneOfflineError";
  }
}

const TIMEOUT = Symbol("timeout");

function withTimeout<T>(p: Promise<T>, ms: number): Promise<T | typeof TIMEOUT> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const t = new Promise<typeof TIMEOUT>((resolve) => {
    timer = setTimeout(() => resolve(TIMEOUT), ms);
  });
  return Promise.race([p, t]).finally(() => clearTimeout(timer));
}

function code(err: unknown): string {
  return err && typeof err === "object" && "code" in err && typeof err.code === "string" ? err.code : "";
}

/**
 * Settings persistence for a verified account.
 *
 * - Ordinary fields (goal, languages, name) apply to this device at once, then the profile write
 *   runs. If the server doesn't answer within `timeoutMs` the save reports "pending": Firestore keeps
 *   the write queued and sends it when the connection returns. Later saves are never blocked.
 * - A time-zone change is NOT optimistic. It is a transaction (never queued offline) stamped with
 *   the server time, and only a committed change reaches this device's prefs. So the 24 h rule and
 *   the device can never disagree: a timeout reports TimeZoneOfflineError and leaves the zone as
 *   it was; if the transaction still commits later, the zone is applied then.
 */
export function createSettingsSaver(deps: SaverDeps) {
  const timeoutMs = deps.timeoutMs ?? SAVE_TIMEOUT_MS;
  /** A zone change still in flight: ordinary writes wait for it (bounded), so they carry the new zone. */
  let zoneInFlight: Promise<unknown> | null = null;
  let zoneGeneration = 0;
  /** The latest known display name: read at each write, never a stale closure. */
  let knownName: string | null = deps.displayName ?? null;

  const full = (prefs: Prefs, displayName: string | null): ProfileWrite => ({
    displayName,
    uiLanguage: prefs.uiLanguage,
    translationLanguage: prefs.translationLanguage,
    timezone: prefs.timeZone,
    dailyGoalXp: prefs.dailyGoalXp,
  });

  async function save(patch: Partial<Prefs>, opts: { displayName?: string } = {}): Promise<"saved" | "pending"> {
    if (Object.keys(patch).length > 0) await deps.store.setPrefs(patch); // optimistic, this device
    if (zoneInFlight) await withTimeout(zoneInFlight.catch(() => undefined), timeoutMs);
    if (opts.displayName !== undefined) knownName = opts.displayName;
    const write = deps.writeProfile(full(deps.store.getSnapshot(), knownName), { timezoneChanged: false });
    write.catch((err: unknown) => console.warn("settings: profile write failed", err));
    const res = await withTimeout(write, timeoutMs);
    return res === TIMEOUT ? "pending" : "saved";
  }

  async function changeTimeZone(tz: string): Promise<void> {
    const gen = ++zoneGeneration;
    const write = deps.writeProfile({ ...full(deps.store.getSnapshot(), knownName), timezone: tz }, { timezoneChanged: true });
    const applied = write.then(async () => {
      // Late or not, a committed change wins on this device (unless a newer change superseded it).
      if (gen === zoneGeneration) await deps.store.setPrefs({ timeZone: tz });
      deps.onZoneCommitted?.();
    });
    zoneInFlight = applied;
    void applied.catch(() => undefined).finally(() => {
      if (zoneInFlight === applied) zoneInFlight = null;
    });
    let res: unknown;
    try {
      res = await withTimeout(applied, timeoutMs);
    } catch (err) {
      if (code(err) === "permission-denied") throw new TimeZoneLockedError(err);
      throw new TimeZoneOfflineError(err);
    }
    if (res === TIMEOUT) throw new TimeZoneOfflineError();
  }

  return {
    save,
    changeTimeZone,
    setKnownName(name: string | null) {
      knownName = name;
    },
  };
}
