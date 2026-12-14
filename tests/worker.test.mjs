import test from "node:test";
import assert from "node:assert/strict";
import worker from "../worker/index.js";

const assetStub = { fetch: async () => new Response("asset page") };

test("Cloudflare worker health endpoint responds", async () => {
  const response = await worker.fetch(new Request("https://example.workers.dev/health"), { ASSETS: assetStub });
  assert.equal(response.status, 200);
  const body = await response.json();
  assert.equal(body.ok, true);
  assert.equal(body.runtime, "cloudflare-workers");
});

test("Cloudflare worker reports feed disconnected without a key", async () => {
  const response = await worker.fetch(new Request("https://example.workers.dev/api/status"), { ASSETS: assetStub });
  const body = await response.json();
  assert.equal(body.provider.configured, false);
  assert.equal(body.liveDataConnected, false);
});

test("Cloudflare worker rejects unsupported sports without calling upstream", async () => {
  const response = await worker.fetch(new Request("https://example.workers.dev/api/fanduel/props?sport=mlb"), { ASSETS: assetStub });
  assert.equal(response.status, 400);
});

test("Cloudflare worker keeps provider key server-side and caches successful props", async () => {
  const originalFetch = globalThis.fetch;
  let calls = 0, authHeader = "";
  globalThis.fetch = async (_url, options) => {
    calls++;
    authHeader = options.headers.Authorization;
    return new Response(JSON.stringify({ data: [{ player: "Example", line: 10.5 }] }), { status: 200, headers: { "content-type": "application/json" } });
  };
  try {
    const env = { FANDUEL_API_KEY: "test-secret", ASSETS: assetStub };
    const url = "https://example.workers.dev/api/fanduel/props?sport=nba&stat=points&limit=10";
    const first = await worker.fetch(new Request(url), env);
    const firstBody = await first.json();
    const second = await worker.fetch(new Request(url), env);
    const secondBody = await second.json();
    assert.equal(calls, 1);
    assert.equal(authHeader, "Bearer test-secret");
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
