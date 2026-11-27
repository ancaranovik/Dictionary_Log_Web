import { useEffect, useState } from "react";
import { RouterProvider } from "react-router";
import type { i18n } from "i18next";
import { createAppRouter } from "./routes";
import { BootScreen } from "./ui/BootScreen";
import { AppProviders } from "./AppProviders";
import { createI18n } from "./i18n";
import { createLearningStore, type LearningStore } from "./local/store";

const router = createAppRouter();

type Boot = { store: LearningStore; i18n: i18n } | { error: string } | null;

/** Real readiness only: fonts + the guest learning store (+ auth state in Milestone 5). */
function useBoot(): Boot {
  const [boot, setBoot] = useState<Boot>(null);
  useEffect(() => {
    let alive = true;
    const fonts = "fonts" in document ? document.fonts.ready.catch(() => undefined) : Promise.resolve();
    Promise.all([fonts, createLearningStore("guest")])
      .then(async ([, store]) => {
        const instance = await createI18n(store.getSnapshot().uiLanguage, true);
        if (alive) setBoot({ store, i18n: instance });
      })
      .catch((err: unknown) => {
        console.error("app start failed", err);
        if (alive) setBoot({ error: String(err) });
      });
    return () => {
      alive = false;
    };
  }, []);
  return boot;
}

export function App() {
  const boot = useBoot();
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
          <RouterProvider router={router} />
        </AppProviders>
      )}
    </>
  );
}
