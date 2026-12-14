const PROVIDERS = {
  sportsdataio: {
    label: "SportsDataIO",
    keyEnv: "SPORTSDATAIO_API_KEY",
    probeEnv: "SPORTSDATAIO_PROBE_URL",
    authHeader: "Ocp-Apim-Subscription-Key",
    allowedHosts: new Set(["api.sportsdata.io", "api.sportsdata.io"])
  },
  sportradar: {
    label: "Sportradar",
    keyEnv: "SPORTRADAR_API_KEY",
    probeEnv: "SPORTRADAR_PROBE_URL",
    authHeader: "x-api-key",
    allowedHosts: new Set(["api.sportradar.com"])
  }
};

export function providerStatus(env = process.env) {
  return Object.entries(PROVIDERS).map(([id, provider]) => ({
    id,
    name: provider.label,
    configured: Boolean(env[provider.keyEnv]),
    probeConfigured: Boolean(env[provider.probeEnv]),
    ready: Boolean(env[provider.keyEnv] && env[provider.probeEnv]),
    status: env[provider.keyEnv] && env[provider.probeEnv]
      ? "ready_to_probe"
      : env[provider.keyEnv]
        ? "key_added_probe_url_missing"
        : "api_key_required"
  }));
}

export async function probeProvider(id, {
  env = process.env,
  fetchImpl = fetch,
  timeoutMs = 10000
} = {}) {
  const provider = PROVIDERS[id];
  if (!provider) {
    const error = new Error("Unknown provider");
    error.statusCode = 404;
    throw error;
  }

  const key = env[provider.keyEnv];
  const rawUrl = env[provider.probeEnv];
  if (!key || !rawUrl) {
    const error = new Error("Provider API key and probe URL must both be configured on the server.");
    error.statusCode = 409;
    throw error;
  }

  let url;
  try {
    url = new URL(rawUrl);
  } catch {
    const error = new Error("Provider probe URL is invalid.");
    error.statusCode = 400;
    throw error;
  }

  if (url.protocol !== "https:" || !provider.allowedHosts.has(url.hostname)) {
    const error = new Error("Probe URL must use HTTPS and the provider's official API host.");
    error.statusCode = 400;
    throw error;
  }

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), timeoutMs);
  const startedAt = Date.now();

  try {
    const response = await fetchImpl(url, {
      method: "GET",
      headers: {
        accept: "application/json",
        [provider.authHeader]: key
      },
      signal: controller.signal
    });

    const bodyText = await response.text();
    let data = null;
    try {
      data = bodyText ? JSON.parse(bodyText) : null;
    } catch {
      data = { message: "Provider returned a non-JSON response." };
    }

    return {
      provider: id,
      ok: response.ok,
      httpStatus: response.status,
      latencyMs: Date.now() - startedAt,
      checkedAt: new Date().toISOString(),
      data: response.ok ? data : undefined,
      error: response.ok ? undefined : "Provider rejected the request; check key, product access, endpoint and quota."
    };
  } catch (error) {
    return {
      provider: id,
      ok: false,
      checkedAt: new Date().toISOString(),
      error: error.name === "AbortError" ? "Provider request timed out." : "Provider request failed."
    };
  } finally {
    clearTimeout(timeout);
  }
}
