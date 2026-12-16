import path from "node:path";
import { defineConfig, devices } from "@playwright/test";
import { API_URL, WEB_PORT, WEB_URL } from "./env";

export default defineConfig({
  testDir: "./tests",
  globalSetup: "./global-setup.ts",
  // One API server and one database: run tests one at a time.
  workers: 1,
  fullyParallel: false,
  timeout: 90_000,
  expect: { timeout: 10_000 },
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? [["list"], ["html", { open: "never" }]] : "list",
  use: { trace: "retain-on-failure" },
  projects: [{ name: "chromium", use: { ...devices["Desktop Chrome"] } }],
  // The web app, built for the e2e API. (The API is started by the tests themselves.)
  webServer: {
    command: `pnpm --filter web build && pnpm --filter web exec next start -p ${WEB_PORT}`,
    cwd: path.resolve(__dirname, "../.."),
    url: WEB_URL,
    timeout: 240_000,
    reuseExistingServer: !process.env.CI,
    env: {
      API_URL,
      NEXT_PUBLIC_WS_URL: `ws://localhost:${new URL(API_URL).port}/ws`,
    },
  },
});