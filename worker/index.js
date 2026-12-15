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
const scoreboardDayCache = new Map();
const SCOREBOARD_TODAY_TTL_MS = 20 * 1000;
const SCOREBOARD_FUTURE_TTL_MS = 30 * 60 * 1000;
async function fetchScoreboardDay(league, date, ttl) {
  const key = league + ":" + date;
  const cached = scoreboardDayCache.get(key);
  if (cached && Date.now() - cached.at < ttl) return { events: cached.events, cached: true };
  const path = league === "nfl" ? "football/nfl" : "basketball/nba";
  // ESPN's Site API currently rejects date ranges. Query one calendar day at a time.
  const endpoint = ESPN_BASE + "/" + path + "/scoreboard?dates=" + date + "&limit=100";
  const response = await fetch(endpoint, { headers: { Accept: "application/json" } });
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
  const days = dateParam ? 0 : Math.min(14, Math.max(0, daysValue === null ? 7 : Number(daysValue) || 0));
  if (!["all", "nfl", "nba"].includes(sport)) return json({ error: "Sport must be all, nfl, or nba." }, 400);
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
  const cacheKey = sport + ":" + dates[0].key + ":" + dates[dates.length - 1].key;
  const cached = gameCache.get(cacheKey);
  if (cached && Date.now() - cached.at < GAME_CACHE_MS) return json({ ...cached.body, cached: true });
  const leagues = sport === "all" ? ["nfl", "nba"] : [sport];
  const observedAt = new Date().toISOString();
  const requests = leagues.flatMap(league => dates.map(date => ({ league, date })));
  const results = await Promise.allSettled(requests.map(({ league, date }) => fetchScoreboardDay(league, date.key, date.ttl)));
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
  gameCache.set(cacheKey, { at: Date.now(), body });
  return json(body);
}

const API_BASE = "https://fanduelapi.com/api/v1";
const providerEventCache = new Map();
const PROVIDER_EVENT_CACHE_MS = 30 * 60 * 1000;
async function providerEvents(request, env) {
  const url = new URL(request.url);
  const sport = (url.searchParams.get("sport") || "").toLowerCase();
  const limit = Math.min(200, Math.max(1, Number(url.searchParams.get("limit")) || 100));
  if (!["nfl", "nba"].includes(sport)) return json({ error: "Sport must be nfl or nba." }, 400);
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
  const sportChoices = sport === "nba" ? ["nba", "basketball"] : ["nfl", "football"];
  if (properties.sport) {
    const options = properties.sport.enum || [];
    args.sport = sportChoices.find(value => !options.length || options.includes(value));
    if (!args.sport) throw new Error("FanDuel sample tool does not support this sport.");
  }
  if (properties.league) {
    const options = properties.league.enum || [];
    const choices = sport === "nba" ? ["NBA", "nba"] : ["NFL", "nfl"];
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
  if (!["nfl", "nba"].includes(sport)) return json({ error: "Sport must be nfl or nba." }, 400);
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
  if (!["nfl", "nba"].includes(sport)) return json({ error: "Sport must be nfl or nba." }, 400);
  if (!/^\d{1,20}$/.test(event)) return json({ error: "A valid ESPN event ID is required." }, 400);
  const cacheKey = sport + ":" + event;
  const cached = espnOddsCache.get(cacheKey);
  if (cached && Date.now() - cached.at < ESPN_ODDS_CACHE_MS) return json({ ...cached.body, cached: true });
  const paths = researchSportPath(sport);
  const endpoint = "https://sports.core.api.espn.com/v2/sports/" + paths.sport + "/leagues/" + paths.league + "/events/" + event + "/competitions/" + event + "/odds/37";
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 10000);
  try {
    const response = await fetch(endpoint, { headers: { Accept: "application/json" }, signal: controller.signal });
    if (!response.ok) {
      return json({
        error: response.status === 404 ? "ESPN has no FanDuel game-odds record for this event." : "ESPN odds feed returned HTTP " + response.status,
        source: "ESPN public odds endpoint",
        provider: "FanDuel",
        providerId: "37",
        eventId: event,
        observedAt: new Date().toISOString()
      }, response.status === 404 ? 404 : 502);
    }
    const odds = await response.json();
    const body = {
      sport, eventId: event, provider: "FanDuel", providerId: "37",
      source: "ESPN public odds endpoint (FanDuel provider listing)",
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
const ESPN_WEB_BASE = "https://site.web.api.espn.com/apis/common/v3/sports";
function researchSportPath(sport) {
  return sport === "nfl" ? { sport: "football", league: "nfl" } : { sport: "basketball", league: "nba" };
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
  const eventIndex = Array.isArray(payload.events)
    ? Object.fromEntries(payload.events.map(item => [String(item.id || item.eventId || ""), item]))
    : (payload.events || {});
  const rows = [];
  function addRows(category, entries, labels, names) {
    for (const entry of entries || []) {
      const eventId = String(entry.eventId || entry.id || "");
      const meta = eventIndex[eventId] || {};
      const values = entry.stats || entry.values || [];
      const stats = {};
      values.forEach((value, index) => {
        const label = labels?.[index];
        const name = names?.[index];
        if (name) stats[String(name)] = value;
        if (label) stats[String(label)] = value;
        if (category && name) stats[category + "." + name] = value;
        if (category && label) stats[category + "." + label] = value;
      });
      rows.push({
        eventId,
        date: meta.date || meta.gameDate || entry.date || null,
        opponent: meta.opponent?.displayName || meta.opponent?.abbreviation || entry.opponent?.displayName || entry.opponent?.abbreviation || null,
        result: meta.gameResult || entry.gameResult || null,
        stats
      });
    }
  }
  if (Array.isArray(payload.seasonTypes)) {
    for (const season of payload.seasonTypes) {
      for (const category of season.categories || []) {
        addRows(category.name || category.displayName || "", category.events, category.labels || payload.labels, category.names || payload.names);
      }
    }
  }
  if (Array.isArray(payload.events)) addRows("", payload.events, payload.labels, payload.names);
  if (!rows.length && payload.gameLog?.events && Array.isArray(payload.gameLog.events)) {
    addRows("", payload.gameLog.events, payload.gameLog.labels || payload.labels, payload.gameLog.names || payload.names);
  }
  const unique = new Map();
  for (const row of rows) {
    const key = row.eventId || row.date + ":" + row.opponent;
    if (key) unique.set(key, { ...(unique.get(key) || {}), ...row, stats: { ...(unique.get(key)?.stats || {}), ...row.stats } });
  }
  return [...unique.values()].sort((a, b) => new Date(b.date || 0) - new Date(a.date || 0)).slice(0, 20);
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
      date: event.date || competition.date || null,
      opponent: opponent?.team?.displayName || opponent?.team?.name || opponent?.team?.abbreviation || null,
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
async function research(request) {
  const url = new URL(request.url);
  const sport = (url.searchParams.get("sport") || "").toLowerCase();
  const event = (url.searchParams.get("event") || "").trim();
  if (!["nfl", "nba"].includes(sport)) return json({ error: "Sport must be nfl or nba." }, 400);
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
  const resolvedPlayers = [];
  const logRequests = [];
  const autoRosterPlayers = [];
  if (autoRoster) {
    for (const teamId of teamIds) {
      const roster = extractRosterAthletes(data["roster:" + teamId]);
      const priority = sport === "nfl" ? ["QB", "RB", "WR", "TE"] : [];
      const selected = sport === "nfl"
        ? priority.flatMap(position => roster.filter(player => player.position === position).slice(0, position === "WR" ? 2 : 1)).slice(0, 5)
        : roster.slice(0, 8);
      for (const player of selected) {
        if (!autoRosterPlayers.some(existing => existing.id === player.id)) autoRosterPlayers.push(player);
      }
    }
    for (const player of autoRosterPlayers) {
      resolvedPlayers.push({ query: player.displayName, id: player.id, displayName: player.displayName, status: "exact_match", source: "ESPN team roster" });
      logRequests.push(["player:" + player.id, ESPN_WEB_BASE + "/" + paths.sport + "/" + paths.league + "/athletes/" + player.id + "/gamelog"]);
    }
  }
  for (let i = 0; i < playerNames.length; i++) {
    const name = playerNames[i], matches = exactEspnPlayerMatches(data["search:" + i], name);
    if (matches.length === 1) {
      const player = matches[0];
      resolvedPlayers.push({ query: name, id: player.id, displayName: player.displayName, status: "exact_match" });
      if (!data["player:" + player.id] && !logRequests.some(item => item[0] === "player:" + player.id)) {
        logRequests.push(["player:" + player.id, ESPN_WEB_BASE + "/" + paths.sport + "/" + paths.league + "/athletes/" + player.id + "/gamelog"]);
      }
    } else {
      resolvedPlayers.push({ query: name, id: null, displayName: null, status: matches.length ? "ambiguous_exact_matches" : "not_found", matchCount: matches.length });
    }
  }
  const logResults = await Promise.all(logRequests.map(([key, endpoint]) => fetchJson(key, endpoint)));
  for (const [key, payload, error] of logResults) {
    if (payload) data[key] = payload;
    if (error) errors[key] = error;
  }
  const playerLogs = Object.fromEntries(Object.entries(data).filter(([key]) => key.startsWith("player:")));
  const playerGameLogs = Object.fromEntries(Object.entries(playerLogs).map(([key, payload]) => [key.replace("player:", ""), normalizeEspnGameLog(payload)]));
  const teamSchedules = Object.fromEntries(teamIds.filter(id => data["teamSchedule:" + id]).map(id => [id, normalizeTeamSchedule(data["teamSchedule:" + id], id)]));
  const body = {
    sport, eventId: event, observedAt, cached: false,
    sources: {
      gameSummary: "ESPN public game summary",
      injuries: "ESPN public league injury report",
      playerSearch: "ESPN public player search; exact normalized names only",
      playerLogs: "ESPN public athlete game logs"
    },
    gameSummary: data.gameSummary || null,
    injuries: data.injuries || null,
    playerLogs,
    playerGameLogs,
    teamSchedules,
    resolvedPlayers,
    autoRosterPlayers,
    errors,
    coverage: {
      gameSummary: Boolean(data.gameSummary),
      injuries: Boolean(data.injuries),
      playerLogsRequested: playerIds.length + playerNames.length + autoRosterPlayers.length,
      playerLogsReturned: Object.keys(playerLogs).length,
      teamSchedulesReturned: Object.keys(teamSchedules).length,
      playerNamesMatched: resolvedPlayers.filter(player => player.status === "exact_match").length,
      autoRosterPlayersReturned: autoRosterPlayers.length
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
        freeOdds: { provider: "FanDuel via ESPN public odds endpoint", availableWithoutKey: true, marketScope: "game-level odds; player props are not included" },
        propsFeed: { provider: "Independent third-party provider", keyConfigured: Boolean(env.FANDUEL_API_KEY), publicSampleAvailable: true, publicSampleLimit: 5 },
        note: "ESPN scores and supported FanDuel game-level odds do not require a provider key. The separate full player-prop feed remains dependent on its third-party provider; the no-key sample is limited to five props."
      });
    }
    if (request.method === "GET" && url.pathname === "/api/games") return games(request);
    if (request.method === "GET" && url.pathname === "/api/research/game") return research(request);
    if (request.method === "GET" && url.pathname === "/api/espn/odds") return espnGameOdds(request);
    if (request.method === "GET" && url.pathname === "/api/fanduel/props") return props(request, env);
    if (request.method === "GET" && url.pathname === "/api/fanduel/events") return providerEvents(request, env);
    if (!env.ASSETS) return json({ error: "Static website asset binding is missing. Check the Cloudflare deployment configuration." }, 503);
    return env.ASSETS.fetch(request);
  }
};
