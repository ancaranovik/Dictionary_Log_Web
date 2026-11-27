import {
  EmailAuthProvider,
  GoogleAuthProvider,
  deleteUser,
  reauthenticateWithCredential,
  reauthenticateWithPopup,
} from "firebase/auth";
import type { Auth, User } from "firebase/auth";
import { collection, deleteDoc, doc, getDocFromServer, getDocsFromServer, limit, query, writeBatch } from "firebase/firestore";
import type { Firestore } from "firebase/firestore";
import { clearOwnerData, clearPendingDeletion, deleteOwnerEvents, getPendingDeletion, setPendingDeletion } from "../local/wipe";
import { AuthError, mapAuthError } from "./authErrors";
import { daysPath, learningPath, profilePath } from "./paths";

// Loaded lazily (static firebase/* imports), like sync.ts.

/** Firestore allows 500 writes per batch; stay well under it. */
export const DELETE_BATCH = 400;

export interface Handles {
  auth: Auth;
  db: Firestore;
}

export interface PurgeOptions {
  batchSize?: number;
  /** Called after each committed batch (tests use it to simulate an interruption). */
  onBatch?: (deleted: number) => void;
}

export interface DeleteOptions {
  /** Email accounts re-authenticate with their password; Google accounts with a popup. */
  password?: string;
  handles: Handles;
  /** Waits until the running sync has nothing in flight (its queue rows are already gone). */
  quiesce?: () => Promise<unknown>;
  /** Replaces the Firestore purge (tests). */
  purge?: (db: Firestore, uid: string) => Promise<void>;
}

function firestoreCode(err: unknown): string {
  return err && typeof err === "object" && "code" in err && typeof err.code === "string" ? err.code : "";
}

/**
 * Server reads only (never the offline cache, which could look empty and leave orphaned day docs).
 * Without a connection the deletion stops with AuthError("network") and nothing is deleted.
 */
async function fromServer<T>(read: () => Promise<T>): Promise<T> {
  try {
    return await read();
  } catch (err) {
    const code = firestoreCode(err);
    if (code === "permission-denied" || code === "unauthenticated") throw err;
    throw new AuthError("network", err);
  }
}

/** Deletes days/* (≤ 400 per batch, querying the SERVER again until none are left), then learning, then the profile. */
export async function purgeRemote(db: Firestore, uid: string, opts: PurgeOptions = {}): Promise<void> {
  const size = opts.batchSize ?? DELETE_BATCH;
  for (;;) {
    const snap = await fromServer(() => getDocsFromServer(query(collection(db, daysPath(uid)), limit(size))));
    if (snap.empty) break;
    const batch = writeBatch(db);
    for (const d of snap.docs) batch.delete(d.ref);
    await batch.commit();
    opts.onBatch?.(snap.size);
  }
  await deleteDoc(doc(db, learningPath(uid)));
  await deleteDoc(doc(db, profilePath(uid)));
}

/** True for a Google account (re-authenticates with a popup, not a password). */
export function usesGoogle(user: Pick<User, "providerData">): boolean {
  const ids = user.providerData.map((p) => p.providerId);
  return ids.includes("google.com") && !ids.includes("password");
}

async function reauthenticate(user: User, password?: string): Promise<void> {
  try {
    if (usesGoogle(user)) {
      await reauthenticateWithPopup(user, new GoogleAuthProvider());
      return;
    }
    if (!user.email) throw new AuthError("unknown");
    if (!password) throw new AuthError("password-required");
    await reauthenticateWithCredential(user, EmailAuthProvider.credential(user.email, password));
  } catch (err) {
    throw mapAuthError(err);
  }
}

/** Steps 3–5, shared by a fresh deletion and a resumed one. The marker must already be written. */
/**
 * The rules' isOwner test (email_verified, or a Google sign-in) on a FRESH token: a cached one may
 * predate the verification. Offline, the refresh fails as AuthError("network").
 */
export async function verifiedNow(user: Pick<User, "getIdTokenResult">): Promise<boolean> {
  let claims: Record<string, unknown>;
  try {
    ({ claims } = await user.getIdTokenResult(true));
  } catch (err) {
    throw mapAuthError(err);
  }
  const provider = (claims.firebase as { sign_in_provider?: unknown } | undefined)?.sign_in_provider;
  return claims.email_verified === true || provider === "google.com";
}

async function finish(h: Handles, user: User, opts: DeleteOptions, verifiedKnown?: boolean): Promise<void> {
  const uid = user.uid;
  // Queued events would be re-sent by the sync and re-create the docs: drop them first, then let
  // any flush already in flight settle before the purge.
  await deleteOwnerEvents(uid);
  await opts.quiesce?.();
  // An unverified email account can't have written anything (the rules require verification).
  // A fresh token: on resume the cached one may predate the email verification.
  const verified = verifiedKnown ?? (await verifiedNow(user));
  if (verified) await (opts.purge ?? purgeRemote)(h.db, uid);
  try {
    await deleteUser(user);
  } catch (err) {
    throw mapAuthError(err); // "requires-recent-login": the marker stays; re-authenticate and resume
  }
  // From here only local data is left: the next start wipes it even with nobody signed in.
  await setPendingDeletion(uid, "auth-deleted");
  await clearOwnerData(uid);
  await clearPendingDeletion();
}

/**
 * Deletes the signed-in account completely:
 * 1. re-authenticate (password, or a Google popup);
 * 2. write the resume marker `meta:pendingDeletion = uid` in IndexedDB;
 * 3. delete days/* in batches, then state/learning, then users/{uid};
 * 4. delete the auth user (this signs out);
 * 5. clear everything this browser holds for the uid, then remove the marker.
 * Interrupted after step 2, the next start finishes it (resumePendingDeletion).
 */
export async function deleteAccount(opts: DeleteOptions): Promise<void> {
  const h = opts.handles;
  const user = h.auth.currentUser;
  if (!user) throw new AuthError("unavailable");
  await reauthenticate(user, opts.password);
  // Offline? Stop before anything changes: no marker, no deleted queue rows, no partial purge.
  // An unverified email account can't read or write Firestore (the rules) and so has no remote data:
  // it skips the preflight and the purge, and goes straight to deleteUser and the local wipe.
  const verified = await verifiedNow(user);
  if (verified) await fromServer(() => getDocFromServer(doc(h.db, profilePath(user.uid))));
  await setPendingDeletion(user.uid);
  await finish(h, user, opts, verified);
}

export type ResumeResult = "none" | "deleted";

/**
 * At start, signed in as `uid`: finishes a deletion that was interrupted. Without a password it
 * tries as is (the Firestore purge needs no recent login); when deleting the auth user needs one,
 * it throws AuthError("requires-recent-login") and the UI asks the learner to sign in again,
 * then calls this with the password (or with `reauth: true` for Google).
 */
export async function resumePendingDeletion(
  opts: DeleteOptions & { uid: string; reauth?: boolean },
): Promise<ResumeResult> {
  if ((await getPendingDeletion()) !== opts.uid) return "none";
  const h = opts.handles;
  const user = h.auth.currentUser;
  if (!user || user.uid !== opts.uid) return "none";
  if (opts.password !== undefined || opts.reauth) await reauthenticate(user, opts.password);
  await finish(h, user, opts);
  return "deleted";
}

/** True when this browser has an unfinished deletion of `uid`. */
export async function hasPendingDeletion(uid: string): Promise<boolean> {
  return (await getPendingDeletion()) === uid;
}
