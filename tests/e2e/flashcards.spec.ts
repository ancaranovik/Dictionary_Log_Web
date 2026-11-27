import { readFileSync } from "node:fs";
import { expect, test } from "@playwright/test";

const terms = JSON.parse(readFileSync("content/terms.json", "utf8")) as { term: string; en: string }[];
const cfg = (c: object) => Buffer.from(JSON.stringify(c)).toString("base64url");
const url = (front: "term" | "meaning") => `#/play/flashcards?cfg=${cfg({ game: "flashcards", source: { kind: "all" }, count: 5, flashFront: front })}`;

test("ratings are hidden before flipping; Space flips and shows them", async ({ page }) => {
  await page.goto(url("term"));
  await expect(page.locator(".card.top .card-term")).toBeVisible();
  await expect(page.getByRole("group", { name: "How well did you know it?" })).toHaveCount(0);
  await page.keyboard.press("Space");
  await expect(page.locator(".card.top.flipped")).toHaveCount(1);
  await expect(page.getByRole("group", { name: "How well did you know it?" })).toBeVisible();
});

test("rating 3 advances to the next card and records a flashcard event", async ({ page }) => {
  await page.goto(url("term"));
  const first = await page.locator(".card.top .card-term").textContent();
  await page.keyboard.press("Space");
  await page.keyboard.press("3");
  await expect(page.locator(".card.top .card-term")).not.toHaveText(first!);
  await expect(page.locator(".xp-live strong")).toHaveText("5");
});

test("swipe right past 90px rates good (mobile viewport)", async ({ page, isMobile }) => {
  test.skip(!isMobile, "mobile only");
  await page.goto(url("term"));
  const first = await page.locator(".card.top .card-term").textContent();
  await page.locator(".card.top").click();
  const box = (await page.locator(".deck").boundingBox())!;
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width / 2 + 160, box.y + box.height / 2, { steps: 8 });
  await page.mouse.up();
  await expect(page.locator(".card.top .card-term")).not.toHaveText(first!);
});

test("meaning-first shows the definition on the front", async ({ page }) => {
  await page.goto(url("meaning"));
  const def = (await page.locator(".card.top .card-front .card-en").textContent())!.trim();
  expect(terms.some((x) => x.en === def)).toBe(true);
});
