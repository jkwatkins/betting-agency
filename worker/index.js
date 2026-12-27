import { getAgentStatus, runAgentChecks } from "./agents.js";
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
    possessionTeamId: competition.situation?.possession?.id || competition.situation?.possessionTeam?.id || competition.situation?.possession?.team?.id || null,
    home: teamFrom(competitors, "home"),
    away: teamFrom(competitors, "away"),
    venue: competition.venue?.fullName || competition.venue?.address?.city || null,
    city: competition.venue?.address?.city || null,
    broadcast: competition.broadcasts?.map(item => item.names || []).flat().filter(Boolean).join(", ") || null,
    observedAt
  };
}
const scoreboardDayCache = new Map();
const SCOREBOARD_TODAY_TTL_MS = 20 * 1000;
const SCOREBOARD_FUTURE_TTL_MS = 30 * 60 * 1000;
async function fetchScoreboardDay(league, date, ttl, forceFresh = false) {
  const key = league + ":" + date;
  const cached = scoreboardDayCache.get(key);
  if (!forceFresh && cached && Date.now() - cached.at < ttl) return { events: cached.events, cached: true };
  const scoreboardPaths = { nfl:"football/nfl", nba:"basketball/nba", ncaaf:"football/college-football", ncaab:"basketball/mens-college-basketball" };
  const path = scoreboardPaths[league];
  // ESPN's Site API currently rejects date ranges. Query one calendar day at a time.
  const endpoint = ESPN_BASE + "/" + path + "/scoreboard?dates=" + date + "&limit=100&_=" + Date.now();
  const response = await fetch(endpoint, { cache: "no-store", headers: { Accept: "application/json", "Cache-Control": "no-cache" } });
  if (!response.ok) throw new Error("ESPN returned " + response.status + " for " + league.toUpperCase() + " on " + date);
  const payload = await response.json();
  const events = (payload.events || []).map(event => normalizeGame(event, league, new Date().toISOString()));
  scoreboardDayCache.set(key, { at: Date.now(), events });
  return { events, cached: false };
}
async function games(request) {
  const url = new URL(request.url);
  const sport = (url.searchParams.get("sport") || "all").toLowerCase();
  const dateParam = url.searchParams.get("date") || "";
  const daysValue = url.searchParams.get("days");
  const days = Math.min(14, Math.max(0, daysValue === null ? 7 : Number(daysValue) || 0));
  if (!["all","nfl","nba","ncaaf","ncaab"].includes(sport)) return json({ error: "Sport must be all, nfl, nba, ncaaf or ncaab." }, 400);
  const now = new Date();
  let today = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
  if (dateParam) {
    if (!/^\d{8}$/.test(dateParam)) return json({ error: "Date must use YYYYMMDD." }, 400);
    const parsed = new Date(Date.UTC(Number(dateParam.slice(0,4)), Number(dateParam.slice(4,6))-1, Number(dateParam.slice(6,8))));
    if (dateKey(parsed) !== dateParam) return json({ error: "Date is not a valid calendar day." }, 400);
    today = parsed;
  }
  const dates = Array.from({ length: days + 1 }, (_, offset) => {
    const date = new Date(today.getTime() + offset * 86400000);
    return { key: dateKey(date), ttl: offset === 0 ? SCOREBOARD_TODAY_TTL_MS : SCOREBOARD_FUTURE_TTL_MS };
  });
  const forceFresh = url.searchParams.get("forceFresh") === "1";
  const cacheKey = sport + ":" + dates[0].key + ":" + dates[dates.length - 1].key;
  const cached = gameCache.get(cacheKey);
  if (!forceFresh && cached && Date.now() - cached.at < GAME_CACHE_MS) return json({ ...cached.body, cached: true });
  const leagues = sport === "all" ? ["nfl","nba","ncaaf","ncaab"] : [sport];
  const observedAt = new Date().toISOString();
  const requests = leagues.flatMap(league => dates.map(date => ({ league, date })));
  const results = await Promise.allSettled(requests.map(({ league, date }) => fetchScoreboardDay(league, date.key, forceFresh ? 0 : date.ttl, forceFresh)));
  const events = [], failures = {};
  let allCached = true;
  results.forEach((result, index) => {
    const { league, date } = requests[index];
    if (result.status === "fulfilled") {
      events.push(...result.value.events);
      if (!result.value.cached) allCached = false;
    } else {
      failures[league] ||= [];
      failures[league].push(date.key + ": " + (result.reason?.message || "Schedule unavailable"));
    }
  });
  const uniqueEvents = [...new Map(events.map(event => [event.id, event])).values()].sort((a,b) => {
    if (a.status === "live" && b.status !== "live") return -1;
    if (b.status === "live" && a.status !== "live") return 1;
    return new Date(a.startTime || 0) - new Date(b.startTime || 0);
  });
  const errors = Object.fromEntries(Object.entries(failures).map(([league, messages]) => [league, messages.join("; ")]));
  const body = { events: uniqueEvents, errors, source: "ESPN public scoreboard", sourceUrl: "https://www.espn.com/", provider: "ESPN", liveScoreRefreshSeconds: 20, observedAt, windowDays: days, cached: allCached };
  if (!forceFresh) gameCache.set(cacheKey, { at: Date.now(), body });
  return json(body);
}

const API_BASE = "https://fanduelapi.com/api/v1";
const providerEventCache = new Map();
const PROVIDER_EVENT_CACHE_MS = 30 * 60 * 1000;
async function providerEvents(request, env) {
  const url = new URL(request.url);
  const sport = (url.searchParams.get("sport") || "").toLowerCase();
  const limit = Math.min(200, Math.max(1, Number(url.searchParams.get("limit")) || 100));
  if (!["nfl","nba","ncaaf","ncaab"].includes(sport)) return json({ error: "Sport must be nfl, nba, ncaaf or ncaab." }, 400);
  if (!env.FANDUEL_API_KEY) return json({ error: "A provider key is required to look up full game event IDs. Public sample mode is limited to five props." }, 409);
  const key = sport + ":" + limit;
  const cached = providerEventCache.get(key);
  if (cached && Date.now() - cached.at < PROVIDER_EVENT_CACHE_MS) return json({ ...cached.body, cached: true });
  const params = new URLSearchParams({ sport, limit: String(limit) });
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 12000);
  try {
    const upstream = await fetch(API_BASE + "/events?" + params.toString(), {
      headers: { "Authorization": "Bearer " + env.FANDUEL_API_KEY, "Accept": "application/json", "X-User-Request": "Match the selected ESPN game to its sportsbook event before loading the game's player props." },
      signal: controller.signal
    });
    const payload = await upstream.json().catch(() => ({}));
    if (!upstream.ok) return json({ error: payload.error?.message || payload.error || payload.message || "FanDuel API event lookup failed." }, upstream.status);
    const body = { ...payload, source: "FanDuel API (independent third party)", fetchedAt: new Date().toISOString(), cached: false };
    providerEventCache.set(key, { at: Date.now(), body });
    return json(body);
  } catch (error) {
    return json({ error: error.name === "AbortError" ? "FanDuel API event lookup timed out." : "Could not reach FanDuel API event lookup." }, 502);
  } finally { clearTimeout(timeout); }
}

const fanduelMarketCache = new Map();
const FANDUEL_MARKET_CACHE_MS = 5 * 60 * 1000;
async function fanduelMarkets(request, env) {
  const url = new URL(request.url), game = (url.searchParams.get("game") || "").trim();
  const sport = (url.searchParams.get("sport") || "").toLowerCase();
  const marketType = (url.searchParams.get("market_type") || "").toLowerCase();
  if (!env.FANDUEL_API_KEY) return json({ error: "A free FanDuel API key is required for the full game-market board. No-key mode cannot access this endpoint.", source: "FanDuel API independent third-party feed" }, 409);
  if (!game || !/^[a-zA-Z0-9._:-]{1,100}$/.test(game)) return json({ error: "A valid FanDuel event ID is required." }, 400);
  if (sport && !["nfl","nba","ncaaf","ncaab"].includes(sport)) return json({ error: "Sport must be nfl, nba, ncaaf or ncaab." }, 400);
  const cacheKey = game + ":" + marketType, cached = fanduelMarketCache.get(cacheKey);
  if (cached && Date.now() - cached.at < FANDUEL_MARKET_CACHE_MS) return json({ ...cached.body, cached: true });
  const params = new URLSearchParams({ game, limit: "200" });
  if (marketType) params.set("market_type", marketType);
  const controller = new AbortController(), timeout = setTimeout(() => controller.abort(), 12000);
  try {
    const upstream = await fetch(API_BASE + "/markets?" + params.toString(), { headers: { Authorization: "Bearer " + env.FANDUEL_API_KEY, Accept: "application/json" }, signal: controller.signal });
    const payload = await upstream.json().catch(() => ({}));
    if (!upstream.ok) return json({ error: payload.error?.message || payload.error || payload.message || "FanDuel game markets request failed.", source: "FanDuel API independent third-party feed" }, upstream.status);
    const body = { ...payload, source: "FanDuel API (independent third-party FanDuel Sportsbook data)", fetchedAt: new Date().toISOString(), cached: false };
    fanduelMarketCache.set(cacheKey, { at: Date.now(), body });
    return json(body);
  } catch (error) {
    return json({ error: error.name === "AbortError" ? "FanDuel game markets request timed out." : "Could not reach FanDuel game markets feed." }, 502);
  } finally { clearTimeout(timeout); }
}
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
    automaticPolling: false,
    publicSampleAvailable: true,
    publicSampleLimit: 5
  };
}
const MCP_BASE = "https://fanduelapi.com/api/mcp";
async function mcpRequest(message) {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 10000);
  try {
    const response = await fetch(MCP_BASE, {
      method: "POST",
      headers: { "content-type": "application/json", "accept": "application/json, text/event-stream" },
      body: JSON.stringify(message),
      signal: controller.signal
    });
    const raw = await response.text();
    let payload;
    try { payload = JSON.parse(raw); }
    catch {
      const dataLine = raw.split("\n").find(line => line.startsWith("data: "));
      if (!dataLine) throw new Error("FanDuel sample MCP returned an unreadable response.");
      payload = JSON.parse(dataLine.slice(6));
    }
    if (!response.ok || payload.error) throw new Error(payload.error?.message || payload.error || "FanDuel sample MCP request failed.");
    return payload.result || {};
  } catch (error) {
    if (error.name === "AbortError") throw new Error("FanDuel public sample request timed out.");
    throw error;
  } finally { clearTimeout(timeout); }
}
function sampleResultPayload(result) {
  if (result.structuredContent && typeof result.structuredContent === "object") return result.structuredContent;
  for (const item of result.content || []) {
    if (item.type !== "text" || typeof item.text !== "string") continue;
    try { return JSON.parse(item.text); } catch {}
    const first = item.text.indexOf("{"), last = item.text.lastIndexOf("}");
    if (first >= 0 && last > first) {
      try { return JSON.parse(item.text.slice(first, last + 1)); } catch {}
    }
  }
  return null;
}
async function publicSampleProps(sport, limit) {
  const listing = await mcpRequest({ jsonrpc: "2.0", id: 1, method: "tools/list" });
  const tool = (listing.tools || []).find(item => item.name === "get_sample_props");
  if (!tool) throw new Error("FanDuel's keyless sample tool is not available.");
  const schema = tool.inputSchema || {}, properties = schema.properties || {}, args = {};
  const sportChoices = sport === "nba" ? ["nba","basketball"] : sport === "nfl" ? ["nfl","football"] : sport === "ncaab" ? ["ncaab","basketball"] : ["ncaaf","football"];
  if (properties.sport) {
    const options = properties.sport.enum || [];
    args.sport = sportChoices.find(value => !options.length || options.includes(value));
    if (!args.sport) throw new Error("FanDuel sample tool does not support this sport.");
  }
  if (properties.league) {
    const options = properties.league.enum || [];
    const choices = sport === "nba" ? ["NBA","nba"] : sport === "nfl" ? ["NFL","nfl"] : sport === "ncaab" ? ["NCAAB","ncaab"] : ["NCAAF","ncaaf"];
    args.league = choices.find(value => !options.length || options.includes(value));
    if (!args.league) throw new Error("FanDuel sample tool does not support this league.");
  }
  if (properties.limit) args.limit = Math.min(5, limit);
  if (properties.user_request) args.user_request = "Show a small delayed sample of real player props for the selected sport in Betting Agency.";
  const missing = (schema.required || []).filter(key => args[key] === undefined);
  if (missing.length) throw new Error("FanDuel sample tool requires unsupported inputs: " + missing.join(", "));
  const result = await mcpRequest({ jsonrpc: "2.0", id: 2, method: "tools/call", params: { name: tool.name, arguments: args } });
  if (result.isError) throw new Error((result.content || []).map(item => item.text || "").join(" ") || "FanDuel sample tool returned an error.");
  const payload = sampleResultPayload(result);
  if (!payload) throw new Error("FanDuel sample tool returned no readable prop rows.");
  return payload;
}
async function props(request, env) {
  const url = new URL(request.url);
  const sport = (url.searchParams.get("sport") || "").toLowerCase();
  const stat = (url.searchParams.get("stat") || "").toLowerCase();
  const eventId = (url.searchParams.get("event_id") || "").trim();
  const requestedLimit = Math.min(100, Math.max(1, Number(url.searchParams.get("limit")) || 100));
  if (!["nfl","nba","ncaaf","ncaab"].includes(sport)) return json({ error: "Sport must be nfl, nba, ncaaf or ncaab." }, 400);
  if (stat && !/^[a-z0-9_]{1,48}$/.test(stat)) return json({ error: "Invalid market filter." }, 400);
  if (eventId && !/^[a-zA-Z0-9._:-]{1,100}$/.test(eventId)) return json({ error: "Invalid provider event ID." }, 400);
  const sampleMode = !env.FANDUEL_API_KEY;
  const limit = sampleMode ? Math.min(5, requestedLimit) : requestedLimit;
  const params = new URLSearchParams({ sport, limit: String(limit) });
  if (stat) params.set("stat", stat);
  if (eventId) params.set("event_id", eventId);
  const key = (sampleMode ? "sample:" : "keyed:") + params.toString(), cached = responseCache.get(key), now = Date.now();
  if (cached && now - cached.at < CACHE_MS) return json({ ...cached.body, cached: true });
  if (sampleMode) {
    try {
      const payload = await publicSampleProps(sport, limit);
      const body = { ...payload, source: "FanDuel API public sample via MCP (independent third party)", sampleMode: true, sampleLimit: 5, feedNotice: "Public sample mode: up to five real props, delayed five minutes. Configure FANDUEL_API_KEY for the larger game-specific board.", fetchedAt: new Date().toISOString(), cached: false };
      responseCache.set(key, { at: Date.now(), body });
      return json(body);
    } catch (error) {
      return json({ error: error.message || "FanDuel public sample is unavailable.", sampleMode: true }, 502);
    }
  }
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 12000);
  try {
    const headers = { "Accept": "application/json", "X-User-Request": "Show verified player props for the selected game in Betting Agency." };
    if (env.FANDUEL_API_KEY) headers.Authorization = "Bearer " + env.FANDUEL_API_KEY;
    const upstream = await fetch(API_BASE + "/props?" + params.toString(), { headers, signal: controller.signal });
    const payload = await upstream.json().catch(() => ({}));
    if (!upstream.ok) return json({ error: payload.error || payload.message || "FanDuel API request failed." }, upstream.status);
    const body = { ...payload, source: "FanDuel API (independent third party)", sampleMode, sampleLimit: sampleMode ? 5 : null, feedNotice: sampleMode ? "Public sample mode: up to five real props, delayed five minutes. Configure FANDUEL_API_KEY for the larger free-plan board." : null, fetchedAt: new Date().toISOString(), cached: false };
    responseCache.set(key, { at: Date.now(), body });
    return json(body);
  } catch (error) {
    return json({ error: error.name === "AbortError" ? "FanDuel API request timed out." : "Could not reach FanDuel API." }, 502);
  } finally {
    clearTimeout(timeout);
  }
}


const espnOddsCache = new Map();
const ESPN_ODDS_CACHE_MS = 60 * 1000;
async function espnGameOdds(request) {
  const url = new URL(request.url);
  const sport = (url.searchParams.get("sport") || "").toLowerCase();
  const event = (url.searchParams.get("event") || "").trim();
  if (!["nfl","nba","ncaaf","ncaab"].includes(sport)) return json({ error: "Sport must be nfl, nba, ncaaf or ncaab." }, 400);
  if (!/^\d{1,20}$/.test(event)) return json({ error: "A valid ESPN event ID is required." }, 400);
  const cacheKey = sport + ":" + event;
  const cached = espnOddsCache.get(cacheKey);
  if (cached && Date.now() - cached.at < ESPN_ODDS_CACHE_MS) return json({ ...cached.body, cached: true });
  const paths = researchSportPath(sport);
  const endpoint = "https://sports.core.api.espn.com/v2/sports/" + paths.sport + "/leagues/" + paths.league + "/events/" + event + "/competitions/" + event + "/odds/37";
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 10000);
  try {
    const response = await fetch(endpoint, { cache: "no-store", headers: { Accept: "application/json", "Cache-Control": "no-cache" }, signal: controller.signal });
    let odds = response.ok ? await response.json() : null;
    let source = "ESPN public odds endpoint (FanDuel provider listing)";
    if (!odds) {
      const summaryUrl = ESPN_BASE + "/" + paths.sport + "/" + paths.league + "/summary?event=" + encodeURIComponent(event);
      const summaryResponse = await fetch(summaryUrl, { headers: { Accept: "application/json" }, signal: controller.signal });
      if (summaryResponse.ok) {
        const summary = await summaryResponse.json();
        const competitionOdds = summary.header?.competitions?.[0]?.odds;
        const pickcenter = summary.pickcenter;
        odds = Array.isArray(competitionOdds) && competitionOdds.length ? competitionOdds : Array.isArray(pickcenter) ? pickcenter : null;
        if (odds) source = "ESPN game summary odds / pickcenter";
      }
    }
    if (!odds || (Array.isArray(odds) && !odds.length)) {
      return json({
        error: "ESPN did not return current game odds for this event from either odds or game-summary feeds.",
        source: "ESPN public odds and game-summary feeds",
        provider: "ESPN",
        eventId: event,
        observedAt: new Date().toISOString()
      }, 404);
    }
    const body = {
      sport, eventId: event, provider: source.includes("FanDuel") ? "FanDuel" : "ESPN odds provider listing", providerId: "37",
      source,
      observedAt: new Date().toISOString(),
      odds
    };
    espnOddsCache.set(cacheKey, { at: Date.now(), body });
    return json(body);
  } catch (error) {
    return json({
      error: error.name === "AbortError" ? "ESPN odds request timed out." : "Could not reach ESPN's public odds feed.",
      source: "ESPN public odds endpoint",
      provider: "FanDuel",
      eventId: event,
      observedAt: new Date().toISOString()
    }, 502);
  } finally { clearTimeout(timeout); }
}

const researchCache = new Map();
const RESEARCH_CACHE_MS = 5 * 60 * 1000;
const historicalHeadToHeadCache = new Map();
const HISTORICAL_H2H_CACHE_MS = 12 * 60 * 60 * 1000;
const ESPN_WEB_BASE = "https://site.web.api.espn.com/apis/common/v3/sports";
function researchSportPath(sport) {
  const paths = { nfl:{sport:"football",league:"nfl"}, nba:{sport:"basketball",league:"nba"}, ncaaf:{sport:"football",league:"college-football"}, ncaab:{sport:"basketball",league:"mens-college-basketball"} };
  return paths[sport] || paths.nba;
}

function normalizePersonName(value) {
  return String(value || "").toLowerCase().normalize("NFKD").replace(/[^a-z0-9]+/g, " ").trim().replace(/\s+/g, " ");
}
function exactEspnPlayerMatches(payload, name) {
  const wanted = normalizePersonName(name), matches = new Map();
  function walk(node) {
    if (!node || typeof node !== "object") return;
    if (Array.isArray(node)) { node.forEach(walk); return; }
    const displayName = node.displayName || node.fullName || node.name;
    const id = String(node.id || node.athleteId || "");
    if (displayName && /^\d{1,12}$/.test(id) && normalizePersonName(displayName) === wanted) {
      matches.set(id, { id, displayName });
    }
    for (const value of Object.values(node)) walk(value);
  }
  walk(payload);
  return [...matches.values()];
}

function normalizeEspnGameLog(payload) {
  if (!payload || typeof payload !== "object") return [];
  const eventRows = Array.isArray(payload.events) ? payload.events : Object.values(payload.events || {});
  const eventEntries = Array.isArray(payload.events)
    ? payload.events.map(item=>[String(item.id||item.eventId||""),item])
    : Object.entries(payload.events||{}).map(([key,item])=>[String(item?.id||item?.eventId||key),item]);
  const eventIndex = Object.fromEntries(eventEntries);
  const rows = [];
  function addRows(category, entries, labels, names) {
    const list = Array.isArray(entries) ? entries : Object.entries(entries || {}).map(([key,item])=>({...item,eventId:item?.eventId||item?.id||key}));
    for (const entry of list) {
      if (!entry || typeof entry !== "object") continue;
      const eventId = String(entry.eventId || entry.id || "");
      const meta = eventIndex[eventId] || {};
      const rawValues = entry.stats ?? entry.values ?? entry.statistics ?? [];
      const stats = {};
      if (Array.isArray(rawValues)) {
        rawValues.forEach((value, index) => {
          const label = labels?.[index], name = names?.[index];
          if (name) stats[String(name)] = value;
          if (label) stats[String(label)] = value;
          if (category && name) stats[category + "." + name] = value;
          if (category && label) stats[category + "." + label] = value;
        });
      } else if (rawValues && typeof rawValues === "object") {
        for (const [key, value] of Object.entries(rawValues)) {
          stats[key] = value;
          if (category && !key.includes(".")) stats[category + "." + key] = value;
        }
      }
      rows.push({
        eventId,
        date: meta.date || meta.gameDate || entry.date || entry.gameDate || null,
        opponent: meta.opponent?.displayName || meta.opponent?.abbreviation || entry.opponent?.displayName || entry.opponent?.abbreviation || null,
        result: meta.gameResult || entry.gameResult || null,
        stats
      });
    }
  }
  const seasonTypes = Array.isArray(payload.seasonTypes) ? payload.seasonTypes : Object.values(payload.seasonTypes || {});
  for (const season of seasonTypes) {
    const categories = Array.isArray(season.categories) ? season.categories : Object.values(season.categories || {});
    for (const category of categories) {
      addRows(category.name || category.displayName || category.abbreviation || "", category.events || category.eventStats, category.labels || payload.labels, category.names || payload.names);
    }
  }
  const eventStatRows = eventRows.filter(item=>item && (item.stats!==undefined || item.values!==undefined || item.statistics!==undefined));
  if (eventStatRows.length) addRows("", eventStatRows, payload.labels, payload.names);
  if (!rows.length && payload.gameLog?.events) {
    addRows("", payload.gameLog.events, payload.gameLog.labels || payload.labels, payload.gameLog.names || payload.names);
  }
  if (!rows.length && Array.isArray(payload.items)) addRows("", payload.items, payload.labels, payload.names);
  const unique = new Map();
  for (const row of rows) {
    const key = row.eventId || row.date + ":" + row.opponent;
    if (key) unique.set(key, { ...(unique.get(key) || {}), ...row, stats: { ...(unique.get(key)?.stats || {}), ...row.stats } });
  }
  return [...unique.values()].sort((a, b) => new Date(b.date || 0) - new Date(a.date || 0)).slice(0, 30);
}
function normalizeTeamSchedule(payload, teamId) {
  const team = payload.team || {};
  const events = Array.isArray(payload.events) ? payload.events : [];
  const games = events.map(event => {
    const competition = event.competitions?.[0] || {};
    const competitors = competition.competitors || [];
    const own = competitors.find(side => String(side.team?.id || side.id || "") === String(teamId));
    const opponent = competitors.find(side => side !== own);
    const status = competition.status?.type || event.status?.type || {};
    const ownScore = own?.score?.displayValue ?? own?.score ?? null;
    const opponentScore = opponent?.score?.displayValue ?? opponent?.score ?? null;
    const completed = Boolean(status.completed || status.state === "post" || own?.winner !== undefined);
    const ownNumber = Number(ownScore), opponentNumber = Number(opponentScore);
    const scoreOutcome = ownScore !== null && opponentScore !== null && Number.isFinite(ownNumber) && Number.isFinite(opponentNumber)
      ? ownNumber > opponentNumber ? "W" : ownNumber < opponentNumber ? "L" : "T"
      : null;
    const outcome = own?.winner === true ? "W" : opponent?.winner === true ? "L" : own?.winner === false && opponent?.winner === false ? "T" : scoreOutcome;
    return {
      id: String(event.id || event.eventId || ""),
      eventId: String(event.id || event.eventId || ""),
      date: event.date || competition.date || null,
      opponent: opponent?.team?.displayName || opponent?.team?.name || opponent?.team?.abbreviation || null,
      opponentId: opponent?.team?.id ? String(opponent.team.id) : null,
      opponentAbbreviation: opponent?.team?.abbreviation || null,
      ownScore: ownScore === null ? null : String(ownScore),
      opponentScore: opponentScore === null ? null : String(opponentScore),
      completed,
      outcome,
      homeAway: own?.homeAway || null
    };
  }).filter(game => game.date && game.opponent).sort((a,b) => Date.parse(b.date) - Date.parse(a.date));
  return {
    teamId: String(team.id || teamId),
    teamName: team.displayName || team.name || "Team " + teamId,
    recordSummary: team.recordSummary || null,
    games
  };
}

function extractRosterAthletes(payload) {
  const found = new Map();
  const walk = node => {
    if (!node || typeof node !== "object") return;
    if (Array.isArray(node)) { node.forEach(walk); return; }
    const id = node.id || node.athlete?.id;
    const name = node.fullName || node.displayName || node.athlete?.fullName || node.athlete?.displayName;
    const position = node.position?.abbreviation || node.position?.name || node.athlete?.position?.abbreviation || "";
    if (id && name && /^\d{1,12}$/.test(String(id))) found.set(String(id), { id: String(id), displayName: name, position: String(position).toUpperCase() });
    for (const [key, value] of Object.entries(node)) if (key !== "team" && key !== "links") walk(value);
  };
  walk(payload);
  return [...found.values()];
}

const nflverseCache = new Map();
const NFLVERSE_CACHE_MS = 30 * 60 * 1000;
function parseCsvLine(line) {
  const cells=[]; let value="", quoted=false;
  for(let i=0;i<line.length;i++){
    const char=line[i];
    if(char==='"'&&quoted&&line[i+1]==='"'){value+='"';i++;}
    else if(char==='"') quoted=!quoted;
    else if(char===","&&!quoted){cells.push(value);value="";}
    else value+=char;
  }
  cells.push(value); return cells;
}
function csvNumber(value) {
  if(value===undefined||value===null||value==="")return null;
  const number=Number(value); return Number.isFinite(number)?number:null;
}
async function getNFLVersePlayerLogs(players, year=new Date().getUTCFullYear()) {
  const cache=nflverseCache.get(year);
  let dataset=cache&&Date.now()-cache.at<NFLVERSE_CACHE_MS?cache.dataset:null;
  if(!dataset){
    const controller=new AbortController(),timeout=setTimeout(()=>controller.abort(),15000);
    try{
      const url="https://github.com/nflverse/nflverse-data/releases/download/stats_player/stats_player_week_"+year+".csv";
      const response=await fetch(url,{headers:{Accept:"text/csv"},signal:controller.signal});
      if(!response.ok)throw new Error("NFLverse returned HTTP "+response.status);
      const csv=await response.text();
      if(csv.length>12*1024*1024)throw new Error("NFLverse weekly file exceeded the 12 MB safety limit");
      const lines=csv.split(/\r?\n/),headers=parseCsvLine(lines.shift()||"");
      dataset={lines,headers};
      nflverseCache.set(year,{at:Date.now(),dataset});
    }catch(error){
      return {available:false,error:error.name==="AbortError"?"NFLverse weekly stats timed out":error.message,rowsByPlayer:{}};
    }finally{clearTimeout(timeout);}
  }
  const {lines,headers}=dataset;
  const index=Object.fromEntries(headers.map((name,i)=>[name,i]));
      const pick=(cells,...names)=>{for(const name of names){const i=index[name];if(i!==undefined)return cells[i];}return "";};
  const rowsByPlayer={};
  const wantedNames=new Set((players||[]).map(player=>normalizePersonName(player.displayName)).filter(Boolean));
      const wantedTexts=(players||[]).map(player=>String(player.displayName||"").trim().toLowerCase()).filter(Boolean);
  for(const line of lines){
    if(!line)continue;
        const lowerLine=line.toLowerCase();
        if(!wantedTexts.some(name=>lowerLine.includes(name)))continue;
        const cells=parseCsvLine(line);
        const season=Number(pick(cells,"season"));
        if(season!==year)continue;
        const seasonType=String(pick(cells,"season_type")||"REG").toUpperCase();
        if(!["REG","POST","REGULAR","POSTSEASON"].includes(seasonType))continue;
        const name=String(pick(cells,"player_display_name","player_name")||"").trim();
        const key=normalizePersonName(name);
        if(!key||!wantedNames.has(key))continue;
        const row={
          week:csvNumber(pick(cells,"week"))||0,
          season,
          seasonType,
          opponent:String(pick(cells,"opponent_team")||""),
          team:String(pick(cells,"recent_team","team")||""),
          stats:{
            passingYards:csvNumber(pick(cells,"passing_yards")),
            passingTouchdowns:csvNumber(pick(cells,"passing_tds")),
            passingAttempts:csvNumber(pick(cells,"attempts","passing_attempts")),
            rushingYards:csvNumber(pick(cells,"rushing_yards")),
            rushingAttempts:csvNumber(pick(cells,"carries","rushing_attempts")),
            rushingTouchdowns:csvNumber(pick(cells,"rushing_tds")),
            receivingYards:csvNumber(pick(cells,"receiving_yards")),
            receptions:csvNumber(pick(cells,"receptions")),
            targets:csvNumber(pick(cells,"targets")),
            receivingTouchdowns:csvNumber(pick(cells,"receiving_tds"))
          }
        };
        (rowsByPlayer[key] ||= []).push(row);
      }
  for(const rows of Object.values(rowsByPlayer))rows.sort((a,b)=>b.week-a.week);
  const selected={};
  for(const player of players||[]){
    const key=normalizePersonName(player.displayName);
    if(key&&rowsByPlayer[key])selected[key]=rowsByPlayer[key].slice(0,8);
  }
  return {available:true,year,source:"NFLverse weekly player statistics",updatedAt:new Date().toISOString(),rowsByPlayer:selected};
}
function nflverseMetric(stats,market){
  const keys={
    "passing yards":"passingYards",
    "passing touchdowns":"passingTouchdowns",
    "rushing yards":"rushingYards",
    "rushing attempts":"rushingAttempts",
    "receiving yards":"receivingYards",
    "receptions":"receptions",
    "targets":"targets"
  };
  const value=stats?.[keys[market]];
  return Number.isFinite(value)?value:null;
}
function injuryForResearchPlayer(payload,playerName){
  const wanted=normalizePersonName(playerName);let found=null;
  const walk=node=>{
    if(!node||typeof node!=="object"||found)return;
    if(Array.isArray(node)){for(const item of node)walk(item);return;}
    const athlete=node.athlete||node.player;
    const name=athlete?.displayName||athlete?.fullName||athlete?.name;
    const raw=node.status?.type?.description||node.status?.type?.name||node.status?.description||node.status?.name||node.status;
    if(name&&normalizePersonName(name)===wanted){
      const status=typeof raw==="string"?raw:"Status not supplied";
      found={status,detail:node.details?.detail||node.description||""};return;
    }
    for(const [key,value] of Object.entries(node))if(key!=="athlete"&&key!=="player")walk(value);
  };
  walk(payload);return found;
}
function researchTeamForm(team){
  if(!team)return null;
  const recent=(team.games||[]).filter(game=>game.completed).slice(0,5);
  if(!recent.length)return null;
  const scored=recent.map(game=>Number(game.ownScore)).filter(Number.isFinite);
  const allowed=recent.map(game=>Number(game.opponentScore)).filter(Number.isFinite);
  const wins=recent.filter(game=>game.outcome==="W").length;
  const losses=recent.filter(game=>game.outcome==="L").length;
  const ties=recent.filter(game=>game.outcome==="T").length;
  const average=(values)=>values.length?(values.reduce((sum,value)=>sum+value,0)/values.length).toFixed(1):"n/a";
  return team.teamName+" last "+recent.length+": "+wins+"-"+losses+"-"+ties+" · points for/against "+average(scored)+"/"+average(allowed);
}
function researchWeatherNote(gameSummary){
  const weather=gameSummary?.gameInfo?.weather;
  if(!weather)return null;
  const condition=weather.displayValue||weather.condition||weather.summary||weather.description||weather.type?.text||null;
  const parts=[condition,weather.temperature!==undefined?weather.temperature+"°":null,weather.windSpeed?"wind "+weather.windSpeed:null].filter(Boolean);
  return parts.length?parts.join(" · "):null;
}
function buildNFLVerseResearchPicks(players,logs,injuries,teamSchedules,gameSummary){
  const candidates=[];
  const marketsByPosition={
    QB:["passing yards","passing touchdowns"],
    RB:["rushing yards","rushing attempts","receptions"],
    WR:["receiving yards","receptions","targets"],
    TE:["receiving yards","receptions","targets"]
  };
  for(const player of players||[]){
    const position=String(player.position||"").toUpperCase();
    const markets=marketsByPosition[position]||[];
    const rows=logs?.[normalizePersonName(player.displayName)]||[];
    if(rows.length<4)continue;
    const injury=injuryForResearchPlayer(injuries,player.displayName);
    if(injury&&/out|inactive|injured reserve|\bir\b|suspended/i.test(injury.status))continue;
    for(const market of markets){
      const sample=rows.map(row=>({row,value:nflverseMetric(row.stats,market)})).filter(item=>item.value!==null).slice(0,5);
      if(sample.length<4)continue;
      const values=sample.map(item=>item.value),recent=values.slice(0,3),baseline=values.slice(3);
      const recentAverage=recent.reduce((sum,value)=>sum+value,0)/recent.length;
      const baselineAverage=baseline.reduce((sum,value)=>sum+value,0)/baseline.length;
      const trend=recentAverage-baselineAverage;
      if(Math.abs(trend)<0.01)continue;
      const side=trend>0?"OVER":"UNDER";
      const sorted=[...values].sort((a,b)=>a-b);
      const median=sorted[Math.floor((sorted.length-1)*0.5)];
      const target=Math.max(0,Math.round((median+(side==="OVER"?-0.5:0.5))*2)/2);
      const hits=values.filter(value=>side==="OVER"?value>target:value<target).length;
      const average=values.reduce((sum,value)=>sum+value,0)/values.length;
      const variance=values.reduce((sum,value)=>sum+Math.pow(value-average,2),0)/values.length;
      const stability=1/(1+Math.sqrt(variance)/Math.max(average,1));
      const consistency=hits/values.length;
      const trendStrength=Math.min(Math.abs(trend)/Math.max(average,1),1);
      const availability=injury?(/questionable|doubtful|day.to.day|limited|probable/i.test(injury.status)?"CAUTION":"CHECK"): "CLEAR";
      const score=consistency*4+stability+trendStrength-(availability==="CAUTION"?1.5:0);
      candidates.push({
        player:player.displayName,playerId:String(player.id),teamId:String(player.teamId||""),position:String(player.position||""),market,side,target,average,values,hits,total:values.length,score,trend,
        source:"NFLverse weekly player statistics",availability,injuryStatus:injury?.status||null,
        opponents:sample.map(item=>item.row.opponent).filter(Boolean),
        reason:"NFLverse independent weekly logs: "+hits+"/"+values.length+" recent games cleared the research target; last 3 average "+recentAverage.toFixed(1)+" vs prior sample "+baselineAverage.toFixed(1)+"."+[researchTeamForm(teamSchedules?.[player.teamId]),researchTeamForm(Object.values(teamSchedules||{}).find(team=>String(team.teamId)!==String(player.teamId))),researchWeatherNote(gameSummary)].filter(Boolean).join(" · ")
      });
    }
  }
  candidates.sort((a,b)=>b.score-a.score);
  const chosen=[],seen=new Set();
  for(const item of candidates){
    if(seen.has(item.player))continue;
    chosen.push(item);seen.add(item.player);
    if(chosen.length===3)break;
  }
  return chosen;
}

function normalizeEspnBoxscorePlayerLogs(summary, eventId) {
  const byPlayer = {};
  const boxscore = summary?.boxscore || {};
  const teamBlocks = Array.isArray(boxscore.players) ? boxscore.players : Object.values(boxscore.players || {});
  const competition = summary?.header?.competitions?.[0] || {};
  const competitors = competition.competitors || [];
  for (const teamBlock of teamBlocks) {
    const teamId = String(teamBlock.team?.id || teamBlock.teamId || "");
    const own = competitors.find(item=>String(item.team?.id||"")===teamId);
    const opponent = competitors.find(item=>item!==own);
    const date = competition.date || summary?.header?.date || null;
    const opponentName = opponent?.team?.displayName || opponent?.team?.name || null;
    const result = own?.winner===true?"W":opponent?.winner===true?"L":null;
    const categories = Array.isArray(teamBlock.statistics) ? teamBlock.statistics : Object.values(teamBlock.statistics || {});
    for (const category of categories) {
      const labels = category.labels || category.headers || [];
      const names = category.names || [];
      const athletes = Array.isArray(category.athletes || category.players) ? (category.athletes || category.players) : Object.values(category.athletes || category.players || {});
      for (const athleteRow of athletes) {
        const athlete = athleteRow.athlete || athleteRow.player || {};
        const id = String(athlete.id || athleteRow.id || "");
        if (!id) continue;
        const raw = athleteRow.stats ?? athleteRow.statistics ?? [];
        const stats = {};
        const setStat = (key,value) => {
          if (key) stats[String(key)] = value;
        };
        if (Array.isArray(raw)) {
          raw.forEach((rawValue,index) => {
            const label = String(labels[index] || "");
            const name = String(names[index] || "");
            let value = rawValue;
            const minuteClock = String(rawValue).match(/^(\d+):(\d{2})$/);
            if (minuteClock && /min|minutes/i.test(label+" "+name)) value = Number(minuteClock[1])+Number(minuteClock[2])/60;
            const threePointPair = String(rawValue).match(/^(\d+)\s*[-/]\s*\d+$/);
            if (threePointPair && /3pt|threepoint|fg3m/i.test(label+" "+name)) value = Number(threePointPair[1]);
            setStat(label,value);
            setStat(name,value);
            if (category.name && name) setStat(category.name+"."+name,value);
            const tag = (label+" "+name).toUpperCase();
            if (/\bPTS\b|POINTS/.test(tag)) setStat("points",value);
            if (/\bREB\b|REBOUNDS/.test(tag)) setStat("rebounds",value);
            if (/\bAST\b|ASSISTS/.test(tag)) setStat("assists",value);
            if (/\bMIN\b|MINUTES/.test(tag)) setStat("minutes",value);
            if (/3PT|THREEPOINT|FG3M/.test(tag)) setStat("threePointFieldGoalsMade",value);
            if (/\bSTL\b|STEALS/.test(tag)) setStat("steals",value);
            if (/\bBLK\b|BLOCKS/.test(tag)) setStat("blocks",value);
          });
        } else if (raw && typeof raw === "object") {
          for (const [key,value] of Object.entries(raw)) setStat(key,value);
        }
        if (!Object.keys(stats).length) continue;
        (byPlayer[id] ||= []).push({eventId:String(eventId),date,opponent:opponentName,result,stats});
      }
    }
  }
  for (const rows of Object.values(byPlayer)) rows.sort((a,b)=>new Date(b.date||0)-new Date(a.date||0));
  return byPlayer;
}

function espnMetric(stats, market) {
  const aliases = {
    points: ["points","pts"], rebounds: ["rebounds","reb"], assists: ["assists","ast"],
    "three pointers made": ["threepointfieldgoalsmade","threepointersmade","3pm","fg3m","3pt"],
    steals: ["steals","stl"], blocks: ["blocks","blk"]
  };
  const key = aliases[market] || [];
  const values = Object.entries(stats || {});
  for (const [name, value] of values) {
    const tail = String(name).toLowerCase().split(".").pop().replace(/[^a-z0-9]/g,"");
    if (key.includes(tail) && value !== "" && value !== null && Number.isFinite(Number(value))) return Number(value);
  }
  if (market === "points rebounds assists" || market === "points + rebounds + assists") {
    const p = espnMetric(stats,"points"), r = espnMetric(stats,"rebounds"), a = espnMetric(stats,"assists");
    return p === null || r === null || a === null ? null : p+r+a;
  }
  if (market === "points + rebounds") {
    const p = espnMetric(stats,"points"), r = espnMetric(stats,"rebounds");
    return p === null || r === null ? null : p+r;
  }
  if (market === "points + assists") {
    const p = espnMetric(stats,"points"), a = espnMetric(stats,"assists");
    return p === null || a === null ? null : p+a;
  }
  if (market === "rebounds + assists") {
    const r = espnMetric(stats,"rebounds"), a = espnMetric(stats,"assists");
    return r === null || a === null ? null : r+a;
  }
  return null;
}
function buildESPNResearchPicks(players, playerGameLogs, injuries, teamSchedules, gameSummary, sport) {
  const nbaMarkets = ["points","rebounds","assists","three pointers made","points rebounds assists","points + rebounds","points + assists","rebounds + assists","steals","blocks"];
  const nflMarkets = ["passing yards","passing touchdowns","rushing yards","rushing attempts","receiving yards","receptions","targets"];
  const nflKeys = {
    "passing yards":["passing.passingYards","passingYards","YDS"],
    "passing touchdowns":["passing.passingTouchdowns","passingTouchdowns","TD"],
    "rushing yards":["rushing.rushingYards","rushingYards","YDS"],
    "rushing attempts":["rushing.rushingAttempts","rushingAttempts","CAR"],
    "receiving yards":["receiving.receivingYards","receivingYards","YDS"],
    "receptions":["receiving.receptions","receptions","REC"],
    "targets":["receiving.targets","targets","TGT"]
  };
  const metric = (stats, market) => {
    if (sport === "nba") return espnMetric(stats,market);
    for (const key of nflKeys[market] || []) {
      const found = Object.entries(stats || {}).find(([name,value]) => (name === key || name.toLowerCase().endsWith("."+key.toLowerCase())) && value !== "" && value !== null && Number.isFinite(Number(value)));
      if (found) return Number(found[1]);
    }
    return null;
  };
  const candidates = [];
  for (const player of players || []) {
    const rows = (playerGameLogs?.[player.id] || []).filter(row => row.date).slice(0,8);
    if (rows.length < 3) continue;
    const injury = injuryForResearchPlayer(injuries,player.displayName);
    if (injury && /out|inactive|injured reserve|\bir\b|suspended/i.test(injury.status)) continue;
    const markets = sport === "nba" ? nbaMarkets : (String(player.position||"").toUpperCase()==="QB" ? nflMarkets.slice(0,2) : nflMarkets.slice(2));
    for (const market of markets) {
      const sample = rows.map(row => ({row,value:metric(row.stats||{},market)})).filter(item => item.value !== null).slice(0,8);
      if (sample.length < 3) continue;
      const values = sample.map(item => item.value);
      const minutesValues = sample.map(item=>Number(item.row.stats?.minutes)).filter(value=>Number.isFinite(value)&&value>0);
      const averageMinutes = minutesValues.length ? minutesValues.reduce((sum,value)=>sum+value,0)/minutesValues.length : 0;
      if (sport==="nba" && (minutesValues.length<3 || averageMinutes<15)) continue;
      const average = values.reduce((sum,value)=>sum+value,0)/values.length;
      const recent = values.slice(0,Math.min(3,values.length));
      const older = values.slice(3);
      const recentAverage = recent.reduce((sum,value)=>sum+value,0)/recent.length;
      const baseline = older.length ? older.reduce((sum,value)=>sum+value,0)/older.length : values[values.length-1];
      const trend = recentAverage-baseline;
      const side = trend >= 0 ? "OVER" : "UNDER";
      const sorted = [...values].sort((a,b)=>a-b);
      const median = sorted[Math.floor((sorted.length-1)*0.5)];
      const threshold = side==="OVER" ? median-0.5 : median+0.5;
      const target = Math.max(0,Math.round(threshold*2)/2);
      const hits = values.filter(value=>side==="OVER"?value>target:value<target).length;
      const variance = values.reduce((sum,value)=>sum+Math.pow(value-average,2),0)/values.length;
      const stability = 1/(1+Math.sqrt(variance)/Math.max(average,1));
      const consistency = hits/values.length;
      const trendStrength = Math.min(Math.abs(trend)/Math.max(average,1),1);
      const availability = injury ? (/questionable|doubtful|day.to.day|limited|probable/i.test(injury.status)?"CAUTION":"CHECK") : "CLEAR";
      const teamForm = researchTeamForm(teamSchedules?.[player.teamId]);
      candidates.push({
        player:player.displayName,playerId:String(player.id),teamId:String(player.teamId||""),position:String(player.position||""),market,side,target,average,values,hits,total:values.length,averageMinutes:sport==="nba"?averageMinutes:null,
        score:consistency*4+stability+trendStrength+(sport==="nba"?Math.min(averageMinutes,40)/100:0)-(availability==="CAUTION"?1.5:0),
        trend,source:sport==="nba"?"ESPN completed-game boxscores":"ESPN public athlete game logs",availability,injuryStatus:injury?.status||null,
        opponents:sample.map(item=>item.row.opponent).filter(Boolean),
        reason:"Last "+values.length+" games: "+hits+"/"+values.length+" cleared the research threshold; latest sample average "+recentAverage.toFixed(1)+" vs comparison sample "+baseline.toFixed(1)+(sport==="nba"?"; average minutes "+averageMinutes.toFixed(1):"")+" ("+(trend>0.01?"rising trend":trend< -0.01?"falling trend":"stable production") +")."+(teamForm?" "+teamForm:"")
      });
    }
  }
  candidates.sort((a,b)=>b.score-a.score);
  const chosen=[],seen=new Set();
  for (const item of candidates) { if(seen.has(item.player))continue; chosen.push(item);seen.add(item.player);if(chosen.length===3)break; }
  return chosen;
}

async function research(request) {
  const url = new URL(request.url);
  const sport = (url.searchParams.get("sport") || "").toLowerCase();
  const event = (url.searchParams.get("event") || "").trim();
  if (!["nfl","nba","ncaaf","ncaab"].includes(sport)) return json({ error: "Sport must be nfl, nba, ncaaf or ncaab." }, 400);
  if (!/^\d{1,20}$/.test(event)) return json({ error: "A valid ESPN event ID is required." }, 400);
  const playerIds = [...new Set((url.searchParams.get("players") || "").split(",").map(x => x.trim()).filter(x => /^\d{1,12}$/.test(x)))].slice(0, 8);
  const playerNames = [...new Set((url.searchParams.get("playerNames") || "").split("|").map(x => x.trim()).filter(x => x.length > 1 && x.length <= 80))].slice(0, 8);
  const teamIds = [...new Set((url.searchParams.get("teams") || "").split(",").map(x => x.trim()).filter(x => /^\d{1,12}$/.test(x)))].slice(0, 2);
  const autoRoster = url.searchParams.get("autoPlayers") === "1";
  const cacheKey = sport + ":" + event + ":" + teamIds.join(",") + ":" + playerIds.join(",") + ":" + playerNames.join("|") + ":auto=" + autoRoster;
  const cached = researchCache.get(cacheKey);
  if (cached && Date.now() - cached.at < RESEARCH_CACHE_MS) return json({ ...cached.body, cached: true });
  const paths = researchSportPath(sport);
  const siteBase = ESPN_BASE + "/" + paths.sport + "/" + paths.league;
  const observedAt = new Date().toISOString();
  const requests = [
    ["gameSummary", siteBase + "/summary?event=" + encodeURIComponent(event)],
    ["injuries", siteBase + "/injuries"]
  ];
  for (const id of teamIds) { requests.push(["teamSchedule:" + id, siteBase + "/teams/" + id + "/schedule"]); if (autoRoster) requests.push(["roster:" + id, siteBase + "/teams/" + id + "/roster"]); }
  if (teamIds.length === 2) requests.push(["headToHead", "https://sports.core.api.espn.com/v2/sports/" + paths.sport + "/leagues/" + paths.league + "/teams/" + teamIds[0] + "/series/vs-opponent/" + teamIds[1] + "?limit=100"]);
  for (const id of playerIds) requests.push(["player:" + id, ESPN_WEB_BASE + "/" + paths.sport + "/" + paths.league + "/athletes/" + id + "/gamelog"]);
  for (let i = 0; i < playerNames.length; i++) {
    const search = new URL("https://site.web.api.espn.com/apis/search/v2");
    search.searchParams.set("query", playerNames[i]);
    search.searchParams.set("type", "player");
    search.searchParams.set("limit", "5");
    requests.push(["search:" + i, search.toString()]);
  }
  async function fetchJson(key, endpoint) {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 10000);
    try {
      const response = await fetch(endpoint, { headers: { Accept: "application/json" }, signal: controller.signal });
      if (!response.ok) throw new Error("ESPN returned HTTP " + response.status);
      return [key, await response.json(), null];
    } catch (error) {
      return [key, null, error.name === "AbortError" ? "Request timed out" : error.message];
    } finally { clearTimeout(timeout); }
  }
  const results = await Promise.all(requests.map(([key, endpoint]) => fetchJson(key, endpoint)));
  const data = {}, errors = {};
  for (const [key, payload, error] of results) {
    if (payload) data[key] = payload;
    if (error) errors[key] = error;
  }
  const summaryCompetitors = data.gameSummary?.header?.competitions?.[0]?.competitors || [];
  const matchupNames = summaryCompetitors.map(item=>item.team?.displayName||item.team?.name).filter(Boolean);
  const leagueNewsUrl = new URL("https://now.core.api.espn.com/v1/sports/news");
  leagueNewsUrl.searchParams.set("limit","20");
  leagueNewsUrl.searchParams.set("sport",paths.sport);
  leagueNewsUrl.searchParams.set("league",paths.league);
  const discoveryRequests = [
    ["leagueNews",leagueNewsUrl.toString()],
    ...teamIds.map(id=>["teamNews:"+id,siteBase+"/teams/"+id+"/news?limit=6"])
  ];
  const discoveryResults = await Promise.all(discoveryRequests.map(([key,endpoint])=>fetchJson(key,endpoint)));
  for (const [key,payload,error] of discoveryResults) {
    if (payload) data[key]=payload;
    if (error) errors[key]=error;
  }
  const resolvedPlayers = [];
  const logRequests = [];
  const autoRosterPlayers = [];
  const rosterPlayers = [...new Map(teamIds.flatMap(teamId => extractRosterAthletes(data["roster:" + teamId]).map(player => ({ ...player, teamId }))).map(player => [player.id, player])).values()];
  if (autoRoster) {
    for (const teamId of teamIds) {
      const roster = extractRosterAthletes(data["roster:" + teamId]);
      const priority = sport === "nfl" ? ["QB", "RB", "WR", "TE"] : [];
      const selected = sport === "nfl"
        ? priority.flatMap(position => roster.filter(player => player.position === position).slice(0, position === "WR" ? 2 : 1)).slice(0, 5)
        : roster.slice().sort((a,b) => {
          const rank = value => ({PG:0,SG:1,G:2,SF:3,PF:4,F:5,C:6}[String(value||"").toUpperCase()] ?? 7);
          return rank(a.position)-rank(b.position);
        }).slice(0, 8);
      for (const player of selected) {
        if (!autoRosterPlayers.some(existing => existing.id === player.id)) autoRosterPlayers.push({ ...player, teamId });
      }
    }
    for (const player of autoRosterPlayers) {
      resolvedPlayers.push({ query: player.displayName, id: player.id, displayName: player.displayName, status: "exact_match", source: "ESPN team roster" });
      if (sport !== "nba") {
        const seasonYear = Number(data.gameSummary?.header?.season?.year) || new Date().getUTCFullYear();
        logRequests.push(["player:" + player.id, ESPN_WEB_BASE + "/" + paths.sport + "/" + paths.league + "/athletes/" + player.id + "/gamelog?season=" + seasonYear + "&seasontype=2"]);
      }
    }
  }
  for (let i = 0; i < playerNames.length; i++) {
    const name = playerNames[i], matches = exactEspnPlayerMatches(data["search:" + i], name);
    if (matches.length === 1) {
      const player = matches[0];
      resolvedPlayers.push({ query: name, id: player.id, displayName: player.displayName, status: "exact_match" });
      if (sport !== "nba" && !data["player:" + player.id] && !logRequests.some(item => item[0] === "player:" + player.id)) {
        const seasonYear = Number(data.gameSummary?.header?.season?.year) || new Date().getUTCFullYear();
        logRequests.push(["player:" + player.id, ESPN_WEB_BASE + "/" + paths.sport + "/" + paths.league + "/athletes/" + player.id + "/gamelog?season=" + seasonYear + "&seasontype=2"]);
      }
    } else {
      resolvedPlayers.push({ query: name, id: null, displayName: null, status: matches.length ? "ambiguous_exact_matches" : "not_found", matchCount: matches.length });
    }
  }
  const [logResults, nflverseResult] = await Promise.all([
    Promise.all(logRequests.map(([key, endpoint]) => fetchJson(key, endpoint))),
    sport === "nfl" && autoRoster ? getNFLVersePlayerLogs(autoRosterPlayers, Number(data.gameSummary?.header?.season?.year) || new Date().getUTCFullYear()) : Promise.resolve({ available: false, error: sport === "nba" ? "NFLverse is NFL-only; NBA player research uses ESPN completed-game boxscores." : "NFLverse supplement is NFL-only." })
  ]);
  for (const [key, payload, error] of logResults) {
    if (payload) data[key] = payload;
    if (error) errors[key] = error;
  }
  const playerLogs = Object.fromEntries(Object.entries(data).filter(([key]) => key.startsWith("player:")));
  const playerGameLogs = Object.fromEntries(Object.entries(playerLogs).map(([key, payload]) => [key.replace("player:", ""), normalizeEspnGameLog(payload)]));
  const teamSchedules = Object.fromEntries(teamIds.filter(id => data["teamSchedule:" + id]).map(id => [id, normalizeTeamSchedule(data["teamSchedule:" + id], id)]));
  let boxscoreGameIds = [];
  let boxscoreGamesReturned = 0;
  if (sport === "nba" && teamIds.length === 2) {
    boxscoreGameIds = [...new Set(teamIds.flatMap(id=>(teamSchedules[id]?.games||[]).filter(game=>game.completed&&(game.eventId||game.id)).slice(0,5).map(game=>String(game.eventId||game.id))))];
    const boxscoreResults = await Promise.all(boxscoreGameIds.map(eventId=>fetchJson("boxscore:"+eventId,siteBase+"/summary?event="+eventId)));
    for (const [key,payload,error] of boxscoreResults) {
      if (payload) {
        data[key]=payload;
        boxscoreGamesReturned++;
        const rowsByPlayer=normalizeEspnBoxscorePlayerLogs(payload,key.replace("boxscore:",""));
        for (const [playerId,rows] of Object.entries(rowsByPlayer)) {
          playerGameLogs[playerId]=[...(playerGameLogs[playerId]||[]),...rows].sort((a,b)=>new Date(b.date||0)-new Date(a.date||0)).slice(0,20);
        }
      }
      if (error) errors[key]=error;
    }
  }
  const headToHeadPayload = data.headToHead || null;
  function readSeriesRecord(payload) {
    if (!payload || typeof payload !== "object") return null;
    const values = [];
    const seen = new Set();
    const walk = node => {
      if (!node || typeof node !== "object" || seen.has(node)) return;
      seen.add(node);
      if (Array.isArray(node)) { node.forEach(walk); return; }
      const keys = Object.keys(node).map(key => key.toLowerCase());
      const hasRecord = keys.some(key => ["wins","losses","ties","summary","displayvalue","recordsummary"].includes(key));
      if (hasRecord) values.push(node);
      for (const value of Object.values(node)) walk(value);
    };
    walk(payload);
    const record = values.find(item => item.summary || item.displayValue || item.recordSummary || (item.wins !== undefined && item.losses !== undefined)) || (typeof payload.record === "string" ? payload : null);
    if (!record) return { available: false, source: "ESPN historical series endpoint", note: "The endpoint returned data without a readable series record." };
    const rawSummary = [record.summary,record.displayValue,record.recordSummary,record.record,record.description,record.value].find(value => typeof value === "string") || null;
    const match = rawSummary?.match(/(\d+)\s*[-–]\s*(\d+)(?:\s*[-–]\s*(\d+))?/);
    const wins = record.wins ?? (match ? Number(match[1]) : null);
    const losses = record.losses ?? (match ? Number(match[2]) : null);
    const ties = record.ties ?? (match?.[3] ? Number(match[3]) : null);
    if (wins === null || losses === null) return { available: false, source: "ESPN historical series endpoint", note: "ESPN returned series metadata without a readable win-loss total." };
    return { available: true, summary: rawSummary || (wins+"-"+losses+(ties===null?"":"-"+ties)), wins, losses, ties, source: "ESPN historical team-series endpoint", scope: "series" };
  }
  let historicalHeadToHead = readSeriesRecord(headToHeadPayload);
  if (!historicalHeadToHead?.available && teamIds.length === 2) {
    const cacheKey = sport + ":" + teamIds[0] + ":" + teamIds[1];
    const cachedHistory = historicalHeadToHeadCache.get(cacheKey);
    if (cachedHistory && Date.now()-cachedHistory.at < HISTORICAL_H2H_CACHE_MS) {
      historicalHeadToHead = cachedHistory.body;
    } else {
      const headerYear = Number(data.gameSummary?.header?.season?.year);
      const eventDate = data.gameSummary?.header?.competitions?.[0]?.date || new Date().toISOString();
      const parsedDate = new Date(eventDate);
      const fallbackYear = sport === "nba" && parsedDate.getUTCMonth() >= 6 ? parsedDate.getUTCFullYear()+1 : parsedDate.getUTCFullYear();
      const seasonYear = headerYear || fallbackYear;
      const years = Array.from({length:20},(_,index)=>seasonYear-19+index);
      const historyRequests = years.filter(year=>year!==seasonYear).map(year=>[
        "historicalSchedule:"+year,
        siteBase+"/teams/"+teamIds[0]+"/schedule?season="+year
      ]);
      const historyResults = await Promise.all(historyRequests.map(([key,endpoint])=>fetchJson(key,endpoint)));
      const returnedHistorySeasons = historyResults.filter(row=>row[1]).length;
      const schedules = [teamSchedules[teamIds[0]],...historyResults.filter(row=>row[1]).map(row=>normalizeTeamSchedule(row[1],teamIds[0]))].filter(Boolean);
      const opponentName = teamSchedules[teamIds[1]]?.teamName ||
        data.gameSummary?.header?.competitions?.[0]?.competitors?.find(item=>String(item.team?.id)===String(teamIds[1]))?.team?.displayName || "";
      let wins=0,losses=0,ties=0,gamesCount=0;
      for (const team of schedules) for (const game of team.games||[]) {
        const sameOpponent = String(game.opponentId||"")===String(teamIds[1]) ||
          (opponentName && normalizePersonName(game.opponent)===normalizePersonName(opponentName));
        if (!sameOpponent || !game.completed || !game.outcome) continue;
        gamesCount++;
        if (game.outcome==="W") wins++; else if (game.outcome==="L") losses++; else if (game.outcome==="T") ties++;
      }
      if (gamesCount) {
        const firstYear=Math.min(...schedules.flatMap(team=>(team.games||[]).filter(game=>String(game.opponentId||"")===String(teamIds[1])||normalizePersonName(game.opponent)===normalizePersonName(opponentName)).map(game=>new Date(game.date).getUTCFullYear()).filter(Number.isFinite)));
        historicalHeadToHead = {
          available:true,wins,losses,ties,
          summary:wins+"-"+losses+(ties?"-"+ties:""),
          games:gamesCount,scope:returnedHistorySeasons>0?"last20":"currentSeason",
          period:(Number.isFinite(firstYear)?firstYear:seasonYear)+"–"+seasonYear,
          source:returnedHistorySeasons>0?"ESPN completed team schedules · 20-season matchup history":"ESPN current-season completed team schedule",
          note:returnedHistorySeasons>0?"Computed from ESPN completed schedule results for the last 20 seasons; this is not an all-time franchise total.":"Only current-season schedule data was available; this is not an all-time franchise total."
        };
        if(returnedHistorySeasons>0)historicalHeadToHeadCache.set(cacheKey,{at:Date.now(),body:historicalHeadToHead});
      } else {
        historicalHeadToHead = {available:false,source:"ESPN historical team schedules",note:"No completed meetings were returned in the 20-season schedule window."};
      }
    }
  }
  const body = {
    sport, eventId: event, observedAt, cached: false,
    sources: {
      gameSummary: "ESPN public game summary",
      injuries: "ESPN public league injury report",
      playerSearch: "ESPN public player search; exact normalized names only",
      playerLogs: "ESPN public athlete game logs",
      matchupSearch: "ESPN public search index",
      teamNews: "ESPN public team news"
    },
    gameSummary: data.gameSummary || null,
    injuries: data.injuries || null,
    leagueNews: data.leagueNews || null,
    teamNews: Object.fromEntries(teamIds.filter(id=>data["teamNews:"+id]).map(id=>[id,data["teamNews:"+id]])),
    playerLogs,
    playerGameLogs,
    teamSchedules,
    headToHead: historicalHeadToHead,
    resolvedPlayers,
    autoRosterPlayers,
    rosterPlayers,
    researchPicks: sport === "nfl" && nflverseResult.available ? buildNFLVerseResearchPicks(autoRosterPlayers, nflverseResult.rowsByPlayer, data.injuries, teamSchedules, data.gameSummary) : buildESPNResearchPicks(autoRosterPlayers, playerGameLogs, data.injuries, teamSchedules, data.gameSummary, sport),
    researchSources: {
      espn: { available: Boolean(data.gameSummary || data.injuries || Object.keys(playerLogs).length), name: "ESPN public schedule, game summary, injury report and completed-game boxscores" },
      leagueNews: { available: Boolean(data.leagueNews), name: "ESPN public league news feed" },
      teamNews: { available: teamIds.some(id=>Boolean(data["teamNews:"+id])), name: "ESPN public team news" },
      nflverse: { available: Boolean(nflverseResult.available), name: "NFLverse weekly player statistics", updatedAt: nflverseResult.updatedAt || null, error: nflverseResult.error || null }
    },
    nflversePlayerGameLogs: nflverseResult.rowsByPlayer || {},
    errors: { ...errors, ...(nflverseResult.error ? { nflverse: nflverseResult.error } : {}) },
    coverage: {
      gameSummary: Boolean(data.gameSummary),
      injuries: Boolean(data.injuries),
      playerLogsRequested: sport==="nba" ? boxscoreGameIds.length : playerIds.length + playerNames.length + autoRosterPlayers.length,
      playerLogsReturned: sport==="nba" ? (autoRosterPlayers.length ? autoRosterPlayers : resolvedPlayers).filter(player=>(playerGameLogs[player.id]||[]).length>0).length : Object.keys(playerLogs).length,
      boxscorePlayerIdsReturned: Object.keys(playerGameLogs).length,
      boxscoreGamesRequested: boxscoreGameIds.length,
      boxscoreGamesReturned,
      teamSchedulesReturned: Object.keys(teamSchedules).length,
      playerNamesMatched: resolvedPlayers.filter(player => player.status === "exact_match").length,
      autoRosterPlayersReturned: autoRosterPlayers.length,
      historicalHeadToHeadAvailable: Boolean(historicalHeadToHead?.available)
    }
  };
  if (!body.gameSummary && !body.injuries && !body.coverage.playerLogsReturned) {
    return json({ ...body, error: "ESPN research feeds are temporarily unavailable. No research data was fabricated." }, 502);
  }
  researchCache.set(cacheKey, { at: Date.now(), body });
  return json(body);
}

async function livePlayerStats(request) {
  const url = new URL(request.url);
  const sport = (url.searchParams.get("sport") || "").toLowerCase();
  const event = (url.searchParams.get("event") || "").trim();
  const ids = [...new Set((url.searchParams.get("players") || "").split(",").map(value => value.trim()).filter(value => /^\\d{1,12}$/.test(value)))].slice(0, 12);
  if (!["nfl","nba","ncaaf","ncaab"].includes(sport) || !/^\\d{1,20}$/.test(event) || !ids.length) return json({ error: "A valid sport, ESPN event ID and player ID list are required." }, 400);
  const paths = researchSportPath(sport);
  const endpoint = ESPN_BASE + "/" + paths.sport + "/" + paths.league + "/summary?event=" + encodeURIComponent(event) + "&_=" + Date.now();
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 9000);
  try {
    const response = await fetch(endpoint, { cache: "no-store", headers: { Accept: "application/json", "Cache-Control": "no-cache", Pragma: "no-cache" }, signal: controller.signal });
    if (!response.ok) return json({ error: "ESPN live boxscore returned HTTP " + response.status }, 502);
    const payload = await response.json();
    const wanted = new Set(ids), statsByPlayer = {}, statGroups = new Set();
    const normalize = value => String(value || "").toLowerCase().replace(/[^a-z0-9]+/g, "");
    const aliases = {
      points: ["points","pts"], rebounds: ["rebounds","reb"], assists: ["assists","ast"],
      threePointersMade: ["threepointfieldgoalsmade","3pt","3pm","threepointersmade"],
      receptions: ["receptions","rec"], receivingYards: ["receivingyards","receivingyds","recyds"],
      targets: ["targets","tgt"], rushingYards: ["rushingyards","rushingyds","rushyds"],
      rushingAttempts: ["rushingattempts","carries","car"], passingYards: ["passingyards","passingyds","passyds"],
      passingTouchdowns: ["passingtouchdowns","passingtds"], completions: ["completions","cmp"]
    };
    const walk = (node, inheritedLabels = [], inheritedNames = [], inheritedGroup = "") => {
      if (!node || typeof node !== "object") return;
      if (Array.isArray(node)) { node.forEach(item => walk(item, inheritedLabels, inheritedNames, inheritedGroup)); return; }
      const labels = Array.isArray(node.labels) ? node.labels : Array.isArray(node.statistics?.labels) ? node.statistics.labels : inheritedLabels;
      const names = Array.isArray(node.names) ? node.names : Array.isArray(node.statistics?.names) ? node.statistics.names : inheritedNames;
      const group = normalize(node.name || node.displayName || node.abbreviation || node.type || inheritedGroup);
      const athlete = node.athlete || node.player || node;
      const id = String(athlete.id || node.athleteId || "");
      const values = node.stats || node.values;
      if (wanted.has(id) && Array.isArray(values)) {
        statGroups.add(group || "ungrouped");
        const stats = {};
        values.forEach((value, index) => {
          const label = normalize(labels[index]), name = normalize(names[index]);
          const number = Number(String(value).replace(/,/g, ""));
          if (!Number.isFinite(number)) return;
          for (const [key, variants] of Object.entries(aliases)) if (variants.includes(label) || variants.includes(name)) stats[key] = number;
          if (["yds","yards","yard","netyards"].includes(label) || ["yds","yards","yard","netyards"].includes(name)) {
            if (group.includes("passing")) stats.passingYards = number;
            else if (group.includes("rushing")) stats.rushingYards = number;
            else if (group.includes("receiving")) stats.receivingYards = number;
          }
        });
        statsByPlayer[id] = { ...(statsByPlayer[id] || {}), ...stats };
      }
      for (const [key, value] of Object.entries(node)) if (key !== "athlete" && key !== "player") walk(value, labels, names, group || inheritedGroup);
    };
    walk(payload.boxscore?.players || payload.boxscore || payload);
    return json({
      sport, eventId: event, observedAt: new Date().toISOString(),
      status: payload.header?.competitions?.[0]?.status?.type?.state || payload.header?.competitions?.[0]?.status?.type?.name || "unknown",
      period: payload.header?.competitions?.[0]?.status?.period || null,
      clock: payload.header?.competitions?.[0]?.status?.displayClock || null,
      statsByPlayer, matchedPlayerIds: Object.keys(statsByPlayer), statGroups: [...statGroups],
      source: "ESPN live game summary boxscore"
    });
  } catch (error) {
    return json({ error: error.name === "AbortError" ? "ESPN live boxscore timed out." : "Could not retrieve ESPN live player statistics." }, 502);
  } finally { clearTimeout(timeout); }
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
        freeOdds: { provider: "FanDuel via ESPN public odds endpoint", availableWithoutKey: true, marketScope: "game-level odds; player props are not included" },
        propsFeed: { provider: "Independent third-party provider", keyConfigured: Boolean(env.FANDUEL_API_KEY), publicSampleAvailable: true, publicSampleLimit: 5 },
        note: "ESPN scores and supported FanDuel game-level odds do not require a provider key. The separate full player-prop feed remains dependent on its third-party provider; the no-key sample is limited to five props."
      });
    }
    if (request.method === "GET" && url.pathname === "/api/agents/status") return json(getAgentStatus());
    if (request.method === "POST" && url.pathname === "/api/agents/run") {
      try {
        const raw = await request.text();
        if (raw.length > 256000) return json({ error: "Request body is too large." }, 413);
        const payload = raw ? JSON.parse(raw) : {};
        const runId = crypto.randomUUID();
        const checks = runAgentChecks({ items: [] }).agents;
        const bridgeUrl = (env.OPS_BRIDGE_URL || 'https://operations-room-bridge-production.up.railway.app').replace(/\/$/, '');
        const bridgeToken = env.OPS_BRIDGE_TOKEN || '';
        const bridgeRequest = async (path, body) => {
          const controller = new AbortController();
          const timeout = setTimeout(() => controller.abort(), 5000);
          try {
            const response = await fetch(bridgeUrl + path, {
              method: 'POST',
              headers: { 'content-type': 'application/json', authorization: 'Bearer ' + bridgeToken },
              body: JSON.stringify(body),
              signal: controller.signal
            });
            const responseBody = await response.json().catch(() => ({}));
            if (!response.ok) throw new Error(responseBody.error || 'Operations Room request failed (' + response.status + ').');
            return responseBody;
          } finally { clearTimeout(timeout); }
        };
        let bridge = { connected: false, reason: bridgeToken ? 'Bridge start request has not succeeded.' : 'OPS_BRIDGE_TOKEN is not configured in Cloudflare.' };
        if (bridgeToken && checks.length) {
          try {
            const startBody = await bridgeRequest('/api/integrations/betting/runs/start', { runId, agents: checks.map(agent => ({ id: 'BETTING_CHECK_' + agent.id.replace(/[^a-z0-9]+/gi, '_').toUpperCase(), name: agent.name + ' — on-demand validator', description: agent.description })) });
            bridge = { connected: true, runId, registered: startBody.agents?.length || 0, completed: 0 };
          } catch (error) { bridge = { connected: false, reason: String(error.message || error).slice(0, 300) }; }
        }
        let result;
        try { result = runAgentChecks(payload); }
        catch (error) {
          if (bridge.connected) await bridgeRequest('/api/integrations/betting/runs/complete', { runId, results: checks.map(agent => ({ id: 'BETTING_CHECK_' + agent.id.replace(/[^a-z0-9]+/gi, '_').toUpperCase(), status: 'failed', summary: String(error.message || error) })) }).catch(() => {});
          throw error;
        }
        if (bridge.connected) {
          try {
            const finishBody = await bridgeRequest('/api/integrations/betting/runs/complete', { runId, results: result.agents.map(agent => ({ id: 'BETTING_CHECK_' + agent.id.replace(/[^a-z0-9]+/gi, '_').toUpperCase(), status: agent.status, summary: agent.summary, missing: agent.missing, evidence: agent.evidence })) });
            bridge.completed = finishBody.completed || 0;
          } catch (error) { bridge.completionError = String(error.message || error).slice(0, 300); }
        }
        return json({ ...result, operationsBridge: bridge });
      } catch (error) {
        return json({ error: error instanceof SyntaxError ? "Request body must be valid JSON." : error.message || "Agent run failed." }, 400);
      }
    }
    if (request.method === "GET" && url.pathname === "/api/games") return games(request);
    if (request.method === "GET" && url.pathname === "/api/research/game") return research(request);
    if (request.method === "GET" && url.pathname === "/api/live/player-stats") return livePlayerStats(request);
    if (request.method === "GET" && url.pathname === "/api/espn/odds") return espnGameOdds(request);
    if (request.method === "GET" && url.pathname === "/api/fanduel/props") return props(request, env);
    if (request.method === "GET" && url.pathname === "/api/fanduel/events") return providerEvents(request, env);
    if (request.method === "GET" && url.pathname === "/api/fanduel/markets") return fanduelMarkets(request, env);
    if (!env.ASSETS) return json({ error: "Static website asset binding is missing. Check the Cloudflare deployment configuration." }, 503);
    const assetResponse = await env.ASSETS.fetch(request);
    const headers = new Headers(assetResponse.headers);
    headers.set("x-content-type-options", "nosniff");
    headers.set("referrer-policy", "strict-origin-when-cross-origin");
    headers.set("permissions-policy", "camera=(), microphone=(), geolocation=()");
    return new Response(assetResponse.body, {
      status: assetResponse.status,
      statusText: assetResponse.statusText,
      headers
    });
  }
};
