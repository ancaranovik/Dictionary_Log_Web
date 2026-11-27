import { describe, expect, it } from "vitest";
import { AuthError, authErrorKey, deleteErrorKey, mapAuthError } from "../../src/firebase/authErrors";
import en from "../../src/i18n/en.json";
import vi from "../../src/i18n/vi.json";

const fbErr = (code: string) => Object.assign(new Error(`Firebase: Error (${code}).`), { code });

describe("auth error mapping", () => {
  it("wrong password and unknown user map to one generic message (never reveal which)", () => {
    const codes = ["auth/wrong-password", "auth/user-not-found", "auth/invalid-credential", "auth/invalid-login-credentials"];
    const mapped = codes.map((c) => mapAuthError(fbErr(c)).code);
    expect(new Set(mapped)).toEqual(new Set(["invalid-credentials"]));
    expect(authErrorKey("invalid-credentials")).toBe("auth.errors.invalid-credentials");
  });

  it.each([
    ["auth/email-already-in-use", "email-in-use"],
    ["auth/weak-password", "weak-password"],
    ["auth/invalid-email", "invalid-email"],
    ["auth/network-request-failed", "network"],
    ["auth/too-many-requests", "too-many-requests"],
    ["auth/popup-blocked", "popup-blocked"],
    ["auth/popup-closed-by-user", "popup-closed"],
    ["auth/cancelled-popup-request", "popup-closed"],
    ["auth/something-new", "unknown"],
  ])("%s → %s", (code, want) => {
    expect(mapAuthError(fbErr(code)).code).toBe(want);
  });

  it("returns an AuthError, keeps an existing AuthError and handles non-errors", () => {
    const e = mapAuthError(fbErr("auth/weak-password"));
    expect(e).toBeInstanceOf(AuthError);
    expect(mapAuthError(e)).toBe(e);
    expect(mapAuthError("boom").code).toBe("unknown");
    expect(mapAuthError(null).code).toBe("unknown");
  });

  it("every error code has an English and a Vietnamese message", () => {
    const codes = [
      "invalid-credentials", "email-in-use", "weak-password", "invalid-email", "network",
      "too-many-requests", "popup-blocked", "popup-closed", "unavailable", "requires-recent-login", "password-required", "unknown",
    ] as const;
    const errorsEn = (en as { auth: { errors: Record<string, string> } }).auth.errors;
    const errorsVi = (vi as { auth: { errors: Record<string, string> } }).auth.errors;
    for (const c of codes) {
      expect(errorsEn[c], c).toBeTruthy();
      expect(errorsVi[c], c).toBeTruthy();
    }
    // The generic message never says which part was wrong.
    expect(errorsEn["invalid-credentials"]).toBe("Email or password is incorrect.");
  });
});

describe("account deletion errors", () => {
  it("an offline token refresh shows the offline message; other auth errors keep theirs", () => {
    expect(deleteErrorKey(mapAuthError({ code: "auth/network-request-failed" }))).toBe("settings.delete.offline");
    expect(deleteErrorKey(mapAuthError({ code: "auth/wrong-password" }))).toBe("auth.errors.invalid-credentials");
    expect(deleteErrorKey(new Error("boom"))).toBe("settings.delete.failed");
  });
});
