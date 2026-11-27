import { readFileSync } from "node:fs";
import { expect, test, type Page } from "@playwright/test";

const terms = JSON.parse(readFileSync("content/terms.json", "utf8")) as { id: string; term: string; en: string }[];
const cfg = (c: object) => Buffer.from(JSON.stringify(c)).toString("base64url");
const URL = `#/play/typing?cfg=${cfg({ game: "typing", source: { kind: "all" }, count: 5 })}`;

async function current(page: Page) {
  const def = (await page.locator(".prompt-def").textContent())!.trim();
  return terms.find((x) => x.en === def)!;
}
const oneOff = (s: string) => s.slice(0, -1) + (s.endsWith("x") ? "y" : "x");
async function scoreOf(page: Page, id: string) {
  await page.goto(`#/dictionary/${id}`);
  return (await page.locator(".detail-mastery-row .muted").textContent())!.trim();
}

test("first try gives the full typing score", async ({ page }) => {
  await page.goto(URL);
  const t = await current(page);
  await page.getByLabel("Your answer").fill(t.term.toUpperCase());
  await page.keyboard.press("Enter");
  await expect(page.locator(".play-foot")).toHaveAttribute("data-state", "correct");
  expect(await scoreOf(page, t.id)).toBe("15 / 100");
});

test('after "almost", one fix then correct records after-fix', async ({ page }) => {
  await page.goto(URL);
  const t = await current(page);
  await page.getByLabel("Your answer").fill(oneOff(t.term));
  await page.keyboard.press("Enter");
  await expect(page.getByText("Almost! Check the spelling and try once more.")).toBeVisible();
  await page.getByLabel("Your answer").fill(t.term);
  await page.keyboard.press("Enter");
  await expect(page.locator(".fb-title")).toHaveText("Correct after one fix");
  expect(await scoreOf(page, t.id)).toBe("8 / 100");
});

test("hints reveal in order: meaning, first letter, letter count; then a correct answer is after-hint", async ({ page }) => {
  await page.goto(URL);
  const t = await current(page);
  const hint = page.getByRole("button", { name: /Hint/ });
  await hint.click();
  await expect(page.locator(".hints li").nth(0)).toContainText("Meaning:");
  await hint.click();
  await expect(page.locator(".hints li").nth(1)).toContainText(`Starts with “${t.term[0]}”`);
  await hint.click();
  await expect(page.locator(".hints li").nth(2)).toContainText("letters)");
  await page.getByLabel("Your answer").fill(t.term);
  await page.keyboard.press("Enter");
  await expect(page.locator(".fb-title")).toHaveText("Correct with a hint");
  expect(await scoreOf(page, t.id)).toBe("4 / 100");
});

test("Skip records wrong", async ({ page }) => {
  await page.goto(URL);
  const t = await current(page);
  await page.getByRole("button", { name: "Skip" }).click();
  await expect(page.locator(".play-foot")).toHaveAttribute("data-state", "wrong");
  await expect(page.locator(".fb-title")).toHaveText(`The answer is ${t.term}`);
});
