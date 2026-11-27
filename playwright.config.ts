import { defineConfig, devices } from "@playwright/test";

// Locally we drive the installed Microsoft Edge (no browser download). CI installs Playwright's Chromium.
const local = !process.env.CI;

export default defineConfig({
  testDir: "tests/e2e",
  fullyParallel: true,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? "github" : "list",
  use: { baseURL: "http://localhost:4173/", trace: "retain-on-failure" },
  // The e2e build mode enables ?preview= states (never present in the production build).
  webServer: { command: "npm run build:e2e && npx vite preview --outDir dist-e2e --port 4173 --strictPort", url: "http://localhost:4173/", reuseExistingServer: false, timeout: 120_000 },
  projects: [
    { name: "desktop", use: { ...devices["Desktop Chrome"], viewport: { width: 1440, height: 900 }, ...(local ? { channel: "msedge" } : {}) } },
    { name: "mobile", use: { ...devices["Pixel 7"], viewport: { width: 390, height: 844 }, ...(local ? { channel: "msedge" } : {}) } },
  ],
});
