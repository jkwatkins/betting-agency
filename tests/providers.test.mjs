import test from "node:test";
import assert from "node:assert/strict";
import { providerStatus, probeProvider } from "../server/providers.mjs";

test("provider status never exposes API keys", () => {
  const status = providerStatus({
    SPORTSDATAIO_API_KEY: "secret-one",
    SPORTSDATAIO_PROBE_URL: "https://api.sportsdata.io/test",
    SPORTRADAR_API_KEY: ""
  });
  assert.equal(status[0].ready, true);
  assert.equal(status[1].ready, false);
  assert.equal(JSON.stringify(status).includes("secret-one"), false);
});

test("SportsDataIO probe sends its key in the documented header", async () => {
  let request;
  const result = await probeProvider("sportsdataio", {
    env: {
      SPORTSDATAIO_API_KEY: "test-key",
      SPORTSDATAIO_PROBE_URL: "https://api.sportsdata.io/test"
    },
    fetchImpl: async (url, options) => {
      request = { url: String(url), options };
      return new Response(JSON.stringify({ healthy: true }), { status: 200 });
    }
  });
  assert.equal(request.options.headers["Ocp-Apim-Subscription-Key"], "test-key");
  assert.equal(result.ok, true);
  assert.deepEqual(result.data, { healthy: true });
});

test("Sportradar probe sends its key in the documented header", async () => {
  let request;
  await probeProvider("sportradar", {
    env: {
      SPORTRADAR_API_KEY: "test-key",
      SPORTRADAR_PROBE_URL: "https://api.sportradar.com/test"
    },
    fetchImpl: async (_url, options) => {
      request = options;
      return new Response("{}", { status: 200 });
    }
  });
  assert.equal(request.headers["x-api-key"], "test-key");
});

test("probe rejects non-provider hosts", async () => {
  await assert.rejects(
    probeProvider("sportradar", {
      env: {
        SPORTRADAR_API_KEY: "test-key",
        SPORTRADAR_PROBE_URL: "https://attacker.example/collect"
      }
    }),
    /official API host/
  );
});
