import { expect, test } from "@playwright/test";

const ROUTES = ["#/", "#/dictionary", "#/dictionary/demurrage", "#/practice", "#/progress", "#/settings", "#/play/choice", "#/summary", "#/auth", "#/onboarding"];

for (const route of ROUTES) {
  test(`route ${route} loads without console errors or horizontal overflow`, async ({ page }) => {
    const errors: string[] = [];
    page.on("console", (m) => m.type() === "error" && errors.push(m.text()));
    page.on("pageerror", (e) => errors.push(String(e)));
    await page.goto(route);
    await expect(page.locator("h1").first()).toBeVisible();
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    expect(overflow).toBeLessThanOrEqual(0);
    expect(errors).toEqual([]);
  });
}

test("navigating to another page starts at the top", async ({ page, isMobile }) => {
  test.skip(isMobile, "on mobile the deep link opens the full-screen detail over the navigation");
  await page.goto("#/dictionary/telematics");
  await page.evaluate(() => window.scrollTo(0, 2000));
  await page.getByRole("link", { name: "Home" }).first().click();
  await expect(page).toHaveURL(/#\/$/);
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(0);
});
