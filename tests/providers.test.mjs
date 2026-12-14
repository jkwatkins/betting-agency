import test from "node:test";
import assert from "node:assert/strict";
import { fetchPlayerProps, providerStatus } from "../server/providers.mjs";

test("provider status exposes only the free FanDuel connector", () => {
  const status = providerStatus({ FANDUEL_API_KEY: "secret" });
  assert.equal(status.id, "fanduelapi");
  assert.equal(status.configured, true);
  assert.equal(status.monthlyCreditsAdvertised, 25);
  assert.equal(status.delaySeconds, 300);
  assert.equal("key" in status, false);
});

test("props request validates sport and never calls provider for invalid sport", async () => {
  let called = false;
  await assert.rejects(fetchPlayerProps({ sport: "mlb" }, { env: { FANDUEL_API_KEY: "x" }, fetchImpl: async () => { called = true; } }), /Sport must be nfl or nba/);
  assert.equal(called, false);
});

test("props request sends key only in server-side authorization header and caches", async () => {
  let calls = 0, request;
  const fetchImpl = async (url, options) => {
    calls++; request = { url: String(url), options };
    return { ok: true, json: async () => ({ data: [{ player: "Sample Player", line: 20.5 }], meta: { delay_seconds: 300 } }) };
  };
  const options = { env: { FANDUEL_API_KEY: "private-key" }, fetchImpl, now: () => 1000 };
  const first = await fetchPlayerProps({ sport: "nba", stat: "points" }, options);
  const second = await fetchPlayerProps({ sport: "nba", stat: "points" }, options);
  assert.equal(calls, 1);
  assert.match(request.url, /sport=nba/);
  assert.match(request.url, /stat=points/);
  assert.equal(request.options.headers.Authorization, "Bearer private-key");
  assert.equal(first.cached, false);
  assert.equal(second.cached, true);
});
