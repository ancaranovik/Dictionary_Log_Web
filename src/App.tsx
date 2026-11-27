import { useEffect, useRef, useState } from "react";
import { RouterProvider } from "react-router";
import type { i18n } from "i18next";
import { createAppRouter } from "./routes";
import { BootScreen } from "./ui/BootScreen";
import { AppProviders } from "./AppProviders";
import { createI18n } from "./i18n";
import { AuthProvider, useAuth } from "./auth/AuthProvider";
import { takeNewAccount } from "./firebase/auth";
import { SessionProvider } from "./session/SessionProvider";
import { clearOwnerCache, clearSnapshot, createLearningStore, type LearningStore } from "./local/store";
import { reassignOwner, type Owner } from "./local/queue";
import { finishLocalWipe } from "./local/wipe";

const router = createAppRouter();

type Mounted = { owner: Owner; store: LearningStore; i18n: i18n };
type Boot = Mounted | { error: string } | null;

/**
 * Opens the learning store of the current owner: "guest" when signed out, the uid when signed in.
 * The previous store stays mounted until the next one is ready, then it is disposed. Each owner's
 * data lives under its own keys, so switching never mixes them. On sign-out the account's cached
 * snapshot and prefs are deleted; only its unsynced queue rows stay, to sync at the next sign-in.
 */
function useOwnerStore(owner: Owner | null): Boot {
  const [boot, setBoot] = useState<Boot>(null);
  const i18nRef = useRef<i18n | null>(null);
  const fonts = useRef<Promise<unknown> | null>(null);
  const current = useRef<{ owner: Owner; store: LearningStore } | null>(null);
  fonts.current ??= "fonts" in document ? document.fonts.ready.catch(() => undefined) : Promise.resolve();

  useEffect(() => {
    if (owner === null) return;
    let alive = true;
    (async () => {
      // An account deleted on this browser whose local wipe was cut short: finish it first.
      await finishLocalWipe().catch((err: unknown) => console.warn("could not finish a local wipe", err));
      // A brand-new account created in this tab keeps the guest progress made before sign-up.
      // It syncs once the email is verified (sync start, or the guest import, flushes it).
      if (owner !== "guest" && (await takeNewAccount(owner))) {
        await reassignOwner("guest", owner);
        await clearSnapshot("guest");
      }
      const [, store] = await Promise.all([fonts.current, createLearningStore(owner)]);
      if (!alive) {
        store.dispose();
        return;
      }
      i18nRef.current ??= await createI18n(store.getSnapshot().uiLanguage, true);
      if (!alive) {
        store.dispose();
        return;
      }
      const previous = current.current;
      current.current = { owner, store };
      setBoot({ owner, store, i18n: i18nRef.current });
      previous?.store.dispose(); // replaced: stop its timer and its cache writes
      // Signed out (shared school computers): keep nothing of the account but its unsynced events.
      if (owner === "guest" && previous && previous.owner !== "guest") {
        await clearOwnerCache(previous.owner).catch((err: unknown) => console.warn("could not clear the account cache", err));
      }
    })().catch((err: unknown) => {
      console.error("app start failed", err);
      if (alive) setBoot({ error: String(err) });
    });
    return () => {
      alive = false;
    };
  }, [owner]);

  return boot;
}

function Root() {
  const auth = useAuth();
  const owner: Owner | null = auth.status === "loading" ? null : (auth.user?.uid ?? "guest");
  const boot = useOwnerStore(owner);
  return (
    <>
      <BootScreen ready={boot !== null} />
      {boot && "error" in boot && (
        <main className="fatal">
          <div>
            <h1>This browser blocked local storage</h1>
            <p className="muted">The glossary saves your progress in the browser. Turn off private mode or allow site data, then reload.</p>
          </div>
        </main>
      )}
      {boot && "store" in boot && (
        <AppProviders store={boot.store} i18n={boot.i18n}>
          <SessionProvider store={boot.store} owner={boot.owner}>
            <RouterProvider router={router} />
          </SessionProvider>
        </AppProviders>
      )}
    </>
  );
}

/** Boot waits for fonts, the first auth state (at most 4 s, then guest) and the owner's store. */
export function App() {
  return (
    <AuthProvider>
      <Root />
    </AuthProvider>
  );
}
