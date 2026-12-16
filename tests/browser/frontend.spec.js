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
    const theme = page.locator("#themeToggle");
    await expect(theme).toBeVisible();
    const bounds = await theme.boundingBox();
    expect(bounds, `Theme toggle has no layout box at ${width}px`).not.toBeNull();
    expect(bounds.x, `Theme toggle is clipped on the left at ${width}px`).toBeGreaterThanOrEqual(0);
    expect(bounds.x + bounds.width, `Theme toggle is clipped on the right at ${width}px`).toBeLessThanOrEqual(width + 1);
  }
});

test("Frontend Bug Hunter: Christmas theme is the default and theme choice persists after reload", async ({ page }) => {
  await page.goto("/");
  const theme = page.locator("#themeToggle");
  await expect(theme).toBeVisible();
  await expect(page.locator("body")).toHaveAttribute("data-theme", "christmas");
  const holidayMotion = await page.evaluate(() => ({
    leftAnimation: getComputedStyle(document.body, "::before").animationName,
    rightAnimation: getComputedStyle(document.body, "::after").animationName,
    navString: getComputedStyle(document.querySelector(".storybook-bottom-nav"), "::before").content
  }));
  expect(holidayMotion.leftAnimation).toBe("holiday-light-drift");
  expect(holidayMotion.rightAnimation).toBe("holiday-light-drift");
  expect(holidayMotion.navString).not.toBe("none");
  await expect(theme).toContainText("Purple & Gold");
  await theme.click();
  await expect(page.locator("body")).toHaveAttribute("data-theme", "classic");
  await expect(theme).toContainText("Winter Village");
  await page.reload();
  await expect(page.locator("body")).toHaveAttribute("data-theme", "classic");
  await expect(theme).toContainText("Winter Village");
  await theme.click();
  await expect(page.locator("body")).toHaveAttribute("data-theme", "christmas");
});


test("Frontend Bug Hunter: next NBA tip-off replaces stale research and only qualified picks remain", async ({ page }) => {
  const tomorrow = new Date();
  tomorrow.setDate(tomorrow.getDate() + 1);
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: "America/New_York", year: "numeric", month: "2-digit", day: "2-digit"
  }).formatToParts(tomorrow);
  const dateParts = Object.fromEntries(parts.map(part => [part.type, part.value]));
  const day = dateParts.year + "-" + dateParts.month + "-" + dateParts.day;
  const startAt = hour => new Date(day + "T" + String(hour).padStart(2, "0") + ":00:00-05:00").toISOString();
  let researchRequests = 0;

  await page.addInitScript(() => {
    localStorage.setItem("betting-agency-data-v1", JSON.stringify({
      research: [
        { id: "old-scoot", subject: "Scoot Henderson", market: "Assists", side: "OVER", line: "1.5", researchTarget: 1.5, target: 1.5, sport: "nba", matchup: "Yesterday's game", status: "unverified", checks: {}, eventId: "yesterday-game", playerId: "1", featuredPick: true },
        { id: "selected-current", subject: "Unqualified Test Player", market: "Assists", side: "OVER", line: "2.5", researchTarget: 2.5, target: 2.5, sport: "nba", matchup: "Tomorrow's game", status: "take_selected", checks: {}, eventId: "tomorrow-7pm", playerId: "2", featuredPick: false }
      ],
      wagers: [], recommendations: [], audit: []
    }));
  });

  await page.route("**/api/games**", route => route.fulfill({
    status: 200,
    contentType: "application/json",
    body: JSON.stringify({
      events: [
        { id: "tomorrow-7pm", sport: "nba", league: "NBA", startTime: startAt(19), status: "upcoming", away: { id: "por", name: "Portland Trail Blazers", abbreviation: "POR" }, home: { id: "ind", name: "Indiana Pacers", abbreviation: "IND" } },
        { id: "tomorrow-9pm", sport: "nba", league: "NBA", startTime: startAt(21), status: "upcoming", away: { id: "atl", name: "Atlanta Hawks", abbreviation: "ATL" }, home: { id: "den", name: "Denver Nuggets", abbreviation: "DEN" } }
      ],
      errors: {}, observedAt: new Date().toISOString()
    })
  }));
  await page.route("**/api/research/game**", route => {
    researchRequests += 1;
    return route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({ researchPicks: [{ player: "Hugo Gonzalez", market: "points", side: "OVER", target: 5, projection: 24, average: 24, hits: 5, total: 5, availability: "CLEAR" }], autoRosterPlayers: [], resolvedPlayers: [], playerGameLogs: {}, teamSchedules: {}, injuries: [], coverage: {}, researchSources: {}, observedAt: new Date().toISOString() })
    });
  });

  await page.goto("/");
  await expect(page.locator("#research-slate-caption")).toContainText("NEXT NBA SLATE");
  await expect(page.locator("#research-list")).not.toContainText("Scoot Henderson");
  await expect(page.locator("#featured-research-list")).not.toContainText("Scoot Henderson");
  await expect(page.locator("#featured-research-list")).not.toContainText("Hugo Gonzalez");
  await expect(page.locator("#research-list")).not.toContainText("Unqualified Test Player");
  await expect(page.locator("#featured-research-list .badge")).toHaveCount(0);
  expect(researchRequests).toBe(1);
  await page.locator('[data-open-modal="research"]').click();
  await expect(page.locator("#agency-modal")).toHaveClass(/is-open/);
  await expect(page.locator("#agency-modal-title")).toHaveText("Full Research Log");
  await expect(page.locator("#agency-modal-content")).not.toContainText("Scoot Henderson");
});

test("Frontend Bug Hunter: history links open focused screens instead of extending the homepage", async ({ page }) => {
  await page.goto("/");
  await expect(page.locator("#ledger")).toBeVisible();
  await expect(page.locator("#performance")).toBeVisible();
  await expect(page.locator("#wagers")).toBeVisible();
  await expect(page.locator("#builder")).toBeVisible();
  const sectionOrder = await page.locator("#research, #ledger, #performance, #wagers, #builder, #agents").evaluateAll(nodes => nodes.map(node => node.id));
  expect(sectionOrder).toEqual(["research", "ledger", "performance", "wagers", "builder", "agents"]);
  await page.locator('[data-open-modal="history"]').click();
  await expect(page.locator("#agency-modal-title")).toHaveText("Prop History");
  await page.locator("[data-close-agency-modal]").click();
  await page.locator('[data-open-modal="decisions"]').click();
  await expect(page.locator("#agency-modal-title")).toHaveText("Decision Log");
  await expect(page.locator("#dashboard")).toBeHidden();
  await expect(page.locator("#picks")).toBeHidden();
  await expect(page.locator("#feed")).toBeHidden();
});


test("Frontend Bug Hunter: game cards and top research picks use three-across swipe rows on desktop", async ({ page }) => {
  await page.setViewportSize({ width: 1365, height: 900 });
  const tomorrow = new Date();
  tomorrow.setDate(tomorrow.getDate() + 1);
  const parts = new Intl.DateTimeFormat("en-US", { timeZone: "America/New_York", year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(tomorrow);
  const date = Object.fromEntries(parts.map(part => [part.type, part.value]));
  const day = date.year + "-" + date.month + "-" + date.day;
  const start = new Date(day + "T19:00:00-05:00");
  const events = [0, 1, 2, 3].map((offset) => ({
    id: "swipe-game-" + offset,
    sport: "nba",
    league: "NBA",
    status: "upcoming",
    startTime: new Date(start.getTime() + offset * 60 * 60 * 1000).toISOString(),
    away: { id: "away-" + offset, name: "Away Team " + offset, abbreviation: "AWY" + offset },
    home: { id: "home-" + offset, name: "Home Team " + offset, abbreviation: "HME" + offset }
  }));
  await page.route("**/api/games**", route => route.fulfill({
    status: 200, contentType: "application/json",
    body: JSON.stringify({ events, errors: {}, observedAt: new Date().toISOString() })
  }));
  await page.route("**/api/research/game**", route => route.fulfill({
    status: 200, contentType: "application/json",
    body: JSON.stringify({ researchPicks: [], autoRosterPlayers: [], resolvedPlayers: [], playerGameLogs: {}, teamSchedules: {}, injuries: [], coverage: {}, researchSources: {}, observedAt: new Date().toISOString() })
  }));
  await page.goto("/");
  await page.locator('[data-game-tab="upcoming"]').click();
  const grid = page.locator("#game-grid");
  const cards = grid.locator(".game-card");
  await expect(cards).toHaveCount(4);
  const boxes = await Promise.all([0, 1, 2].map(index => cards.nth(index).boundingBox()));
  expect(boxes[0].x).toBeLessThan(boxes[1].x);
  expect(boxes[1].x).toBeLessThan(boxes[2].x);
  expect(boxes[2].x + boxes[2].width).toBeLessThanOrEqual(1366);
  const dimensions = await grid.evaluate(element => ({ scroll: element.scrollWidth, client: element.clientWidth }));
  expect(dimensions.scroll).toBeGreaterThan(dimensions.client);
  const featured = page.locator("#featured-research-list");
  const featuredStyle = await featured.evaluate(element => getComputedStyle(element).display);
  expect(featuredStyle).toBe("flex");
});




test("Featured research stays expanded while swiping and league evidence shows headlines only", async ({ page }) => {
  await page.route("**/api/games**", route => route.fulfill({
    status: 200, contentType: "application/json",
    body: JSON.stringify({ events: [], errors: {}, observedAt: new Date().toISOString() })
  }));
  await page.route("**/api/agents/run", route => route.fulfill({
    status: 200, contentType: "application/json",
    body: JSON.stringify({ agents: [], itemCount: 0, modelCalls: 0 })
  }));
  await page.goto("/");
  await expect(page.locator("#game-status")).toContainText("0 live");
  await page.evaluate(() => {
    const game = {
      id: "persistent-details-game", sport: "nba",
      away: { name: "Washington Wizards" }, home: { name: "Boston Celtics" }
    };
    window.BettingAgency.setFeaturedSlate([game.id], "Test slate");
    const gameRows = [
      { date: "2026-12-15T00:00:00.000Z", opponent: "Miami Heat", value: 2 },
      { date: "2026-12-13T00:00:00.000Z", opponent: "New York Knicks", value: 3 },
      { date: "2026-12-11T00:00:00.000Z", opponent: "Toronto Raptors", value: 2 },
      { date: "2026-12-09T00:00:00.000Z", opponent: "Chicago Bulls", value: 4 }
    ];
    const picks = ["Player One", "Player Two", "Player Three"].map((player, index) => ({
      player, playerId: String(100 + index), market: "three pointers made",
      side: "OVER", target: 0.5, average: 2.75, hits: 4, total: 4,
      initialStatus: "unverified", gameRows, availability: "CLEAR",
      reason: "Four dated game-log results support this research lean."
    }));
    window.BettingAgency.seedResearchPicks(picks, game, {
      observedAt: new Date().toISOString(),
      leagueNews: { articles: [{ headline: "NBA official injury report updated before tip-off" }] },
      teamNews: {}
    });
  });
  const cards = page.locator("#featured-research-list .tracked-pick-card");
  await expect(cards).toHaveCount(3);
  await expect(cards.nth(1).locator("details.tracked-breakdown")).toContainText("Last 4 games");
  await expect(cards.nth(1).locator("details.tracked-breakdown")).toContainText("Miami Heat");
  await expect(cards.nth(2).locator("details.tracked-breakdown")).toContainText("Chicago Bulls");
  const first = cards.nth(0).locator("details.tracked-breakdown");
  await first.locator("summary").click();
  await expect(first).toHaveAttribute("open", "");
  await expect(first).toContainText("NBA official injury report updated before tip-off");
  await expect(first).not.toContainText("[object Object]");
  const rail = page.locator("#featured-research-list");
  await rail.evaluate(node => { node.scrollLeft = node.scrollWidth; });
  await expect(cards.nth(1).locator("details.tracked-breakdown")).toHaveAttribute("open", "");
  await expect(cards.nth(2).locator("details.tracked-breakdown")).toHaveAttribute("open", "");
});

test("Three winning top picks are counted as three separate recommendations, not one parlay", async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem("betting-agency-data-v1", JSON.stringify({
      research: [], wagers: [],
      recommendations: [{
        id: "legacy-mobley-castle-wemby-2026-12-15",
        subject: "Mobley · Castle · Wembanyama", market: "3-leg parlay",
        side: "WIN", line: "+616", status: "won"
      }],
      audit: []
    }));
  });
  await page.goto("/");
  await page.locator('[data-open-modal="history"]').click();
  const history = page.locator("#agency-modal-content");
  await expect(history).toContainText("Evan Mobley");
  await expect(history).toContainText("UNDER 15.5 Points");
  await expect(history).toContainText("Stephon Castle");
  await expect(history).toContainText("OVER 7.5 Assists");
  await expect(history).toContainText("Victor Wembanyama");
  await expect(history).toContainText("OVER 35+ Points");
  await expect(history).not.toContainText("3-leg parlay");
  await expect(history.locator(".item")).toHaveCount(7);
});

test("Game recommendations are restricted to verified open FanDuel props for the selected matchup", async ({ page }) => {
  const startTime = new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString();
  const logs = Array.from({ length: 5 }, (_, index) => ({
    date: new Date(Date.now() - (index + 1) * 3 * 24 * 60 * 60 * 1000).toISOString(),
    opponent: index % 2 === 0 ? "Washington Wizards" : "Miami Heat",
    completed: true,
    stats: { threePointersMade: 2 }
  }));
  const researchPacket = {
    observedAt: new Date().toISOString(),
    coverage: { gameSummary: true, injuries: true },
    researchSources: { espn: { available: true }, leagueNews: { available: true }, teamNews: { available: true } },
    resolvedPlayers: [{ id: "123", query: "Test Player", status: "exact_match", displayName: "Test Player" }],
    autoRosterPlayers: [{ id: "123", displayName: "Test Player", teamId: "home" }],
    playerGameLogs: { "123": logs },
    teamSchedules: { home: { games: [{ completed: true, opponent: "Washington Wizards" }] }, away: { games: [{ completed: true, opponent: "Boston Celtics" }] } },
    injuries: []
  };
  await page.route("**/api/games**", route => route.fulfill({
    status: 200, contentType: "application/json",
    body: JSON.stringify({ events: [{
      id: "research-drawer-game", sport: "nba", league: "NBA", status: "upcoming", startTime,
      away: { id: "away", name: "Washington Wizards", abbreviation: "WAS" },
      home: { id: "home", name: "Boston Celtics", abbreviation: "BOS" }
    }], errors: {}, observedAt: new Date().toISOString() })
  }));
  await page.route("**/api/status", route => route.fulfill({
    status: 200, contentType: "application/json", body: JSON.stringify({ provider: { configured: true } })
  }));
  await page.route("**/api/fanduel/events**", route => route.fulfill({
    status: 200, contentType: "application/json",
    body: JSON.stringify({ data: [{ event_id: "provider-event-1", name: "Washington Wizards at Boston Celtics", start_time: startTime, home_team: "Boston Celtics", away_team: "Washington Wizards" }] })
  }));
  await page.route("**/api/fanduel/props**", route => route.fulfill({
    status: 200, contentType: "application/json",
    body: JSON.stringify({ data: [{
      event_id: "provider-event-1", player: "Test Player", stat: "three pointers made",
      line: 0.5, over_american: -130, under_american: 100, status: "open"
    }], source: "FanDuel API (independent third party)", fetchedAt: new Date().toISOString() })
  }));
  await page.route("**/api/research/game**", route => route.fulfill({
    status: 200, contentType: "application/json", body: JSON.stringify(researchPacket)
  }));
  await page.goto("/");
  await page.locator('[data-game-tab="upcoming"]').click();
  await page.locator('[data-game-id="research-drawer-game"]').click();
  const detail = page.locator("#game-detail");
  await expect(detail).toContainText("Test Player");
  await expect(detail).toContainText("FanDuel");
  await expect(detail).toContainText("Line 0.5");
  await expect(detail).toContainText("LEAN OVER");
  await expect(detail).not.toContainText("RESEARCH THRESHOLD — NOT A LIVE BOOK QUOTE");
});

test("Frontend Bug Hunter: realistic multicolor Christmas bulb strings stay on both screen edges while scrolling", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/");
  await expect(page.locator("body")).toHaveAttribute("data-theme", "christmas");

  const inspectLights = () => page.evaluate(() => {
    const before = getComputedStyle(document.body, "::before");
    const after = getComputedStyle(document.body, "::after");
    return {
      left: { content: before.content, position: before.position, top: before.top, bottom: before.bottom, left: before.left, width: before.width, image: before.backgroundImage, size: before.backgroundSize },
      right: { content: after.content, position: after.position, top: after.top, bottom: after.bottom, right: after.right, width: after.width, image: after.backgroundImage, size: after.backgroundSize }
    };
  });

  const initial = await inspectLights();
  for (const [side, light] of Object.entries(initial)) {
    expect(light.content, side + " edge lights should render").not.toBe("none");
    expect(light.position, side + " edge lights must stay fixed").toBe("fixed");
    expect(light.top).toBe("0px");
    expect(light.bottom).toBe("0px");
    expect(light.width).toBe("24px");
    expect(light.size).toBe("24px 260px");
    expect(light.image).toContain("data:image/svg+xml");
    expect(light.image).toContain("%3ClinearGradient");
    expect(light.image).toContain("%3Cpath");
    expect(light.image).toContain("%3Cellipse");
    for (const color of ["%23ed263e", "%2336b95a", "%23ffc12e", "%232d9de8", "%23a94de0"]) {
      expect(light.image, side + " string is missing a colored glass bulb").toContain(color);
    }
  }
  expect(initial.left.left).toBe("0px");
  expect(initial.right.right).toBe("0px");

  await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
  const scrolled = await inspectLights();
  expect(scrolled.left.top).toBe("0px");
  expect(scrolled.right.top).toBe("0px");
  expect(scrolled.left.position).toBe("fixed");
  expect(scrolled.right.position).toBe("fixed");

  await page.locator("#themeToggle").click();
  const classic = await page.evaluate(() => ({
    left: getComputedStyle(document.body, "::before").content,
    right: getComputedStyle(document.body, "::after").content
  }));
  expect(classic.left).toBe("none");
  expect(classic.right).toBe("none");
});
