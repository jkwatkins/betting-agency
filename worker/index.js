const responseCache = new Map();
const CACHE_MS = 5 * 60 * 1000;
const gameCache = new Map();
const GAME_CACHE_MS = 20 * 1000;
const ESPN_BASE = "https://site.api.espn.com/apis/site/v2/sports";
function dateKey(date) { return date.toISOString().slice(0, 10).replaceAll("-", ""); }
function teamFrom(competitors, side) {
  const team = competitors.find(item => item.homeAway === side)?.team || {};
  return { id: team.id || null, name: team.displayName || team.name || "Unknown", abbreviation: team.abbreviation || "", logo: team.logo || null, score: competitors.find(item => item.homeAway === side)?.score ?? null };
}
function normalizeGame(event, sport, observedAt) {
  const competition = event.competitions?.[0] || {};
  const competitors = competition.competitors || [];
  const statusType = competition.status?.type || event.status?.type || {};
  const state = statusType.state || "pre";
  return {
    id: String(event.id),
    sport,
    league: sport.toUpperCase(),
    name: event.name || event.shortName || "Scheduled game",
    shortName: event.shortName || event.name || "",
    startTime: event.date || competition.date || null,
    status: state === "in" ? "live" : state === "post" ? "completed" : state === "pre" ? "upcoming" : "unknown",
    statusDetail: statusType.detail || statusType.shortDetail || statusType.name || "Status unavailable",
    displayClock: competition.status?.displayClock || event.status?.displayClock || null,
    period: competition.status?.period || event.status?.period || null,
    completed: state === "post",
    home: teamFrom(competitors, "home"),
    away: teamFrom(competitors, "away"),
    venue: competition.venue?.fullName || competition.venue?.address?.city || null,
    city: competition.venue?.address?.city || null,
    broadcast: competition.broadcasts?.map(item => item.names || []).flat().filter(Boolean).join(", ") || null,
    observedAt
  };
}
async function games(request) {
  const url = new URL(request.url);
  const sport = (url.searchParams.get("sport") || "all").toLowerCase();
  const days = Math.min(14, Math.max(1, Number(url.searchParams.get("days")) || 7));
  if (!["all", "nfl", "nba"].includes(sport)) return json({ error: "Sport must be all, nfl, or nba." }, 400);
  const now = new Date(), start = dateKey(now), endDate = new Date(now.getTime() + days * 86400000), end = dateKey(endDate);
  const cacheKey = sport + ":" + start + ":" + end, cached = gameCache.get(cacheKey);
  if (cached && Date.now() - cached.at < GAME_CACHE_MS) return json({ ...cached.body, cached: true });
  const leagues = sport === "all" ? ["nfl", "nba"] : [sport];
  const observedAt = new Date().toISOString();
  try {
    const results = await Promise.all(leagues.map(async league => {
      const path = league === "nfl" ? "football/nfl" : "basketball/nba";
      const endpoint = ESPN_BASE + "/" + path + "/scoreboard?limit=100&dates=" + start + "-" + end;
      const response = await fetch(endpoint, { headers: { Accept: "application/json" } });
      if (!response.ok) throw new Error("Schedule provider returned " + response.status + " for " + league.toUpperCase());
      const payload = await response.json();
      return (payload.events || []).map(event => normalizeGame(event, league, observedAt));
    }));
    const events = results.flat().sort((a,b) => {
      if (a.status === "live" && b.status !== "live") return -1;
      if (b.status === "live" && a.status !== "live") return 1;
      return new Date(a.startTime || 0) - new Date(b.startTime || 0);
    });
    const body = { events, source: "ESPN public scoreboard", sourceUrl: "https://www.espn.com/", provider: "ESPN", liveScoreRefreshSeconds: 20, observedAt, windowDays: days, cached: false };
    gameCache.set(cacheKey, { at: Date.now(), body });
    return json(body);
  } catch (error) {
    return json({ error: "The free game schedule could not be loaded: " + error.message, events: [], source: "ESPN public scoreboard", observedAt }, 502);
  }
}

const API_BASE = "https://fanduelapi.com/api/v1";

function json(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store", "x-content-type-options": "nosniff" }
  });
}
function providerStatus(env) {
  return {
    id: "fanduelapi",
    name: "FanDuel API (independent third party)",
    configured: Boolean(env.FANDUEL_API_KEY),
    plan: "free-only",
    monthlyCreditsAdvertised: 25,
    delaySeconds: 300,
    automaticPolling: false
  };
}
async function props(request, env) {
  const url = new URL(request.url);
  const sport = (url.searchParams.get("sport") || "").toLowerCase();
  const stat = (url.searchParams.get("stat") || "").toLowerCase();
  const limit = Math.min(100, Math.max(1, Number(url.searchParams.get("limit")) || 100));
  if (!["nfl", "nba"].includes(sport)) return json({ error: "Sport must be nfl or nba." }, 400);
  if (stat && !/^[a-z0-9_]{1,48}$/.test(stat)) return json({ error: "Invalid market filter." }, 400);
  if (!env.FANDUEL_API_KEY) return json({ error: "Free FanDuel API key is not configured on the server." }, 409);
  const params = new URLSearchParams({ sport, limit: String(limit) });
  if (stat) params.set("stat", stat);
  const key = params.toString(), cached = responseCache.get(key), now = Date.now();
  if (cached && now - cached.at < CACHE_MS) return json({ ...cached.body, cached: true });
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 12000);
  try {
    const upstream = await fetch(API_BASE + "/props?" + params.toString(), {
      headers: { "Authorization": "Bearer " + env.FANDUEL_API_KEY, "Accept": "application/json" },
      signal: controller.signal
    });
    const payload = await upstream.json().catch(() => ({}));
    if (!upstream.ok) return json({ error: payload.error || payload.message || "FanDuel API request failed." }, upstream.status);
    const body = { ...payload, source: "FanDuel API (independent third party)", fetchedAt: new Date().toISOString(), cached: false };
    responseCache.set(key, { at: Date.now(), body });
    return json(body);
  } catch (error) {
    return json({ error: error.name === "AbortError" ? "FanDuel API request timed out." : "Could not reach FanDuel API." }, 502);
  } finally {
    clearTimeout(timeout);
  }
}

const researchCache = new Map();
const RESEARCH_CACHE_MS = 5 * 60 * 1000;
const ESPN_WEB_BASE = "https://site.web.api.espn.com/apis/common/v3/sports";
function researchSportPath(sport) {
  return sport === "nfl" ? { sport: "football", league: "nfl" } : { sport: "basketball", league: "nba" };
}
async function research(request) {
  const url = new URL(request.url);
  const sport = (url.searchParams.get("sport") || "").toLowerCase();
  const event = (url.searchParams.get("event") || "").trim();
  if (!["nfl", "nba"].includes(sport)) return json({ error: "Sport must be nfl or nba." }, 400);
  if (!/^\\d{1,20}$/.test(event)) return json({ error: "A valid ESPN event ID is required." }, 400);
  const playerIds = [...new Set((url.searchParams.get("players") || "").split(",").map(x => x.trim()).filter(x => /^\\d{1,12}$/.test(x)))].slice(0, 8);
  const cacheKey = sport + ":" + event + ":" + playerIds.join(",");
  const cached = researchCache.get(cacheKey);
  if (cached && Date.now() - cached.at < RESEARCH_CACHE_MS) return json({ ...cached.body, cached: true });
  const paths = researchSportPath(sport);
  const siteBase = ESPN_BASE + "/" + paths.sport + "/" + paths.league;
  const observedAt = new Date().toISOString();
  const requests = [
    ["gameSummary", siteBase + "/summary?event=" + encodeURIComponent(event)],
    ["injuries", siteBase + "/injuries"]
  ];
  for (const id of playerIds) {
    requests.push(["player:" + id, ESPN_WEB_BASE + "/" + paths.sport + "/" + paths.league + "/athletes/" + id + "/gamelog"]);
  }
  const results = await Promise.all(requests.map(async ([key, endpoint]) => {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 10000);
    try {
      const response = await fetch(endpoint, { headers: { Accept: "application/json" }, signal: controller.signal });
      if (!response.ok) throw new Error("ESPN returned HTTP " + response.status);
      return [key, await response.json(), null];
    } catch (error) {
      return [key, null, error.name === "AbortError" ? "Request timed out" : error.message];
    } finally { clearTimeout(timeout); }
  }));
  const data = {}, errors = {};
  for (const [key, payload, error] of results) {
    if (payload) data[key] = payload;
    if (error) errors[key] = error;
  }
  const body = {
    sport, eventId: event, observedAt, cached: false,
    sources: {
      gameSummary: "ESPN public game summary",
      injuries: "ESPN public league injury report",
      playerLogs: "ESPN public athlete game logs"
    },
    gameSummary: data.gameSummary || null,
    injuries: data.injuries || null,
    playerLogs: Object.fromEntries(Object.entries(data).filter(([key]) => key.startsWith("player:"))),
    errors,
    coverage: {
      gameSummary: Boolean(data.gameSummary),
      injuries: Boolean(data.injuries),
      playerLogsRequested: playerIds.length,
      playerLogsReturned: Object.keys(data).filter(key => key.startsWith("player:")).length
    }
  };
  if (!body.gameSummary && !body.injuries && !body.coverage.playerLogsReturned) {
    return json({ ...body, error: "ESPN research feeds are temporarily unavailable. No research data was fabricated." }, 502);
  }
  researchCache.set(cacheKey, { at: Date.now(), body });
  return json(body);
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (request.method === "GET" && url.pathname === "/health") {
      return json({
        status: "online",
        service: "Betting Agency API",
        runtime: "cloudflare-workers",
        database: "not_configured",
        storage: "browser-localStorage",
        scoreboard: { provider: "ESPN public scoreboard", available: true, refreshSeconds: 20 },
        note: "The website is served from Worker static assets. Research and wager data are stored in the visitor's browser; no cloud database is connected."
      });
    }
    if (request.method === "GET" && ["/api/status", "/api/providers/status"].includes(url.pathname)) {
      return json({
        provider: providerStatus(env),
        liveDataConnected: false,
        note: "The feed is ready only after a free API key is configured and a props request succeeds."
      });
    }
    if (request.method === "GET" && url.pathname === "/api/games") return games(request);
    if (request.method === "GET" && url.pathname === "/api/research/game") return research(request);
    if (request.method === "GET" && url.pathname === "/api/fanduel/props") return props(request, env);
    if (!env.ASSETS) return json({ error: "Static website asset binding is missing. Check the Cloudflare deployment configuration." }, 503);
    return env.ASSETS.fetch(request);
  }
};
