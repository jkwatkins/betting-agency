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
    if (request.method === "GET" && url.pathname === "/api/fanduel/props") return props(request, env);
    if (!env.ASSETS) return json({ error: "Static website asset binding is missing. Check the Cloudflare deployment configuration." }, 503);
    return env.ASSETS.fetch(request);
  }
};
