import { defineConfig, devices } from "@playwright/test";

export default defineConfig({
  testDir: "tests/e2e",
  use: { baseURL: "http://localhost:4173", trace: "off" },
  webServer: [
    // The real API with a fresh database, for the teacher tests (tests/e2e/teacher.spec.ts). Vite's
    // preview passes /api to it; the other tests fake /api in the browser instead.
    {
      command: "rm -rf .data-e2e && node server/api.mjs",
      env: { DATA_DIR: ".data-e2e", PORT: "3000", ADMIN_EMAILS: "admin-desktop@e2e.test,admin-phone@e2e.test,homework-admin-desktop@e2e.test,homework-admin-phone@e2e.test,school-admin-desktop@e2e.test,school-admin-phone@e2e.test", APP_ORIGIN: "http://localhost:4173", NODE_NO_WARNINGS: "1" },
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
