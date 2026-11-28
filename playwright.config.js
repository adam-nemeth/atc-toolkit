// Browser tests (tests/e2e): the real page in headless Chromium, at iPhone 13 mini size, with a fake
// Bluetooth sensor where a sensor is needed. Run: npm install, npx playwright install chromium, npm run test:e2e
const { defineConfig } = require("@playwright/test");

module.exports = defineConfig({
  testDir: "tests/e2e",
  timeout: 60_000,
  expect: { timeout: 10_000 },
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? [["list"], ["html", { open: "never" }]] : "list",
  use: {
    baseURL: "http://localhost:8766",
    viewport: { width: 375, height: 812 },
    locale: "en-GB",
    timezoneId: "Europe/Budapest",
    acceptDownloads: true,
    trace: "retain-on-failure",
  },
  webServer: {
    command: "node tests/e2e/serve.js 8766",
    url: "http://localhost:8766/index.html",
    reuseExistingServer: !process.env.CI,
  },
});
