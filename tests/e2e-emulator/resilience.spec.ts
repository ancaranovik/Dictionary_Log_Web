import { readFileSync } from "node:fs";
import { expect, test, type APIRequestContext, type BrowserContext, type Page } from "@playwright/test";

// Resilience (Task 6.1, Review Focus 4). Runs against the local emulators only (project demo-lgx):
// this build HAS a Firebase config, so "Firebase unreachable" is a real failure, not a missing feature.
const PROJECT = "demo-lgx";
const AUTH = "http://127.0.0.1:9099";
const FS = `http://127.0.0.1:8080/v1/projects/${PROJECT}/databases/(default)/documents`;
const OWNER = { Authorization: "Bearer owner" }; // emulator admin: bypasses the rules
const PASSWORD = "Container42!";

const terms = JSON.parse(readFileSync("content/terms.json", "utf8")) as { id: string; term: string; en: string }[];
const cfg = (c: object) => Buffer.from(JSON.stringify(c)).toString("base64url");
const CHOICE5 = `#/play/choice?cfg=${cfg({ game: "choice", source: { kind: "all" }, count: 5, choiceType: "def-term" })}`;

/** Every host the Firebase SDK can reach: the emulators here, the real services in production. */
const FIREBASE_HOSTS = ["http://127.0.0.1:9099/**", "http://127.0.0.1:8080/**", "**/*.googleapis.com/**", "**/*.firebaseapp.com/**"];

test.beforeEach(async ({ request }) => {
  await request.delete(`${AUTH}/emulator/v1/projects/${PROJECT}/accounts`);
  await request.delete(`http://127.0.0.1:8080/emulator/v1/projects/${PROJECT}/databases/(default)/documents`);
});

// --- helpers ----------------------------------------------------------------------

async function blockFirebase(target: Page | BrowserContext): Promise<void> {
  for (const url of FIREBASE_HOSTS) await target.route(url, (r) => r.abort("internetdisconnected"));
}

async function unblockFirebase(target: Page | BrowserContext): Promise<void> {
  for (const url of FIREBASE_HOSTS) await target.unroute(url);
}

/** A verified account with a profile and 40 XP of remote progress, so sign-in goes straight home. */
async function accountWithProgress(request: APIRequestContext, email: string): Promise<string> {
  await request.post(`${AUTH}/identitytoolkit.googleapis.com/v1/accounts:signUp?key=demo-key`, { data: { email, password: PASSWORD } });
  const res = await request.post(`${AUTH}/identitytoolkit.googleapis.com/v1/projects/${PROJECT}/accounts:lookup`, {
    headers: OWNER,
    data: { email: [email] },
  });
  const uid = ((await res.json()) as { users: { localId: string }[] }).users[0]!.localId;
  await request.post(`${AUTH}/identitytoolkit.googleapis.com/v1/projects/${PROJECT}/accounts:update`, {
    headers: OWNER,
    data: { localId: uid, emailVerified: true },
  });
  const fields = {
    uiLanguage: { stringValue: "en" },
    translationLanguage: { stringValue: "vi" },
    timezone: { stringValue: "UTC" },
    dailyGoalXp: { integerValue: "30" },
    schemaVersion: { integerValue: "1" },
  };
  await request.patch(`${FS}/users/${uid}`, { headers: OWNER, data: { fields } });
  await request.patch(`${FS}/users/${uid}/state/learning`, { headers: OWNER, data: { fields: { xpTotal: { integerValue: "40" } } } });
  return uid;
}

async function signIn(page: Page, email: string): Promise<void> {
  await page.goto("#/auth");
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password", { exact: true }).fill(PASSWORD);
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await expect(page).toHaveURL(/#\/$/);
  await expect(page.locator("html")).toHaveAttribute("data-sync", "synced", { timeout: 15_000 });
}

/** The term ids in the remote learning doc's `words` map. */
async function remoteWords(request: APIRequestContext, uid: string): Promise<string[]> {
  const res = await request.get(`${FS}/users/${uid}/state/learning`, { headers: OWNER });
  if (!res.ok()) return [];
  const body = (await res.json()) as { fields?: { words?: { mapValue?: { fields?: Record<string, unknown> } } } };
  return Object.keys(body.fields?.words?.mapValue?.fields ?? {});
}

async function currentTerm(page: Page) {
  const def = (await page.locator(".prompt-def").textContent())!.trim();
  return terms.find((x) => x.en === def)!;
}

/** Answers `n` Multiple Choice questions (option 1, whatever it is); returns the asked term ids. */
async function answerChoice(page: Page, n: number): Promise<string[]> {
  const asked: string[] = [];
  for (let i = 0; i < n; i++) {
    asked.push((await currentTerm(page)).id);
    await page.keyboard.press("1");
    await page.keyboard.press("Enter");
    await expect(page.locator(".play-foot")).not.toHaveAttribute("data-state", "idle");
    if (i < n - 1) {
      await page.keyboard.press("Enter");
      await expect(page.locator(".play-foot")).toHaveAttribute("data-state", "idle");
    }
  }
  return asked;
}

async function dictionaryAndFiveQuestions(page: Page): Promise<void> {
  await page.goto("#/dictionary");
  await page.getByLabel("Search terms").fill("thue");
  await expect(page.getByRole("listbox", { name: "Terms" }).getByRole("option")).toHaveCount(9);

  await page.goto(CHOICE5);
  await expect(page.locator(".prompt-def")).toBeVisible();
  await answerChoice(page, 5);
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL(/#\/summary/);
}

// --- tests ------------------------------------------------------------------------

test("app works with Firebase unreachable: guest", async ({ page }) => {
  await blockFirebase(page);
  await page.goto("#/");
  await expect(page.locator("h1").first()).toBeVisible();
  await expect(page.locator(".boot")).toHaveCount(0, { timeout: 10_000 });
  await dictionaryAndFiveQuestions(page);
});

test("app works with Firebase unreachable: a signed-in learner reopening the app", async ({ page, request }) => {
  const uid = await accountWithProgress(request, "lan@school.edu.vn");
  await signIn(page, "lan@school.edu.vn");

  await blockFirebase(page);
  await page.reload();
  await expect(page.locator("h1").first()).toBeVisible();
  await expect(page.locator(".boot")).toHaveCount(0, { timeout: 10_000 });
  await dictionaryAndFiveQuestions(page);
  // Nothing could reach the server; the answers wait in this browser's queue.
  expect(await remoteWords(request, uid)).toEqual([]);

  await unblockFirebase(page);
  await page.reload();
  await expect.poll(async () => (await remoteWords(request, uid)).length, { timeout: 20_000 }).toBeGreaterThanOrEqual(5);
});

test("answers made offline sync after going online", async ({ page, context, request }) => {
  const uid = await accountWithProgress(request, "minh@school.edu.vn");
  await signIn(page, "minh@school.edu.vn");

  await context.setOffline(true);
  await page.goto(CHOICE5);
  await expect(page.locator(".prompt-def")).toBeVisible();
  const asked = await answerChoice(page, 5);
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL(/#\/summary/);
  await page.waitForTimeout(1000);
  expect(await remoteWords(request, uid)).toEqual([]);

  // Back online: the queue flushes without a reload.
  await context.setOffline(false);
  await expect.poll(async () => (await remoteWords(request, uid)).sort(), { timeout: 30_000 }).toEqual([...asked].sort());
  await expect(page.locator("html")).toHaveAttribute("data-sync", "synced", { timeout: 15_000 });
});

test("closing the tab mid-session loses no answered event", async ({ page, context, request }) => {
  const uid = await accountWithProgress(request, "phuong@school.edu.vn");
  await signIn(page, "phuong@school.edu.vn");

  // Firestore unreachable for this tab, so the answers can only survive in the local queue.
  await blockFirebase(page);
  await page.goto(CHOICE5);
  await expect(page.locator(".prompt-def")).toBeVisible();
  const asked = await answerChoice(page, 2);
  await page.close();
  expect(await remoteWords(request, uid)).toEqual([]);

  // A new tab with a working network: the two answered questions reach the account.
  const next = await context.newPage();
  await next.goto("#/");
  await expect.poll(async () => (await remoteWords(request, uid)).sort(), { timeout: 20_000 }).toEqual([...asked].sort());
});
