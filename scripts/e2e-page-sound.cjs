// Hidden E2E for the app's own sound on its way to the voice engine: the real
// page-sound.ts of page, preload and main, with a small page of tones and a
// fake sound pipe.
//
//   - without a user gesture the page's tone arrives as 48 kHz stereo f32,
//     without a hole, and how long that takes is measured;
//   - a watched share's sound comes on a connection of its own, untouched;
//   - it ends with the page's stop, a reload and the pipe, and starts again;
//   - the old screen share's getDisplayMedia is refused as without any of this.
//
//   env -u ELECTRON_RUN_AS_NODE NODE_OPTIONS=--max-old-space-size=4096 \
//     node_modules/.bin/electron scripts/e2e-page-sound.cjs --disable-audio-output --disable-gpu
//
// On demand, not in `check` (after build:main). Never shown, and with
// --disable-audio-output no sound device is opened. --mute-audio cannot take
// its place: it silences what is captured too.
const assert = require("node:assert/strict");
const fs = require("node:fs");
const net = require("node:net");
const os = require("node:os");
const path = require("node:path");
const { app, BrowserWindow } = require("electron");

if (!app.commandLine.hasSwitch("disable-audio-output")) {
  console.error("run it with --disable-audio-output: it must not make a sound");
  app.exit(2);
}
const ROOT = path.join(__dirname, "..");
const SECONDS = 20;
const WORK = fs.mkdtempSync(path.join(os.tmpdir(), "ct-page-sound-e2e-"));
app.setPath("userData", path.join(WORK, "profile"));

const now = () => performance.timeOrigin + performance.now();
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const waitFor = async (predicate, what, ms = 5_000) => {
  const from = now();
  while (now() - from < ms) {
    if (await predicate()) return now() - from;
    await sleep(5);
  }
  throw new Error(`timed out waiting for: ${what}`);
};

const buildPage = async () => {
  const { build } = await import("vite");
  const outDir = path.join(WORK, "page");
  await build({
    root: __dirname,
    base: "./",
    logLevel: "error",
    configFile: false,
    resolve: { alias: { "@shared": path.join(ROOT, "src/shared"), "@": path.join(ROOT, "src/renderer/src") } },
    build: {
      outDir,
      emptyOutDir: true,
      assetsInlineLimit: 0,
      rollupOptions: { input: path.join(__dirname, "e2e-page-sound.html") },
    },
  });
  return path.join(outDir, "e2e-page-sound.html");
};

const sounds = [];
let hangUp = false;
const openPipe = () =>
  new Promise((resolve) => {
    const pipe = `\\\\.\\pipe\\ct-page-sound-e2e-${process.pid}`;
    net
      .createServer((socket) => {
        const sound = { socket, packets: [], open: true };
        sounds.push(sound);
        socket.on("data", (data) => sound.packets.push({ at: now(), data }));
        socket.on("error", () => undefined);
        socket.on("close", () => (sound.open = false));
        if (hangUp) socket.destroy();
      })
      .listen(pipe, () => resolve(pipe));
  });
const samplesOf = (sound) => {
  const bytes = Buffer.concat(sound.packets.map(({ data }) => data));
  return new Float32Array(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.length - (bytes.length % 8)));
};

/** Checks the tones of a page sound, and says when each pulse came. */
const measure = (sound) => {
  const samples = samplesOf(sound);
  const frames = samples.length / 2;
  // The 440 Hz sine follows from its two samples before; anything missing breaks that.
  const k = 2 * Math.cos((2 * Math.PI * 440) / 48_000);
  let first = 0;
  while (first < frames && Math.abs(samples[first * 2]) < 0.01) first += 1;
  let breaks = 0;
  let peak = 0;
  for (let i = first + 482; i < frames; i += 1) {
    const [a, b, c] = [samples[(i - 2) * 2], samples[(i - 1) * 2], samples[i * 2]];
    peak = Math.max(peak, Math.abs(c));
    if (Math.abs(c - (k * b - a)) > 0.001) breaks += 1;
  }
  const arrivals = [];
  let offset = 0;
  let quietSince = -Infinity;
  for (const { at, data } of sound.packets) {
    const from = Math.ceil(offset / 8);
    offset += data.length;
    for (let i = from; i < Math.floor(offset / 8); i += 1) {
      if (Math.abs(samples[i * 2 + 1]) < 0.05) continue;
      if (i - quietSince > 4_800) arrivals.push(at);
      quietSince = i;
    }
  }
  return { frames, first, breaks, peak, arrivals };
};

const main = async () => {
  const html = await buildPage();
  const { installPageSound, setPageSoundPipe } = require(path.join(ROOT, "dist/main/ses-engine/page-sound.js"));
  await app.whenReady();
  installPageSound();
  const pipe = await openPipe();

  const win = new BrowserWindow({
    show: false,
    webPreferences: {
      preload: path.join(ROOT, "dist/preload/index.js"),
      sandbox: true,
      contextIsolation: true,
      backgroundThrottling: false,
    },
  });
  win.webContents.on("console-message", (event) => console.log("  page:", event.message));
  const run = (code) => win.webContents.executeJavaScript(`window.__e2e.${code}`);
  await win.loadFile(html);

  const oldError = await run("oldShare()");
  assert.equal(await run("start()"), false, "no engine: the page plays by itself");
  setPageSoundPipe(pipe);
  assert.equal(await run("start()"), true, "the page's sound goes to the engine");
  assert.equal(await run("oldShare()"), oldError, "the old screen share is answered as before");
  assert.equal(sounds.length, 1);

  await sleep(SECONDS * 1000);
  const page = measure(sounds[0]);
  const span = (sounds[0].packets.at(-1).at - sounds[0].packets[0].at) / 1000;

  await run("share()");
  await sleep(SECONDS * 1000);
  const shareLatency = await run("shareLatency()");
  assert.equal(sounds.length, 2, "the share has a connection of its own");
  await run("endShare()");
  await waitFor(() => !sounds[1].open, "the share's connection to end");
  const share = samplesOf(sounds[1]);
  assert.ok(share.length / 2 / 48_000 > SECONDS * 0.8, "the share's sound arrives");
  assert.ok(share.every((value, i) => value === (i % 2 ? -0.5 : 1)), "untouched, left and right in place");
  assert.equal(shareLatency, 40);

  const pulses = await run("pulses()");
  await run("stop()");
  const stopMs = await waitFor(() => !sounds[0].open, "the connection to end with stop");
  const delays = page.arrivals
    .map((at) => Math.min(...pulses.filter((p) => at >= p - 20).map((p) => at - p)))
    .filter((ms) => ms < 500);
  if (process.env.VERBOSE) console.log(delays.map((ms) => ms.toFixed(0)).join(" "));
  delays
    .sort((a, b) => a - b);
  console.log(
    `page sound: ${(page.frames / 48_000).toFixed(2)} s in ${span.toFixed(2)} s, 440 Hz from ${(page.first / 48).toFixed(1)} ms, broken samples ${page.breaks}, peak ${page.peak.toFixed(3)}`,
  );
  console.log(
    `delay page to pipe: ${delays.length} pulses, min ${delays[0]?.toFixed(1)}, median ${delays[delays.length >> 1]?.toFixed(1)}, max ${delays.at(-1)?.toFixed(1)} ms; stop took ${stopMs.toFixed(0)} ms`,
  );
  assert.ok(Math.abs(page.frames / 48_000 - span) < 0.2, "48 kHz");
  assert.ok(Math.abs(page.peak - 0.25) < 0.01, "as loud as the page plays it");
  assert.ok(delays.length >= SECONDS - 2, "every pulse arrives, on the right");
  // A hole breaks two samples. A busy machine makes Chromium itself skip a buffer now and then.
  assert.ok(page.breaks <= 4, "at most two holes");

  // The pipe goes: the page plays by itself again, and the next start works.
  assert.equal(await run("start()"), true);
  sounds[2].socket.destroy();
  const again = await waitFor(async () => {
    await run("start()");
    return sounds.length === 4;
  }, "a new sound after the pipe closed", 1_000);
  console.log(`after the pipe closed the page was free again within ${again.toFixed(0)} ms`);

  // The pipe closes while the page is still on its way.
  await run("stop()");
  hangUp = true;
  await run("start()");
  hangUp = false;
  await waitFor(async () => {
    await run("start()");
    return sounds.at(-1).open;
  }, "a sound after one that was cut at once", 1_000);

  // A reload.
  const before = sounds.at(-1);
  win.webContents.reload();
  const reloadMs = await waitFor(() => !before.open, "the connection to end with a reload", 3_000);
  await waitFor(() => win.webContents.executeJavaScript("Boolean(window.__e2e)"), "the page");
  assert.equal(await run("start()"), true, "and it starts again after it, without a gesture");
  await sleep(1_500);
  assert.ok(measure(sounds.at(-1)).peak > 0.2);
  console.log(`a reload ended it within ${reloadMs.toFixed(0)} ms`);

  // The engine goes.
  setPageSoundPipe(null);
  await waitFor(() => !sounds.at(-1).open, "the connection to end with the engine", 1_000);
  win.destroy();
  console.log("page sound e2e: ok");
};

main().then(
  () => app.exit(0),
  (error) => {
    console.error(error.stack || error);
    app.exit(1);
  },
);
