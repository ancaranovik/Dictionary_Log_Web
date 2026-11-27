import { useCallback, useEffect, useMemo, useState } from "react";
import { useAuth } from "../../auth/AuthProvider";
import { getFirebase } from "../../firebase/app";
import { useLearningStore } from "../../local/LearningProvider";
import type { Prefs } from "../../local/store";
import { createSettingsSaver } from "./settingsSaver";

export { TimeZoneLockedError, TimeZoneOfflineError } from "./settingsSaver";

const loadProfile = () => import("../../firebase/profile");

export interface RemoteProfile {
  /** When the time zone last changed (server ms), or null. */
  timezoneChangedAt: number | null;
  displayName: string | null;
}

async function readRemote(uid: string): Promise<RemoteProfile | null> {
  const fb = await getFirebase();
  if (!fb) throw new Error("firebase unavailable");
  const { readProfileWithStamp } = await loadProfile();
  const res = await readProfileWithStamp(fb.db, uid);
  return res ? { timezoneChangedAt: res.timezoneChangedAt, displayName: res.profile.displayName ?? null } : null;
}

type RemoteState = { uid: string; profile: RemoteProfile | null; error: boolean };

/**
 * Settings persistence. A verified account goes through createSettingsSaver (optimistic local
 * prefs + a bounded profile write; transactional, non-optimistic zone changes). A guest, or an
 * unverified account (the rules refuse its writes), saves the prefs locally only.
 */
export function useSettingsSaver() {
  const store = useLearningStore();
  const auth = useAuth();
  const uid = auth.status === "signed-in" && auth.verified ? (auth.user?.uid ?? null) : null;
  const [remote, setRemote] = useState<RemoteState | null>(null);
  const [reload, setReload] = useState(0);

  useEffect(() => {
    if (!uid) return;
    let alive = true;
    readRemote(uid)
      .then((profile) => {
        if (alive) setRemote({ uid, profile, error: false });
      })
      .catch((err: unknown) => {
        console.warn("settings: profile read failed", err);
        if (alive) setRemote({ uid, profile: null, error: true });
      });
    return () => {
      alive = false;
    };
  }, [uid, reload]);

  const mine = remote && remote.uid === uid ? remote : null;
  const profile = mine?.profile ?? null;
  const loadError = mine?.error ?? false;

  const retry = useCallback(() => setReload((n) => n + 1), []);

  const saver = useMemo(() => {
    if (!uid) return null;
    return createSettingsSaver({
      store,
      async writeProfile(p, opts) {
        const fb = await getFirebase();
        if (!fb) throw new Error("firebase unavailable");
        const { saveProfile } = await loadProfile();
        await saveProfile(fb.db, uid, p, opts);
      },
      onZoneCommitted: () => setReload((n) => n + 1), // the server's stamp is the truth
    });
  }, [uid, store]);

  // The saver holds the latest known name (M5): the remote profile's, else the auth profile's.
  const knownName = profile?.displayName ?? auth.user?.displayName ?? null;
  useEffect(() => {
    saver?.setKnownName(knownName);
  }, [saver, knownName]);

  /** Resolves "saved", or "pending" when the account write waits for a connection. */
  const save = useCallback(
    async (patch: Partial<Prefs>, opts: { displayName?: string } = {}): Promise<"saved" | "pending"> => {
      if (!saver) {
        if (Object.keys(patch).length > 0) await store.setPrefs(patch);
        return "saved";
      }
      return saver.save(patch, opts);
    },
    [saver, store],
  );

  const changeTimeZone = useCallback(
    async (tz: string): Promise<void> => {
      if (!saver) {
        await store.setPrefs({ timeZone: tz });
        return;
      }
      await saver.changeTimeZone(tz);
    },
    [saver, store],
  );

  return {
    save,
    changeTimeZone,
    profile,
    account: uid !== null,
    loading: uid !== null && mine === null,
    loadError: uid !== null && loadError,
    retry,
  };
}
