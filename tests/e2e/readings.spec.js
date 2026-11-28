// The Readings tab and files: chart, ranges, compare, units, CSV import/export, backup and restore.
const { test, expect } = require("@playwright/test");
const { openApp, answer, showTab, csvFile } = require("./helpers");

const axisText = page => page.locator("#chart text").allTextContents();

async function importCsv(page, name, text) {
  await showTab(page, "history");
  await page.locator("#fileImport").setInputFiles({ name, mimeType: "text/csv", buffer: Buffer.from(text) });
}

test("demo chart: axes, stats, ranges and the time axis", async ({ page }) => {
  const errors = await openApp(page, { path: "./?demo&tab=history" });
  await expect(page.locator("#chart text").first()).toBeVisible();
  expect(await axisText(page)).toEqual(expect.arrayContaining(["°C", "%"]));
  await expect(page.locator("#stats th")).toHaveText(["", "°C", "%", "V"]);
  for (const h of ["24", "168", "720", "8760", "0"]) {
    await page.locator(`#rangeBtns [data-h="${h}"]`).click();
    await expect(page.locator(`#rangeBtns [data-h="${h}"]`)).toHaveClass(/on/);
    expect((await axisText(page)).length).toBeGreaterThan(6);
  }
  // 24 h: times of day on top, the date under the first one and under 00:00.
  await page.locator('#rangeBtns [data-h="24"]').click();
  const labels = await axisText(page);
  expect(labels.filter(s => /^\d\d:\d\d$/.test(s)).length, labels.join("|")).toBeGreaterThanOrEqual(4);
  expect(labels.filter(s => /^\d{1,2} [A-Z][a-z]{2}$/.test(s)).length).toBeGreaterThanOrEqual(1);
  expect(labels.some(s => /^(Mon|Tue|Wed|Thu|Fri|Sat|Sun)/.test(s))).toBe(false);
  expect(errors).toEqual([]);
});

test("tapping the chart shows the reading there", async ({ page }) => {
  await openApp(page, { path: "./?demo&tab=history" });
  const box = await page.locator("#chart").boundingBox();
  await page.locator("#chart").click({ position: { x: box.width / 2, y: box.height / 2 } });   // scrolls it into view first
  await expect(page.locator("#readout")).toContainText("°C");
  await expect(page.locator("#readout")).toContainText("%");
});

// The labels next to the marker: each text sits inside its box with room on both sides, and a value on
// its own is centred (it used to be measured thinner than it's drawn, so it pressed against one side).
for (const safariCanvas of [false, true])
test(`marker labels: text centred in its box, never touching the edge${safariCanvas ? " (canvas measuring in another font, as on the iPhone)" : ""}`, async ({ page }) => {
  // On the iPhone, a canvas ignores the -apple-system font the page uses and measures in a fallback font,
  // so labels sized with a canvas didn't fit their text there. Here: a canvas that measures in serif.
  if (safariCanvas) await page.addInitScript(() => {
    const desc = Object.getOwnPropertyDescriptor(CanvasRenderingContext2D.prototype, "font");
    Object.defineProperty(CanvasRenderingContext2D.prototype, "font", { configurable: true, get() { return desc.get.call(this); },
      set(v) { desc.set.call(this, String(v).replace(/(\d+px)\s.*$/, "$1 serif")); } });
  });
  await openApp(page, { path: "./?demo&tab=history" });
  const paddings = () => page.evaluate(() => {
    const rects = [...document.querySelectorAll("#chart rect[rx]")];
    const texts = [...document.querySelectorAll("#chart text")];
    return rects.map(r => {
      const rb = r.getBBox();
      const inside = texts.filter(t => { const b = t.getBBox(), cy = b.y + b.height / 2; return cy > rb.y && cy < rb.y + rb.height && b.x + b.width > rb.x && b.x < rb.x + rb.width; });
      const tb = inside.map(t => t.getBBox()).sort((a, b) => a.x - b.x);
      return { text: inside.map(t => t.textContent).join(" "), parts: inside.length,
        left: tb[0].x - rb.x, right: rb.x + rb.width - (tb[tb.length - 1].x + tb[tb.length - 1].width),
        gap: tb.length > 1 ? tb[1].x - (tb[0].x + tb[0].width) : null };
    }).filter(b => b.parts);
  });
  const chart = page.locator("#chart"), box = await chart.boundingBox();
  for (const compare of [false, true]) {
    if (compare) await page.locator("#btnCompare").click();
    for (const f of [0.08, 0.3, 0.55, 0.8, 0.97]) {   // the labels go right of the marker, and left near the right edge
      await chart.click({ position: { x: box.width * f, y: box.height / 2 } });
      const tags = await paddings();
      expect(tags.length, `labels at ${f}`).toBeGreaterThanOrEqual(2);
      for (const t of tags) {
        const where = `${compare ? "compare" : "one sensor"} at ${f}: "${t.text}" ${t.left.toFixed(1)} / ${t.right.toFixed(1)} px`;
        expect(Math.min(t.left, t.right), where).toBeGreaterThanOrEqual(3.5);
        expect(Math.max(t.left, t.right), where).toBeLessThanOrEqual(7.5);
        if (t.parts === 1) expect(Math.abs(t.left - t.right), where).toBeLessThanOrEqual(1.5);
        // Value and description: the same small gap in every label, so the descriptions line up.
        if (t.gap != null) expect(t.gap, `${where}, gap ${t.gap.toFixed(1)} px`).toBeGreaterThanOrEqual(3.5);
        if (t.gap != null) expect(t.gap, `${where}, gap ${t.gap.toFixed(1)} px`).toBeLessThanOrEqual(6.5);
      }
      await page.waitForTimeout(450);   // not a double tap (that resets the zoom)
    }
  }
});

test("°F: chart, stats and readout follow the setting; °C stays the default", async ({ page }) => {
  await openApp(page, { path: "./?demo&tab=history" });
  const tC = parseFloat((await page.locator("#stats tr").nth(1).locator("b").first().textContent()));
  await showTab(page, "settings");
  await expect(page.locator("#tempUnit")).toHaveValue("C");
  await page.locator("#tempUnit").selectOption("F");
  await expect(page.locator(".tunit").first()).toHaveText("°F");
  await showTab(page, "history");
  expect(await axisText(page)).toContain("°F");
  await expect(page.locator("#stats th").nth(1)).toHaveText("°F");
  const tF = parseFloat((await page.locator("#stats tr").nth(1).locator("b").first().textContent()));
  expect(tF).toBeCloseTo(tC * 1.8 + 32, 1);
});

test("compare: several sensors in one chart", async ({ page }) => {
  await openApp(page, { path: "./?demo&tab=history" });
  await page.locator("#btnCompare").click();
  await expect(page.locator("#btnCompare")).toHaveAttribute("aria-pressed", "true");
  await expect(page.locator("#cmpChips button")).toHaveCount(3);
  await expect(page.locator("#chart path[stroke]").first()).toBeVisible();
});

test("candles: a note says what each candle is", async ({ page }) => {
  await openApp(page, { path: "./?demo&tab=history" });
  await page.locator("#optBtn").click();
  await page.locator("#stCandle").click();
  await expect(page.locator("#avgNote")).toContainText("Each candle is");
});

test("fixed scale: the temperature axis uses the limits from Settings", async ({ page }) => {
  await openApp(page, { path: "./?demo&tab=history" });
  await page.locator('#rangeBtns [data-h="168"]').click();
  await page.locator("#optBtn").click();
  await page.locator("#scFixed").click();
  const labels = await axisText(page);
  expect(labels).toContain("15");
  expect(labels).toContain("30");
});

test("night shading: shown for a week, not for a year", async ({ page }) => {
  await openApp(page, { path: "./?demo&tab=history" });
  const shaded = () => page.locator('#chart rect[fill-opacity="0.07"]').count();
  await page.locator('#rangeBtns [data-h="168"]').click();
  expect(await shaded()).toBeGreaterThanOrEqual(5);
  await page.locator('#rangeBtns [data-h="8760"]').click();
  expect(await shaded()).toBe(0);
});

test("CSV import: readings appear, importing again adds no copies", async ({ page }) => {
  await openApp(page);
  const text = csvFile(30);
  await importCsv(page, "Kitchen-ATC_A1B2C3-raw-20261128_120000.csv", text);
  await expect(page.locator("#histCount")).toContainText("30 readings");
  await importCsv(page, "Kitchen-ATC_A1B2C3-raw-20261128_120000.csv", text);
  await expect(page.locator("#histCount")).toContainText("30 readings");
});

test("CSV import of a file that doesn't name its sensor asks which one", async ({ page }) => {
  await openApp(page);
  await importCsv(page, "readings.csv", csvFile(5));
  await expect(page.locator("#dlgTitle")).toContainText("Sensor for readings.csv?");
  await page.locator("#dlgInput").fill("ATC_A1B2C3");
  await page.locator("#dlgOk").click();
  await expect(page.locator("#histCount")).toContainText("5 readings");
});

test("CSV export gives back the readings that were imported, in both formats", async ({ page }) => {
  await openApp(page);
  await importCsv(page, "Kitchen-ATC_A1B2C3-raw-20261128_120000.csv", csvFile(12));
  for (const [fmt, sep] of [["en", ","], ["hu", ";"]]) {
    await page.locator("#btnExport").click();
    await page.locator("#expLocale").selectOption(fmt);
    const dl = page.waitForEvent("download");
    await page.locator("#expOk").click();
    const file = await dl;
    await answer(page, "Was the file saved?");   // all readings of every sensor: counts as a backup
    const text = require("fs").readFileSync(await file.path(), "utf8");
    const lines = text.trim().split(/\r?\n/);
    expect(lines[0].split(sep)).toEqual(["timestamp", "utc_offset", "temperature_c", "humidity_pct", "battery_mv", "sensor_timestamp"]);
    expect(lines.length).toBe(13);
    expect(lines[1]).toContain(fmt === "en" ? "21.00" : "21,00");
  }
});

test("on an iPhone, CSV export hands the file to the share sheet", async ({ page }) => {
  await openApp(page, { shareSheet: true });
  await importCsv(page, "Kitchen-ATC_A1B2C3-raw-20261128_120000.csv", csvFile(7));
  await page.locator("#btnExport").click();
  await page.locator("#expOk").click();
  await expect.poll(() => page.evaluate(() => window.__shared.length)).toBe(1);
  const [files] = await page.evaluate(() => window.__shared);
  expect(files).toHaveLength(1);
  expect(files[0].name).toMatch(/ATC_A1B2C3.*\.csv$/);
  expect(files[0].text.trim().split(/\r?\n/)).toHaveLength(8);
  await expect(page.locator("#shareMsg")).toContainText("Shared 1 file");
});

test("backup and restore on another phone: readings, sensors and descriptions come back", async ({ browser }) => {
  const one = await browser.newPage();
  await openApp(one);
  await importCsv(one, "Kitchen-ATC_A1B2C3-raw-20261128_120000.csv", csvFile(25));
  await expect(one.locator("#histCount")).toContainText("25 readings");
  await showTab(one, "settings");
  const dl = one.waitForEvent("download");
  await one.locator("#btnBackup").click();
  const file = await dl;
  await answer(one, "Was the file saved?");
  const backup = require("fs").readFileSync(await file.path());

  const two = await browser.newPage();
  await openApp(two);
  await showTab(two, "settings");
  await two.locator("#fileBackup").setInputFiles({ name: "backup.json", mimeType: "application/json", buffer: backup });
  await answer(two, "Restore this backup?");
  await expect(two.locator("#dlgText")).toContainText("25 readings added");
  await answer(two, "Backup restored");
  await showTab(two, "history");
  await expect(two.locator("#histCount")).toContainText("25 readings");
});

test("a damaged backup file is refused with a message", async ({ page }) => {
  await openApp(page);
  await showTab(page, "settings");
  await page.locator("#fileBackup").setInputFiles({ name: "backup.json", mimeType: "application/json", buffer: Buffer.from("{not json") });
  await expect(page.locator("#dlgTitle")).toContainText("Can't restore this file");
});

test("deleting a sensor's readings from this phone asks first", async ({ page }) => {
  await openApp(page);
  await importCsv(page, "Kitchen-ATC_A1B2C3-raw-20261128_120000.csv", csvFile(10));
  await page.locator("#btnForget").click();
  await answer(page, "Forget the readings of", "cancel");
  await expect(page.locator("#histCount")).toContainText("10 readings");
  await page.locator("#btnForget").click();
  await answer(page, "Forget the readings of");
  await expect(page.locator("#noData")).toBeVisible();
});

test("stored readings survive a reload", async ({ page }) => {
  await openApp(page);
  await importCsv(page, "Kitchen-ATC_A1B2C3-raw-20261128_120000.csv", csvFile(8));
  await expect(page.locator("#histCount")).toContainText("8 readings");
  await page.reload();
  await showTab(page, "history");
  await expect(page.locator("#histCount")).toContainText("8 readings");
});
