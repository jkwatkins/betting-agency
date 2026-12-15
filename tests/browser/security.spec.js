import { test, expect } from "@playwright/test";

test("Security Bug Hunter: public status does not expose server secrets", async ({ request }) => {
  const response = await request.get("/api/status");
  expect(response.status()).toBe(200);
  const text = await response.text();
  expect(text).not.toMatch(/FANDUEL_API_KEY|OPENAI_API_KEY|ADMIN_TOKEN|AGENT_TOKEN_/);
  expect(text).not.toMatch(/Bearer\s+[A-Za-z0-9._-]{12,}/i);
});

test("Security Bug Hunter: page uses safe response headers", async ({ request }) => {
  const response = await request.get("/");
  expect(response.status()).toBe(200);
  const headers = response.headers();
  expect(headers["x-content-type-options"]).toBe("nosniff");
});
