import { defineConfig } from "@playwright/test";

const baseURL = process.env.BETTING_AGENCY_BASE_URL || "http://127.0.0.1:8787";
const useLocalWorker = !process.env.BETTING_AGENCY_BASE_URL;

export default defineConfig({
  testDir: "./tests/browser",
  fullyParallel: true,
  workers: 5,
  reporter: [["list"], ["html", { outputFolder: "playwright-report", open: "never" }]],
  timeout: 45_000,
  expect: { timeout: 10_000 },
  use: {
    baseURL,
    browserName: "chromium",
    headless: true,
    trace: "retain-on-failure",
    screenshot: "only-on-failure"
  },
  webServer: useLocalWorker ? {
    command: "npx wrangler dev --local --port 8787 --ip 127.0.0.1",
    url: baseURL,
    reuseExistingServer: !process.env.CI,
    timeout: 120_000
  } : undefined
});
