import { defineConfig, devices } from "@playwright/test";

// Account flows against the local Auth + Firestore emulators (never real Firebase).
// Run through `npm run test:e2e:emulator`, which starts the emulators around Playwright.
const local = !process.env.CI;

export default defineConfig({
  testDir: "tests/e2e-emulator",
  // One shared emulator: tests clear it, so they run one at a time.
  fullyParallel: false,
  workers: 1,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? "github" : "list",
  timeout: 60_000,
  use: { baseURL: "http://localhost:4174/", trace: "retain-on-failure" },
  webServer: {
    command: "npx vite build --mode e2e --outDir dist-e2e-emulator && npx vite preview --outDir dist-e2e-emulator --port 4174 --strictPort",
    url: "http://localhost:4174/",
    env: { VITE_USE_EMULATORS: "1" },
    reuseExistingServer: false,
    timeout: 120_000,
  },
  projects: [
    { name: "desktop", use: { ...devices["Desktop Chrome"], viewport: { width: 1440, height: 900 }, ...(local ? { channel: "msedge" } : {}) } },
  ],
});
