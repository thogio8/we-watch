import { defineConfig } from "@playwright/test";
import { appPort, appUrl, e2eEnv } from "./e2e/env";
import base from "./playwright.config";

/**
 * Production's smoke test (scripts/smoke-prod.sh) on the pull request's
 * build: `npm run test:smoke`, inside the same Docker image as the e2e. One
 * server, worker 0's database and the fake TMDB, signup by invitation as in
 * production.
 */
export default defineConfig({
  ...base,
  testDir: "e2e/smoke",
  testIgnore: [],
  workers: 1,
  fullyParallel: false,
  retries: 0,
  projects: [{ name: "smoke" }],
  webServer: {
    command: `next start --port ${appPort(0)}`,
    url: `${appUrl(0)}/manifest.webmanifest`,
    env: { ...e2eEnv(0), SIGNUP: "invite" },
    // Never an e2e server already running: it would be in open mode.
    reuseExistingServer: false,
    stdout: "ignore",
  },
});
