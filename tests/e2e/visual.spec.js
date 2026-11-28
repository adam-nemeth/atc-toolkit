// Pictures of the chart, compared with saved ones, to catch layout changes no other test sees (labels,
// spacing, colours). The clock is frozen, and the demo readings follow from it, so each picture is the same
// every time. Fonts differ between systems, so the saved pictures are Linux ones, made and checked in CI.
// After a change to the look on purpose: run the Tests workflow by hand with "update screenshots" ticked,
// then commit the pictures from its "screenshots" artifact into tests/e2e/visual.spec.js-snapshots/.
const { test, expect } = require("@playwright/test");
const { openApp } = require("./helpers");

test.skip(process.platform !== "linux", "the saved pictures are made on Linux (CI)");

const NOW = new Date("2026-11-20T10:00:00Z");

async function openChart(page, { dark = false } = {}) {
  if (dark) await page.emulateMedia({ colorScheme: "dark" });
  await page.clock.setFixedTime(NOW);
  await openApp(page, { path: "./?demo&tab=history" });
  await expect(page.locator("#chart text").first()).toBeVisible();
}
const shot = (page, name) => expect(page.locator("#histCard")).toHaveScreenshot(name, { animations: "disabled", maxDiffPixelRatio: 0.002 });

for (const [h, label] of [["24", "24h"], ["168", "7d"], ["720", "30d"], ["8760", "1y"]]) {
  test(`chart: ${label}`, async ({ page }) => {
    await openChart(page);
    await page.locator(`#rangeBtns [data-h="${h}"]`).click();
    await shot(page, `chart-${label}.png`);
  });
}

test("chart: compare", async ({ page }) => {
  await openChart(page);
  await page.locator("#btnCompare").click();
  await shot(page, "chart-compare.png");
});

test("chart: candles", async ({ page }) => {
  await openChart(page);
  await page.locator("#optBtn").click();
  await page.locator("#stCandle").click();
  await shot(page, "chart-candles.png");
});

test("chart: dark mode, 7 d", async ({ page }) => {
  await openChart(page, { dark: true });
  await page.locator('#rangeBtns [data-h="168"]').click();
  await shot(page, "chart-7d-dark.png");
});
