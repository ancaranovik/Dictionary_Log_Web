import { act, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

afterEach(() => {
  vi.useRealTimers();
  vi.resetModules();
  vi.doUnmock("../../src/firebase/app");
});

async function load(getFirebase: () => Promise<unknown>) {
  vi.doMock("../../src/firebase/app", () => ({ getFirebase }));
  const mod = await import("../../src/auth/AuthProvider");
  function Probe() {
    const a = mod.useAuth();
    return <p data-testid="auth">{`${a.status}|${a.user?.uid ?? "-"}|${a.verified}`}</p>;
  }
  return { ...mod, Probe };
}

describe("useAuth", () => {
  it("falls back to guest when Firebase is unavailable", async () => {
    const { AuthProvider, Probe } = await load(() => Promise.resolve(null));
    render(
      <AuthProvider>
        <Probe />
      </AuthProvider>,
    );
    expect(await screen.findByText("guest|-|false")).toBeInTheDocument();
  });

  it("starts as loading, then continues as guest after 4 s when auth never answers", async () => {
    vi.useFakeTimers();
    const { AuthProvider, Probe, AUTH_BOOT_TIMEOUT_MS } = await load(() => new Promise(() => {}));
    expect(AUTH_BOOT_TIMEOUT_MS).toBe(4000);
    render(
      <AuthProvider>
        <Probe />
      </AuthProvider>,
    );
    expect(screen.getByTestId("auth")).toHaveTextContent("loading|-|false");
    act(() => vi.advanceTimersByTime(3999));
    expect(screen.getByTestId("auth")).toHaveTextContent("loading");
    act(() => vi.advanceTimersByTime(1));
    expect(screen.getByTestId("auth")).toHaveTextContent("guest|-|false");
  });

  it("is guest (not loading) without a provider, so screens render in tests and guest mode", async () => {
    const { Probe } = await load(() => Promise.resolve(null));
    render(<Probe />);
    expect(screen.getByTestId("auth")).toHaveTextContent("guest|-|false");
  });

  it("verified is true for a Google sign-in or a verified email, false for an unverified email", async () => {
    const { isVerified } = await import("../../src/firebase/auth");
    const base = { uid: "u", email: "a@b.co", displayName: null };
    expect(isVerified({ ...base, emailVerified: false, providers: ["password"] })).toBe(false);
    expect(isVerified({ ...base, emailVerified: true, providers: ["password"] })).toBe(true);
    expect(isVerified({ ...base, emailVerified: false, providers: ["google.com"] })).toBe(true);
    expect(isVerified(null)).toBe(false);
  });
});
