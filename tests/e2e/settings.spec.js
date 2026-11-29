// The Settings tab: choices are kept across reloads, the night-shading location, the sensor list.
const { test, expect } = require("@playwright/test");
const { openApp, answer, showTab } = require("./helpers");

test("settings are kept after a reload", async ({ page }) => {
  await openApp(page);
  await showTab(page, "settings");
  await page.locator("#timeMode").selectOption("local");
  await page.locator("#tempUnit").selectOption("F");
  await page.locator("#csvLocale").selectOption("hu");
  await page.locator("#backupDays").selectOption("30");
  await page.locator("#nightMode").selectOption("hours");
  await page.locator("label:has(#cfOn)").click();
  await page.reload();
  await showTab(page, "settings");
  await expect(page.locator("#timeMode")).toHaveValue("local");
  await expect(page.locator("#tempUnit")).toHaveValue("F");
  await expect(page.locator("#csvLocale")).toHaveValue("hu");
  await expect(page.locator("#backupDays")).toHaveValue("30");
  await expect(page.locator("#nightMode")).toHaveValue("hours");
  await expect(page.locator("#nightRow")).toBeVisible();
});

test("comfort limits typed in °F are kept in °C and shown back the same", async ({ page }) => {
  await openApp(page);
  await showTab(page, "settings");
  await page.locator("#tempUnit").selectOption("F");
  await expect(page.locator("#cfTHi")).toHaveValue("75.2");   // 24 °C
  await page.locator("#cfTHi").fill("77");
  await page.locator("#cfTHi").blur();
  await page.locator("#tempUnit").selectOption("C");
  await expect(page.locator("#cfTHi")).toHaveValue("25");
  await page.locator("#tempUnit").selectOption("F");
  await expect(page.locator("#cfTHi")).toHaveValue("77");
});

test("a comfort range whose start isn't below its end is refused", async ({ page }) => {
  await openApp(page);
  await showTab(page, "settings");
  await page.locator("#cfTLo").fill("30");
  await page.locator("#cfTLo").blur();
  await expect(page.locator("#cfTLo")).toHaveValue("20");
});

test("night shading location: coordinates, plus codes and the time zone", async ({ page }) => {
  await openApp(page);
  await showTab(page, "settings");
  await expect(page.locator("#nightMode")).toHaveValue("sun");
  await expect(page.locator("#sunInfo")).toContainText("Budapest");   // from the time zone (Europe/Budapest)
  for (const typed of ["47.4979, 19.0402", "47° 29′ 52″ N, 19° 2′ 25″ E", "8FVXF2PR+X6", "F2PR+X6 Budapest"]) {
    await page.locator("#sunAt").fill(typed);
    await page.locator("#sunAt").blur();
    await expect(page.locator("#sunInfo")).toContainText("sunrise");
    await expect(page.locator("#sunAt")).toHaveValue(/^47\.\d+, 19\.0\d+$/);
  }
  await page.locator("#sunAt").fill("somewhere");
  await page.locator("#sunAt").blur();
  await expect(page.locator("#sunInfo")).toContainText("Paste the coordinates");
  await page.locator("#sunTz").click();
  await expect(page.locator("#sunInfo")).toContainText("Budapest");
});

test("sensor list: import from JSON, export it, clear it", async ({ page }) => {
  await openApp(page);
  await showTab(page, "settings");
  const list = [{ name: "ATC_A1B2C3", description: "Kitchen", address: "A4:C1:38:A1:B2:C3" },
                { name: "ATC_D4E5F6", description: "Bedroom", address: "A4:C1:38:D4:E5:F6" }];
  await page.locator("#fileSensors").setInputFiles({ name: "sensors.json", mimeType: "application/json", buffer: Buffer.from(JSON.stringify(list)) });
  await expect(page.locator("#sensorsMsg")).toContainText("2 sensors");
  await showTab(page, "all");
  await expect(page.locator("#knownList")).toContainText("Kitchen");
  await expect(page.locator("#knownList")).toContainText("Bedroom");
  await showTab(page, "settings");
  const dl = page.waitForEvent("download");
  await page.locator("#btnSensorsExport").click();
  const exported = JSON.parse(require("fs").readFileSync(await (await dl).path(), "utf8"));
  expect(exported.map(s => s.description).sort()).toEqual(["Bedroom", "Kitchen"]);
  await page.locator("#btnSensorsClear").click();
  await answer(page, "Clear the sensor list?");
  await expect(page.locator("#sensorsMsg")).toContainText("cleared");
});

test("About, at the bottom of Settings, links to the project page", async ({ page }) => {
  await openApp(page);
  await showTab(page, "settings");
  const about = page.locator("#aboutCard");
  await expect(about).toBeVisible();
  await expect(about).toHaveText(/^\s*About\s*Open source \(MIT\) · Project page on GitHub\s*$/);
  await expect(page.locator("#aboutLink")).toHaveAttribute("href", "https://github.com/adam-nemeth/atc-toolkit");
  await expect(page.locator("#aboutLink")).toHaveAttribute("target", "_blank");
  // The last card on the Settings tab.
  const last = await page.evaluate(() => [...document.querySelectorAll('section[data-tab~="settings"]')].filter(s => s.offsetParent)
    .sort((a, b) => b.getBoundingClientRect().bottom - a.getBoundingClientRect().bottom)[0].id);
  expect(last).toBe("aboutCard");
});

test("the debug log records what happened and can be cleared", async ({ page }) => {
  await openApp(page);
  await showTab(page, "settings");
  await page.locator("#advanced summary").click();
  await expect(page.locator("#log")).toContainText("App version");
  await page.locator("#btnLogClear").click();
  await answer(page, "Clear the debug log?");
  await expect(page.locator("#log")).not.toContainText("App version");
});
