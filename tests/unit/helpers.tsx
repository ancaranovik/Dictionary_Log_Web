import "fake-indexeddb/auto";
import { IDBFactory } from "fake-indexeddb";
import { render } from "@testing-library/react";
import { createMemoryRouter, RouterProvider, type RouteObject } from "react-router";
import { AppProviders } from "../../src/AppProviders";
import { createI18n } from "../../src/i18n";
import { closeDb } from "../../src/local/db";
import { createLearningStore, type LearningStore, type StoreOptions } from "../../src/local/store";

/** Fresh IndexedDB + guest learning store + English i18n + memory router, for screen tests. */
export async function renderApp(routes: RouteObject[], path: string, opts: StoreOptions = {}): Promise<{ store: LearningStore }> {
  await closeDb();
  globalThis.indexedDB = new IDBFactory();
  const store = await createLearningStore("guest", { timeZone: "Asia/Ho_Chi_Minh", ...opts });
  await store.setPrefs({ uiLanguage: "en", languageChosen: true });
  const i18n = await createI18n("en", true);
  const router = createMemoryRouter(routes, { initialEntries: [path] });
  render(
    <AppProviders store={store} i18n={i18n}>
      <RouterProvider router={router} />
    </AppProviders>,
  );
  return { store };
}
