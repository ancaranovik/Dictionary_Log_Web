import { describe, expect, it, vi } from "vitest";
import { claimsVerified, toAuthUser } from "../../src/firebase/auth";

type Claims = Record<string, unknown>;

function fakeUser(opts: { emailVerified: boolean; providers?: string[]; claims: Claims[] }) {
  const queue = [...opts.claims];
  const getIdTokenResult = vi.fn(async (force?: boolean) => {
    void force;
    return { claims: (queue.length > 1 ? queue.shift() : queue[0]) as Claims };
  });
  return {
    user: {
      uid: "u1",
      email: "a@b.co",
      displayName: "A B",
      emailVerified: opts.emailVerified,
      providerData: (opts.providers ?? ["password"]).map((providerId) => ({ providerId })),
      getIdTokenResult,
    },
    getIdTokenResult,
  };
}

describe("verified comes from the ID token (what the rules read)", () => {
  it("claimsVerified: email_verified, or a Google sign-in", () => {
    expect(claimsVerified({ email_verified: true, firebase: { sign_in_provider: "password" } })).toBe(true);
    expect(claimsVerified({ email_verified: false, firebase: { sign_in_provider: "google.com" } })).toBe(true);
    expect(claimsVerified({ email_verified: false, firebase: { sign_in_provider: "password" } })).toBe(false);
    expect(claimsVerified({})).toBe(false);
  });

  it("a Google provider merely LINKED to a password sign-in is not verified (the rules check sign_in_provider)", async () => {
    const { user } = fakeUser({ emailVerified: false, providers: ["password", "google.com"], claims: [{ email_verified: false, firebase: { sign_in_provider: "password" } }] });
    expect((await toAuthUser(user as never)).verified).toBe(false);
  });

  it("stale token: emailVerified on the user but not in the token → refresh once, then verified", async () => {
    const { user, getIdTokenResult } = fakeUser({
      emailVerified: true,
      claims: [{ email_verified: false, firebase: { sign_in_provider: "password" } }, { email_verified: true, firebase: { sign_in_provider: "password" } }],
    });
    const u = await toAuthUser(user as never);
    expect(u.verified).toBe(true);
    expect(getIdTokenResult).toHaveBeenCalledTimes(2);
    expect(getIdTokenResult).toHaveBeenLastCalledWith(true);
  });

  it("no refresh when the user record is not verified either", async () => {
    const { user, getIdTokenResult } = fakeUser({ emailVerified: false, claims: [{ email_verified: false }] });
    expect((await toAuthUser(user as never)).verified).toBe(false);
    expect(getIdTokenResult).toHaveBeenCalledTimes(1);
  });

  it("stale token and the forced refresh fails (offline): keep the token's answer, verified=false", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    const getIdTokenResult = vi.fn(async (force?: boolean) => {
      if (force) throw Object.assign(new Error("offline"), { code: "auth/network-request-failed" });
      return { claims: { email_verified: false, firebase: { sign_in_provider: "password" } } as Claims };
    });
    const user = { uid: "u1", email: "a@b.co", displayName: null, emailVerified: true, providerData: [{ providerId: "password" }], getIdTokenResult };
    expect((await toAuthUser(user as never)).verified).toBe(false);
    expect(getIdTokenResult).toHaveBeenCalledTimes(2);
  });

  it("no token result at all (offline, expired token): fall back to the user record", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    const getIdTokenResult = vi.fn(async () => {
      throw Object.assign(new Error("offline"), { code: "auth/network-request-failed" });
    });
    const mk = (emailVerified: boolean) =>
      ({ uid: "u1", email: "a@b.co", displayName: null, emailVerified, providerData: [{ providerId: "password" }], getIdTokenResult }) as never;
    expect((await toAuthUser(mk(true))).verified).toBe(true);
    expect((await toAuthUser(mk(false))).verified).toBe(false);
  });
});
