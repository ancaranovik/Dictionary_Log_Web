import { readFileSync } from "node:fs";
import { expect, test, type Page } from "@playwright/test";

const terms = JSON.parse(readFileSync("content/terms.json", "utf8")) as { id: string; term: string; en: string }[];
const cfg = (c: object) => Buffer.from(JSON.stringify(c)).toString("base64url");

async function typeOne(page: Page) {
  await page.goto(`#/play/typing?cfg=${cfg({ game: "typing", source: { kind: "all" }, count: 5 })}`);
  const def = (await page.locator(".prompt-def").textContent())!.trim();
  const t = terms.find((x) => x.en === def)!;
  await page.getByLabel("Your answer").fill(t.term);
  await page.keyboard.press("Enter");
  await expect(page.locator(".play-foot")).toHaveAttribute("data-state", "correct");
  return t;
}

test("a fresh learner sees a clear yard on Home", async ({ page }) => {
  await page.goto("#/");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Your yard is clear for today");
  await expect(page.getByRole("link", { name: "Learn new words" })).toBeVisible();
});

test("after practising, the word's container is filled in the yard", async ({ page }) => {
  const t = await typeOne(page);
  await page.goto("#/progress");
  const box = page.getByRole("listitem", { name: `${t.term}, Learning` });
  await expect(box).toBeVisible();
  await expect(box.locator("span")).toHaveAttribute("style", /height: 15%/);
});

test("guest prompt appears on the summary and never blocks navigation", async ({ page }) => {
  await page.goto(`#/play/matching?cfg=${cfg({ game: "matching", source: { kind: "topic", topic: "cargo" }, count: "all", matchingPairs: 4 })}`);
  await expect(page.locator("[data-term]")).toHaveCount(4);
  const ids = await page.locator("[data-term]").evaluateAll((els) => els.map((e) => e.getAttribute("data-term")!));
  for (const id of ids) {
    await page.locator(`[data-term="${id}"]`).click();
    await page.locator(`[data-meaning="${id}"]`).click();
  }
  await expect(page).toHaveURL(/#\/summary/);
  await expect(page.getByText("New best time")).toBeVisible();
  await expect(page.getByText("Progress saved in this browser")).toBeVisible();
  await page.getByRole("link", { name: "Back to practice" }).click();
  await expect(page).toHaveURL(/#\/practice/);
});
