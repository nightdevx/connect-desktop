import { app } from "electron";
import { join } from "node:path";
import { ScreenEngineManager } from "./manager";

// The app's one screen engine. Created on first use, so startup costs nothing
// until a share or a watch needs it; closed with the app (cleanupBeforeAppQuit),
// which also runs before an update installs, while the exe must not be running.

let engine: ScreenEngineManager | null = null;

// The shipped copy (electron-builder.yml, win.extraResources), or in
// development the one scripts/copy-ekran-engine.mjs writes.
const enginePath = (): string =>
  app.isPackaged
    ? join(process.resourcesPath, "ekran", "ekran-engine.exe")
    : join(app.getAppPath(), "native", "ekran-engine", "bin", "ekran-engine.exe");

/** The engine's supervisor; null off Windows, where there is no engine. */
export const getScreenEngine = (): ScreenEngineManager | null => {
  if (process.platform !== "win32") {
    return null;
  }
  engine ??= new ScreenEngineManager({
    command: enginePath(),
    args: ["--log-dir", join(app.getPath("logs"), "ekran-engine")],
  });
  return engine;
};

/** Closes the engine if one was started; a later getScreenEngine() makes a new one. */
export const disposeScreenEngine = (): Promise<void> => {
  const current = engine;
  engine = null;
  return current ? current.dispose() : Promise.resolve();
};
