// The page itself: loads without errors, tabs, layout at phone width, no Bluetooth, the demo.
const { test, expect } = require("@playwright/test");
const { openApp, showTab } = require("./helpers");

test("loads without script errors and shows the version", async ({ page }) => {
  const errors = await openApp(page);
  await expect(page.locator("#appVersionTop")).toHaveText(/^v?\d{4}-\d{2}-\d{2}\.\d+/);
  for (const tab of ["single", "all", "history", "settings"]) await showTab(page, tab);
  expect(errors).toEqual([]);
});

test("the version in the page matches core.js?v=", async ({ page }) => {
  await openApp(page);
  const [version, src] = await page.evaluate(() => [APP_VERSION, document.querySelector('script[src^="core.js"]').getAttribute("src")]);
  expect(src).toBe(`core.js?v=${version}`);
});

test("every tab fits a 375 px phone without sideways scrolling", async ({ page }) => {
  await openApp(page, { path: "./?demo" });
  for (const tab of ["single", "all", "history", "settings"]) {
    await showTab(page, tab);
    await page.evaluate(() => document.querySelectorAll("details").forEach(d => d.open = true));
    const wide = await page.evaluate(() => [...document.querySelectorAll("button, select, input, label, h2, p")]
      .filter(e => e.offsetParent && e.getBoundingClientRect().right > innerWidth + 0.5)
      .map(e => (e.id || e.tagName) + ": " + e.textContent.trim().slice(0, 30)));
    expect(wide, `elements past the right edge on ${tab}`).toEqual([]);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  }
});

test("without Web Bluetooth: explains Bluefy, disables Connect, still shows readings", async ({ page }) => {
  const errors = await openApp(page, { noBluetooth: true });
  await expect(page.locator("#noBle")).toBeVisible();
  await expect(page.locator("#noBle")).toContainText("Bluefy");
  await expect(page.locator("#btnConnect")).toBeDisabled();
  await showTab(page, "history");
  await expect(page.locator("#noData")).toBeVisible();
  expect(errors).toEqual([]);
});

test("an empty phone points to the demo, and the demo has three sensors", async ({ page }) => {
  await openApp(page);
  await showTab(page, "history");
  await expect(page.locator("#noData")).toContainText("See the demo");
  await page.locator("#noData a").click();
  await expect(page.locator("#demoBanner")).toBeVisible();
  await expect(page.locator("#histDev option")).toHaveCount(3);
  await expect(page.locator("#chart text").first()).toBeVisible();
});

test("the demo saves nothing to the phone", async ({ page }) => {
  await openApp(page, { path: "./?demo" });
  await showTab(page, "settings");
  await page.locator("#tempUnit").selectOption("F");
  await page.goto("./");
  await expect(page.locator("#tempUnit")).toHaveValue("C");
  await showTab(page, "history");
  await expect(page.locator("#noData")).toBeVisible();
});
