import { useCallback, useEffect, useRef, useState } from "react";
import { useAuth } from "../../auth/AuthProvider";
import { getFirebase } from "../../firebase/app";
import { useLearningStore } from "../../local/LearningProvider";
import type { Prefs } from "../../local/store";

const loadProfile = () => import("../../firebase/profile");

export interface RemoteProfile {
  /** When the time zone last changed (server ms), or null. */
  timezoneChangedAt: number | null;
  displayName: string | null;
}

export class TimeZoneLockedError extends Error {
  constructor(cause?: unknown) {
    super("time zone changed less than 24 hours ago", cause === undefined ? undefined : { cause });
    this.name = "TimeZoneLockedError";
  }
}

export interface SaveOptions {
  displayName?: string;
  timezoneChanged?: boolean;
}

async function readRemote(uid: string): Promise<RemoteProfile | null> {
  const fb = await getFirebase();
  if (!fb) return null;
  const { readProfileWithStamp } = await loadProfile();
  const res = await readProfileWithStamp(fb.db, uid);
  return res ? { timezoneChangedAt: res.timezoneChangedAt, displayName: res.profile.displayName ?? null } : null;
}

function code(err: unknown): string {
  return err && typeof err === "object" && "code" in err && typeof err.code === "string" ? err.code : "";
}

/**
 * Settings persistence. A verified account writes the FULL profile to Firestore first (the rules
 * need every required key; the zone change is stamped with the server time), then applies the
 * change to this device's prefs. A guest (or an unverified account, which cannot write) saves the
 * prefs locally only. Saves run one at a time, in order.
 */
export function useSettingsSaver() {
  const store = useLearningStore();
  const auth = useAuth();
  const uid = auth.status === "signed-in" && auth.verified ? (auth.user?.uid ?? null) : null;
  const [remote, setRemote] = useState<{ uid: string; profile: RemoteProfile } | null>(null);
  const chain = useRef<Promise<unknown>>(Promise.resolve());

  const refresh = useCallback(async () => {
    if (!uid) return;
    const p = await readRemote(uid);
    if (p) setRemote({ uid, profile: p });
  }, [uid]);

  useEffect(() => {
    if (!uid) return;
    let alive = true;
    readRemote(uid)
      .then((p) => {
        if (alive && p) setRemote({ uid, profile: p });
      })
      .catch((err: unknown) => console.warn("settings: profile read failed", err));
    return () => {
      alive = false;
    };
  }, [uid]);

  const profile = remote && remote.uid === uid ? remote.profile : null;

  const save = useCallback(
    (patch: Partial<Prefs>, opts: SaveOptions = {}): Promise<void> => {
      const run = async () => {
        if (uid) {
          const fb = await getFirebase();
          if (!fb) throw new Error("firebase unavailable");
          const { saveProfile } = await loadProfile();
          const next = { ...store.getSnapshot(), ...patch };
          const displayName = opts.displayName ?? profile?.displayName ?? auth.user?.displayName ?? null;
          try {
            await saveProfile(
              fb.db,
              uid,
              { displayName, uiLanguage: next.uiLanguage, translationLanguage: next.translationLanguage, timezone: next.timeZone, dailyGoalXp: next.dailyGoalXp },
              { timezoneChanged: !!opts.timezoneChanged },
            );
          } catch (err) {
            if (opts.timezoneChanged && code(err) === "permission-denied") {
              await refresh().catch(() => undefined);
              throw new TimeZoneLockedError(err);
            }
            throw err;
          }
          if (opts.timezoneChanged || opts.displayName !== undefined) {
            setRemote({
              uid,
              profile: {
                timezoneChangedAt: opts.timezoneChanged ? Date.now() : (profile?.timezoneChangedAt ?? null),
                displayName: opts.displayName ?? profile?.displayName ?? null,
              },
            });
            // The server's stamp is the truth; read it back.
            if (opts.timezoneChanged) void refresh().catch(() => undefined);
          }
        }
        if (Object.keys(patch).length > 0) await store.setPrefs(patch);
      };
      const p = chain.current.then(run, run);
      chain.current = p.catch(() => undefined);
      return p;
    },
    [uid, store, profile, auth.user?.displayName, refresh],
  );

  return { save, profile, account: uid !== null, loading: uid !== null && profile === null };
}
