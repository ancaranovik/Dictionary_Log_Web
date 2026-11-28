import "fake-indexeddb/auto";
import { IDBFactory } from "fake-indexeddb";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const syncNow = vi.fn(async () => undefined);
vi.mock("../../src/session/SessionProvider", () => ({ useSession: () => ({ syncNow }) }));

import { AppProviders } from "../../src/AppProviders";
import { createI18n } from "../../src/i18n";
import { closeDb } from "../../src/local/db";
import { enqueue, pending, quarantine, quarantinedCount } from "../../src/local/queue";
import { createLearningStore } from "../../src/local/store";
import { DataSection } from "../../src/screens/Settings/DataSection";

const bookmark = (termId: string) => ({ kind: "bookmark", sessionId: "s", termId, on: true, day: "2026-11-27", at: 1 }) as never;

beforeEach(async () => {
  await closeDb();
  globalThis.indexedDB = new IDBFactory();
});

afterEach(async () => {
  cleanup();
  syncNow.mockClear();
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

  it("Try again with nothing left to release (another tab did it) announces nothing", async () => {
    const store = await show("en", 1);
    const { releaseQuarantine } = await import("../../src/local/queue");
    await releaseQuarantine("uidA"); // the other tab
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    await waitFor(() => expect(screen.queryByTestId("data-quarantined")).toBeNull());
    expect(screen.getByTestId("data-message").textContent).toBe("");
    expect(syncNow).not.toHaveBeenCalled();
    store.dispose();
  });

  it("Try again moves the answers back to the queue, starts a sync and announces it", async () => {
    const store = await show("en", 2);
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    await waitFor(() => expect(screen.getByTestId("data-message").textContent).toContain("Trying again to save 2 answers"));
    expect(screen.getByTestId("data-message").getAttribute("role")).toBe("status");
    expect(syncNow).toHaveBeenCalledTimes(1);
    expect(await pending("uidA")).toHaveLength(2);
    expect(await quarantinedCount("uidA")).toBe(0);
    await waitFor(() => expect(screen.queryByTestId("data-quarantined")).toBeNull());
    expect(store.getSnapshot().pendingCount).toBe(2);
    store.dispose();
  });
});
