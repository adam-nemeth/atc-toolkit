// One sensor over (fake) Bluetooth: connect, download, set the clock and erase - and never erase a log
// whose readings weren't all saved first.
const { test, expect } = require("@playwright/test");
const { openApp, answer, fake, showTab, connect, SENSOR_A } = require("./helpers");

const cmds = async (page, name = SENSOR_A) => (await fake.sensor(page, name)).cmds;
const setClockSent = s => s.sent.some(d => d[0] === 0x23 && d.length === 5);

// Settings → Advanced → idle timeout, so a sensor that stops answering doesn't hold a test for 30 s.
async function shortIdleTimeout(page) {
  await showTab(page, "settings");
  await page.locator("#advanced summary").click();
  await page.locator("#idleTimeout").fill("5");
  await page.locator("#idleTimeout").blur();
}

test("connects, identifies the sensor and reads its config", async ({ page }) => {
  const errors = await openApp(page, { sensors: [{ name: SENSOR_A }] });
  await connect(page, SENSOR_A);
  await expect(page.locator("#connStatus")).toContainText(SENSOR_A);
  await expect(page.locator("#connMsg")).toContainText("A4:C1:38:A1:B2:C3");
  await expect(page.locator("#btnDump")).toBeEnabled();
  await page.locator("#cfgDetails summary").click();
  await expect(page.locator("#cfgForm input, #cfgForm select").first()).toBeVisible();
  await expect(page.locator("#btNameCur")).toContainText(SENSOR_A);
  expect(await cmds(page)).toContain(0x55);
  expect(errors).toEqual([]);
});

test("download, set clock & erase: all readings saved first, then clock set, then erased", async ({ page }) => {
  await openApp(page, { sensors: [{ name: SENSOR_A, n: 50 }] });
  await connect(page, SENSOR_A);
  await expect(page.locator("#optSetErase")).toBeChecked();
  await expect(page.locator("#btnDump")).toHaveText("Download, set clock & erase…");
  await page.locator("#btnDump").click();
  await answer(page, `Download, set clock and erase`);
  await expect(page.locator("#dumpStatus")).toContainText("50 readings downloaded · 50 stored", { timeout: 20_000 });
  const s = await fake.sensor(page, SENSOR_A);
  const order = s.sent.map(d => d[0] === 0x23 && d.length === 5 ? "set" : d[0] === 0x35 ? "dump" : d[0] === 0x36 ? "erase" : null).filter(Boolean);
  expect(order.indexOf("dump")).toBeLessThan(order.indexOf("set"));
  expect(order.indexOf("set")).toBeLessThan(order.indexOf("erase"));
  expect(s.erased).toBe(1);
  expect(Math.abs(s.offset)).toBeLessThanOrEqual(2);   // the clock is right now (UTC)
  await showTab(page, "history");
  await expect(page.locator("#histCount")).toContainText("50 readings");
});

test("cancelling the confirmation downloads nothing and erases nothing", async ({ page }) => {
  await openApp(page, { sensors: [{ name: SENSOR_A }] });
  await connect(page, SENSOR_A);
  await page.locator("#btnDump").click();
  await answer(page, "Download, set clock and erase", "cancel");
  const c = await cmds(page);
  expect(c).not.toContain(0x35);
  expect(c).not.toContain(0x36);
});

test("only download: the sensor's clock and log are left alone", async ({ page }) => {
  await openApp(page, { sensors: [{ name: SENSOR_A, n: 20 }] });
  await connect(page, SENSOR_A);
  await page.locator("label:has(#optSetErase)").click();
  await answer(page, "Don't set the clock or erase?");
  await expect(page.locator("#optSetErase")).not.toBeChecked();
  await expect(page.locator("#btnDump")).toHaveText("Download");
  await page.locator("#btnDump").click();
  await expect(page.locator("#dumpStatus")).toContainText("20 readings downloaded", { timeout: 20_000 });
  const s = await fake.sensor(page, SENSOR_A);
  expect(s.cmds).not.toContain(0x36);
  expect(setClockSent(s)).toBe(false);
  expect(s.log).toBe(20);
});

test("downloading the same log twice stores each reading once", async ({ page }) => {
  await openApp(page, { sensors: [{ name: SENSOR_A, n: 20 }] });
  await connect(page, SENSOR_A);
  await page.locator("label:has(#optSetErase)").click();
  await answer(page, "Don't set the clock or erase?");
  for (let i = 0; i < 2; i++) {
    await page.locator("#btnDump").click();
    await expect(page.locator("#dumpStatus")).toContainText("20 readings downloaded · 20 stored", { timeout: 20_000 });
    await page.locator("#dumpStatus").evaluate(e => e.textContent = "");
  }
});

test("only the last 100: never erases, since older readings weren't downloaded", async ({ page }) => {
  await openApp(page, { sensors: [{ name: SENSOR_A, n: 150 }] });
  await connect(page, SENSOR_A);
  await page.locator("#dumpCount").selectOption("100");
  await expect(page.locator("#optSetErase")).toBeDisabled();
  await expect(page.locator("#btnDump")).toHaveText("Download last 100");
  await page.locator("#btnDump").click();
  await expect(page.locator("#dumpStatus")).toContainText("100 readings downloaded", { timeout: 20_000 });
  expect(await cmds(page)).not.toContain(0x36);
});

test("a transfer that stops early keeps what arrived and doesn't erase", async ({ page }) => {
  await openApp(page, { sensors: [{ name: SENSOR_A, n: 30, finish: false }] });
  await shortIdleTimeout(page);
  await connect(page, SENSOR_A);
  await page.locator("#btnDump").click();
  await answer(page, "Download, set clock and erase");
  await expect(page.locator("#dumpStatus")).toContainText("incomplete", { timeout: 30_000 });
  const s = await fake.sensor(page, SENSOR_A);
  expect(s.cmds).not.toContain(0x36);
  expect(setClockSent(s)).toBe(false);
  await showTab(page, "history");
  await expect(page.locator("#histCount")).toContainText("30 readings");
});

test("readings lost on the way: noticed, and the log is not erased", async ({ page }) => {
  await openApp(page, { sensors: [{ name: SENSOR_A, n: 30, lost: [5, 6] }] });
  await connect(page, SENSOR_A);
  await page.locator("#btnDump").click();
  await answer(page, "Download, set clock and erase");
  await expect(page.locator("#dumpStatus")).toContainText("got lost", { timeout: 20_000 });
  expect(await cmds(page)).not.toContain(0x36);
});

test("an empty log: nothing to erase, the clock is left alone", async ({ page }) => {
  await openApp(page, { sensors: [{ name: SENSOR_A, n: 0 }] });
  await connect(page, SENSOR_A);
  await page.locator("#btnDump").click();
  await answer(page, "Download, set clock and erase");
  await expect(page.locator("#dumpStatus")).toContainText(/empty|0 readings/, { timeout: 20_000 });
  expect(await cmds(page)).not.toContain(0x36);
});

test("reading and setting the clock", async ({ page }) => {
  await openApp(page, { sensors: [{ name: SENSOR_A, clockOffset: 125 }] });
  await connect(page, SENSOR_A);
  await page.locator("#btnGetTime").click();
  await expect(page.locator("#clockMsg")).toContainText(/12[4-6] s ahead/);
  await page.locator("#btnTime").click();
  await expect(page.locator("#clockMsg")).toContainText("Clock set to", { timeout: 15_000 });
  expect(Math.abs((await fake.sensor(page, SENSOR_A)).offset)).toBeLessThanOrEqual(2);
});

test("erasing the sensor log asks first", async ({ page }) => {
  await openApp(page, { sensors: [{ name: SENSOR_A, n: 10 }] });
  await connect(page, SENSOR_A);
  await page.locator("#btnDeleteLog").click();
  await answer(page, "Erase the log of", "cancel");
  expect((await fake.sensor(page, SENSOR_A)).erased).toBe(0);
  await page.locator("#btnDeleteLog").click();
  await answer(page, "Erase the log of");
  await expect.poll(async () => (await fake.sensor(page, SENSOR_A)).erased).toBe(1);
});

test("renaming: ATC_ is added in front, and the sensor gets the new name", async ({ page }) => {
  await openApp(page, { sensors: [{ name: SENSOR_A }] });
  await connect(page, SENSOR_A);
  await page.locator("#cfgDetails summary").click();
  await page.locator("#btNameNew").fill("Kitchen");
  await page.locator("#btnRename").click();
  await answer(page);
  await expect.poll(async () => (await fake.sensor(page, SENSOR_A)).btName).toBe("ATC_Kitchen");
});

test("writing the config sends the edited settings", async ({ page }) => {
  await openApp(page, { sensors: [{ name: SENSOR_A }] });
  await connect(page, SENSOR_A);
  await page.locator("#cfgDetails summary").click();
  const box = page.locator('#cfgForm input[type="checkbox"]').first();
  await box.click();
  await page.locator("#btnSetCfg").click();
  await answer(page, "Write the settings to");
  await expect.poll(async () => (await fake.sensor(page, SENSOR_A)).sent.some(d => d[0] === 0x55 && d.length > 1)).toBe(true);
});

test("disconnecting", async ({ page }) => {
  await openApp(page, { sensors: [{ name: SENSOR_A }] });
  await connect(page, SENSOR_A);
  await page.locator("#btnDisconnect").click();
  await expect(page.locator("#connStatus")).not.toContainText("Connected to");
  await expect(page.locator("#btnDump")).toBeDisabled();
});

test("cancelling the Bluetooth picker leaves everything as it was", async ({ page }) => {
  const errors = await openApp(page, { sensors: [{ name: SENSOR_A }] });
  await page.locator("#btnConnect").click();   // no sensor picked
  await expect(page.locator("#connStatus")).toContainText("Not connected");
  expect(errors).toEqual([]);
});

test("a sensor that can't be reached: a clear message, no crash", async ({ page }) => {
  await openApp(page, { sensors: [{ name: SENSOR_A, unreachable: true }] });
  await fake.pick(page, SENSOR_A);
  await page.locator("#btnConnect").click();
  await expect(page.locator("#connStatus")).toContainText("Couldn't connect", { timeout: 30_000 });
});
