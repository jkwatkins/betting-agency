import { test, expect } from "@playwright/test";

test("Regression Bug Hunter: core product areas are present", async ({ page }) => {
  await page.goto("/");
  for (const id of ["dashboard", "feed", "research", "picks", "builder", "wagers", "ledger", "performance", "agents"]) {
    await expect(page.locator("#" + id)).toHaveCount(1);
  }
  await expect(page.locator("#backup")).toBeVisible();
  await expect(page.locator("#restore")).toBeVisible();
  await expect(page.locator("#agent-list")).toBeVisible();
  await expect(page.locator("#agent-list")).toContainText("Competitor Prop Researcher");
  await expect(page.locator("#agent-list")).toContainText("Frontend Bug Hunter");
  await expect(page.locator("#agent-list")).toContainText("Regression Bug Hunter");
});

test("Regression Bug Hunter: refresh control stays enabled after the initial load", async ({ page }) => {
  await page.goto("/");
  await expect(page.locator("#game-refresh")).toBeEnabled();
  await page.locator("#game-refresh").click();
  await expect(page.locator("#game-refresh")).toBeEnabled({ timeout: 30_000 });
});
