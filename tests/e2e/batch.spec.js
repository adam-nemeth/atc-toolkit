// The Batch tab: several (fake) sensors one after another.
const { test, expect } = require("@playwright/test");
const { openApp, answer, fake, showTab, SENSOR_A, SENSOR_B } = require("./helpers");

async function addSensors(page, names) {
  await showTab(page, "all");
  for (const n of names) {
    await fake.pick(page, n);
    await page.locator("#btnAddSensors").click();
    await expect(page.locator("#knownList")).toContainText(n);
  }
}

test("Tick available ticks only the sensors that can be reached", async ({ page }) => {
  await openApp(page, { sensors: [{ name: SENSOR_A }, { name: SENSOR_B }] });
  await addSensors(page, [SENSOR_A, SENSOR_B]);
  await page.locator("#btnSelNone").click();
  await page.locator("#btnSelAll").click();
  await expect(page.locator("#btnSelAll")).toHaveText("Tick available");
  await expect(page.locator('#knownList input[type="checkbox"]:checked')).toHaveCount(2);
  await page.locator("#btnSelNone").click();
  await expect(page.locator('#knownList input[type="checkbox"]:checked')).toHaveCount(0);
});

test("batch download, set clock & erase: every sensor, each saved before it's erased", async ({ page }) => {
  await openApp(page, { sensors: [{ name: SENSOR_A, n: 30 }, { name: SENSOR_B, n: 40, clockOffset: -90 }] });
  await addSensors(page, [SENSOR_A, SENSOR_B]);
  await page.locator("#btnSelAll").click();
  await page.locator("#bDump").click();
  await answer(page, "Download, set clock and erase 2 sensors?");
  await expect(page.locator("#batchHead")).toContainText(/2 of 2|done|finished|OK/i, { timeout: 45_000 });
  await expect(page.locator("#batchOut")).toContainText("30 readings downloaded");
  await expect(page.locator("#batchOut")).toContainText("40 readings downloaded");
  for (const n of [SENSOR_A, SENSOR_B]) {
    const s = await fake.sensor(page, n);
    expect(s.erased).toBe(1);
    expect(Math.abs(s.offset)).toBeLessThanOrEqual(2);
    const i35 = s.cmds.indexOf(0x35), i36 = s.cmds.indexOf(0x36);
    expect(i35).toBeGreaterThanOrEqual(0);
    expect(i36).toBeGreaterThan(i35);
  }
  await showTab(page, "history");
  await expect(page.locator("#histDev option")).toHaveCount(2);
});

test("a sensor out of reach fails on its own, and can be retried", async ({ page }) => {
  await openApp(page, { sensors: [{ name: SENSOR_A, n: 10 }, { name: SENSOR_B, n: 10 }] });
  await addSensors(page, [SENSOR_A, SENSOR_B]);
  await page.locator("#btnSelAll").click();
  await page.evaluate(n => { const d = window.__fake.devices[n]; d.gatt.connect = async () => { throw new DOMException("Connection attempt failed.", "NetworkError"); }; }, SENSOR_B);
  await page.locator("#bGetTime").click();
  await expect(page.locator("#bRetry")).toBeVisible({ timeout: 60_000 });
  await expect(page.locator("#bRetry")).toHaveText("Retry the failed ones (1)");
  expect((await fake.sensor(page, SENSOR_A)).cmds).toContain(0x23);
});

test("set clocks and read configs for all ticked sensors", async ({ page }) => {
  await openApp(page, { sensors: [{ name: SENSOR_A, clockOffset: 300 }, { name: SENSOR_B, clockOffset: -300 }] });
  await addSensors(page, [SENSOR_A, SENSOR_B]);
  await page.locator("#btnSelAll").click();
  await page.locator("#bSetTime").click();
  await expect(page.locator("#bHide")).toBeVisible({ timeout: 45_000 });
  for (const n of [SENSOR_A, SENSOR_B]) expect(Math.abs((await fake.sensor(page, n)).offset)).toBeLessThanOrEqual(2);
  await page.locator("#bGetCfg").click();
  await expect(page.locator("#batchOut")).toContainText("adv every", { timeout: 45_000 });
});
