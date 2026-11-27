import { expect, test } from "@playwright/test";

test("starting a game opens /play with a valid config", async ({ page }) => {
  await page.goto("#/practice");
  await page.getByRole("radio", { name: /Typing Challenge/ }).click();
  await page.getByRole("button", { name: "Start Typing Challenge" }).click();
  await expect(page).toHaveURL(/#\/play\/typing\?cfg=/);
  await expect(page.getByRole("heading", { name: "Typing Challenge" })).toBeVisible();
});

test("mobile: choosing a game opens the setup sheet above the top bar", async ({ page, isMobile }) => {
  test.skip(!isMobile, "mobile only");
  await page.goto("#/practice");
  await page.getByRole("radio", { name: /Flashcards/ }).click();
  const start = page.getByRole("button", { name: "Start Flashcards" });
  await expect(start).toBeVisible();
  await page.getByRole("button", { name: "Close setup" }).click();
  await expect(start).not.toBeInViewport();
});

test("a topic link from the dictionary preselects that topic", async ({ page, isMobile }) => {
  await page.goto("#/practice?topic=cargo");
  if (isMobile) await page.getByRole("radio", { name: /Multiple Choice/ }).click(); // the setup lives in a sheet on mobile
  await expect(page.locator("#setup-topic")).toHaveValue("cargo");
  await expect(page.getByText("8 terms in Cargo & Packaging.")).toBeVisible();
});

test("a broken play link explains itself", async ({ page }) => {
  await page.goto("#/play/choice?cfg=garbage");
  await expect(page.getByRole("heading", { name: "That practice link is broken. Choose a game to start again." })).toBeVisible();
});
