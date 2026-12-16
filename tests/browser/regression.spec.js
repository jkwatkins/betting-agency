import { test, expect } from "@playwright/test";

test("Regression Bug Hunter: core product areas are present", async ({ page }) => {
  await page.goto("/");
  for (const id of ["dashboard", "feed", "research", "picks", "builder", "wagers", "ledger", "performance", "agents"]) {
    await expect(page.locator("#" + id)).toHaveCount(1);
  }
  await expect(page.locator("#backup")).toBeVisible();
  await expect(page.locator("#restore")).toBeVisible();
  await page.locator("#agents > .agent-room-details > summary").click();
  await page.locator(".specialist-roles summary").click();
  await expect(page.locator("#agent-list")).toBeVisible();
  await expect(page.locator("#agent-list")).toContainText("Competitor Prop Researcher");
  await expect(page.locator("#agent-list")).toContainText("Frontend Bug Hunter");
  await expect(page.locator("#agent-list")).toContainText("Regression Bug Hunter");
});

test("Regression Bug Hunter: refresh control stays enabled after the initial load", async ({ page }) => {
  await page.goto("/");
  // The initial ESPN schedule can be slow; wait for the first request to finish
  // before checking that the control is enabled and exercising a second refresh.
  await expect(page.locator("#game-refresh")).toBeEnabled({ timeout: 30_000 });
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


test("Regression Bug Hunter: completed games are marked final when player stats are temporarily unavailable", async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem("betting-agency-data-v1", JSON.stringify({
      research: [{ id: "completed-game-regression", subject: "Final Test Player", market: "Points", side: "OVER", line: "19.5", target: 19.5, sport: "nba", matchup: "Away at Home", status: "tracked", eventId: "completed-game", playerId: "player-1", currentStat: 0 }],
      wagers: [], recommendations: [], audit: []
    }));
  });
  await page.route("**/api/games*", route => route.fulfill({
    status: 200,
    contentType: "application/json",
    body: JSON.stringify({ events: [{ id: "completed-game", sport: "nba", status: "completed", home: { id: "h", name: "Home", abbreviation: "H", score: "100" }, away: { id: "a", name: "Away", abbreviation: "A", score: "99" }, startTime: "2026-12-15T20:00:00Z" }], errors: {}, observedAt: "2026-12-15T23:00:00Z" })
  }));
  await page.route("**/api/live/player-stats*", route => route.fulfill({ status: 503, contentType: "application/json", body: JSON.stringify({ error: "Temporary stats outage" }) }));
  await page.goto("/");
  await page.waitForFunction(() => {
    const saved = JSON.parse(localStorage.getItem("betting-agency-data-v1") || "{}");
    return saved.research?.some(item => item.id === "completed-game-regression" && item.gameStatus === "completed");
  });
  await expect(page.locator("#live-tracking-list")).toContainText("FINAL · STATS PENDING");
});
