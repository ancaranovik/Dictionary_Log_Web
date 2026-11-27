export type AuthMode = "signin" | "signup" | "forgot";
export type AuthField = "name" | "email" | "password";

export interface AuthValues {
  name: string;
  email: string;
  password: string;
}

export const MIN_PASSWORD = 8;
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/** Field → i18n key of its message; empty when the form may be submitted. */
export function validateAuth(mode: AuthMode, v: AuthValues): Partial<Record<AuthField, string>> {
  const errors: Partial<Record<AuthField, string>> = {};
  if (mode === "signup") {
    const name = v.name.trim();
    if (!name) errors.name = "auth.validation.nameRequired";
    else if (name.length > 60) errors.name = "auth.validation.nameTooLong";
  }
  const email = v.email.trim();
  if (!email) errors.email = "auth.validation.emailRequired";
  else if (!EMAIL_RE.test(email)) errors.email = "auth.validation.emailInvalid";
  if (mode !== "forgot") {
    if (!v.password) errors.password = "auth.validation.passwordRequired";
    else if (mode === "signup" && v.password.length < MIN_PASSWORD) errors.password = "auth.validation.passwordShort";
  }
  return errors;
}

/**
 * 0–3 with the mockup's criteria (length ≥ 8, mixed case, a digit or symbol), except that a
 * password under 8 characters is always 0 ("Too short"), matching the sign-up rule.
 */
export function passwordStrength(pw: string): number {
  if (pw.length < MIN_PASSWORD) return 0;
  return 1 + Number(/[A-Z]/.test(pw) && /[a-z]/.test(pw)) + Number(/\d|[^\w]/.test(pw));
}
