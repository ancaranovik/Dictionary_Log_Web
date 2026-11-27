/** Friendly, typed auth errors. Pure: no Firebase import, safe for the main bundle. */
export type AuthErrorCode =
  | "invalid-credentials"
  | "email-in-use"
  | "weak-password"
  | "invalid-email"
  | "network"
  | "too-many-requests"
  | "popup-blocked"
  | "popup-closed"
  | "unavailable"
  | "requires-recent-login"
  | "password-required"
  | "unknown";

export class AuthError extends Error {
  readonly code: AuthErrorCode;
  constructor(code: AuthErrorCode, cause?: unknown) {
    super(`auth: ${code}`, cause === undefined ? undefined : { cause });
    this.name = "AuthError";
    this.code = code;
  }
}

const BY_FIREBASE_CODE: Record<string, AuthErrorCode> = {
  // One generic message for every credential failure: never reveal whether the account exists.
  "auth/wrong-password": "invalid-credentials",
  "auth/user-not-found": "invalid-credentials",
  "auth/invalid-credential": "invalid-credentials",
  "auth/invalid-login-credentials": "invalid-credentials",
  "auth/email-already-in-use": "email-in-use",
  "auth/weak-password": "weak-password",
  "auth/invalid-email": "invalid-email",
  "auth/missing-email": "invalid-email",
  "auth/network-request-failed": "network",
  "auth/too-many-requests": "too-many-requests",
  "auth/popup-blocked": "popup-blocked",
  "auth/popup-closed-by-user": "popup-closed",
  "auth/cancelled-popup-request": "popup-closed",
  "auth/user-cancelled": "popup-closed",
  "auth/requires-recent-login": "requires-recent-login",
  "auth/user-mismatch": "invalid-credentials",
};

export function mapAuthError(err: unknown): AuthError {
  if (err instanceof AuthError) return err;
  const code = err && typeof err === "object" && "code" in err && typeof err.code === "string" ? err.code : "";
  return new AuthError(BY_FIREBASE_CODE[code] ?? "unknown", err);
}

/** The i18n key of the message shown for `code`. */
export function authErrorKey(code: AuthErrorCode): string {
  return `auth.errors.${code}`;
}

/** The i18n key shown when deleting the account failed: offline gets its own "nothing was deleted" message. */
export function deleteErrorKey(err: unknown): string {
  if (!(err instanceof AuthError)) return "settings.delete.failed";
  return err.code === "network" ? "settings.delete.offline" : authErrorKey(err.code);
}
