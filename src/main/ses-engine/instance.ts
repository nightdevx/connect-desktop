import { app } from "electron";
import { existsSync } from "node:fs";
import { join } from "node:path";
import type { VoiceBridgeEvent } from "../../shared/voice-engine-bridge";
import { setPageSoundPipe } from "./page-sound";
import { requestMediaSession } from "./request-session";
import { VoiceControl } from "./voice-control";
import { setVoiceEngine } from "./voice-engine";

// The app's one voice engine: it starts with the window and idles until a room
// needs it. Which rooms do is the server's choice. Only a Windows build with the
// engine's exe in it has one: elsewhere nothing starts, nothing is announced and
// entering a room waits for nothing.

let control: VoiceControl | null = null;
let closing = false;
let emit: (event: VoiceBridgeEvent) => void = () => undefined;

/** An environment variable for tests; a packaged app ignores them. */
const testSetting = (name: string): string | undefined =>
  app.isPackaged ? undefined : process.env[name] || undefined;

const enginePath = (): string =>
  app.isPackaged
    ? join(process.resourcesPath, "ses", "ses-engine.exe")
    : (testSetting("CT_VOICE_ENGINE_EXE") ??
      join(app.getAppPath(), "native", "ses-engine", "bin", "ses-engine.exe"));

// Files instead of the sound devices, for tests that must not make a sound.
const engineArgs = (): string[] => {
  const microphone = testSetting("CT_VOICE_MIC_FILE");
  const speaker = testSetting("CT_VOICE_SPEAKER_FILE");
  return [
    ...(microphone ? ["--mic-file", microphone] : []),
    ...(speaker ? ["--speaker-file", speaker] : []),
  ];
};

/** Null while there is no voice engine: LiveKit then carries every room's voice. */
export const getVoiceControl = (): VoiceControl | null => control;

/** Where the engine's events for the page go; also those of an engine started later. */
export const setVoiceEventListener = (listener: (event: VoiceBridgeEvent) => void): void => {
  emit = listener;
};

/** Once the window is ready; a second call does nothing. */
export const startVoiceEngine = (onAvailabilityChange: () => void): void => {
  if (control || closing) {
    return;
  }
  if (process.platform !== "win32" || !existsSync(enginePath())) {
    return;
  }
  control = new VoiceControl({
    engine: { command: enginePath(), args: engineArgs() },
    requestTicket: async (room) => {
      const session = await requestMediaSession(room);
      return session.voiceProvider === "ses" ? session : null;
    },
    emit: (event) => emit(event),
    echoFile: join(app.getPath("userData"), "voice-echo.json"),
  });
  control.engine.onAvailabilityChange(onAvailabilityChange);
  control.engine.onSoundPipe(setPageSoundPipe);
  setVoiceEngine(control.engine);
  control.engine.start();
};

/** On quit or update, while the exe must not be running. */
export const closeVoiceEngineForQuit = (): Promise<void> => {
  closing = true;
  return control?.dispose() ?? Promise.resolve();
};
