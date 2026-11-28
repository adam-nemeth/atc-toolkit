// Sensor clocks end to end: drift correction, clocks set in local time, a daylight-saving change in the
// log, and readings logged while a download runs (they must be saved before the log is erased).
const { test, expect } = require("@playwright/test");
const { openApp, answer, fake, showTab, connect, exportCsv, SENSOR_A } = require("./helpers");

// A failed test keeps the app's own debug log next to its trace.
test.afterEach(async ({ page }, info) => {
  if (info.status !== info.expectedStatus) {
    const log = await page.evaluate(() => logLines.join("\n")).catch(e => String(e));
    await info.attach("app-log.txt", { body: log, contentType: "text/plain" });
    require("fs").writeFileSync(info.outputPath("app-log.txt"), log);
  }
});

async function downloadAndErase(page) {
  await page.locator("#btnDump").click();
  await answer(page, "Download, set clock and erase");
}

test("clock drift: readings since the last clock set are shifted back to the right time", async ({ page }) => {
  // 2 days of readings; the sensor's clock gained 2 minutes over them.
  await openApp(page, { sensors: [{ name: SENSOR_A, n: 288, drift: 120 }] });
  await connect(page, SENSOR_A);
  await expect(page.locator("#clockState")).toContainText(/ahead|fast/);
  await downloadAndErase(page);
  await expect(page.locator("#dumpStatus")).toContainText("288 readings downloaded", { timeout: 30_000 });
  await expect(page.locator("#dumpStatus")).toContainText(/clock was (1 min 5\d s|2 min [0-3] s) fast/);
  const now = await page.evaluate(() => Date.now() / 1000);
  const rows = await exportCsv(page);
  expect(rows).toHaveLength(288);
  const first = rows[0], last = rows[rows.length - 1];
  expect(Math.abs(first.sensorT - first.t)).toBeLessThanOrEqual(1);          // no error yet right after the set
  expect(last.sensorT - last.t).toBeGreaterThanOrEqual(117);                  // the whole error at the end…
  expect(last.sensorT - last.t).toBeLessThanOrEqual(123);
  expect(Math.abs(last.t - (now - 60))).toBeLessThanOrEqual(30);              // …so the newest is at its true time
  for (let i = 1; i < rows.length; i++) expect(Math.abs(rows[i].t - rows[i - 1].t - 600)).toBeLessThanOrEqual(1);
});

test("clock drift off: the sensor's own times are kept", async ({ page }) => {
  await openApp(page, { sensors: [{ name: SENSOR_A, n: 288, drift: 120 }] });
  await connect(page, SENSOR_A);
  await page.locator("label:has(#driftCorr)").click();
  await expect(page.locator("#driftCorr")).not.toBeChecked();
  await downloadAndErase(page);
  await expect(page.locator("#dumpStatus")).toContainText("288 readings downloaded", { timeout: 30_000 });
  const rows = await exportCsv(page);
  const last = rows[rows.length - 1];
  expect(Math.abs(last.sensorT - last.t)).toBeLessThanOrEqual(1);
});

test("clocks in local time: set to the local face value, readings stored at their true time", async ({ page }) => {
  // Budapest in November is UTC+1: a sensor on local time reads an hour ahead of UTC.
  await openApp(page, { sensors: [{ name: SENSOR_A, n: 20, clockOffset: 3600 }] });
  await showTab(page, "settings");
  await page.locator("#timeMode").selectOption("local");
  await connect(page, SENSOR_A);
  await downloadAndErase(page);
  await expect(page.locator("#dumpStatus")).toContainText("20 readings downloaded", { timeout: 30_000 });
  const s = await fake.sensor(page, SENSOR_A);
  expect(Math.abs(s.offset - 3600)).toBeLessThanOrEqual(2);   // set to local time again
  const now = await page.evaluate(() => Date.now() / 1000);
  const rows = await exportCsv(page);
  expect(Math.abs(rows[rows.length - 1].t - (now - 60))).toBeLessThanOrEqual(30);
});

test("a clock set with the other time zone setting is pointed out", async ({ page }) => {
  await openApp(page, { sensors: [{ name: SENSOR_A, clockOffset: 3600 }] });   // the app is on UTC
  await connect(page, SENSOR_A);
  await page.locator("#btnGetTime").click();
  await expect(page.locator("#clockMsg")).toContainText("matches local time instead");
});

test("a daylight-saving change in the log: times stay continuous, the chart marks the change", async ({ page }) => {
  // Clocks went back in Budapest on 25 October 2026 at 01:00 UTC; the log runs across it, in UTC.
  await page.clock.install({ time: new Date("2026-10-26T12:00:00Z") });
  await page.clock.resume();
  await openApp(page, { sensors: [{ name: SENSOR_A, n: 288 }] });
  await connect(page, SENSOR_A);
  await downloadAndErase(page);
  await expect(page.locator("#dumpStatus")).toContainText("288 readings downloaded · 288 stored", { timeout: 30_000 });
  await expect(page.locator("#dumpStatus")).not.toContainText("jump");
  const rows = await exportCsv(page);
  for (let i = 1; i < rows.length; i++) expect(rows[i].t - rows[i - 1].t).toBe(600);
  await page.locator('#rangeBtns [data-h="168"]').click();
  await expect(page.locator("#chart")).toContainText("clocks back 1 h");
});

test("a reading logged during the download is saved before the log is erased", async ({ page }) => {
  await openApp(page, { sensors: [{ name: SENSOR_A, n: 30, logsDuring: 1 }] });
  await connect(page, SENSOR_A);
  await downloadAndErase(page);
  await expect(page.locator("#dumpStatus")).toContainText("30 readings downloaded · 30 stored", { timeout: 30_000 });
  const s = await fake.sensor(page, SENSOR_A);
  expect(s.erased).toBe(1);
  expect(s.cmds.filter(c => c === 0x35).length).toBeGreaterThanOrEqual(2);   // asked again for the newest
  expect(s.cmds.lastIndexOf(0x35)).toBeLessThan(s.cmds.indexOf(0x36));
});

test("when the next reading is due within seconds, it's waited for and saved before erasing", async ({ page }) => {
  test.setTimeout(90_000);
  await openApp(page, { sensors: [{ name: SENSOR_A, n: 30, dueIn: 6 }] });
  await connect(page, SENSOR_A);
  await downloadAndErase(page);
  await expect(page.locator("#dumpStatus")).toContainText(/Waiting \d+ s for the sensor's next reading/, { timeout: 15_000 });
  await expect(page.locator("#dumpStatus")).toContainText("31 readings downloaded · 31 stored", { timeout: 60_000 });
  expect((await fake.sensor(page, SENSOR_A)).erased).toBe(1);
});
