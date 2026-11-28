import "fake-indexeddb/auto";
import { IDBFactory } from "fake-indexeddb";
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { AppProviders } from "../../src/AppProviders";
import { createI18n } from "../../src/i18n";
import { closeDb } from "../../src/local/db";
import { enqueue, quarantine } from "../../src/local/queue";
import { createLearningStore } from "../../src/local/store";
import { DataSection } from "../../src/screens/Settings/DataSection";

const bookmark = (termId: string) => ({ kind: "bookmark", sessionId: "s", termId, on: true, day: "2026-11-27", at: 1 }) as never;

beforeEach(async () => {
  await closeDb();
  globalThis.indexedDB = new IDBFactory();
});

afterEach(async () => {
  cleanup();
  await closeDb();
});

async function show(lang: "en" | "vi", quarantinedRows: number) {
  for (let i = 0; i < quarantinedRows; i++) {
    const ev = await enqueue(bookmark(`t${i}`), "uidA");
    await quarantine([ev.id], "uidA");
  }
  const store = await createLearningStore("uidA", { timeZone: "UTC" });
  await store.setPrefs({ uiLanguage: lang, languageChosen: true });
  const i18n = await createI18n(lang, true);
  render(
    <AppProviders store={store} i18n={i18n}>
      <DataSection owner="uidA" synced />
    </AppProviders>,
  );
  return store;
}

describe("Settings → Your data: answers the server rejected", () => {
  it("says how many answers couldn't be saved to the account", async () => {
    const store = await show("en", 2);
    expect(screen.getByTestId("data-quarantined").textContent).toContain("2 answers couldn't be saved to your account");
    store.dispose();
  });

  it("uses the singular and the Vietnamese strings", async () => {
    const store = await show("vi", 1);
    expect(screen.getByTestId("data-quarantined").textContent).toContain("1 câu trả lời");
    store.dispose();
  });

  it("shows nothing when every answer was saved", async () => {
    const store = await show("en", 0);
    expect(screen.queryByTestId("data-quarantined")).toBeNull();
    store.dispose();
  });
});
