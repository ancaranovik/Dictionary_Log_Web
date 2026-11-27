import { expect, test } from "@playwright/test";

const rows = (page: import("@playwright/test").Page) => page.getByRole("listbox", { name: "Terms" }).getByRole("option");

test('"thue" shows 9 rows', async ({ page }) => {
  await page.goto("#/dictionary");
  await page.getByLabel("Search terms").fill("thue");
  await expect(rows(page)).toHaveCount(9);
});

test("empty state offers Clear filters", async ({ page }) => {
  await page.goto("#/dictionary");
  await page.getByLabel("Search terms").fill("zzzz");
  await expect(page.getByText("No terms match “zzzz”")).toBeVisible();
  await page.getByRole("button", { name: "Clear filters" }).click();
  await expect(rows(page)).toHaveCount(80);
});

test("deep link #/dictionary/detention opens detention", async ({ page }) => {
  await page.goto("#/dictionary/detention");
  await expect(page.getByRole("heading", { name: "Detention", level: 2 })).toBeVisible();
});

test("mobile: tapping a row opens detail, Back closes it", async ({ page, isMobile }) => {
  test.skip(!isMobile, "mobile only");
  await page.goto("#/dictionary");
  await rows(page).nth(3).click();
  const back = page.getByRole("button", { name: "Back to list" });
  await expect(back).toBeVisible();
  await back.click();
  await expect(back).toBeHidden();
});

test("skeleton shows under ?preview=skeleton (e2e build only)", async ({ page }) => {
  await page.goto("#/dictionary?preview=skeleton");
  await expect(page.locator(".skel").first()).toBeVisible();
});
