import { expect, test, type APIRequestContext, type Page } from "@playwright/test";

// Runs against the local emulators only (playwright.emulator.config.ts). Project: demo-lgx.
const PROJECT = "demo-lgx";
const AUTH = "http://127.0.0.1:9099";
const FS = `http://127.0.0.1:8080/v1/projects/${PROJECT}/databases/(default)/documents`;
const OWNER = { Authorization: "Bearer owner" }; // emulator admin: bypasses the rules
const PASSWORD = "Container42!";

const cfg = (c: object) => Buffer.from(JSON.stringify(c)).toString("base64url");
const FLASHCARDS = `#/play/flashcards?cfg=${cfg({ game: "flashcards", source: { kind: "all" }, count: 5, flashFront: "term" })}`;

test.beforeEach(async ({ request }) => {
  await request.delete(`${AUTH}/emulator/v1/projects/${PROJECT}/accounts`);
  await request.delete(`http://127.0.0.1:8080/emulator/v1/projects/${PROJECT}/databases/(default)/documents`);
});

// --- emulator helpers ---------------------------------------------------------

async function uidOf(request: APIRequestContext, email: string): Promise<string> {
  const res = await request.post(`${AUTH}/identitytoolkit.googleapis.com/v1/projects/${PROJECT}/accounts:lookup`, {
    headers: OWNER,
    data: { email: [email] },
  });
  const body = (await res.json()) as { users?: { localId: string }[] };
  const uid = body.users?.[0]?.localId;
  if (!uid) throw new Error(`no account for ${email}: ${JSON.stringify(body)}`);
  return uid;
}

async function oobCode(request: APIRequestContext, email: string, type: "VERIFY_EMAIL" | "PASSWORD_RESET") {
  const res = await request.get(`${AUTH}/emulator/v1/projects/${PROJECT}/oobCodes`);
  const { oobCodes } = (await res.json()) as { oobCodes: { email: string; requestType: string; oobLink: string }[] };
  return oobCodes.filter((c) => c.email === email && c.requestType === type);
}

/** A Firestore document's fields, or null when it does not exist. */
async function readDoc(request: APIRequestContext, path: string): Promise<Record<string, Record<string, string>> | null> {
  const res = await request.get(`${FS}/${path}`, { headers: OWNER });
  if (res.status() === 404) return null;
  return ((await res.json()) as { fields: Record<string, Record<string, string>> }).fields;
}

async function createAccount(request: APIRequestContext, email: string, verified: boolean): Promise<string> {
  await request.post(`${AUTH}/identitytoolkit.googleapis.com/v1/accounts:signUp?key=demo-key`, { data: { email, password: PASSWORD } });
  const uid = await uidOf(request, email);
  if (verified) {
    await request.post(`${AUTH}/identitytoolkit.googleapis.com/v1/projects/${PROJECT}/accounts:update`, {
      headers: OWNER,
      data: { localId: uid, emailVerified: true },
    });
  }
  return uid;
}

// --- app helpers ------------------------------------------------------------------

/** One flashcard rated as a guest: one learning event in this browser's guest queue. */
async function playOneCardAsGuest(page: Page): Promise<void> {
  await page.goto(FLASHCARDS);
  await expect(page.locator(".card.top .card-term")).toBeVisible();
  await page.keyboard.press("Space");
  await page.keyboard.press("3");
  await expect(page.locator(".xp-live strong")).toHaveText("5");
}

async function signUp(page: Page, name: string, email: string): Promise<void> {
  await page.goto("#/auth?mode=signup");
  await page.getByLabel("Name").fill(name);
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password", { exact: true }).fill(PASSWORD);
  await page.getByRole("button", { name: "Create account" }).click();
}

// --- tests ------------------------------------------------------------------------

test("sign-up validation messages", async ({ page, request }) => {
  await page.goto("#/auth?mode=signup");
  await page.getByRole("button", { name: "Create account" }).click();
  await expect(page.getByLabel("Name")).toHaveAccessibleDescription("Enter your name.");
  await expect(page.getByLabel("Email")).toHaveAccessibleDescription("Enter your email.");
  await expect(page.getByLabel("Password", { exact: true })).toHaveAccessibleDescription("Enter your password.");
  await expect(page.getByLabel("Name")).toBeFocused();

  await page.getByLabel("Name").fill("An Nguyen");
  await page.getByLabel("Email").fill("an@school");
  await page.getByLabel("Password", { exact: true }).fill("short");
  await expect(page.getByText("Too short")).toBeVisible();
  await page.getByRole("button", { name: "Create account" }).click();
  await expect(page.getByLabel("Email")).toHaveAccessibleDescription("That email doesn't look right. Check for typos.");
  await expect(page.getByLabel("Password", { exact: true })).toHaveAccessibleDescription("Use at least 8 characters.");

  // A server-side rejection lands next to its field too.
  await createAccount(request, "taken@school.edu.vn", false);
  await page.getByLabel("Email").fill("taken@school.edu.vn");
  await page.getByLabel("Password", { exact: true }).fill(PASSWORD);
  await page.getByRole("button", { name: "Create account" }).click();
  await expect(page.getByLabel("Email")).toHaveAccessibleDescription(/An account already uses this email/);
});

test("unverified email shows the verify banner and does not sync", async ({ page, request }) => {
  await playOneCardAsGuest(page);
  await signUp(page, "An Nguyen", "an@school.edu.vn");

  await expect(page).toHaveURL(/#\/$/);
  const banner = page.getByRole("region", { name: "Verify your email to sync" });
  await expect(banner).toBeVisible();
  await expect(banner).toContainText("an@school.edu.vn");
  await expect(page.locator(".sidebar .account")).toContainText("An Nguyen");
  await expect(page.locator(".sidebar .account .avatar")).toHaveText("AN");
  // The guest card moved to the new account and still counts on this device.
  await expect(page.locator(".sidebar-foot")).toContainText("5 XP");

  const uid = await uidOf(request, "an@school.edu.vn");
  expect(await oobCode(request, "an@school.edu.vn", "VERIFY_EMAIL")).toHaveLength(1);
  // "I've verified" before opening the link: still unverified, still nothing synced.
  await banner.getByRole("button", { name: "I've verified" }).click();
  await expect(banner).toContainText("Not verified yet");
  await page.waitForTimeout(1500);
  expect(await readDoc(request, `users/${uid}/state/learning`)).toBeNull();
  expect(await readDoc(request, `users/${uid}`)).toBeNull();
});

test.describe("with a browser that reports a legacy time zone alias", () => {
  test.use({ timezoneId: "Asia/Saigon" });

  test("sign-up → onboarding → home with a detected time zone", async ({ page, request }) => {
    await playOneCardAsGuest(page);
    await signUp(page, "Binh Tran", "binh@school.edu.vn");
    const banner = page.getByRole("region", { name: "Verify your email to sync" });
    await expect(banner).toBeVisible();

    // Open the verification link the Auth emulator "sent".
    const [code] = await oobCode(request, "binh@school.edu.vn", "VERIFY_EMAIL");
    expect(code).toBeDefined();
    expect((await request.get(code!.oobLink)).ok()).toBe(true);
    await banner.getByRole("button", { name: "I've verified" }).click();

    // No profile yet → onboarding.
    await expect(page).toHaveURL(/#\/onboarding$/);
    await expect(page.getByRole("heading", { name: "Choose your languages" })).toBeVisible();
    await expect(page.getByRole("radio", { name: /Tiếng Việt/ }).last()).toHaveAttribute("aria-checked", "true");
    await page.getByRole("button", { name: "Continue" }).click();

    await expect(page.getByRole("heading", { name: "Confirm your time zone" })).toBeVisible();
    await expect(page.getByText("Detected from your browser")).toBeVisible();
    await expect(page.getByTestId("tz-name")).toContainText("Ho Chi Minh");
    await page.getByRole("button", { name: "Continue" }).click();

    await expect(page.getByRole("heading", { name: "Set a daily goal" })).toBeVisible();
    await page.getByRole("radio", { name: /Serious/ }).click();
    await page.getByRole("button", { name: "Start learning" }).click();

    await expect(page).toHaveURL(/#\/$/);
    await expect(banner).toHaveCount(0);
    await expect(page.locator(".sidebar-foot")).toContainText("/ 120 XP");

    const uid = await uidOf(request, "binh@school.edu.vn");
    const profile = await readDoc(request, `users/${uid}`);
    expect(profile?.timezone?.stringValue).toBe("Asia/Ho_Chi_Minh"); // canonical, not the alias
    expect(profile?.dailyGoalXp?.integerValue).toBe("120");
    expect(profile?.uiLanguage?.stringValue).toBe("en");
    expect(profile?.translationLanguage?.stringValue).toBe("vi");
    expect(profile?.schemaVersion?.integerValue).toBe("1");
    expect(profile?.displayName?.stringValue).toBe("Binh Tran");
    expect(profile?.onboardedAt?.timestampValue).toBeTruthy();
    expect(profile?.timezoneChangedAt?.timestampValue).toBeTruthy();
    // Once verified, the guest card made before sign-up syncs to the account.
    await expect
      .poll(async () => (await readDoc(request, `users/${uid}/state/learning`))?.xpTotal?.integerValue, { timeout: 10_000 })
      .toBe("5");
  });
});

test("password reset shows the check-your-email state", async ({ page, request }) => {
  await createAccount(request, "chi@school.edu.vn", true);
  await page.goto("#/auth");
  await page.getByRole("button", { name: "Forgot password?" }).click();
  await expect(page.getByRole("heading", { name: "Reset your password" })).toBeVisible();
  await expect(page.getByLabel("Password", { exact: true })).toHaveCount(0);
  await page.getByLabel("Email").fill("chi@school.edu.vn");
  await page.getByRole("button", { name: "Send reset link" }).click();

  await expect(page.getByRole("heading", { name: "Check your email" })).toBeVisible();
  await expect(page.getByRole("status")).toContainText("chi@school.edu.vn");
  expect(await oobCode(request, "chi@school.edu.vn", "PASSWORD_RESET")).toHaveLength(1);

  // An unknown address gets the same answer: the screen never reveals which emails have accounts.
  await page.getByRole("button", { name: "Back to sign in" }).click();
  await page.getByRole("button", { name: "Forgot password?" }).click();
  await page.getByLabel("Email").fill("nobody@school.edu.vn");
  await page.getByRole("button", { name: "Send reset link" }).click();
  await expect(page.getByRole("heading", { name: "Check your email" })).toBeVisible();
});

test("wrong password shows one generic message", async ({ page, request }) => {
  await createAccount(request, "dung@school.edu.vn", true);
  await page.goto("#/auth");
  await page.getByLabel("Email").fill("dung@school.edu.vn");
  await page.getByLabel("Password", { exact: true }).fill("not-the-password");
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await expect(page.getByRole("alert")).toHaveText("Email or password is incorrect.");
  await page.getByLabel("Email").fill("nobody@school.edu.vn");
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await expect(page.getByRole("alert")).toHaveText("Email or password is incorrect.");
});

test("signing in to an account with progress asks before adding guest progress", async ({ page, request }) => {
  const uid = await createAccount(request, "em@school.edu.vn", true);
  const fields = {
    uiLanguage: { stringValue: "en" },
    translationLanguage: { stringValue: "vi" },
    timezone: { stringValue: "UTC" },
    dailyGoalXp: { integerValue: "30" },
    schemaVersion: { integerValue: "1" },
  };
  await request.patch(`${FS}/users/${uid}`, { headers: OWNER, data: { fields } });
  await request.patch(`${FS}/users/${uid}/state/learning`, { headers: OWNER, data: { fields: { xpTotal: { integerValue: "40" } } } });

  await playOneCardAsGuest(page);
  await page.goto("#/auth");
  await page.getByLabel("Email").fill("em@school.edu.vn");
  await page.getByLabel("Password", { exact: true }).fill(PASSWORD);
  await page.getByRole("button", { name: "Sign in", exact: true }).click();

  const dialog = page.getByRole("dialog", { name: "Add this device's guest progress to your account?" });
  await expect(dialog).toBeVisible();
  await expect(dialog).toContainText("1 answer");
  // The account's own preferences win on this device (goal 30 from the profile).
  await expect(page.locator(".sidebar-foot")).toContainText("/ 30 XP");
  await dialog.getByRole("button", { name: "Add to my account" }).click();
  await expect(dialog).toHaveCount(0);
  await expect
    .poll(async () => (await readDoc(request, `users/${uid}/state/learning`))?.xpTotal?.integerValue, { timeout: 10_000 })
    .toBe("45");

  // Signing out returns to an empty guest: the progress now belongs to the account.
  await page.goto("#/settings");
  await page.getByRole("button", { name: "Sign out" }).click();
  await expect(page.locator(".sidebar .account")).toContainText("Guest");
  await expect(page.locator(".sidebar-foot")).toContainText("0 XP");
});
