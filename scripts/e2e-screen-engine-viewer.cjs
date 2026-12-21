// Hidden E2E for the engine share viewer: renders_60fps_interval_p99_le_25ms.
//
// A hidden, offscreen window runs scripts/e2e-screen-engine-viewer.page.ts: a
// 1080p60 H.264 stream made with WebCodecs goes through the real viewer session
// (VideoDecoder, MediaStreamTrackGenerator, <video>) at 60 fps, and the
// interval between presented pictures (requestVideoFrameCallback) must have a
// p99 of at most 25 ms, with at least 90 % of the frames presented.
//
//   env -u ELECTRON_RUN_AS_NODE NODE_OPTIONS=--max-old-space-size=4096 \
//     node_modules/.bin/electron scripts/e2e-screen-engine-viewer.cjs --mute-audio
//
// On demand, not in `check`: it needs a real Electron and GPU. The window is
// never shown and plays no sound.

const fs = require("node:fs");
const path = require("node:path");
const { app, BrowserWindow } = require("electron");

const ROOT = path.join(__dirname, "..");
const WORK = path.join(ROOT, "node_modules", ".cache", "ct-screen-engine-viewer-e2e");
const P99_LIMIT_MS = 25;
const FRAMES = 660;
const WARMUP = 60;

fs.mkdirSync(WORK, { recursive: true });
app.setPath("userData", path.join(WORK, "profile"));
app.commandLine.appendSwitch("mute-audio");

const buildPage = async () => {
  const { build } = await import("vite");
  const outDir = path.join(WORK, "page");
  await build({
    root: ROOT,
    logLevel: "error",
    configFile: false,
    resolve: { alias: { "@shared": path.join(ROOT, "src/shared") } },
    build: {
      outDir,
      emptyOutDir: true,
      lib: {
        entry: path.join(__dirname, "e2e-screen-engine-viewer.page.ts"),
        name: "e2e",
        formats: ["iife"],
        fileName: () => "page.js",
      },
    },
  });
  const html = path.join(outDir, "index.html");
  fs.writeFileSync(html, `<!doctype html><html><body><script src="page.js"></script></body></html>`);
  return html;
};

const main = async () => {
  const html = await buildPage();
  await app.whenReady();
  const win = new BrowserWindow({
    show: false,
    width: 1920,
    height: 1080,
    webPreferences: { offscreen: true, backgroundThrottling: false, sandbox: true, contextIsolation: true },
  });
  win.webContents.setAudioMuted(true);
  win.webContents.setFrameRate(60);
  await win.loadFile(html);
  const result = await win.webContents.executeJavaScript("window.__e2e", true);
  win.destroy();

  console.log(JSON.stringify(result));
  if (result.error) {
    throw new Error(result.error);
  }
  const minPresented = Math.floor(FRAMES * 0.9);
  if (result.presented < minPresented) {
    throw new Error(`presented ${result.presented} of ${FRAMES} frames (want >= ${minPresented})`);
  }
  if (!(result.p99Ms <= P99_LIMIT_MS)) {
    throw new Error(`frame interval p99 ${result.p99Ms.toFixed(1)} ms > ${P99_LIMIT_MS} ms (after ${WARMUP} warm-up frames)`);
  }
  console.log("  ok  renders_60fps_interval_p99_le_25ms");
};

main().then(
  () => app.exit(0),
  (error) => {
    console.error(error.stack || error);
    app.exit(1);
  },
);
