import { app } from "electron";
import { existsSync } from "node:fs";
import { release } from "node:os";
import { join } from "node:path";
import { ScreenFeature, parseWindowsBuild, setScreenFeature } from "./feature";
import { ScreenEngineManager } from "./manager";

// The app's one screen engine. Created on first use, so startup costs nothing
// until a share or a watch needs it; closed with the app (cleanupBeforeAppQuit),
// which also runs before an update installs, while the exe must not be running.

let engine: ScreenEngineManager | null = null;
// Set once the app is quitting or installing an update: an IPC call in that
// gap must not spawn a new engine the installer then finds running.
let closing = false;

// The shipped copy (electron-builder.yml, win.extraResources), or in
// development the one scripts/copy-ekran-engine.mjs writes.
const enginePath = (): string =>
  app.isPackaged
    ? join(process.resourcesPath, "ekran", "ekran-engine.exe")
    : join(app.getAppPath(), "native", "ekran-engine", "bin", "ekran-engine.exe");

/** The engine's supervisor; null off Windows, where there is no engine. */
export const getScreenEngine = (): ScreenEngineManager | null => {
  if (process.platform !== "win32" || closing) {
    return null;
  }
  engine ??= new ScreenEngineManager({
    command: enginePath(),
    // Unpackaged, the page comes from the Vite dev server, whose origin the
    // engine's frame channel refuses unless told (a packaged page is file://).
    args: ["--log-dir", join(app.getPath("logs"), "ekran-engine"), ...(app.isPackaged ? [] : ["--dev-origins"])],
  });
  screenFeature.watch(engine);
  return engine;
};

/** On quit or update: closes the engine for good; getScreenEngine() answers null from now on. */
export const closeScreenEngineForQuit = (): Promise<void> => {
  closing = true;
  return disposeScreenEngine();
};

/** Closes the engine if one was started; a later getScreenEngine() makes a new one. */
export const disposeScreenEngine = (): Promise<void> => {
  const current = engine;
  engine = null;
  return current ? current.dispose() : Promise.resolve();
};

/** Whether this client says `ekran-share`, decided by the probe below. */
export const screenFeature = new ScreenFeature({
  getEngine: getScreenEngine,
  disposeEngine: disposeScreenEngine,
  windowsBuild: () => parseWindowsBuild(release()),
  engineInstalled: () => existsSync(enginePath()),
});
setScreenFeature(screenFeature);

// The probe is not on the startup path: it runs once per app run, a while
// after the main window is ready, and closes the engine again.
const PROBE_DELAY_MS = 10_000;
let probeScheduled = false;

export const scheduleCapabilityProbe = (): void => {
  if (probeScheduled) {
    return;
  }
  probeScheduled = true;
  setTimeout(() => void screenFeature.probe(), PROBE_DELAY_MS).unref();
};
