import { readFileSync } from "node:fs";
import { expect, test, type Page } from "@playwright/test";

const cfg = (c: object) => Buffer.from(JSON.stringify(c)).toString("base64url");
const FLASHCARDS = `#/play/flashcards?cfg=${cfg({ game: "flashcards", source: { kind: "all" }, count: 5, flashFront: "term" })}`;

async function openSettings(page: Page): Promise<void> {
  await page.goto("#/settings");
  await expect(page.getByRole("heading", { name: "Settings", level: 1 })).toBeVisible();
}

test.describe("on a device that reports Asia/Saigon", () => {
  test.use({ timezoneId: "Asia/Saigon" });

  test("time zone select shows Asia/Ho Chi Minh for Asia/Saigon devices", async ({ page }) => {
    await openSettings(page);
    const select = page.locator("select#tz");
    await expect(select.locator("option:checked")).toHaveText(/^Asia\/Ho Chi Minh \(GMT\+7\)$/);
    await expect(page.getByTestId("tz-name")).toHaveText(/^Asia\/Ho Chi Minh/);
    // The device's zone is the selected one: no "use this device's time zone" shortcut.
    await expect(page.getByRole("button", { name: /Use this device's time zone/ })).toHaveCount(0);
    // A guest can change zones (local only); the shortcut then appears and brings it back.
    const paris = (await select.locator("option", { hasText: "Europe/Paris" }).first().getAttribute("value"))!;
    await select.selectOption(paris);
    await expect(page.getByTestId("toast")).toHaveText("Time zone updated");
    await expect(page.getByTestId("tz-name")).toHaveText(/^Europe\/Paris/);
    await page.getByRole("button", { name: "Use this device's time zone (Asia/Ho Chi Minh)" }).click();
    await expect(page.getByTestId("tz-name")).toHaveText(/^Asia\/Ho Chi Minh/);
    // Stored canonical, whatever name this browser's zone list uses.
    const stored = await page.evaluate(async () => {
      const db = await new Promise<IDBDatabase>((resolve, reject) => {
        const r = indexedDB.open("lgx");
        r.onsuccess = () => resolve(r.result);
        r.onerror = () => reject(r.error);
      });
      const prefs = await new Promise<{ timeZone?: string }>((resolve) => {
        const r = db.transaction("meta").objectStore("meta").get("prefs:guest");
        r.onsuccess = () => resolve(r.result as { timeZone?: string });
      });
      db.close();
      return prefs.timeZone;
    });
    expect(stored).toBe("Asia/Ho_Chi_Minh");
  });
});

test("goal change shows the toast (guest: saved in this browser)", async ({ page }) => {
  await openSettings(page);
  const goal = page.getByRole("group", { name: "Daily goal" });
  await goal.getByRole("button", { name: "200 XP" }).click();
  await expect(page.getByTestId("toast")).toHaveText("Daily goal set to 200 XP");
  await expect(goal.getByRole("button", { name: "200 XP" })).toHaveAttribute("aria-pressed", "true");
  await page.reload();
  await expect(page.getByRole("group", { name: "Daily goal" }).getByRole("button", { name: "200 XP" })).toHaveAttribute("aria-pressed", "true");
  // Guests see sign-in links instead of the account actions.
  await expect(page.getByRole("button", { name: "Delete account" })).toHaveCount(0);
  await expect(page.getByRole("link", { name: "Sign in" }).last()).toBeVisible();
});

test("app language switches the settings screen to Vietnamese", async ({ page }) => {
  await openSettings(page);
  await page.getByLabel("App language").selectOption("vi");
  await expect(page.getByRole("heading", { name: "Cài đặt", level: 1 })).toBeVisible();
  await expect(page.getByTestId("toast")).toHaveText("Đã lưu");
});

test("export then import round trip as a guest", async ({ page, browser }) => {
  // One rated flashcard: one learning event, 5 XP.
  await page.goto(FLASHCARDS);
  await expect(page.locator(".card.top .card-term")).toBeVisible();
  await page.keyboard.press("Space");
  await page.keyboard.press("3");
  await expect(page.locator(".xp-live strong")).toHaveText("5");

  await openSettings(page);
  const [download] = await Promise.all([page.waitForEvent("download"), page.getByRole("button", { name: "Export" }).click()]);
  expect(download.suggestedFilename()).toMatch(/^lgx-learning-\d{4}-\d{2}-\d{2}\.json$/);
  const path = await download.path();
  const file = JSON.parse(readFileSync(path, "utf8")) as { format: string; schemaVersion: number; events: { id: string }[] };
  expect(file.format).toBe("lgx-learning-export");
  expect(file.schemaVersion).toBe(1);
  expect(file.events).toHaveLength(1);

  // Importing into the same browser: everything is already there.
  await page.getByTestId("import-file").setInputFiles(path);
  await expect(page.getByTestId("data-message")).toHaveText("Added 0 answers, 1 already in your history, 0 skipped");

  // A fresh browser: the answer comes back, and a second import adds nothing.
  const other = await browser.newContext();
  const fresh = await other.newPage();
  await openSettings(fresh);
  const desktop = test.info().project.name === "desktop"; // the sidebar (XP) shows on desktop only
  if (desktop) await expect(fresh.locator(".sidebar-foot")).toContainText("0 XP");
  await fresh.getByTestId("import-file").setInputFiles(path);
  await expect(fresh.getByTestId("data-message")).toHaveText("Added 1 answer, 0 already in your history, 0 skipped");
  if (desktop) await expect(fresh.locator(".sidebar-foot")).toContainText("5 XP");
  await fresh.getByTestId("import-file").setInputFiles(path);
  await expect(fresh.getByTestId("data-message")).toHaveText("Added 0 answers, 1 already in your history, 0 skipped");
  if (desktop) await expect(fresh.locator(".sidebar-foot")).toContainText("5 XP");

  // A file that is not an export is rejected with a clear message.
  await fresh.getByTestId("import-file").setInputFiles({ name: "notes.json", mimeType: "application/json", buffer: Buffer.from('{"format":"other"}') });
  await expect(fresh.getByRole("alert")).toHaveText("That file isn't a learning export from this app.");
  await other.close();
});
