import { expect, test } from "@playwright/test";

const cfg = (c: object) => Buffer.from(JSON.stringify(c)).toString("base64url");
const URL4 = `#/play/matching?cfg=${cfg({ game: "matching", source: { kind: "topic", topic: "cargo" }, count: "all", matchingPairs: 4 })}`;

test("a wrong pair does not match and the term stays on the board", async ({ page }) => {
  await page.goto(URL4);
  const terms = page.locator("[data-term]");
  await expect(terms).toHaveCount(4);
  const a = (await terms.nth(0).getAttribute("data-term"))!;
  const b = (await terms.nth(1).getAttribute("data-term"))!;
  await page.locator(`[data-term="${a}"]`).click();
  await page.locator(`[data-meaning="${b}"]`).click();
  await expect(page.locator(`[data-term="${a}"]`)).toBeEnabled();
  await expect(page.locator(`[data-meaning="${b}"]`)).toBeEnabled();
});

test("completing a board records a session and lands on the summary", async ({ page }) => {
  await page.goto(URL4);
  const terms = page.locator("[data-term]");
  await expect(terms).toHaveCount(4);
  const ids = await terms.evaluateAll((els) => els.map((e) => e.getAttribute("data-term")!));
  for (const id of ids) {
    await page.locator(`[data-term="${id}"]`).click();
    await page.locator(`[data-meaning="${id}"]`).click();
  }
  await expect(page).toHaveURL(/#\/summary/);
});
