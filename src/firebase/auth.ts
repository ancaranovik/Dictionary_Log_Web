import type { User } from "firebase/auth";
import { getFirebase } from "./app";
import { AuthError, mapAuthError } from "./authErrors";

// Every Firebase import here is dynamic, so this module may be imported statically by the UI
// without pulling the SDK into the main bundle.

export { AuthError, authErrorKey } from "./authErrors";
export type { AuthErrorCode } from "./authErrors";

/** A plain snapshot of the signed-in user (a new object on every change, so React re-renders). */
export interface AuthUser {
  uid: string;
  email: string | null;
  displayName: string | null;
  emailVerified: boolean;
  /** Sign-in providers linked to the account, e.g. ["password"] or ["google.com"]. */
  providers: string[];
  /**
   * What the Firestore rules will see: from the ID token's claims, not from the user record
   * (which can say verified while a cached token still says otherwise).
   */
  verified: boolean;
}

export const MAX_DISPLAY_NAME = 60;

/** The rules' test: `email_verified == true || firebase.sign_in_provider == 'google.com'`. */
export function claimsVerified(claims: Record<string, unknown>): boolean {
  const firebase = claims.firebase as { sign_in_provider?: unknown } | undefined;
  return claims.email_verified === true || firebase?.sign_in_provider === "google.com";
}

/** Email accounts must verify before syncing; a Google sign-in is verified by Google. */
export function isVerified(user: AuthUser | null): boolean {
  return !!user && user.verified;
}

/**
 * Snapshot of `u` with `verified` taken from its ID token. When the user record is verified but
 * the cached token is not (verified in another tab, then reloaded), the token is refreshed once.
 */
export async function toAuthUser(u: User): Promise<AuthUser> {
  let first: Awaited<ReturnType<User["getIdTokenResult"]>>;
  try {
    first = await u.getIdTokenResult();
  } catch (err) {
    // NO token result could be read at all (offline with an expired token). Trade-off: we trust
    // the user record. Nothing can reach Firestore now anyway; if the record is ahead of the token,
    // the first sync fails with permission-denied (status "error", nothing quarantined: the reads
    // fail too) until a fresh token is read. The alternative (verified=false) would send a
    // verified learner back to the "verify your email" banner every time they open the app offline.
    console.warn("auth: could not read the ID token", err);
    return snapshot(u, u.emailVerified);
  }
  let verified = claimsVerified(first.claims);
  if (!verified && u.emailVerified) {
    try {
      verified = claimsVerified((await u.getIdTokenResult(true)).claims);
    } catch (err) {
      // The token we HAVE says unverified, and the rules read that token: keep verified=false
      // rather than trusting the record. A later reload/sign-in event refreshes it.
      console.warn("auth: could not refresh the ID token; keeping its email_verified=false", err);
    }
  }
  return snapshot(u, verified);
}

function snapshot(u: User, verified: boolean): AuthUser {
  return {
    uid: u.uid,
    email: u.email,
    displayName: u.displayName,
    emailVerified: u.emailVerified,
    providers: u.providerData.map((p) => p.providerId),
    verified,
  };
}

const listeners = new Set<(u: AuthUser | null) => void>();

async function handles() {
  const fb = await getFirebase();
  if (!fb) throw new AuthError("unavailable");
  return fb;
}

/** Each emission gets a number; a slower token read never overwrites a newer state. */
let emitted = 0;

async function emit(u: User | null, cbs: ((u: AuthUser | null) => void)[]): Promise<AuthUser | null> {
  const n = ++emitted;
  const snap = u ? await toAuthUser(u) : null;
  if (n === emitted) for (const cb of cbs) cb(snap);
  return snap;
}

/** Re-emits the current user after an in-place change (profile name, verification). */
async function notifyCurrent(): Promise<AuthUser | null> {
  const fb = await getFirebase();
  return emit(fb?.auth.currentUser ?? null, [...listeners]);
}

/**
 * Subscribes to the auth state. Resolves to unsubscribe, or null when Firebase is unavailable
 * (no config, SDK failed to load): the caller then stays in guest mode.
 */
export async function subscribeAuth(cb: (u: AuthUser | null) => void): Promise<(() => void) | null> {
  const fb = await getFirebase();
  if (!fb) return null;
  const { onAuthStateChanged } = await import("firebase/auth");
  listeners.add(cb);
  const off = onAuthStateChanged(
    fb.auth,
    (u) => void emit(u, [...listeners]),
    () => cb(null),
  );
  return () => {
    listeners.delete(cb);
    off();
  };
}

/** The uid of an account created by signUpEmail in this tab and not yet claimed. */
let createdHere: Promise<string | null> | null = null;

/**
 * True when `uid` was created by signUpEmail in this tab (a brand-new account), consumed once.
 * Awaits a sign-up still in flight, since the auth state may report the user first.
 */
export async function takeNewAccount(uid: string): Promise<boolean> {
  const p = createdHere;
  if (!p) return false;
  const created = await p.catch(() => null);
  if (created !== uid) return false;
  if (createdHere === p) createdHere = null;
  return true;
}

export async function signUpEmail(name: string, email: string, password: string): Promise<void> {
  const { auth } = await handles();
  const m = await import("firebase/auth");
  const creating = m.createUserWithEmailAndPassword(auth, email.trim(), password).then((c) => c.user);
  createdHere = creating.then((u) => u.uid).catch(() => null);
  let user: User;
  try {
    user = await creating;
  } catch (err) {
    throw mapAuthError(err);
  }
  try {
    await m.updateProfile(user, { displayName: name.trim().slice(0, MAX_DISPLAY_NAME) });
    await notifyCurrent();
    await m.sendEmailVerification(user);
  } catch (err) {
    // The account exists; the learner can resend the verification email from the banner.
    console.warn("sign-up: profile name or verification email failed", err);
  }
}

export async function signInEmail(email: string, password: string): Promise<void> {
  const { auth } = await handles();
  const m = await import("firebase/auth");
  try {
    await m.signInWithEmailAndPassword(auth, email.trim(), password);
  } catch (err) {
    throw mapAuthError(err);
  }
}

/** Popup flow: GitHub Pages is not Firebase Hosting, so the redirect flow breaks there. */
export async function signInGoogle(): Promise<void> {
  const { auth } = await handles();
  const m = await import("firebase/auth");
  try {
    await m.signInWithPopup(auth, new m.GoogleAuthProvider());
  } catch (err) {
    throw mapAuthError(err);
  }
}

/** Resolves for unknown emails too: the result never reveals whether an account exists. */
export async function resetPassword(email: string): Promise<void> {
  const { auth } = await handles();
  const m = await import("firebase/auth");
  try {
    await m.sendPasswordResetEmail(auth, email.trim());
  } catch (err) {
    const mapped = mapAuthError(err);
    if (mapped.code !== "invalid-credentials") throw mapped;
  }
}

export async function resendVerification(): Promise<void> {
  const { auth } = await handles();
  const m = await import("firebase/auth");
  if (!auth.currentUser) return;
  try {
    await m.sendEmailVerification(auth.currentUser);
  } catch (err) {
    throw mapAuthError(err);
  }
}

/**
 * Reloads the user to pick up a verification done in another tab. When verified, the ID token
 * is refreshed too: Firestore rules read `email_verified` from the token, not from the user.
 */
export async function reloadUser(): Promise<AuthUser | null> {
  const { auth } = await handles();
  const m = await import("firebase/auth");
  const u = auth.currentUser;
  if (!u) return null;
  try {
    await m.reload(u);
  } catch (err) {
    throw mapAuthError(err);
  }
  // toAuthUser refreshes the ID token when the reload found the email verified.
  return notifyCurrent();
}

export async function signOut(): Promise<void> {
  const fb = await getFirebase();
  if (!fb) return;
  const m = await import("firebase/auth");
  await m.signOut(fb.auth);
}

/** Renames the signed-in user (auth profile); the caller saves the Firestore profile too. */
export async function updateDisplayName(name: string): Promise<void> {
  const { auth } = await handles();
  const m = await import("firebase/auth");
  const u = auth.currentUser;
  if (!u) return;
  try {
    await m.updateProfile(u, { displayName: name.trim().slice(0, MAX_DISPLAY_NAME) || null });
  } catch (err) {
    throw mapAuthError(err);
  }
  await notifyCurrent();
}
