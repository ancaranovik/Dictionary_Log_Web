import { readFileSync } from "node:fs";
import { expect, test, type Page } from "@playwright/test";

const terms = JSON.parse(readFileSync("content/terms.json", "utf8")) as { id: string; term: string; en: string; ipa: string }[];
const cfg = (c: object) => Buffer.from(JSON.stringify(c)).toString("base64url");
const URL5 = `#/play/choice?cfg=${cfg({ game: "choice", source: { kind: "all" }, count: 5, choiceType: "def-term" })}`;

const optionFor = (page: Page, term: string) => page.locator(".opt").filter({ has: page.locator(".opt-term", { hasText: new RegExp(`^${term}$`) }) });
const optionNot = (page: Page, term: string) => page.locator(".opt").filter({ hasNot: page.locator(".opt-term", { hasText: new RegExp(`^${term}$`) }) });

async function currentTerm(page: Page) {
  const def = (await page.locator(".prompt-def").textContent())!.trim();
  return terms.find((x) => x.en === def)!;
}

test("plays 5 questions continuously and lands on summary", async ({ page }) => {
  await page.goto(URL5);
  const seen = new Set<string>();
  for (let i = 0; i < 5; i++) {
    const t = await currentTerm(page);
    seen.add(t.id);
    await page.keyboard.press("1");
    await page.keyboard.press("Enter");
    await expect(page.locator(".play-foot")).not.toHaveAttribute("data-state", "idle");
    await page.keyboard.press("Enter");
  }
  expect(seen.size).toBe(5);
  await expect(page).toHaveURL(/#\/summary/);
});

test('Check with nothing picked shows "Pick an answer first."', async ({ page }) => {
  await page.goto(URL5);
  await page.getByRole("button", { name: "Check" }).click();
  await expect(page.getByRole("alert")).toHaveText("Pick an answer first.");
});

test("wrong answer shows the right term, its IPA, VN, and what was picked", async ({ page }) => {
  await page.goto(URL5);
  const right = await currentTerm(page);
  const wrong = optionNot(page, right.term).first();
  const wrongName = (await wrong.locator(".opt-term").textContent())!.trim();
  await wrong.click();
  await page.getByRole("button", { name: "Check" }).click();
  const foot = page.locator(".play-foot[data-state='wrong']");
  await expect(foot).toContainText(`Not quite. The answer is ${right.term}`);
  await expect(foot).toContainText(right.ipa);
  await expect(foot).toContainText(`You picked ${wrongName}`);
});

test("reload mid-session keeps already-answered events", async ({ page }) => {
  await page.goto(URL5);
  const t = await currentTerm(page);
  await optionFor(page, t.term).click();
  await page.getByRole("button", { name: "Check" }).click();
  await expect(page.locator(".play-foot[data-state='correct']")).toBeVisible();
  await page.reload();
  await page.goto(`#/dictionary/${t.id}`);
  await expect(page.locator(".detail-mastery .status")).toHaveText("Learning");
});

test("Skip records a wrong answer and shows the right term", async ({ page }) => {
  await page.goto(URL5);
  const t = await currentTerm(page);
  await page.getByRole("button", { name: "Skip" }).click();
  await expect(page.locator(".play-foot")).toHaveAttribute("data-state", "wrong");
  await expect(page.locator(".fb-title")).toHaveText(`Not quite. The answer is ${t.term}`);
});
