import { defineConfig, devices } from "@playwright/test";

// E2E_BASE_URL runs the tests against a site that is already up (scripts/release-test.sh: the
// built Docker images, nginx in front of the API) instead of starting a preview and an API here.
const external = process.env.E2E_BASE_URL;

export default defineConfig({
  testDir: "tests/e2e",
  use: { baseURL: external ?? "http://localhost:4173", trace: "off" },
  webServer: external ? [] : [
    // UMS's answer about the ways in (server/flows.mjs): guests are let in.
    { command: "node scripts/release-test/fake-idp.mjs", env: { ISSUER: "http://localhost:9000/realms/test" }, url: "http://localhost:9000/health", reuseExistingServer: false },
    // The real API with a fresh database, for the quick game tests (tests/e2e/quick-game.spec.ts). Vite's
    // preview passes /api to it; the other tests fake /api in the browser instead.
    {
      command: "rm -rf .data-e2e && node server/api.mjs",
      env: { DATA_DIR: ".data-e2e", PORT: "3000", APP_ORIGIN: "http://localhost:4173", UMS_ORIGIN: "http://localhost:9000", NODE_NO_WARNINGS: "1" },
      url: "http://localhost:3000/api/health",
      reuseExistingServer: false,
      timeout: 30_000,
    },
    { command: "npm run build && npx vite preview --port 4173 --strictPort", port: 4173, reuseExistingServer: !process.env.CI, timeout: 120_000 },
  ],
  projects: [
    { name: "desktop", use: { ...devices["Desktop Chrome"] } },
    { name: "phone", use: { ...devices["Pixel 7"] } },
  ],
});
