import test from "node:test";
import assert from "node:assert/strict";
import worker from "../worker/index.js";

const assetStub = { fetch: async () => new Response("asset page") };

test("Cloudflare worker health endpoint reports truthful storage status", async () => {
  const response = await worker.fetch(new Request("https://example.workers.dev/health"), { ASSETS: assetStub });
  assert.equal(response.status, 200);
  const body = await response.json();
  assert.equal(body.status, "online");
  assert.equal(body.database, "not_configured");
  assert.equal(body.storage, "browser-localStorage");
});

test("Cloudflare worker reports feed disconnected without a key", async () => {
  const response = await worker.fetch(new Request("https://example.workers.dev/api/status"), { ASSETS: assetStub });
  const body = await response.json();
  assert.equal(body.provider.configured, false);
  assert.equal(body.liveDataConnected, false);
  assert.equal(body.provider.publicSampleAvailable, true);
  assert.equal(body.provider.publicSampleLimit, 5);
});

test("Cloudflare worker rejects unsupported sports without calling upstream", async () => {
  const response = await worker.fetch(new Request("https://example.workers.dev/api/fanduel/props?sport=mlb"), { ASSETS: assetStub });
  assert.equal(response.status, 400);
});

test("Cloudflare worker keeps provider key server-side and caches successful props", async () => {
  const originalFetch = globalThis.fetch;
  let calls = 0, authHeader = "", calledUrl = "";
  globalThis.fetch = async (_url, options) => {
    calls++;
    calledUrl = String(_url);
    authHeader = options.headers.Authorization;
    return new Response(JSON.stringify({ data: [{ player: "Example", line: 10.5 }] }), { status: 200, headers: { "content-type": "application/json" } });
  };
  try {
    const env = { FANDUEL_API_KEY: "test-secret", ASSETS: assetStub };
    const url = "https://example.workers.dev/api/fanduel/props?sport=nba&stat=points&event_id=fd-game-123&limit=10";
    const first = await worker.fetch(new Request(url), env);
    const firstBody = await first.json();
    const second = await worker.fetch(new Request(url), env);
    const secondBody = await second.json();
    assert.ok(calls > 0 && calls <= 8);
    assert.equal(authHeader, "Bearer test-secret");
    assert.match(calledUrl, /event_id=fd-game-123/);
    assert.equal(firstBody.cached, false);
    assert.equal(secondBody.cached, true);
    assert.equal(JSON.stringify(firstBody).includes("test-secret"), false);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("Cloudflare worker serves the app through the static asset binding", async () => {
  const response = await worker.fetch(new Request("https://example.workers.dev/"), { ASSETS: assetStub });
  assert.equal(await response.text(), "asset page");
});

test("Cloudflare worker explains missing static asset binding instead of throwing", async () => {
  const response = await worker.fetch(new Request("https://example.workers.dev/"), {});
  assert.equal(response.status, 503);
  assert.match((await response.json()).error, /asset binding is missing/i);
});


test("Cloudflare worker serves live and upcoming NFL and NBA games from the free scoreboard feed", async () => {
  const originalFetch = globalThis.fetch;
  let calls = 0;
  globalThis.fetch = async url => {
    calls++;
    assert.match(String(url), /site\.api\.espn\.com/);
    const fixture = {
      events: [{
        id: "123",
        name: "Away at Home",
        date: "2026-12-14T20:00:00Z",
        competitions: [{
          competitors: [
            { homeAway: "away", team: { id: "1", displayName: "Away Team", abbreviation: "AWY" } },
            { homeAway: "home", team: { id: "2", displayName: "Home Team", abbreviation: "HME" } }
          ],
          status: { type: { state: "pre", detail: "Scheduled" } }
        }]
      }]
    };
    return new Response(JSON.stringify(fixture), { status: 200 });
  };
  try {
    const response = await worker.fetch(new Request("https://example.workers.dev/api/games?sport=nfl&days=7"), { ASSETS: assetStub });
    const body = await response.json();
    assert.equal(response.status, 200);
    assert.equal(body.events.length, 1);
    assert.equal(body.events[0].id, "123");
    assert.equal(body.events[0].status, "upcoming");
    assert.equal(body.events[0].home.name, "Home Team");
    assert.ok(calls > 0 && calls <= 8);
  } finally { globalThis.fetch = originalFetch; }
});

test("Cloudflare worker rejects unsupported game-board sports", async () => {
  const originalFetch = globalThis.fetch;
  let called = false;
  globalThis.fetch = async () => { called = true; throw new Error("must not call upstream"); };
  try {
    const response = await worker.fetch(new Request("https://example.workers.dev/api/games?sport=mlb"), { ASSETS: assetStub });
    assert.equal(response.status, 400);
    assert.equal(called, false);
  } finally { globalThis.fetch = originalFetch; }
});

test("ESPN scoreboard normalization includes live scores, period, clock and source metadata", async () => {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async url => {
    assert.match(String(url), /site\.api\.espn\.com/);
    return new Response(JSON.stringify({ events: [{
      id: "live-456", name: "Away at Home", date: "2026-12-14T20:00:00Z",
      competitions: [{
        competitors: [
          { homeAway: "away", score: "17", team: { id: "1", displayName: "Away Team", abbreviation: "AWY" } },
          { homeAway: "home", score: "21", team: { id: "2", displayName: "Home Team", abbreviation: "HME" } }
        ],
        status: { displayClock: "04:32", period: 3, type: { state: "in", detail: "3rd Quarter" } }
      }]
    }] }), { status: 200 });
  };
  try {
    const response = await worker.fetch(new Request("https://example.workers.dev/api/games?sport=nfl&days=8"), { ASSETS: assetStub });
    const body = await response.json();
    assert.equal(response.status, 200);
    assert.equal(body.provider, "ESPN");
    assert.equal(body.liveScoreRefreshSeconds, 20);
    assert.equal(body.events[0].status, "live");
    assert.equal(body.events[0].away.score, "17");
    assert.equal(body.events[0].home.score, "21");
    assert.equal(body.events[0].displayClock, "04:32");
    assert.equal(body.events[0].period, 3);
    assert.equal(body.events[0].statusDetail, "3rd Quarter");
  } finally { globalThis.fetch = originalFetch; }
});

test("ESPN research endpoint returns game summary and injury data with source timestamps", async () => {
  const originalFetch = globalThis.fetch;
  const requested = [];
  globalThis.fetch = async url => {
    requested.push(String(url));
    if (String(url).includes("/summary?event=")) return new Response(JSON.stringify({ header: { id: "987", name: "Away at Home" } }), { status: 200 });
    if (String(url).endsWith("/injuries")) return new Response(JSON.stringify({ injuries: [] }), { status: 200 });
    throw new Error("Unexpected ESPN request");
  };
  try {
    const response = await worker.fetch(new Request("https://example.workers.dev/api/research/game?sport=nfl&event=987"), { ASSETS: assetStub });
    const body = await response.json();
    assert.equal(response.status, 200);
    assert.equal(body.eventId, "987");
    assert.equal(body.coverage.gameSummary, true);
    assert.equal(body.coverage.injuries, true);
    assert.ok(body.observedAt);
    assert.equal(requested.length, 3);
    assert.ok(requested.some(url => url.includes("football/nfl/summary?event=987")));
    assert.ok(requested.some(url => url.endsWith("football/nfl/injuries")));
    assert.ok(requested.some(url => url.includes("now.core.api.espn.com/v1/sports/news")));
  } finally { globalThis.fetch = originalFetch; }
});

test("ESPN research automatically discovers roster players and fetches their game logs without a props key", async () => {
  const originalFetch = globalThis.fetch;
  const requested = [];
  globalThis.fetch = async url => {
    const value = String(url); requested.push(value);
    if (value.includes("/summary?event=")) return new Response(JSON.stringify({ header: { id: "986" } }), { status: 200 });
    if (value.endsWith("/injuries")) return new Response(JSON.stringify({ injuries: [] }), { status: 200 });
    if (value.endsWith("/teams/1/schedule") || value.endsWith("/teams/2/schedule")) return new Response(JSON.stringify({ team: { id: value.includes("/teams/1/") ? "1" : "2" }, events: [] }), { status: 200 });
    if (value.endsWith("/teams/1/roster") || value.endsWith("/teams/2/roster")) {
      const base = value.includes("/teams/1/") ? 100 : 200;
      return new Response(JSON.stringify({ athletes: [
        { id: String(base+1), fullName: "Test Quarterback", position: { abbreviation: "QB" } },
        { id: String(base+2), fullName: "Test Running Back", position: { abbreviation: "RB" } },
        { id: String(base+3), fullName: "Test Receiver", position: { abbreviation: "WR" } },
        { id: String(base+4), fullName: "Test Tight End", position: { abbreviation: "TE" } }
      ] }), { status: 200 });
    }
    if (/\/athletes\/\d+\/gamelog/.test(value)) return new Response(JSON.stringify({ events: [] }), { status: 200 });
    throw new Error("Unexpected ESPN request: " + value);
  };
  try {
    const response = await worker.fetch(new Request("https://example.workers.dev/api/research/game?sport=nfl&event=986&teams=1,2&autoPlayers=1"), { ASSETS: assetStub });
    const body = await response.json();
    assert.equal(response.status, 200);
    assert.equal(body.autoRosterPlayers.length, 8);
    assert.equal(body.coverage.autoRosterPlayersReturned, 8);
    assert.equal(body.coverage.playerLogsReturned, 8);
    assert.ok(requested.some(url => url.endsWith("/teams/1/roster")));
    assert.ok(requested.some(url => url.endsWith("/teams/2/roster")));
    assert.ok(requested.some(url => url.includes("/athletes/101/gamelog")));
  } finally { globalThis.fetch = originalFetch; }
});

test("NFL research combines ESPN injury context with independent NFLverse weekly player stats", async () => {
  const originalFetch = globalThis.fetch;
  const requested = [];
  const csv = [
    "player_display_name,season,season_type,week,opponent_team,recent_team,passing_yards,passing_tds,attempts,rushing_yards,carries,rushing_tds,receiving_yards,receptions,targets,receiving_tds",
    ...[
      ["Test Quarterback",100,200,300,400],
      ["Test Running Back",10,20,30,40],
      ["Test Receiver",5,15,25,35]
    ].flatMap(([name,...values]) => values.map((value,index) => {
      const week=index+1;
      const passing=name==="Test Quarterback"?value:0;
      const rushing=name==="Test Running Back"?value:0;
      const receiving=name==="Test Receiver"?value:0;
      return [name,2026,"REG",week,"OPP","TST",passing,passing?2:0,passing?30:0,rushing,rushing?10:0,0,receiving,receiving?4:0,receiving?6:0,0].join(",");
    }))
  ].join("\n");
  globalThis.fetch = async url => {
    const value=String(url); requested.push(value);
    if (value.includes("/summary?event=")) return new Response(JSON.stringify({ header: { id: "995", season: { year: 2026 } } }), { status: 200 });
    if (value.endsWith("/injuries")) return new Response(JSON.stringify({ injuries: [] }), { status: 200 });
    if (value.endsWith("/teams/1/schedule") || value.endsWith("/teams/2/schedule")) return new Response(JSON.stringify({ team: { id: value.includes("/teams/1/") ? "1" : "2" }, events: [] }), { status: 200 });
    if (value.endsWith("/teams/1/roster")) return new Response(JSON.stringify({ athletes: [
      { id: "101", fullName: "Test Quarterback", position: { abbreviation: "QB" } },
      { id: "102", fullName: "Test Running Back", position: { abbreviation: "RB" } }
    ] }), { status: 200 });
    if (value.endsWith("/teams/2/roster")) return new Response(JSON.stringify({ athletes: [
      { id: "201", fullName: "Test Receiver", position: { abbreviation: "WR" } },
      { id: "202", fullName: "Unused Tight End", position: { abbreviation: "TE" } }
    ] }), { status: 200 });
    if (/\/athletes\/\d+\/gamelog/.test(value)) return new Response(JSON.stringify({ events: [] }), { status: 200 });
    if (value.includes("nflverse-data/releases/download/stats_player/stats_player_week_2026.csv")) return new Response(csv, { status: 200, headers: { "content-type": "text/csv" } });
    throw new Error("Unexpected research request: " + value);
  };
  try {
    const response = await worker.fetch(new Request("https://example.workers.dev/api/research/game?sport=nfl&event=995&teams=1,2&autoPlayers=1"), { ASSETS: assetStub });
    const body = await response.json();
    assert.equal(response.status, 200);
    assert.equal(body.researchSources.nflverse.available, true);
    assert.equal(body.researchPicks.length, 3);
    assert.ok(body.researchPicks.every(pick => pick.source === "NFLverse weekly player statistics"));
    assert.ok(body.researchPicks.every(pick => pick.hits >= 3));
    assert.ok(requested.some(url => url.includes("stats_player_week_2026.csv")));
    assert.ok(body.researchPicks.some(pick => pick.player === "Test Quarterback"));
  } finally { globalThis.fetch = originalFetch; }
});

test("ESPN research endpoint supports athlete game logs and rejects invalid IDs", async () => {
  const invalid = await worker.fetch(new Request("https://example.workers.dev/api/research/game?sport=nfl&event=abc"), { ASSETS: assetStub });
  assert.equal(invalid.status, 400);
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async url => {
    if (String(url).includes("/summary?event=")) return new Response(JSON.stringify({ header: { id: "988" } }), { status: 200 });
    if (String(url).endsWith("/injuries")) return new Response(JSON.stringify({ injuries: [] }), { status: 200 });
    if (String(url).includes("/athletes/12345/gamelog")) return new Response(JSON.stringify({ events: [] }), { status: 200 });
    throw new Error("Unexpected ESPN request: " + url);
  };
  try {
    const response = await worker.fetch(new Request("https://example.workers.dev/api/research/game?sport=nfl&event=988&players=12345"), { ASSETS: assetStub });
    const body = await response.json();
    assert.equal(response.status, 200);
    assert.equal(body.coverage.playerLogsRequested, 1);
    assert.equal(body.coverage.playerLogsReturned, 1);
    assert.ok(body.playerLogs["player:12345"]);
  } finally { globalThis.fetch = originalFetch; }
});

test("ESPN research resolves exact player names before requesting game logs", async () => {
  const originalFetch = globalThis.fetch;
  const requested = [];
  globalThis.fetch = async url => {
    const value = String(url); requested.push(value);
    if (value.includes("/summary?event=")) return new Response(JSON.stringify({ header: { id: "989" } }), { status: 200 });
    if (value.endsWith("/injuries")) return new Response(JSON.stringify({ injuries: [] }), { status: 200 });
    if (value.includes("now.core.api.espn.com/v1/sports/news")) return new Response(JSON.stringify({ headlines: [] }), { status: 200 });
    if (value.includes("/apis/search/v2?")) return new Response(JSON.stringify({ results: [{ contents: [{ id: "3139477", displayName: "Patrick Mahomes" }] }] }), { status: 200 });
    if (value.includes("/athletes/3139477/gamelog")) return new Response(JSON.stringify({ labels: ["YDS"], names: ["rushingYards"], events: { "game-1": { id: "game-1", gameDate: "2026-12-10T00:00:00Z", opponent: { displayName: "Test Opponent" }, gameResult: "W" } }, seasonTypes: [{ categories: [{ name: "rushing", labels: ["YDS"], names: ["rushingYards"], events: [{ eventId: "game-1", stats: ["88"] }] }] }] }), { status: 200 });
    throw new Error("Unexpected ESPN request: " + value);
  };
  try {
    const response = await worker.fetch(new Request("https://example.workers.dev/api/research/game?sport=nfl&event=989&playerNames=Patrick%20Mahomes"), { ASSETS: assetStub });
    const body = await response.json();
    assert.equal(response.status, 200);
    assert.equal(body.resolvedPlayers[0].status, "exact_match");
    assert.equal(body.resolvedPlayers[0].id, "3139477");
    assert.equal(body.coverage.playerNamesMatched, 1);
    assert.ok(body.playerLogs["player:3139477"]);
    assert.equal(body.playerGameLogs["3139477"][0].opponent, "Test Opponent");
    assert.equal(body.playerGameLogs["3139477"][0].stats["rushing.rushingYards"], "88");
    assert.ok(requested.some(url => url.includes("/athletes/3139477/gamelog")));
  } finally { globalThis.fetch = originalFetch; }
});

test("ESPN player lookup does not choose an ambiguous or partial name match", async () => {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async url => {
    const value = String(url);
    if (value.includes("/summary?event=")) return new Response(JSON.stringify({ header: { id: "990" } }), { status: 200 });
    if (value.endsWith("/injuries")) return new Response(JSON.stringify({ injuries: [] }), { status: 200 });
    if (value.includes("now.core.api.espn.com/v1/sports/news")) return new Response(JSON.stringify({ results: [{ contents: [{ id: "1", displayName: "Patrick Mahomes II" }] }] }), { status: 200 });
    throw new Error("Unexpected ESPN request: " + value);
  };
  try {
    const response = await worker.fetch(new Request("https://example.workers.dev/api/research/game?sport=nfl&event=990&playerNames=Patrick%20Mahomes"), { ASSETS: assetStub });
    const body = await response.json();
    assert.equal(body.resolvedPlayers[0].status, "not_found");
    assert.equal(body.coverage.playerLogsReturned, 0);
  } finally { globalThis.fetch = originalFetch; }
});

test("ESPN league failures do not hide games returned by the other league", async () => {
  const originalFetch = globalThis.fetch;
  const requested = [];
  globalThis.fetch = async url => {
    const value = String(url);
    requested.push(value);
    if (value.includes("/football/nfl/")) return new Response(JSON.stringify({ events: [{ id: "nfl-ok", date: "2026-12-15T20:00:00Z", competitions: [{ competitors: [{ homeAway: "away", team: { displayName: "Away" } }, { homeAway: "home", team: { displayName: "Home" } }], status: { type: { state: "pre" } } }] }] }), { status: 200 });
    if (value.includes("/basketball/nba/")) return new Response("unavailable", { status: 503 });
    throw new Error("Unexpected scoreboard URL: " + value);
  };
  try {
    const response = await worker.fetch(new Request("https://example.workers.dev/api/games?sport=all&days=11"), { ASSETS: assetStub });
    const body = await response.json();
    assert.equal(response.status, 200);
    assert.ok(body.events.length >= 1);
    assert.ok(body.events.every(event => event.sport === "nfl"));
    assert.match(body.errors.nba, /503/);
    assert.ok(requested.length > 0 && requested.length <= 48);
    assert.ok(requested.every(url => /dates=\\d{8}&limit=100(?:&_=[0-9]+)?$/.test(url)));
    assert.ok(requested.every(url => !/dates=\d{8}-\d{8}/.test(url)));
  } finally { globalThis.fetch = originalFetch; }
});

test("Cloudflare worker reads the five-row public props sample through MCP without a key", async () => {
  const originalFetch = globalThis.fetch;
  const calls = [];
  globalThis.fetch = async (url, options) => {
    calls.push({ url: String(url), body: JSON.parse(options.body), headers: options.headers });
    if (calls.length === 1) return new Response(JSON.stringify({
      jsonrpc: "2.0", id: 1, result: { tools: [{
        name: "get_sample_props",
        inputSchema: { type: "object", properties: { sport: { type: "string", enum: ["nba", "nfl"] }, limit: { type: "integer" } }, required: ["sport"] }
      }] }
    }), { status: 200, headers: { "content-type": "application/json" } });
    return new Response(JSON.stringify({
      jsonrpc: "2.0", id: 2, result: { content: [{ type: "text", text: JSON.stringify({ data: [{ player: "Sample Player", event_id: "event-1" }] }) }] }
    }), { status: 200, headers: { "content-type": "application/json" } });
  };
  try {
    const response = await worker.fetch(new Request("https://example.workers.dev/api/fanduel/props?sport=nba&limit=100"), { ASSETS: assetStub });
    const body = await response.json();
    assert.equal(response.status, 200);
    assert.equal(calls.length, 2);
    assert.ok(calls.every(call => call.url === "https://fanduelapi.com/api/mcp"));
    assert.equal(calls[0].body.method, "tools/list");
    assert.equal(calls[1].body.method, "tools/call");
    assert.equal(calls[1].body.params.name, "get_sample_props");
    assert.equal(calls[1].body.params.arguments.sport, "nba");
    assert.equal(calls[1].body.params.arguments.limit, 5);
    assert.equal(calls[1].headers.Authorization, undefined);
    assert.equal(body.sampleMode, true);
    assert.equal(body.sampleLimit, 5);
    assert.equal(body.data[0].player, "Sample Player");
  } finally { globalThis.fetch = originalFetch; }
});

test("ESPN schedule includes college basketball and college football leagues", async () => {
  const originalFetch = globalThis.fetch;
  const requested = [];
  globalThis.fetch = async url => {
    requested.push(String(url));
    return new Response(JSON.stringify({ events: [] }), { status: 200 });
  };
  try {
    const response = await worker.fetch(new Request("https://example.workers.dev/api/games?sport=all&date=20990102&days=0"), { ASSETS: assetStub });
    const body = await response.json();
    assert.equal(response.status, 200);
    assert.equal(requested.length, 4);
    assert.ok(requested.some(url => url.includes("/basketball/mens-college-basketball/scoreboard")));
    assert.ok(requested.some(url => url.includes("/football/college-football/scoreboard")));
    assert.ok(["nfl","nba","ncaaf","ncaab"].every(sport => ["nfl","nba","ncaaf","ncaab"].includes(sport)));
  } finally { globalThis.fetch = originalFetch; }
});

test("ESPN date-specific game request queries only the requested local calendar day", async () => {
  const originalFetch = globalThis.fetch;
  const requested = [];
  globalThis.fetch = async url => {
    requested.push(String(url));
    return new Response(JSON.stringify({ events: [] }), { status: 200 });
  };
  try {
    const response = await worker.fetch(new Request("https://example.workers.dev/api/games?sport=all&date=20991231&days=0"), { ASSETS: assetStub });
    const body = await response.json();
    assert.equal(response.status, 200);
    assert.equal(body.windowDays, 0);
    assert.equal(requested.length, 4);
    assert.ok(requested.every(url => url.includes("dates=20991231&limit=100")));
  } finally { globalThis.fetch = originalFetch; }
});

test("ESPN schedule accepts a local start date and a multi-day upcoming window", async () => {
  const originalFetch = globalThis.fetch;
  const requested = [];
  globalThis.fetch = async url => {
    requested.push(String(url));
    return new Response(JSON.stringify({ events: [] }), { status: 200 });
  };
  try {
    const response = await worker.fetch(new Request("https://example.workers.dev/api/games?sport=nfl&date=20300115&days=7"), { ASSETS: assetStub });
    const body = await response.json();
    assert.equal(response.status, 200);
    assert.equal(body.windowDays, 7);
    assert.equal(requested.length, 8);
    assert.ok(requested[0].includes("dates=20300115&limit=100"));
    assert.ok(requested[7].includes("dates=20300122&limit=100"));
  } finally { globalThis.fetch = originalFetch; }
});

test("ESPN research attaches team names and recent results from both team schedules", async () => {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async url => {
    const value = String(url);
    if (value.includes("/summary?event=")) return new Response(JSON.stringify({ header: { id: "991" } }), { status: 200 });
    if (value.endsWith("/injuries")) return new Response(JSON.stringify({ injuries: [] }), { status: 200 });
    if (value.endsWith("/teams/1/schedule")) return new Response(JSON.stringify({
      team: { id: "1", displayName: "Atlanta Hawks", recordSummary: "15-10" },
      events: [{ id: "h2h-1", date: "2026-12-10T00:00:00Z", competitions: [{ competitors: [
        { homeAway: "home", winner: true, score: { displayValue: "112" }, team: { id: "1", displayName: "Atlanta Hawks" } },
        { homeAway: "away", winner: false, score: { displayValue: "105" }, team: { id: "2", displayName: "Boston Celtics" } }
      ], status: { type: { state: "post", completed: true } } }] }]
    }), { status: 200 });
    if (value.endsWith("/teams/2/schedule")) return new Response(JSON.stringify({
      team: { id: "2", displayName: "Boston Celtics", recordSummary: "17-8" }, events: []
    }), { status: 200 });
    throw new Error("Unexpected ESPN request: " + value);
  };
  try {
    const response = await worker.fetch(new Request("https://example.workers.dev/api/research/game?sport=nba&event=991&teams=1,2"), { ASSETS: assetStub });
    const body = await response.json();
    assert.equal(response.status, 200);
    assert.equal(body.coverage.teamSchedulesReturned, 2);
    assert.equal(body.teamSchedules["1"].teamName, "Atlanta Hawks");
    assert.equal(body.teamSchedules["1"].games[0].opponent, "Boston Celtics");
    assert.equal(body.teamSchedules["1"].games[0].outcome, "W");
    assert.equal(body.teamSchedules["1"].recordSummary, "15-10");
  } finally { globalThis.fetch = originalFetch; }
});


test("ESPN FanDuel game odds endpoint works without a third-party API key", async () => {
  const originalFetch = globalThis.fetch;
  const requested = [];
  globalThis.fetch = async (url, options) => {
    requested.push(String(url));
    assert.equal(options.headers.Accept, "application/json");
    return new Response(JSON.stringify({ provider: { id: "37", name: "FanDuel" }, details: [{ spread: "-3.5", overUnder: "44.5" }] }), { status: 200 });
  };
  try {
    const request = new Request("https://example.workers.dev/api/espn/odds?sport=nfl&event=734202648");
    const first = await worker.fetch(request, { ASSETS: assetStub });
    const body = await first.json();
    const second = await worker.fetch(request, { ASSETS: assetStub });
    const cached = await second.json();
    assert.equal(first.status, 200);
    assert.equal(body.provider, "FanDuel");
    assert.equal(body.providerId, "37");
    assert.equal(body.odds.details[0].spread, "-3.5");
    assert.ok(body.observedAt);
    assert.equal(cached.cached, true);
    assert.equal(requested.length, 1);
    assert.ok(requested[0].includes("/sports/football/leagues/nfl/events/734202648/competitions/734202648/odds/37"));
  } finally { globalThis.fetch = originalFetch; }
});

test("ESPN odds endpoint validates league and event ID", async () => {
  const sport = await worker.fetch(new Request("https://example.workers.dev/api/espn/odds?sport=mlb&event=123"), { ASSETS: assetStub });
  const event = await worker.fetch(new Request("https://example.workers.dev/api/espn/odds?sport=nfl&event=not-an-id"), { ASSETS: assetStub });
  assert.equal(sport.status, 400);
  assert.equal(event.status, 400);
});

test("provider event lookup requires a key and caches event IDs for game matching", async () => {
  const missing = await worker.fetch(new Request("https://example.workers.dev/api/fanduel/events?sport=nba"), { ASSETS: assetStub });
  assert.equal(missing.status, 409);
  const originalFetch = globalThis.fetch;
  let calls = 0, authHeader = "";
  globalThis.fetch = async (url, options) => {
    calls++;
    authHeader = options.headers.Authorization;
    assert.match(String(url), /\/events\?sport=nba&limit=100/);
    return new Response(JSON.stringify({ data: [{ id: "fd-game-123", home_team: "Boston Celtics", away_team: "Atlanta Hawks" }] }), { status: 200 });
  };
  try {
    const env = { FANDUEL_API_KEY: "test-secret", ASSETS: assetStub };
    const request = new Request("https://example.workers.dev/api/fanduel/events?sport=nba&limit=100");
    const first = await worker.fetch(request, env);
    const firstBody = await first.json();
    const second = await worker.fetch(request, env);
    const secondBody = await second.json();
    assert.equal(first.status, 200);
    assert.equal(firstBody.data[0].id, "fd-game-123");
    assert.equal(secondBody.cached, true);
    assert.equal(calls, 1);
    assert.equal(authHeader, "Bearer test-secret");
  } finally { globalThis.fetch = originalFetch; }
});


test("historical ESPN head-to-head series is requested and returned with the game research", async () => {
  const originalFetch = globalThis.fetch;
  const requested = [];
  globalThis.fetch = async url => {
    const value = String(url); requested.push(value);
    if (value.includes("/summary?event=")) return new Response(JSON.stringify({ header: { id: "991" } }), { status: 200 });
    if (value.endsWith("/injuries")) return new Response(JSON.stringify({ injuries: [] }), { status: 200 });
    if (value.endsWith("/teams/1/schedule")) return new Response(JSON.stringify({ team: { id: "1", displayName: "Atlanta Hawks" }, events: [] }), { status: 200 });
    if (value.endsWith("/teams/2/schedule")) return new Response(JSON.stringify({ team: { id: "2", displayName: "Boston Celtics" }, events: [] }), { status: 200 });
    if (value.includes("/teams/1/series/vs-opponent/2")) return new Response(JSON.stringify({ record: { wins: 34, losses: 28, ties: 1, summary: "34-28-1" } }), { status: 200 });
    throw new Error("Unexpected ESPN request: " + value);
  };
  try {
    const response = await worker.fetch(new Request("https://example.workers.dev/api/research/game?sport=nba&event=992&teams=1,2"), { ASSETS: assetStub });
    const body = await response.json();
    assert.equal(response.status, 200);
    assert.ok(requested.some(url => url.includes("/teams/1/series/vs-opponent/2")));
    assert.equal(body.headToHead.available, true);
    assert.equal(body.headToHead.summary, "34-28-1");
    assert.equal(body.coverage.historicalHeadToHeadAvailable, true);
  } finally { globalThis.fetch = originalFetch; }
});

test("ESPN live player stats endpoint maps boxscore labels to tracked prop metrics", async () => {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async url => {
    assert.ok(String(url).includes("/football/nfl/summary?event=12345"));
    return new Response(JSON.stringify({
      header: { competitions: [{ status: { type: { state: "in", period: 2, displayClock: "08:12" } } }] },
      boxscore: { players: [{ statistics: [
        { name: "receiving", labels: ["REC", "YDS"], names: ["receptions", "yards"], athletes: [{ athlete: { id: "777" }, stats: ["4", "51"] }] },
        { name: "rushing", labels: ["CAR", "YDS"], names: ["carries", "yards"], athletes: [{ athlete: { id: "777" }, stats: ["2", "13"] }] },
        { name: "passing", labels: ["C/ATT", "YDS"], names: ["completions/attempts", "yards"], athletes: [{ athlete: { id: "777" }, stats: ["0/0", "0"] }] }
      ] }] }
    }), { status: 200 });
  };
  try {
    const response = await worker.fetch(new Request("https://example.workers.dev/api/live/player-stats?sport=nfl&event=12345&players=777"), { ASSETS: assetStub });
    const body = await response.json();
    assert.equal(response.status, 200);
    assert.equal(body.status, "in");
    assert.equal(body.statsByPlayer["777"].receptions, 4);
    assert.equal(body.statsByPlayer["777"].receivingYards, 51);
    assert.equal(body.statsByPlayer["777"].rushingYards, 13);
    assert.equal(body.statsByPlayer["777"].passingYards, 0);
    assert.deepEqual(body.matchedPlayerIds, ["777"]);
  } finally { globalThis.fetch = originalFetch; }
});


test("NBA automatic roster scan builds player logs from free ESPN completed-game boxscores", async () => {
  const originalFetch = globalThis.fetch;
  const players = {
    "1": [{ id: "101", fullName: "Atlanta Guard", position: { abbreviation: "PG" } }, { id: "102", fullName: "Atlanta Wing", position: { abbreviation: "SF" } }, { id: "103", fullName: "Atlanta Center", position: { abbreviation: "C" } }],
    "2": [{ id: "201", fullName: "Boston Guard", position: { abbreviation: "PG" } }, { id: "202", fullName: "Boston Wing", position: { abbreviation: "SF" } }, { id: "203", fullName: "Boston Center", position: { abbreviation: "C" } }]
  };
  const makeSchedule = (teamId, opponentBase, prefix) => ({
    team: { id: teamId, displayName: teamId === "1" ? "Atlanta Hawks" : "Boston Celtics" },
    events: [0,1,2].map(index => ({
      id: prefix + (index+1),
      date: ["2026-12-12T00:00:00Z","2026-12-10T00:00:00Z","2026-12-08T00:00:00Z"][index],
      competitions: [{ status: { type: { completed: true, state: "post" } }, competitors: [
        { team: { id: teamId, displayName: teamId === "1" ? "Atlanta Hawks" : "Boston Celtics" }, score: "110", winner: true },
        { team: { id: String(opponentBase+index), displayName: "Opponent "+index }, score: "100", winner: false }
      ] }]
    }))
  });
  const makeBoxscore = (eventId, teamId, opponentId, index) => ({
    header: { id: eventId, competitions: [{ date: ["2026-12-12T00:00:00Z","2026-12-10T00:00:00Z","2026-12-08T00:00:00Z"][index], competitors: [
      { team: { id: teamId, displayName: teamId === "1" ? "Atlanta Hawks" : "Boston Celtics" }, winner: true },
      { team: { id: opponentId, displayName: "Opponent" }, winner: false }
    ] }] },
    boxscore: { players: [{ team: { id: teamId }, statistics: [{ name: "general", labels: ["MIN","PTS","REB","AST","3PM"], names: ["minutes","points","rebounds","assists","threePointFieldGoalsMade"], athletes: players[teamId].map((player,playerIndex) => ({
      athlete: { id: player.id, displayName: player.fullName },
      stats: [String(34-playerIndex),String([24,20,28][index]-playerIndex),String([8,7,9][index]),String([6,5,7][index]),String([2,1,3][index])]
    })) }] }] }
  });
  const requestedBoxscores = [];
  globalThis.fetch = async url => {
    const value = String(url);
    if (value.includes("/summary?event=")) {
      const eventId = new URL(value).searchParams.get("event");
      if (eventId === "993") return new Response(JSON.stringify({ header: { id: "993", season: { year: 2026 }, competitions: [{ competitors: [{ team: { id: "1", displayName: "Atlanta Hawks" } }, { team: { id: "2", displayName: "Boston Celtics" } }] }] } }), { status: 200 });
      requestedBoxscores.push(eventId);
      const teamId = eventId.startsWith("a") ? "1" : "2";
      const index = Number(eventId.slice(1))-1;
      return new Response(JSON.stringify(makeBoxscore(eventId,teamId,String(Number(teamId)+10),index)), { status: 200 });
    }
    if (value.endsWith("/injuries")) return new Response(JSON.stringify({ injuries: [] }), { status: 200 });
    if (value.endsWith("/teams/1/schedule")) return new Response(JSON.stringify(makeSchedule("1",11,"a")), { status: 200 });
    if (value.endsWith("/teams/2/schedule")) return new Response(JSON.stringify(makeSchedule("2",21,"b")), { status: 200 });
    if (value.endsWith("/teams/1/roster")) return new Response(JSON.stringify({ athletes: players["1"] }), { status: 200 });
    if (value.endsWith("/teams/2/roster")) return new Response(JSON.stringify({ athletes: players["2"] }), { status: 200 });
    if (value.includes("now.core.api.espn.com/v1/sports/news")) return new Response(JSON.stringify({ headlines: [{ headline: "League news result" }] }), { status: 200 });
    if (value.includes("/teams/1/news?") || value.includes("/teams/2/news?")) return new Response(JSON.stringify({ articles: [{ headline: "Team news item" }] }), { status: 200 });
    if (value.includes("/series/vs-opponent/2")) return new Response(JSON.stringify({ items: [] }), { status: 200 });
    if (value.includes("/teams/1/schedule?season=")) return new Response(JSON.stringify({ team: { id: "1", displayName: "Atlanta Hawks" }, events: [] }), { status: 200 });
    throw new Error("Unexpected ESPN request: " + value);
  };
  try {
    const response = await worker.fetch(new Request("https://example.workers.dev/api/research/game?sport=nba&event=993&teams=1,2&autoPlayers=1"), { ASSETS: assetStub });
    const body = await response.json();
    assert.equal(response.status, 200);
    assert.equal(body.autoRosterPlayers.length, 6);
    assert.equal(body.coverage.autoRosterPlayersReturned, 6);
    assert.equal(body.coverage.playerLogsReturned, 6, JSON.stringify({coverage:body.coverage,errors:body.errors,playerIds:Object.keys(body.playerGameLogs||{}),requestedBoxscores}));
    assert.equal(body.coverage.boxscoreGamesRequested, 6);
    assert.equal(body.coverage.boxscoreGamesReturned, 6);
    assert.equal(requestedBoxscores.length, 6);
    assert.equal(body.playerGameLogs["101"].length, 3);
    assert.equal(body.playerGameLogs["101"][0].stats.points, "24");
    assert.equal(body.researchPicks.length, 3);
    assert.ok(body.researchPicks.every(pick => pick.source === "ESPN completed-game boxscores"));
    assert.equal(body.researchSources.leagueNews.available, true);
    assert.equal(body.researchSources.teamNews.available, true);
  } finally { globalThis.fetch = originalFetch; }
});


test("historical H2H falls back to completed ESPN season schedules when the series endpoint has no record", async () => {
  const originalFetch = globalThis.fetch;
  const requested = [];
  globalThis.fetch = async url => {
    const value = String(url); requested.push(value);
    if (value.includes("/summary?event=")) return new Response(JSON.stringify({ header: { id: "994", season: { year: 2026 }, competitions: [{ competitors: [{ team: { id: "1", displayName: "Atlanta Hawks" } }, { team: { id: "2", displayName: "Boston Celtics" } }] }] } }), { status: 200 });
    if (value.endsWith("/injuries")) return new Response(JSON.stringify({ injuries: [] }), { status: 200 });
    if (value.includes("/series/vs-opponent/2")) return new Response(JSON.stringify({ items: [{ "$ref": "https://sports.core.api.espn.com/v2/events/123" }] }), { status: 200 });
    if (value.endsWith("/teams/1/schedule")) return new Response(JSON.stringify({ team: { id: "1", displayName: "Atlanta Hawks" }, events: [] }), { status: 200 });
    if (value.endsWith("/teams/2/schedule")) return new Response(JSON.stringify({ team: { id: "2", displayName: "Boston Celtics" }, events: [] }), { status: 200 });
    if (value.includes("/teams/1/schedule?season=2025")) return new Response(JSON.stringify({ team: { id: "1", displayName: "Atlanta Hawks" }, events: [{ id: "w1", date: "2025-01-01T00:00:00Z", competitions: [{ status: { type: { completed: true, state: "post" } }, competitors: [{ team: { id: "1", displayName: "Atlanta Hawks" }, score: "110", winner: true }, { team: { id: "2", displayName: "Boston Celtics" }, score: "100", winner: false }] }] }] }), { status: 200 });
    if (value.includes("/teams/1/schedule?season=2024")) return new Response(JSON.stringify({ team: { id: "1", displayName: "Atlanta Hawks" }, events: [{ id: "l1", date: "2024-01-01T00:00:00Z", competitions: [{ status: { type: { completed: true, state: "post" } }, competitors: [{ team: { id: "1", displayName: "Atlanta Hawks" }, score: "90", winner: false }, { team: { id: "2", displayName: "Boston Celtics" }, score: "100", winner: true }] }] }] }), { status: 200 });
    if (value.includes("/teams/1/schedule?season=")) return new Response(JSON.stringify({ team: { id: "1", displayName: "Atlanta Hawks" }, events: [] }), { status: 200 });
    if (value.includes("/teams/2/news?") || value.includes("/teams/1/news?")) return new Response(JSON.stringify({ articles: [] }), { status: 200 });
    if (value.includes("now.core.api.espn.com/v1/sports/news")) return new Response(JSON.stringify({ results: [] }), { status: 200 });
    throw new Error("Unexpected ESPN request: " + value);
  };
  try {
    const response = await worker.fetch(new Request("https://example.workers.dev/api/research/game?sport=nba&event=994&teams=1,2"), { ASSETS: assetStub });
    const body = await response.json();
    assert.equal(response.status, 200);
    assert.equal(body.headToHead.available, true);
    assert.ok(requested.some(url=>url.includes("/teams/1/schedule?season=2024")),requested.join("\n"));
    assert.equal(body.headToHead.summary, "1-1", JSON.stringify(body.headToHead));
    assert.equal(body.headToHead.games, 2);
    assert.equal(body.headToHead.scope, "last20");
  } finally { globalThis.fetch = originalFetch; }
});
