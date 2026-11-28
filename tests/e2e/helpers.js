// Shared helpers for the browser tests: a fake Web Bluetooth with pvvx sensors, page set-up and dialogs.
const { expect } = require("@playwright/test");

// Runs in the page (before the app's own script): replaces navigator.bluetooth with fake sensors that
// answer like the pvvx firmware on characteristic 0x1F1F, and records what the app sends.
//   sensors: [{ name: "ATC_A1B2C3", n: 50 readings, every: 600 s, clockOffset: s the clock is off,
//              finish: false = never sends the end-of-transfer packet, lost: [record numbers left out],
//              silent: [commands it doesn't answer], unreachable: true = connecting fails,
//              drift: s its clock gained since the first reading, logsDuring: readings logged during the
//              download, dueIn: s until the next reading is logged (counted from the download) }]
// The test picks a sensor in the "Bluetooth picker" with fake.pick(page, name) before tapping Connect.
function installFakeBluetooth({ sensors }) {
  const uuid16 = n => `0000${n.toString(16).padStart(4, "0")}-0000-1000-8000-00805f9b34fb`;
  const norm = u => typeof u === "number" ? uuid16(u) : String(u).toLowerCase();
  const le16 = v => [v & 255, (v >> 8) & 255], le32 = v => [v & 255, (v >>> 8) & 255, (v >>> 16) & 255, (v >>> 24) & 255];
  const u32 = (d, i) => (d[i] | d[i + 1] << 8 | d[i + 2] << 16 | d[i + 3] << 24) >>> 0;
  const nowSec = () => Math.floor(Date.now() / 1000);
  const CFG = [88, 133, 16, 10, 6, 40, 4, 169, 49, 49, 0, 60];   // a real LYWSD03MMC config reply, after 0x55
  const state = window.__fake = { picks: [], sensors: {}, devices: {} };
  for (const spec of sensors) {
    const s = state.sensors[spec.name] = { sent: [], clockSet: null, erased: 0, connects: 0, cfg: CFG.slice(), btName: spec.name,
      offset: spec.clockOffset || 0, log: [] };
    const now = nowSec(), every = spec.every || 600, n = spec.n ?? 50, during = spec.logsDuring || 0;
    // Oldest first; the newest one minute ago. A drifting clock (drift: seconds fast now) gained its error
    // steadily since the first reading, which is when it was last set.
    const first = now - 60 - (n - 1) * every, sensorTime = t => t + (spec.drift ? spec.drift * (t - first) / (now - first) : 0);
    const reading = (t, i) => [Math.round(sensorTime(t)) + s.offset, 20 + (i % 10) / 4, 45 + (i % 7), 2990];
    for (let i = n - 1; i >= 0; i--) s.log.push(reading(now - 60 - i * every, i));
    if (spec.drift) s.offset += spec.drift;
    // Readings logged while the download runs: the newest `logsDuring` ones are only logged after it.
    s.later = during ? s.log.splice(s.log.length - during, during) : [];
    s.dumps = 0;
    const dev = new EventTarget(), chr = new EventTarget();
    dev.name = spec.name; dev.id = "fake-" + spec.name;
    chr.uuid = uuid16(0x1f1f); chr.properties = { read: true, write: true, notify: true };
    chr.value = null;
    // Notifications arrive one by one, in order, a moment after the write.
    let queue = Promise.resolve();
    const notify = bytes => { queue = queue.then(() => new Promise(r => setTimeout(() => {
      if (gatt.connected) { chr.value = new DataView(new Uint8Array(bytes).buffer); chr.dispatchEvent(new Event("characteristicvaluechanged")); }
      r(); }, 2))); };
    const ascii = t => [...t].map(c => c.charCodeAt(0));
    const handle = d => {
      s.sent.push([...d]);
      const c = d[0];
      if ((spec.silent || []).includes(c)) return;
      if (c === 0x55) { if (d.length > 1) s.cfg = [s.cfg[0], ...d.slice(1)]; notify([0x55, ...s.cfg]); }
      else if (c === 0x23 && d.length === 1) notify([0x23, ...le32(nowSec() + s.offset)]);
      else if (c === 0x23) { s.clockSet = u32(d, 1); s.offset = s.clockSet - nowSec(); notify([0x23, ...d.slice(1, 5)]); }
      else if (c === 0x35) {
        const want = d[1] | d[2] << 8;
        if (!s.dumps++ && spec.dueIn != null && s.log.length) {
          // The next reading is due `dueIn` seconds from now (sensor clock): move the log so it is, and log it then.
          const last = s.log[s.log.length - 1][0], shift = nowSec() + s.offset + spec.dueIn - every - last;
          s.log.forEach(r => r[0] += shift);
          setTimeout(() => s.log.push([last + shift + every, 22, 50, 2990]), spec.dueIn * 1000);
        }
        const recs = s.log.slice().reverse().slice(0, want);
        if (want > 1000 && s.later.length) setTimeout(() => s.log.push(...s.later.splice(0)), 50);   // logged meanwhile
        recs.forEach(([t, tc, h, mv], i) => {
          if (!(spec.lost || []).includes(i + 1))
            notify([0x35, ...le16(i + 1), ...le32(t), ...le16(Math.round(tc * 100) & 0xffff), ...le16(Math.round(h * 100)), ...le16(mv)]);
        });
        if (spec.finish !== false) notify([0x35]);   // short packet = end of the transfer
      }
      else if (c === 0x36) { s.erased++; s.log = []; notify([0x36, 0x00]); }
      else if (c === 0x01) { if (d.length > 1) s.btName = d[1] === 0 ? spec.name : String.fromCharCode(...d.slice(1)); notify([0x01, ...ascii(s.btName)]); }
    };
    const write = async data => { if (!gatt.connected) throw new DOMException("GATT Server is disconnected.", "NetworkError"); handle(new Uint8Array(data.buffer ? data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength) : data)); };
    chr.writeValue = chr.writeValueWithResponse = chr.writeValueWithoutResponse = write;
    chr.startNotifications = async () => chr;
    chr.stopNotifications = async () => chr;
    const svc = { uuid: uuid16(0x1f10), getCharacteristic: async u => { if (norm(u) === chr.uuid) return chr; throw new DOMException("No Characteristics matching UUID found.", "NotFoundError"); } };
    const server = {
      get connected() { return gatt.connected; },
      getPrimaryService: async u => { if (norm(u) === svc.uuid) return svc; throw new DOMException("No Services matching UUID found in Device.", "NotFoundError"); },
      getPrimaryServices: async () => [svc],
    };
    const gatt = {
      connected: false, device: dev,
      connect: async () => {
        if (spec.unreachable) throw new DOMException("Connection attempt failed.", "NetworkError");
        await new Promise(r => setTimeout(r, 20));
        gatt.connected = true; s.connects++; return server;
      },
      disconnect: () => { if (!gatt.connected) return; gatt.connected = false; setTimeout(() => dev.dispatchEvent(new Event("gattserverdisconnected")), 5); },
    };
    dev.gatt = gatt;
    state.devices[spec.name] = dev;
  }
  const bluetooth = {
    requestDevice: async () => {
      const name = state.picks.shift();
      if (!name) throw new DOMException("User cancelled the requestDevice() chooser.", "NotFoundError");
      return state.devices[name];
    },
    getAvailability: async () => true,
    addEventListener() {}, removeEventListener() {},
  };
  Object.defineProperty(Navigator.prototype, "bluetooth", { get: () => bluetooth, configurable: true });
}

// Sensor IDs as the app shows them, e.g. ATC_A1B2C3.
const SENSOR_A = "ATC_A1B2C3", SENSOR_B = "ATC_D4E5F6";

// Opens the app with an empty phone (no stored data), optionally with fake sensors, and fails the test on
// any script error.
async function openApp(page, { sensors, path = "./", noBluetooth = false, shareSheet = false } = {}) {
  const errors = [];
  page.on("pageerror", e => errors.push(String(e)));
  page.on("console", m => { if (m.type() === "error") errors.push(m.text()); });
  page.on("dialog", d => d.dismiss());   // no native dialogs are expected
  // The share sheet: none by default (files are downloaded, as on a computer), or a fake one like the
  // iPhone's that records the files it was given (window.__shared) - never the real one, which can't be answered.
  await page.addInitScript(withShare => {
    for (const k of ["share", "canShare"]) Object.defineProperty(Navigator.prototype, k, { value: undefined, configurable: true, writable: true });
    if (!withShare) return;
    window.__shared = [];
    Navigator.prototype.canShare = () => true;
    Navigator.prototype.share = async data => { window.__shared.push(await Promise.all((data.files || []).map(async f => ({ name: f.name, text: await f.text() })))); };
  }, !!shareSheet);
  if (sensors) await page.addInitScript(installFakeBluetooth, { sensors });
  else if (noBluetooth) await page.addInitScript(() => Object.defineProperty(Navigator.prototype, "bluetooth", { get: () => undefined, configurable: true }));
  await page.goto(path);
  await expect(page.locator("#appVersionTop")).toContainText("20");
  return errors;
}

// The app's own dialog (#dlg): checks its title, then taps a button ("ok" or "cancel").
async function answer(page, titleText, button = "ok") {
  const dlg = page.locator("#dlg");
  await expect(dlg).toBeVisible();
  if (titleText) await expect(page.locator("#dlgTitle")).toContainText(titleText);
  const title = await page.locator("#dlgTitle").textContent();
  await page.locator(button === "ok" ? "#dlgOk" : "#dlgCancel").click();
  // Closed - or already the next question.
  await expect.poll(() => page.evaluate(t => !document.getElementById("dlg").open || document.getElementById("dlgTitle").textContent !== t, title)).toBe(true);
}

const fake = {
  pick: (page, name) => page.evaluate(n => window.__fake.picks.push(n), name),
  sensor: (page, name) => page.evaluate(n => { const s = window.__fake.sensors[n]; return Object.assign({}, s, { cmds: s.sent.map(d => d[0]), log: s.log.length }); }, name),
};

async function showTab(page, tab) {
  await page.locator(`#tabs button[data-go="${tab}"]`).click();
  await expect(page.locator("body")).toHaveAttribute("data-tab", tab);
}

// Connects to a fake sensor through the Sensor tab, like a user picking it in the Bluetooth picker.
async function connect(page, name) {
  await showTab(page, "single");
  await fake.pick(page, name);
  await page.locator("#btnConnect").click();
  await expect(page.locator("#connStatus")).toContainText("Connected to", { timeout: 20_000 });
}

// A CSV file as the app exports it (comma format), with `n` readings 10 minutes apart ending now.
function csvFile(n = 30, { start = Math.floor(Date.now() / 1000) - n * 600 } = {}) {
  const lines = ["timestamp,utc_offset,temperature_c,humidity_pct,battery_mv"];
  for (let i = 0; i < n; i++) {
    const t = new Date((start + i * 600) * 1000);
    const p = v => String(v).padStart(2, "0");
    lines.push(`${t.getUTCFullYear()}-${p(t.getUTCMonth() + 1)}-${p(t.getUTCDate())} ${p(t.getUTCHours())}:${p(t.getUTCMinutes())}:${p(t.getUTCSeconds())},+00:00,${(21 + i / 100).toFixed(2)},${(50 + i / 10).toFixed(2)},3000`);
  }
  return lines.join("\r\n") + "\r\n";
}

// Exports every reading of every sensor as CSV (comma format) and returns the rows as
// [{ t: unix time, sensorT: the sensor's own time (unix), temp, hum, mv }].
async function exportCsv(page) {
  await showTab(page, "history");
  await page.locator("#btnExport").click();
  await page.locator("#expLocale").selectOption("en");
  await page.locator("#expZip").evaluate(e => { if (e.checked) e.click(); });
  const dl = page.waitForEvent("download");
  await page.locator("#expOk").click();
  const file = await dl;
  if (await page.locator("#dlg").evaluate(d => d.open)) await answer(page, "saved?");
  const text = require("fs").readFileSync(await file.path(), "utf8");
  const unix = s => s ? Date.parse(s.replace(" ", "T") + "Z") / 1000 : null;
  return text.trim().split(/\r?\n/).slice(1).map(l => {
    const [ts, off, temp, hum, mv, sts] = l.split(",");
    const o = (off[0] === "-" ? -1 : 1) * (+off.slice(1, 3) * 3600 + +off.slice(4, 6) * 60);
    const t = unix(ts) - o;
    return { t, sensorT: sts ? unix(sts) - o : t, temp: +temp, hum: +hum, mv: +mv };   // empty = the same time
  });
}

// Puts data in this browser's storage as an older version of the app left it, before the app opens:
// localStorage entries ({ key: value }) and IndexedDB history records ([{ dev, samples }]).
async function seedStorage(page, { local = {}, history = [] }) {
  await page.goto("/__blank");
  await page.evaluate(async ({ local, history }) => {
    for (const [k, v] of Object.entries(local)) localStorage.setItem(k, JSON.stringify(v));
    const db = await new Promise((res, rej) => { const r = indexedDB.open("atc_history", 1);
      r.onupgradeneeded = () => r.result.createObjectStore("history", { keyPath: "dev" }); r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); });
    await new Promise((res, rej) => { const tx = db.transaction("history", "readwrite");
      for (const h of history) tx.objectStore("history").put(h); tx.oncomplete = res; tx.onerror = () => rej(tx.error); });
    db.close();
  }, { local, history });
}

module.exports = { installFakeBluetooth, openApp, answer, fake, showTab, connect, csvFile, exportCsv, seedStorage, SENSOR_A, SENSOR_B };
