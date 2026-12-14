const responseCache = new Map();
const CACHE_MS = 5 * 60 * 1000;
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
    if (request.method === "GET" && url.pathname === "/api/fanduel/props") return props(request, env);
    if (!env.ASSETS) return json({ error: "Static website asset binding is missing. Check the Cloudflare deployment configuration." }, 503);
    return env.ASSETS.fetch(request);
  }
};
