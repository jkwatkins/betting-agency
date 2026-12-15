import { test, expect } from "@playwright/test";

test("Integration Bug Hunter: website loads the game feed and reports its real state", async ({ page }) => {
  await page.goto("/");
  const status = page.locator("#game-status");
  await expect(status).toBeVisible();
  await expect.poll(async () => (await status.textContent())?.trim() || "", { timeout: 30_000 })
    .not.toMatch(/^Loading live and upcoming games/i);

  const cards = page.locator(".game-card");
  if (await cards.count()) {
    await cards.first().click();
    await expect(page.locator("#game-detail")).not.toBeEmpty();
  } else {
    const message = (await status.textContent()) || "";
    expect(message.length).toBeGreaterThan(0);
    await expect(page.locator("#game-grid")).toBeVisible();
  }
});

test("Integration Bug Hunter: game script is served successfully", async ({ request }) => {
  const response = await request.get("/games.js");
  expect(response.status()).toBe(200);
  expect(await response.text()).toContain("function loadGames");
});
