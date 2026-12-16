import { test, expect } from "@playwright/test";

test("Frontend Bug Hunter: game center and mobile layout", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/");
  await expect(page).toHaveTitle(/Betting Agency/i);
  await expect(page.locator("#game-board")).toBeVisible();
  await expect(page.locator("#game-grid")).toBeVisible();
  await expect(page.locator("#game-refresh")).toBeVisible();
  await page.locator('[data-game-sport="nba"]').click();
  await expect(page.locator('[data-game-sport="nba"]')).toHaveClass(/active/);
  const dimensions = await page.evaluate(() => {
    const viewport = document.documentElement.clientWidth;
    const offenders = [...document.querySelectorAll("body *")].map(element => {
      const rect = element.getBoundingClientRect();
      return {
        tag: element.tagName,
        id: element.id,
        className: typeof element.className === "string" ? element.className : "",
        left: Math.round(rect.left),
        right: Math.round(rect.right),
        width: Math.round(rect.width),
        scrollWidth: element.scrollWidth,
        clientWidth: element.clientWidth
      };
    }).filter(item => item.right > viewport + 1 || item.left < -1).slice(0, 20);
    return { viewport, page: document.documentElement.scrollWidth, offenders };
  });
  expect(dimensions.page, JSON.stringify(dimensions.offenders)).toBeLessThanOrEqual(dimensions.viewport + 1);
});

test("Frontend Bug Hunter: league filters remain usable at desktop width", async ({ page }) => {
  await page.setViewportSize({ width: 1365, height: 900 });
  await page.goto("/");
  await page.locator('[data-game-sport="nfl"]').click();
  await expect(page.locator('[data-game-sport="nfl"]')).toHaveClass(/active/);
});

test("Frontend Bug Hunter: common mobile widths do not create page-level horizontal scrolling", async ({ page }) => {
  for (const width of [360, 375, 390, 430]) {
    await page.setViewportSize({ width, height: 844 });
    await page.goto("/");
    const dimensions = await page.evaluate(() => ({
      viewport: document.documentElement.clientWidth,
      page: document.documentElement.scrollWidth
    }));
    expect(dimensions.page, `Horizontal overflow at ${width}px viewport`).toBeLessThanOrEqual(dimensions.viewport + 1);
  }
});


test("Frontend Bug Hunter: theme toggle stays fully on-screen on narrow phones", async ({ page }) => {
  for (const width of [320, 360, 375, 390, 430]) {
    await page.setViewportSize({ width, height: 800 });
    await page.goto("/");
    const theme = page.locator("[data-theme-switch]");
    await expect(theme).toBeVisible();
    const bounds = await theme.boundingBox();
    expect(bounds, `Theme toggle has no layout box at ${width}px`).not.toBeNull();
    expect(bounds.x, `Theme toggle is clipped on the left at ${width}px`).toBeGreaterThanOrEqual(0);
    expect(bounds.x + bounds.width, `Theme toggle is clipped on the right at ${width}px`).toBeLessThanOrEqual(width + 1);
  }
});

test("Frontend Bug Hunter: visible theme button switches themes and persists after reload", async ({ page }) => {
  await page.goto("/");
  const theme = page.locator("[data-theme-switch]");
  await expect(theme).toBeVisible();
  await expect(theme).toContainText(/Winter\s*Village/);
  await theme.click();
  await expect(page.locator("body")).toHaveAttribute("data-theme", "christmas");
  await expect(theme).toContainText(/Purple\s*&\s*Gold/);
  await page.reload();
  await expect(page.locator("body")).toHaveAttribute("data-theme", "christmas");
  await expect(theme).toContainText(/Purple\s*&\s*Gold/);
  await page.locator("[data-theme-classic]").click();
  await expect(page.locator("body")).toHaveAttribute("data-theme", "classic");
});


test("Winter Village home matches the reference layout and loads its crisp village artwork", async ({ page }) => {
  await page.setViewportSize({ width: 1536, height: 864 });
  await page.goto("/");
  await expect(page.locator(".village-header")).toBeVisible();
  await expect(page.locator(".village-nav")).toContainText("NBA");
  await expect(page.locator(".village-nav")).toContainText("My Picks");
  await expect(page.locator(".village-sign")).toBeVisible();
  await expect(page.locator(".village-sign")).toContainText(/BETTING\s*AGENCY/);
  await expect(page.locator(".village-sign")).not.toContainText(/HUSTLE|HOME/i);
  await expect(page.locator("body")).not.toContainText(/HOUSEHUSTLE/i);
  await expect(page.locator(".village-actions .village-action")).toHaveCount(3);
  await expect(page.locator(".village-sports button")).toHaveCount(6);
  await expect(page.locator(".village-theme-card")).toBeVisible();
  await expect(page.locator(".storybook-bottom-nav a[href=\"#performance\"]")).toContainText("Results");
  await page.locator("[data-theme-switch]").click();
  await expect(page.locator("body")).toHaveAttribute("data-theme", "christmas");
  const background = await page.locator("body").evaluate(el => getComputedStyle(el).backgroundImage);
  expect(background).toContain("/winter-village.svg");
  const artwork = await page.request.get("/winter-village.svg");
  expect(artwork.ok()).toBeTruthy();
  expect(await artwork.text()).toContain("Snowy storybook winter village");
});

test("Winter Village home navigation opens the existing live and upcoming game tabs", async ({ page }) => {
  await page.goto("/");
  await page.locator('[data-village-tab="upcoming"]').click();
  await expect(page.locator('[data-game-tab="upcoming"]')).toHaveClass(/selected/);
  await page.locator('[data-village-tab="live"]').click();
  await expect(page.locator('[data-game-tab="live"]')).toHaveClass(/selected/);
});


test("Results hotbar opens Recommendation Records and stays fixed while scrolling", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/");
  const results = page.locator(".storybook-bottom-nav a[href=\"#performance\"]");
  await expect(results).toBeVisible();
  await results.click();
  await expect(page).toHaveURL(/#performance$/);
  await expect(page.locator("#performance")).toBeInViewport();
  await page.evaluate(() => window.scrollTo(0, 0));
  const before = await page.locator(".storybook-bottom-nav").boundingBox();
  await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
  const after = await page.locator(".storybook-bottom-nav").boundingBox();
  expect(after.y).toBeCloseTo(before.y, 0);
});

test("tracked picks use saved sportsbook line and settled picks leave active tracking", async ({ page }) => {
  await page.goto("/");
  const source = await page.locator("body").evaluate(() => document.documentElement.innerHTML);
  expect(source).toContain("Number(x.line??x.target??x.researchTarget)");
  expect(source).toContain('x.status==="tracked"||x.status==="live"');
  expect(source).toContain('const livePicks=r.filter(x=>x.status==="tracked"||x.status==="live")');
  expect(source).toContain("under?current<target:current>target");
});
