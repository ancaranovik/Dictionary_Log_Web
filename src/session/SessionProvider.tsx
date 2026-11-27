import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import type { ReactNode } from "react";
import { useAuth } from "../auth/AuthProvider";
import { getFirebase } from "../firebase/app";
import { isVerified, reloadUser } from "../firebase/auth";
import type { FlushResult } from "../firebase/sync";
import type { LearningStore, TranslationLanguage, UiLanguage } from "../local/store";
import { getPendingDeletion } from "../local/wipe";

export interface OnboardingValues {
  uiLanguage: UiLanguage;
  translationLanguage: TranslationLanguage;
  timeZone: string;
  dailyGoalXp: number;
}

export interface SessionApi {
  /** Signed in, verified, and users/{uid} does not exist yet. */
  needsOnboarding: boolean;
  /** Guest events wait for the learner's answer (the account already has progress). */
  merge: { count: number } | null;
  resolveMerge(decision: "add" | "discard"): Promise<void>;
  completeOnboarding(values: OnboardingValues): Promise<void>;
  /** Reloads the user; true once the email is verified (sync then starts by itself). */
  checkVerified(): Promise<boolean>;
  /** An account deletion of this account started on this browser and did not finish. */
  pendingDeletion: boolean;
  /** Re-authenticates (password, or Google popup when omitted) and deletes the account completely. */
  deleteAccount(password?: string): Promise<void>;
  /** Finishes an interrupted deletion; `password`/`reauth` when deleting the auth user needs a fresh sign-in. */
  resumeDeletion(opts?: { password?: string; reauth?: boolean }): Promise<void>;
  /** Sends pending events now (after an import). No-op for a guest. */
  syncNow(): Promise<void>;
}

const NOOP: SessionApi = {
  needsOnboarding: false,
  merge: null,
  resolveMerge: () => Promise.resolve(),
  completeOnboarding: () => Promise.resolve(),
  checkVerified: () => Promise.resolve(false),
  pendingDeletion: false,
  deleteAccount: () => Promise.reject(new Error("not signed in")),
  resumeDeletion: () => Promise.resolve(),
  syncNow: () => Promise.resolve(),
};

const SessionContext = createContext<SessionApi>(NOOP);

export function useSession(): SessionApi {
  return useContext(SessionContext);
}

// Firestore code is loaded on demand: none of it may land in the main bundle.
const loadSync = () => import("../firebase/sync");
const loadImport = () => import("../firebase/guestImport");
const loadProfile = () => import("../firebase/profile");
const loadDelete = () => import("../firebase/deleteAccount");

/**
 * Wires the signed-in account to Firestore. `store` must belong to `owner`; nothing runs until
 * the store of the signed-in uid is mounted, so two owners are never mixed.
 * - Unverified email: no sync (the rules would reject it); status "unverified".
 * - Verified: read the profile (missing → onboarding; present → its prefs win on this device),
 *   start the sync, and import this browser's guest progress (asking first when the account
 *   already has progress).
 */
export function SessionProvider({ store, owner, children }: { store: LearningStore; owner: string; children: ReactNode }) {
  const auth = useAuth();
  const uid = auth.status === "signed-in" ? auth.user?.uid : undefined;
  const active = uid !== undefined && uid === owner;
  // State is tagged with the account it belongs to, so a stale answer never leaks to another one.
  const key = active && auth.verified ? owner : null;
  const [onboardFor, setOnboardFor] = useState<string | null>(null);
  const [mergeState, setMergeState] = useState<{ key: string; count: number } | null>(null);
  const needsOnboarding = key !== null && onboardFor === key;
  const merge = useMemo(() => (mergeState && mergeState.key === key ? { count: mergeState.count } : null), [mergeState, key]);
  const flushRef = useRef<(() => Promise<FlushResult>) | null>(null);
  const stopRef = useRef<(() => void) | null>(null);
  const [deletingFor, setDeletingFor] = useState<string | null>(null);
  const pendingDeletion = active && deletingFor === owner;

  useEffect(() => {
    if (!active) return;
    let alive = true;
    let stop: (() => void) | null = null;
    void (async () => {
      // An interrupted account deletion comes first: no sync (it would re-create the docs), no
      // onboarding (the profile may already be gone). SessionGate asks to finish it.
      const marker = await getPendingDeletion().catch(() => null);
      if (!alive) return;
      if (marker === owner) {
        setDeletingFor(owner);
        return;
      }
      if (!auth.verified) {
        store.setSyncStatus("unverified");
        return;
      }
      const fb = await getFirebase();
      if (!fb || !alive) return;
      const [{ createSync }, { importGuestProgress }, profileM] = await Promise.all([loadSync(), loadImport(), loadProfile()]);
      if (!alive) return;
      const sync = createSync({ db: fb.db, uid: owner, store });
      flushRef.current = sync.flush;
      stop = sync.start();
      stopRef.current = stop;

      try {
        const profile = await profileM.readProfile(fb.db, owner);
        if (!alive) return;
        setOnboardFor(profile ? null : owner);
        if (profile) await store.setPrefs(profileM.profileToPrefs(profile)).catch(() => undefined);
      } catch (err) {
        console.warn("profile read failed; will retry on the next sign-in", err);
      }

      if (!alive) return; // signed out or switched while the profile was read
      try {
        const res = await importGuestProgress({ db: fb.db, uid: owner, store, decision: "auto", flush: sync.flush });
        if (alive) setMergeState(res.kind === "ask" ? { key: owner, count: res.count } : null);
      } catch (err) {
        console.warn("guest import check failed; guest progress stays on this device", err);
      }
    })().catch((err: unknown) => console.warn("sync start failed", err));
    return () => {
      alive = false;
      flushRef.current = null;
      stopRef.current = null;
      stop?.();
    };
  }, [active, auth.verified, owner, store]);

  const resolveMerge = useCallback(
    async (decision: "add" | "discard") => {
      const fb = await getFirebase();
      if (!fb) throw new Error("firebase unavailable");
      const { importGuestProgress } = await loadImport();
      await importGuestProgress({ db: fb.db, uid: owner, store, decision, flush: flushRef.current ?? undefined });
      setMergeState(null);
    },
    [owner, store],
  );

  const completeOnboarding = useCallback(
    async (v: OnboardingValues) => {
      const fb = await getFirebase();
      if (!fb || !active) throw new Error("not signed in");
      const { createProfile } = await loadProfile();
      await createProfile(fb.db, owner, {
        displayName: auth.user?.displayName,
        uiLanguage: v.uiLanguage,
        translationLanguage: v.translationLanguage,
        timezone: v.timeZone,
        dailyGoalXp: v.dailyGoalXp,
      });
      await store.setPrefs({ ...v, languageChosen: true });
      setOnboardFor(null);
    },
    [active, auth.user?.displayName, owner, store],
  );

  const checkVerified = useCallback(async () => isVerified(await reloadUser()), []);

  /** Stops the sync for good (its queue rows are already deleted) and waits for a flush in flight. */
  const quiesce = useCallback(async () => {
    stopRef.current?.();
    stopRef.current = null;
    await flushRef.current?.().catch(() => undefined);
  }, []);

  const deleteAccount = useCallback(
    async (password?: string) => {
      if (!active) throw new Error("not signed in");
      const fb = await getFirebase();
      if (!fb) throw new Error("firebase unavailable");
      const m = await loadDelete();
      try {
        await m.deleteAccount({ password, quiesce, handles: fb });
      } catch (err) {
        // Failed after the marker was written: the resume prompt takes over.
        if (await m.hasPendingDeletion(owner).catch(() => false)) setDeletingFor(owner);
        throw err;
      }
    },
    [active, owner, quiesce],
  );

  const resumeDeletion = useCallback(
    async (opts: { password?: string; reauth?: boolean } = {}) => {
      const fb = await getFirebase();
      if (!fb) throw new Error("firebase unavailable");
      const m = await loadDelete();
      const res = await m.resumePendingDeletion({ uid: owner, quiesce, handles: fb, ...opts });
      if (res === "none") setDeletingFor(null);
    },
    [owner, quiesce],
  );

  const syncNow = useCallback(async () => {
    await flushRef.current?.();
  }, []);

  const api = useMemo<SessionApi>(
    () => ({ needsOnboarding, merge, resolveMerge, completeOnboarding, checkVerified, pendingDeletion, deleteAccount, resumeDeletion, syncNow }),
    [needsOnboarding, merge, resolveMerge, completeOnboarding, checkVerified, pendingDeletion, deleteAccount, resumeDeletion, syncNow],
  );
  return <SessionContext.Provider value={api}>{children}</SessionContext.Provider>;
}
