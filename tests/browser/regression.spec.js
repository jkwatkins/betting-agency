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


test("Regression Bug Hunter: tracked player props remain visible after reload", async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem("betting-agency-data-v1", JSON.stringify({
      research: [{ id: "tracked-prop-regression", subject: "Test Player", market: "Points", side: "OVER", line: "22.5", target: 22.5, sport: "nba", matchup: "Away at Home", status: "tracked", eventId: "test-game", playerId: "test-player", currentStat: 0 }],
      wagers: [], recommendations: [], audit: []
    }));
  });
  await page.goto("/");
  await expect(page.locator("#live-tracking-list")).toContainText("Test Player");
  await expect(page.locator("#live-tracking-list")).toContainText("TRACKING");
  await page.reload();
  await expect(page.locator("#live-tracking-list")).toContainText("Test Player");
  await expect(page.locator("#live-tracking-list")).toContainText("TRACKING");
});
