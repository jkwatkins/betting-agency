const cache = new Map();
const CACHE_MS = 5 * 60 * 1000;
const BASE_URL = "https://fanduelapi.com/api/v1";

export function providerStatus(env = process.env) {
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

export async function fetchPlayerProps({ sport, stat = "", limit = 100 }, {
  env = process.env, fetchImpl = fetch, now = Date.now, timeoutMs = 12000
} = {}) {
  const normalizedSport = String(sport || "").toLowerCase();
  const normalizedStat = String(stat || "").toLowerCase();
  const rowLimit = Math.min(100, Math.max(1, Number(limit) || 100));
  if (!["nfl", "nba"].includes(normalizedSport)) {
    const error = new Error("Sport must be nfl or nba."); error.statusCode = 400; throw error;
  }
  if (normalizedStat && !/^[a-z0-9_]{1,48}$/.test(normalizedStat)) {
    const error = new Error("Invalid market filter."); error.statusCode = 400; throw error;
  }
  const key = env.FANDUEL_API_KEY;
  if (!key) {
    const error = new Error("Free FanDuel API key is not configured on the server."); error.statusCode = 409; throw error;
  }
  const params = new URLSearchParams({ sport: normalizedSport, limit: String(rowLimit) });
  if (normalizedStat) params.set("stat", normalizedStat);
  const cacheKey = params.toString(), cached = cache.get(cacheKey);
  if (cached && now() - cached.at < CACHE_MS) return { ...cached.body, cached: true };
  const controller = new AbortController(), timeout = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetchImpl(BASE_URL + "/props?" + params.toString(), {
      method: "GET",
      headers: { Authorization: "Bearer " + key, Accept: "application/json" },
      signal: controller.signal
    });
    const payload = await response.json().catch(() => ({}));
    if (!response.ok) {
      const error = new Error(payload.error || payload.message || "FanDuel API request failed.");
      error.statusCode = response.status; throw error;
    }
    const body = { ...payload, source: "FanDuel API (independent third party)", fetchedAt: new Date(now()).toISOString(), cached: false };
    cache.set(cacheKey, { at: now(), body });
    return body;
  } catch (error) {
    if (error.statusCode) throw error;
    const wrapped = new Error(error.name === "AbortError" ? "FanDuel API request timed out." : "Could not reach FanDuel API.");
    wrapped.statusCode = 502; throw wrapped;
  } finally {
    clearTimeout(timeout);
  }
}
