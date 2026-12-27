import { test, expect } from "@playwright/test";

test("Backend Bug Hunter: status endpoint returns a safe provider contract", async ({ request }) => {
  const response = await request.get("/api/status");
  expect(response.status()).toBe(200);
  const body = await response.json();
  expect(body).toHaveProperty("provider");
  expect(body.provider).toHaveProperty("id");
  expect(body.provider).toHaveProperty("configured");
  expect(JSON.stringify(body)).not.toMatch(/sk-[A-Za-z0-9]{16,}/);
  expect(JSON.stringify(body)).not.toContain("Authorization");
});

test("Backend Bug Hunter: unsupported league input is rejected cleanly", async ({ request }) => {
  const response = await request.get("/api/games?sport=mlb&days=1");
  expect(response.status()).toBe(400);
  const body = await response.json();
  expect(body.error).toMatch(/sport/i);
});

test("Live stats integration: ESPN boxscore returns a fresh Brock Purdy passing total", async ({ request }) => {
  const response = await request.get("/api/live/player-stats?sport=nfl&event=401873153&players=4361741");
  expect(response.status()).toBe(200);
  const body = await response.json();
  expect(body.source).toBe("ESPN live game summary boxscore");
  expect(body.observedAt).toBeTruthy();
  expect(body.matchedPlayerIds).toContain("4361741");
  expect(Number.isFinite(body.statsByPlayer["4361741"]?.passingYards)).toBe(true);
});
