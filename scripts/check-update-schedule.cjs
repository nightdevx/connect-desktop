#!/usr/bin/env node
// Acceptance check for when the app looks for a new version.
//
// The owner's decision (2026-12-30): every five minutes, tray included. It
// replaces the once-a-day rule of 2026-11-27 (plan F4.7).
// What must hold:
//
//   ON START     a check runs 15 s after every start, whenever the last one was.
//   EVERY 5 MIN  one interval of five minutes checks again.
//   STILL FAST   a mandatory update known from an earlier run, or the server's
//                minimum version, checks at once.
//   MANUAL       the "check now" button checks any time.
//   DOWNLOADING  a check leaves a running download alone.
//   READY STAYS  an update that is ready stays ready on screen while a check
//                runs, finds the same version or fails; a newer version and a
//                minimum version raised meanwhile still get through.
//   QUIET        a five-minute check that fails sends no error message; one the
//                user started does.
//   UP TO DATE   no found version is reported when the feed has nothing newer.
//
// Needs dist/ (build main first).
//   node scripts/check-update-schedule.cjs

const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const Module = require("node:module");

const projectRoot = path.join(__dirname, "..");
const FIVE_MINUTES = 5 * 60 * 1000;

const main = async () => {
  const userData = fs.mkdtempSync(path.join(os.tmpdir(), "ct-update-"));
  let updater;
  let checks = 0;
  // The phase on screen while each check of the last `fire` was running.
  let during = [];
  let handlers = {};
  let sent = [];
  const appWindow = { isDestroyed: () => false, webContents: { send: (_channel, event) => sent.push(event.type) } };
  // What the feed answers: electron-updater reports it through its events.
  let answer = () => {};
  const emit = (name, value) => handlers[name]?.(value);
  const stubUpdater = {
    on(name, fn) { handlers[name] = fn; return stubUpdater; },
    removeAllListeners() {},
    checkForUpdates: async () => {
      checks += 1;
      emit("checking-for-update");
      during.push(updater.getSnapshot().phase);
      await answer();
    },
    downloadUpdate: async () => {},
    quitAndInstall() {},
  };
  const realLoad = Module._load;
  Module._load = function load(request, ...rest) {
    if (request === "electron-updater") return { autoUpdater: stubUpdater };
    if (request === "electron") {
      return new Proxy({}, {
        get: (_t, key) => {
          if (key === "app") return { isPackaged: true, getPath: () => userData, getVersion: () => "0.3.7", on() {}, quit() {} };
          if (key === "BrowserWindow") return { getAllWindows: () => [appWindow] };
          if (key === "__esModule") return false;
          return new Proxy(function stub() {}, { get: () => () => undefined });
        },
      });
    }
    return realLoad.call(this, request, ...rest);
  };

  // A start of the app with its timers captured. Files in userData survive it
  // only when `keep` is set, as over a restart.
  const updaterPath = path.join(projectRoot, "dist/main/update/modular-updater.js");
  const start = ({ minimum, keep = false, platform = "win32" } = {}) => {
    if (!keep) for (const name of fs.readdirSync(userData)) fs.rmSync(path.join(userData, name), { force: true, recursive: true });
    if (minimum) fs.writeFileSync(path.join(userData, "update-gate.json"), JSON.stringify({ minimumVersion: minimum }));
    delete require.cache[require.resolve(updaterPath)];
    handlers = {};
    answer = () => {};
    checks = 0;
    const timeouts = [];
    const intervals = [];
    const realTimeout = global.setTimeout;
    const realInterval = global.setInterval;
    const realPlatform = Object.getOwnPropertyDescriptor(process, "platform");
    global.setTimeout = (fn, ms) => { timeouts.push({ fn, ms }); return { unref() {}, ref() {} }; };
    global.setInterval = (fn, ms) => { intervals.push({ fn, ms }); return { unref() {}, ref() {} }; };
    Object.defineProperty(process, "platform", { ...realPlatform, value: platform });
    try {
      updater = new (require(updaterPath).ModularUpdater)({ beforeInstall: async () => {} });
      updater.initialize();
    } finally {
      global.setTimeout = realTimeout;
      global.setInterval = realInterval;
      Object.defineProperty(process, "platform", realPlatform);
    }
    return { timeouts, intervals };
  };
  const settle = async () => {
    for (let i = 0; i < 3; i += 1) await new Promise((r) => setImmediate(r));
  };
  const fire = async (timers) => {
    during = [];
    sent = [];
    for (const t of timers) t.fn();
    await settle();
  };
  const phase = () => updater.getSnapshot().phase;
  const release = (version, minimumVersion) => ({ version, ...(minimumVersion ? { vendor: { minimumVersion } } : {}) });
  const offline = () => { throw new Error("offline"); };

  // ON START, EVERY 5 MIN, MANUAL; a restart right after it changes nothing.
  for (const keep of [false, true]) {
    const name = keep ? "restart" : "first start";
    const { timeouts, intervals } = start({ keep });
    assert.deepEqual(timeouts.map((t) => t.ms), [15_000], `ON START: ${name}`);
    assert.deepEqual(intervals.map((t) => t.ms), [FIVE_MINUTES], `EVERY 5 MIN: ${name}`);
    await fire(timeouts);
    assert.equal(checks, 1, `ON START: ${name} must check once`);
    await fire(intervals);
    await fire(intervals);
    assert.equal(checks, 3, "EVERY 5 MIN: every tick must check");
    await updater.checkForUpdates();
    assert.equal(checks, 4, "MANUAL: the check-now button must check");
  }

  // STILL FAST.
  assert.deepEqual(start({ minimum: "9.9.9" }).timeouts.map((t) => t.ms), [0], "STILL FAST: a known mandatory update must check at once");
  start();
  updater.requireMinimumVersion("9.9.9");
  await settle();
  assert.equal(checks, 1, "STILL FAST: the server's minimum version must check at once");

  // DOWNLOADING: neither before the first progress nor after it.
  let { intervals } = start();
  emit("update-available", release("0.4.0"));
  await fire(intervals);
  emit("download-progress", { percent: 40 });
  await fire(intervals);
  assert.equal(checks, 0, "DOWNLOADING: a tick must not check during a download");
  assert.equal(phase(), "downloading");

  // READY STAYS.
  emit("update-downloaded", release("0.4.0"));
  answer = () => emit("update-available", release("0.4.0"));
  await fire(intervals);
  assert.deepEqual([...during, phase()], ["downloaded", "downloaded"], "READY STAYS: the same version again");
  answer = offline;
  await fire(intervals);
  assert.deepEqual([...during, phase()], ["downloaded", "downloaded"], "READY STAYS: a check that fails");
  assert.equal(updater.getSnapshot().mandatory, false);
  answer = () => emit("update-available", release("0.4.0", "0.4.0"));
  await fire(intervals);
  assert.deepEqual([phase(), updater.getSnapshot().mandatory], ["downloaded", true], "READY STAYS: a raised minimum version must lock");
  answer = () => emit("update-available", release("0.5.0"));
  await fire(intervals);
  assert.deepEqual([phase(), updater.getSnapshot().nextVersion], ["available", "0.5.0"], "READY STAYS: a newer version must be fetched");

  // With none ready a failed check shows as before, and the next tick tries again.
  ({ intervals } = start());
  // electron-updater reports a failed check twice: its event, then the rejection.
  answer = () => { const error = new Error("offline"); emit("error", error); throw error; };
  await fire(intervals);
  assert.deepEqual([...during, phase()], ["checking", "error"]);
  assert.ok(!sent.includes("update-error"), "QUIET: a five-minute check must not send an error message");
  await updater.checkForUpdates();
  assert.equal(sent.filter((type) => type === "update-error").length, 1, "QUIET: a check the user started must report its error, once");
  answer = () => emit("update-not-available", release("0.3.7"));
  await fire(intervals);
  assert.equal(phase(), "not-available");
  assert.equal(updater.getSnapshot().nextVersion, null, "UP TO DATE: the running version is not a found update");

  // macOS downloads by hand: there a found version is the ready one.
  ({ intervals } = start({ platform: "darwin" }));
  emit("update-available", release("0.4.0"));
  answer = offline;
  await fire(intervals);
  assert.equal(checks, 1, "macOS: a tick must check while a version waits to be downloaded by hand");
  assert.deepEqual([...during, phase()], ["available", "available"], "READY STAYS: macOS");

  Module._load = realLoad;
  fs.rmSync(userData, { recursive: true, force: true });
  console.log("update-schedule check passed (15 s after start, then every 5 minutes; a download and a ready update are left alone)");
};

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
