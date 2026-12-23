import { app } from "electron";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { voiceEngineLink } from "./link";
import { VoiceEngine, setVoiceEngine } from "./voice-engine";

// The app's one voice engine. Off unless the switch is on, the engine's exe is
// installed and its room commands exist: until then nothing starts, nothing is
// announced and entering a room waits for nothing.

let engine: VoiceEngine | null = null;
let closing = false;

const enginePath = (): string =>
  app.isPackaged
    ? join(process.resourcesPath, "ses", "ses-engine.exe")
    : join(app.getAppPath(), "native", "ses-engine", "bin", "ses-engine.exe");

/** Once the window is ready; a second call does nothing. */
export const startVoiceEngine = (onAvailabilityChange: () => void): void => {
  if (engine || closing || !voiceEngineLink) {
    return;
  }
  if (process.platform !== "win32" || process.env.CT_VOICE_ENGINE !== "1" || !existsSync(enginePath())) {
    return;
  }
  engine = new VoiceEngine(voiceEngineLink, { command: enginePath() });
  engine.onAvailabilityChange(onAvailabilityChange);
  setVoiceEngine(engine);
  engine.start();
};

/** On quit or update, while the exe must not be running. */
export const closeVoiceEngineForQuit = (): Promise<void> => {
  closing = true;
  return engine?.dispose() ?? Promise.resolve();
};
