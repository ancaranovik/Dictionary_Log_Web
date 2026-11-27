import { expect, test, type APIRequestContext, type Page } from "@playwright/test";

// Settings against the local emulators only (playwright.emulator.config.ts). Project: demo-lgx.
const PROJECT = "demo-lgx";
const AUTH = "http://127.0.0.1:9099";
const FS = `http://127.0.0.1:8080/v1/projects/${PROJECT}/databases/(default)/documents`;
const OWNER = { Authorization: "Bearer owner" }; // emulator admin: bypasses the rules
const PASSWORD = "Container42!";

test.beforeEach(async ({ request }) => {
  await request.delete(`${AUTH}/emulator/v1/projects/${PROJECT}/accounts`);
  await request.delete(`http://127.0.0.1:8080/emulator/v1/projects/${PROJECT}/databases/(default)/documents`);
});

type Fields = Record<string, Record<string, string>>;

async function readDoc(request: APIRequestContext, path: string): Promise<Fields | null> {
  const res = await request.get(`${FS}/${path}`, { headers: OWNER });
  if (res.status() === 404) return null;
  return ((await res.json()) as { fields: Fields }).fields;
}

async function authUserExists(request: APIRequestContext, uid: string): Promise<boolean> {
  const res = await request.post(`${AUTH}/identitytoolkit.googleapis.com/v1/projects/${PROJECT}/accounts:lookup`, { headers: OWNER, data: { localId: [uid] } });
  return (((await res.json()) as { users?: unknown[] }).users?.length ?? 0) > 0;
}

/** A verified account with a profile (goal 30, UTC), remote progress and three day docs. */
async function account(request: APIRequestContext, email: string, tzChangedHoursAgo?: number): Promise<string> {
  await request.post(`${AUTH}/identitytoolkit.googleapis.com/v1/accounts:signUp?key=demo-key`, { data: { email, password: PASSWORD } });
  const res = await request.post(`${AUTH}/identitytoolkit.googleapis.com/v1/projects/${PROJECT}/accounts:lookup`, { headers: OWNER, data: { email: [email] } });
  const uid = ((await res.json()) as { users: { localId: string }[] }).users[0]!.localId;
  await request.post(`${AUTH}/identitytoolkit.googleapis.com/v1/projects/${PROJECT}/accounts:update`, { headers: OWNER, data: { localId: uid, emailVerified: true } });
  const fields: Fields = {
    displayName: { stringValue: "Lan Pham" },
    uiLanguage: { stringValue: "en" },
    translationLanguage: { stringValue: "vi" },
    timezone: { stringValue: "UTC" },
    dailyGoalXp: { integerValue: "30" },
    schemaVersion: { integerValue: "1" },
  };
  if (tzChangedHoursAgo !== undefined) fields.timezoneChangedAt = { timestampValue: new Date(Date.now() - tzChangedHoursAgo * 3600_000).toISOString() };
  await request.patch(`${FS}/users/${uid}`, { headers: OWNER, data: { fields } });
  await request.patch(`${FS}/users/${uid}/state/learning`, { headers: OWNER, data: { fields: { schemaVersion: { integerValue: "1" }, xpTotal: { integerValue: "40" } } } });
  const today = new Date().toISOString().slice(0, 10);
  for (let i = 0; i < 3; i++) {
    const day = new Date(Date.parse(today) - i * 86_400_000).toISOString().slice(0, 10);
    await request.patch(`${FS}/users/${uid}/days/${day}`, { headers: OWNER, data: { fields: { day: { stringValue: day }, xp: { integerValue: "10" } } } });
  }
  return uid;
}

async function signInToSettings(page: Page, email: string): Promise<void> {
  await page.goto("#/auth");
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password", { exact: true }).fill(PASSWORD);
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await expect(page).toHaveURL(/#\/$/);
  await expect(page.locator(".sidebar-foot")).toContainText("40 XP"); // synced and pulled
  await page.goto("#/settings");
  await expect(page.getByRole("heading", { name: "Settings", level: 1 })).toBeVisible();
}

const toast = (page: Page) => page.getByTestId("toast");

test("goal change shows the toast", async ({ page, request }) => {
  const uid = await account(request, "lan@school.edu.vn");
  await signInToSettings(page, "lan@school.edu.vn");
  const goal = page.getByRole("group", { name: "Daily goal" });
  await expect(goal.getByRole("button", { name: "30 XP" })).toHaveAttribute("aria-pressed", "true");

  await goal.getByRole("button", { name: "120 XP" }).click();
  await expect(toast(page)).toHaveText("Daily goal set to 120 XP");
  await expect(toast(page)).toHaveClass(/show/);
  await expect(goal.getByRole("button", { name: "120 XP" })).toHaveAttribute("aria-pressed", "true");
  await expect(page.locator(".sidebar-foot")).toContainText("/ 120 XP");
  // The FULL profile was written: every required key is still there, the zone stamp untouched.
  await expect.poll(async () => (await readDoc(request, `users/${uid}`))?.dailyGoalXp?.integerValue).toBe("120");
  const doc = await readDoc(request, `users/${uid}`);
  expect(doc).toMatchObject({ uiLanguage: { stringValue: "en" }, translationLanguage: { stringValue: "vi" }, timezone: { stringValue: "UTC" }, displayName: { stringValue: "Lan Pham" } });
  expect(doc?.timezoneChangedAt).toBeUndefined();

  // The display name saves to the profile doc and the auth profile.
  await page.getByLabel("Display name").fill("Lan P.");
  await page.getByLabel("Display name").press("Enter");
  await expect(toast(page)).toHaveText("Saved");
  await expect.poll(async () => (await readDoc(request, `users/${uid}`))?.displayName?.stringValue).toBe("Lan P.");
  await expect(page.locator(".sidebar .account")).toContainText("Lan P.");

  // The first time-zone change is allowed (no stamp yet) and stores the canonical name.
  const tz = page.locator("select#tz");
  await tz.selectOption((await tz.locator("option", { hasText: "Asia/Ho Chi Minh" }).first().getAttribute("value"))!);
  await expect(toast(page)).toHaveText("Time zone updated");
  await expect.poll(async () => (await readDoc(request, `users/${uid}`))?.timezone?.stringValue).toBe("Asia/Ho_Chi_Minh");
  expect((await readDoc(request, `users/${uid}`))?.timezoneChangedAt?.timestampValue).toBeTruthy();
  // ...and locks the next one.
  await expect(page.getByTestId("tz-locked")).toBeVisible();
  await expect(page.locator("select#tz")).toBeDisabled();
});

test("delete requires typing DELETE", async ({ page, request }) => {
  const uid = await account(request, "minh@school.edu.vn");
  await signInToSettings(page, "minh@school.edu.vn");
  const opener = page.getByRole("button", { name: "Delete account" });
  await opener.click();

  const dialog = page.getByRole("alertdialog", { name: "Delete your account?" });
  await expect(dialog).toBeVisible();
  await expect(dialog.getByLabel("Type DELETE to confirm")).toBeFocused();
  await expect(page.locator("#root")).toHaveAttribute("inert", "");
  for (let i = 0; i < 5; i++) {
    await page.keyboard.press("Tab");
    expect(await dialog.evaluate((d) => d.contains(document.activeElement))).toBe(true);
  }
  // Escape closes it and focus goes back to the button.
  await page.keyboard.press("Escape");
  await expect(dialog).toHaveCount(0);
  await expect(opener).toBeFocused();
  await expect(page.locator("#root")).not.toHaveAttribute("inert", "");

  await opener.click();
  await dialog.getByLabel("Type DELETE to confirm").fill("delete");
  await dialog.getByLabel("Password").fill(PASSWORD);
  await dialog.getByRole("button", { name: "Delete account" }).click();
  await expect(dialog.getByLabel("Type DELETE to confirm")).toHaveAccessibleDescription("Type DELETE in capital letters to confirm.");
  await page.waitForTimeout(500);
  expect(await authUserExists(request, uid)).toBe(true);
  expect(await readDoc(request, `users/${uid}`)).not.toBeNull();

  // A wrong password deletes nothing.
  await dialog.getByLabel("Type DELETE to confirm").fill("DELETE");
  await dialog.getByLabel("Password").fill("not-my-password");
  await dialog.getByRole("button", { name: "Delete account" }).click();
  await expect(dialog.getByRole("alert")).toHaveText("Email or password is incorrect.");
  expect(await authUserExists(request, uid)).toBe(true);

  await dialog.getByLabel("Password").fill(PASSWORD);
  await dialog.getByRole("button", { name: "Delete account" }).click();
  await expect(toast(page)).toHaveText("Your account was deleted. You're learning as a guest.");
  await expect(page).toHaveURL(/#\/$/);
  await expect(page.locator(".sidebar .account")).toContainText("Guest");
  expect(await authUserExists(request, uid)).toBe(false);
  expect(await readDoc(request, `users/${uid}`)).toBeNull();
  expect(await readDoc(request, `users/${uid}/state/learning`)).toBeNull();
  const days = await request.get(`${FS}/users/${uid}/days`, { headers: OWNER });
  expect(((await days.json()) as { documents?: unknown[] }).documents ?? []).toHaveLength(0);
});

test("time zone change is locked for 24h after a change", async ({ page, request }) => {
  const uid = await account(request, "nga@school.edu.vn", 2);
  await signInToSettings(page, "nga@school.edu.vn");
  const locked = page.getByTestId("tz-locked");
  await expect(locked).toBeVisible();
  await expect(locked).toContainText("You changed your time zone in the last 24 hours");
  await expect(locked).toContainText("You can change it after");
  const select = page.locator("select#tz");
  await expect(select).toBeDisabled();
  await expect(select).toHaveAccessibleDescription(/You can change it after/);
  await expect(page.getByRole("button", { name: /Use this device's time zone/ })).toHaveCount(0);
  expect((await readDoc(request, `users/${uid}`))?.timezone?.stringValue).toBe("UTC");
});

test("an older change does not lock it", async ({ page, request }) => {
  await account(request, "oanh@school.edu.vn", 25);
  await signInToSettings(page, "oanh@school.edu.vn");
  await expect(page.locator("select#tz")).toBeEnabled();
  await expect(page.getByTestId("tz-locked")).toHaveCount(0);
});

test("an interrupted deletion is finished at the next start", async ({ page, request }) => {
  const uid = await account(request, "phuc@school.edu.vn");
  await signInToSettings(page, "phuc@school.edu.vn");
  // As if a deletion had been interrupted right after writing its marker.
  await page.evaluate(async (id) => {
    const db = await new Promise<IDBDatabase>((resolve, reject) => {
      const r = indexedDB.open("lgx");
      r.onsuccess = () => resolve(r.result);
      r.onerror = () => reject(r.error);
    });
    await new Promise<void>((resolve) => {
      const tx = db.transaction("meta", "readwrite");
      tx.objectStore("meta").put(id, "pendingDeletion");
      tx.oncomplete = () => resolve();
    });
    db.close();
  }, uid);
  await page.reload();
  await expect(page.getByTestId("toast")).toHaveText("Your account was deleted. You're learning as a guest.");
  await expect(page).toHaveURL(/#\/$/);
  await expect(page.locator(".sidebar .account")).toContainText("Guest");
  expect(await authUserExists(request, uid)).toBe(false);
  expect(await readDoc(request, `users/${uid}`)).toBeNull();
  expect(await readDoc(request, `users/${uid}/state/learning`)).toBeNull();
});
