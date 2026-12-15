import { test, expect } from "@playwright/test";

test("Frontend Bug Hunter: game center and mobile layout", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/");
  await expect(page).toHaveTitle(/Betting Agency/i);
  await expect(page.locator("#game-board")).toBeVisible();
  await expect(page.locator("#game-grid")).toBeVisible();
  await expect(page.locator("#game-refresh")).toBeVisible();
  await page.getByRole("button", { name: "NBA", exact: true }).click();
  await expect(page.locator('[data-game-sport="nba"]')).toHaveClass(/selected/);
  const dimensions = await page.evaluate(() => ({
    viewport: document.documentElement.clientWidth,
    page: document.documentElement.scrollWidth
  }));
  expect(dimensions.page).toBeLessThanOrEqual(dimensions.viewport + 1);
});

test("Frontend Bug Hunter: league filters remain usable at desktop width", async ({ page }) => {
  await page.setViewportSize({ width: 1365, height: 900 });
  await page.goto("/");
  await page.getByRole("button", { name: "NFL", exact: true }).click();
  await expect(page.locator('[data-game-sport="nfl"]')).toHaveClass(/selected/);
});
