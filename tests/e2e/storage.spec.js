// Data saved by older versions of the app on the phone must still open: old storage keys, old settings.
const { test, expect } = require("@playwright/test");
const { openApp, showTab, seedStorage } = require("./helpers");

// The same time always has the same values, like a reading that was stored twice.
const readings = (from, n, step = 600) => Array.from({ length: n }, (_, i) => { const t = from + i * step; return [t, 21 + (t / 600 % 100) / 100, 50, 2990]; });
const now = Math.floor(Date.now() / 1000 / 600) * 600;

test("readings kept under old keys (ID__description, lower case) are joined under the sensor ID", async ({ page }) => {
  await seedStorage(page, {
    local: { prefs: { csvLocale: "en" } },
    history: [
      { dev: "ATC_A1B2C3__Kitchen", samples: readings(now - 20 * 600, 10) },
      { dev: "ATC_A1B2C3", samples: readings(now - 15 * 600, 10) },   // 5 of them the same as above
      { dev: "atc_d4e5f6__Bedroom", samples: readings(now - 5 * 600, 5) },
    ],
  });
  const errors = await openApp(page);
  await showTab(page, "history");
  await expect(page.locator("#histDev option")).toHaveCount(2);
  await page.locator("#histDev").selectOption("ATC_A1B2C3");
  await expect(page.locator("#histCount")).toContainText("15 readings");
  await page.locator("#histDev").selectOption("ATC_D4E5F6");
  await expect(page.locator("#histCount")).toContainText("5 readings");
  // The old keys' descriptions are taken over.
  await expect(page.locator("#histDev")).toContainText("Kitchen");
  await expect(page.locator("#histDev")).toContainText("Bedroom");
  expect(errors).toEqual([]);
});

test("old settings: local clocks switch to UTC once, night shading turned off stays off", async ({ page }) => {
  await seedStorage(page, { local: { prefs: { timeMode: "local", nightShade: false, csvLocale: "hu", range: 720 } } });
  await openApp(page);
  await showTab(page, "settings");
  await expect(page.locator("#timeMode")).toHaveValue("utc");
  await expect(page.locator("#nightMode")).toHaveValue("off");
  await expect(page.locator("#csvLocale")).toHaveValue("hu");
  await page.locator("#timeMode").selectOption("local");   // a choice made now is kept
  await page.reload();
  await showTab(page, "settings");
  await expect(page.locator("#timeMode")).toHaveValue("local");
});

test("old settings: fixed night hours stay fixed", async ({ page }) => {
  await seedStorage(page, { local: { prefs: { utcDefaultApplied: true, nightFrom: "22:00", nightTo: "07:00" } } });
  await openApp(page);
  await showTab(page, "settings");
  await expect(page.locator("#nightMode")).toHaveValue("hours");
  await expect(page.locator("#nightFrom")).toHaveValue("22:00");
  await expect(page.locator("#nightTo")).toHaveValue("07:00");
});

test("old sensor list entries and descriptions still show", async ({ page }) => {
  await seedStorage(page, { local: {
    known: { ATC_A1B2C3: { id: "old-picker-id", mac: "A4:C1:38:A1:B2:C3", t: 21.5, h: 48, seen: Date.now() - 3600000 } },
    rooms: { ATC_A1B2C3: "Kitchen" },
  } });
  const errors = await openApp(page);
  await showTab(page, "all");
  await expect(page.locator("#knownList")).toContainText("Kitchen");
  expect(errors).toEqual([]);
});

test("damaged stored settings don't stop the app from opening", async ({ page }) => {
  await page.goto("/__blank");
  await page.evaluate(() => { localStorage.setItem("prefs", "{not json"); localStorage.setItem("known", "null"); localStorage.setItem("rooms", "[]"); localStorage.setItem("batchSel", "5"); });
  const errors = await openApp(page);
  await showTab(page, "history");
  await expect(page.locator("#noData")).toBeVisible();
  expect(errors).toEqual([]);
});
