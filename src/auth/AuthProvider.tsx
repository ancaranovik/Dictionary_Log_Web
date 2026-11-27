import { createContext, useContext, useEffect, useState } from "react";
import type { ReactNode } from "react";
import { isVerified, subscribeAuth } from "../firebase/auth";
import type { AuthUser } from "../firebase/auth";

export type AuthStatus = "loading" | "guest" | "signed-in";

export interface AuthState {
  user: AuthUser | null;
  status: AuthStatus;
  /** emailVerified, or signed in with Google. Sync and profile writes need it. */
  verified: boolean;
}

/** Boot never waits longer than this for the first auth state; then it continues as guest. */
export const AUTH_BOOT_TIMEOUT_MS = 4000;

const GUEST: AuthState = { user: null, status: "guest", verified: false };

// Without a provider (screen tests, or before accounts exist) everything behaves as a guest.
const AuthContext = createContext<AuthState>(GUEST);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<AuthState>({ user: null, status: "loading", verified: false });

  useEffect(() => {
    let alive = true;
    let off: (() => void) | null = null;
    const set = (user: AuthUser | null) => {
      if (alive) setState({ user, status: user ? "signed-in" : "guest", verified: isVerified(user) });
    };
    const timer = setTimeout(() => {
      if (alive) setState((s) => (s.status === "loading" ? GUEST : s));
    }, AUTH_BOOT_TIMEOUT_MS);

    subscribeAuth(set)
      .then((unsubscribe) => {
        if (!alive) {
          unsubscribe?.();
          return;
        }
        off = unsubscribe;
        if (!unsubscribe) set(null); // Firebase unavailable: guest right away
      })
      .catch((err: unknown) => {
        console.warn("auth unavailable; continuing as guest", err);
        set(null);
      });

    return () => {
      alive = false;
      clearTimeout(timer);
      off?.();
    };
  }, []);

  return <AuthContext.Provider value={state}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthState {
  return useContext(AuthContext);
}
