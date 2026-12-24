import type { VoiceEnginePreferences } from "@/features/voice";
import type {
  SetDevicesCommand,
  SetProcessingCommand,
  VoiceDevice,
  VoiceDevicesEvent,
} from "@shared/voice-engine-protocol";
import type { AudioPreferences } from "./components/settings/settings-main-panel-types";

// What the voice engine adds to the audio preferences. The browser's own
// choices stay beside it and are kept in step: calls and rooms that LiveKit
// carries, the notification cues and the test tone still go by them.

export const DEFAULT_VOICE_ENGINE_PREFERENCES: VoiceEnginePreferences = {
  inputDeviceId: null,
  outputDeviceId: null,
  echo: "auto",
  windowsProcessing: [],
};

export type AudioDirection = "input" | "output";
type BrowserDevice = Pick<MediaDeviceInfo, "deviceId" | "label">;
type EngineDevices = Pick<VoiceDevicesEvent, "inputs" | "outputs">;

const readId = (value: unknown): string | null =>
  typeof value === "string" && value.trim().length > 0 ? value : null;

/** Undefined until the engine was first available on this machine. */
export const readVoiceEnginePreferences = (value: unknown): VoiceEnginePreferences | undefined => {
  if (typeof value !== "object" || value === null) {
    return undefined;
  }
  const stored = value as Partial<Record<keyof VoiceEnginePreferences, unknown>>;
  return {
    inputDeviceId: readId(stored.inputDeviceId),
    outputDeviceId: readId(stored.outputDeviceId),
    echo: stored.echo === "always" || stored.echo === "off" ? stored.echo : "auto",
    windowsProcessing: Array.isArray(stored.windowsProcessing)
      ? stored.windowsProcessing.filter((id): id is string => readId(id) !== null)
      : [],
  };
};

export const enginePreferencesOf = (preferences: AudioPreferences): VoiceEnginePreferences =>
  preferences.engine ?? DEFAULT_VOICE_ENGINE_PREFERENCES;

// Chromium adds "(046d:0a4d)" to a USB device's Windows name and "(Bluetooth)"
// to a Bluetooth one's.
const plainName = (label: string): string =>
  label
    .replace(/\s*\((?:[0-9a-f]{4}:[0-9a-f]{4}|bluetooth)\)$/i, "")
    .trim()
    .toLowerCase();

/** The one device with that name; null when there is none, or two of a kind. */
const byName = <T>(name: string, devices: readonly T[], nameOf: (device: T) => string): T | null => {
  const matches = devices.filter((device) => plainName(nameOf(device)) === plainName(name));
  return name && matches.length === 1 ? matches[0] : null;
};

const isVirtual = (deviceId: string): boolean =>
  deviceId === "default" || deviceId === "communications";

/**
 * The engine's preferences on its first use: the devices picked in the browser
 * found by name. `lost`: where a picked one was not found, so it is the system's now.
 */
export const migrateToVoiceEngine = (
  preferences: AudioPreferences,
  browserInputs: readonly BrowserDevice[],
  browserOutputs: readonly BrowserDevice[],
  devices: EngineDevices,
): { engine: VoiceEnginePreferences; lost: AudioDirection[] } => {
  const lost: AudioDirection[] = [];
  const match = (
    direction: AudioDirection,
    selectedId: string | null,
    browserDevices: readonly BrowserDevice[],
    engineDevices: readonly VoiceDevice[],
  ): string | null => {
    if (!selectedId || isVirtual(selectedId)) {
      return null;
    }
    const label = browserDevices.find((device) => device.deviceId === selectedId)?.label ?? "";
    const id = byName(label, engineDevices, (device) => device.name)?.id ?? null;
    if (id === null) lost.push(direction);
    return id;
  };
  const engine: VoiceEnginePreferences = {
    ...DEFAULT_VOICE_ENGINE_PREFERENCES,
    inputDeviceId: match("input", preferences.selectedAudioInputDeviceId, browserInputs, devices.inputs),
    outputDeviceId: match("output", preferences.selectedAudioOutputDeviceId, browserOutputs, devices.outputs),
    echo: preferences.echoCancellationEnabled ? "auto" : "off",
  };
  return { engine, lost };
};

/**
 * An engine device picked, with the browser's device of that name beside it. Of
 * two by that name the one in use stays: which is which, a name cannot tell.
 */
export const withEngineDevice = (
  preferences: AudioPreferences,
  direction: AudioDirection,
  id: string | null,
  devices: EngineDevices | null,
  browserDevices: readonly BrowserDevice[],
): AudioPreferences => {
  const engine = enginePreferencesOf(preferences);
  const name = (direction === "input" ? devices?.inputs : devices?.outputs)?.find(
    (device) => device.id === id,
  )?.name;
  const named = browserDevices.filter(
    (device) =>
      name && !isVirtual(device.deviceId) && plainName(device.label) === plainName(name),
  );
  const current = browserIdOf(preferences, direction);
  const browserId =
    (named.find((device) => device.deviceId === current) ?? named[0])?.deviceId ?? null;
  return direction === "input"
    ? {
        ...preferences,
        selectedAudioInputDeviceId: browserId,
        engine: { ...engine, inputDeviceId: id },
      }
    : {
        ...preferences,
        selectedAudioOutputDeviceId: browserId,
        engine: { ...engine, outputDeviceId: id },
      };
};

const browserIdOf = (preferences: AudioPreferences, direction: AudioDirection): string | null =>
  direction === "input"
    ? preferences.selectedAudioInputDeviceId
    : preferences.selectedAudioOutputDeviceId;

/**
 * The browser's devices brought in line with the engine's picks, which are what
 * the menus show: LiveKit must not record from another one. `unmatched`: picked
 * and plugged in, but the browser has none by that name.
 */
export const followEngineDevices = (
  preferences: AudioPreferences,
  devices: EngineDevices,
  browserInputs: readonly BrowserDevice[],
  browserOutputs: readonly BrowserDevice[],
): { preferences: AudioPreferences; unmatched: AudioDirection[] } => {
  const engine = enginePreferencesOf(preferences);
  const unmatched: AudioDirection[] = [];
  let next = preferences;
  for (const [direction, picked, list, browserDevices] of [
    ["input", engine.inputDeviceId, devices.inputs, browserInputs],
    ["output", engine.outputDeviceId, devices.outputs, browserOutputs],
  ] as const) {
    // Without permission the browser's list has no names yet.
    if (!list.some(({ id }) => id === picked) || !browserDevices.some(({ label }) => label)) {
      continue;
    }
    const followed = withEngineDevice(next, direction, picked, devices, browserDevices);
    const browserId = browserIdOf(followed, direction);
    if (browserId === null) {
      unmatched.push(direction);
    } else if (browserId !== browserIdOf(next, direction)) {
      next = followed;
    }
  }
  return { preferences: next, unmatched };
};

/** The picked devices that are not plugged in. */
export const missingEngineDevices = (
  engine: VoiceEnginePreferences,
  devices: EngineDevices,
): AudioDirection[] => {
  const gone = (id: string | null, list: readonly VoiceDevice[]): boolean =>
    id !== null && !list.some((device) => device.id === id);
  return [
    ...(gone(engine.inputDeviceId, devices.inputs) ? (["input"] as const) : []),
    ...(gone(engine.outputDeviceId, devices.outputs) ? (["output"] as const) : []),
  ];
};

/** The microphone the engine opens: the picked one, else the system's for calls. */
export const currentMicrophone = (
  engine: VoiceEnginePreferences,
  inputs: readonly VoiceDevice[],
): VoiceDevice | null =>
  inputs.find((device) => device.id === engine.inputDeviceId) ??
  inputs.find((device) => device.communications) ??
  inputs.find((device) => device.default) ??
  null;

export const engineDeviceLabel = (device: VoiceDevice): string =>
  device.handsFree ? `${device.name} (Bluetooth görüşme modu)` : device.name;

/** The settings a microphone test has to hear, whether or not there is a room. */
export const microphoneCommands = (
  preferences: AudioPreferences,
): [SetDevicesCommand, SetProcessingCommand] => {
  const engine = enginePreferencesOf(preferences);
  return [
    {
      type: "setDevices",
      input: engine.inputDeviceId,
      output: engine.outputDeviceId,
      windowsProcessing: engine.windowsProcessing,
    },
    {
      type: "setProcessing",
      noise: preferences.enhancedNoiseSuppressionEnabled
        ? preferences.noiseSuppressionPreset
        : "off",
      echo: engine.echo,
      gain: true,
      microphonePercent: preferences.microphoneVolume,
    },
  ];
};

const EFFECT_NAMES: Record<string, string> = {
  "echo-cancellation": "yankı iptali",
  "noise-suppression": "gürültü bastırma",
  "deep-noise-suppression": "gürültü bastırma",
  "automatic-gain": "otomatik ses seviyesi",
  beamforming: "yöne göre dinleme",
  "far-field-beamforming": "yöne göre dinleme",
  equalizer: "ekolayzer",
  "constant-tone-removal": "uğultu giderme",
};

/** "gürültü bastırma ve yankı iptali"; the ones Windows has no name for count as one. */
export const describeEffects = (effects: readonly string[]): string => {
  const names = [...new Set(effects.map((effect) => EFFECT_NAMES[effect] ?? "başka bir ses efekti"))];
  return names.length > 1
    ? `${names.slice(0, -1).join(", ")} ve ${names[names.length - 1]}`
    : (names[0] ?? "");
};

const METER_FLOOR_DB = -60;

/** A peak in dBFS on a 0-100 bar. */
export const meterPercent = (dbfs: number): number =>
  Math.round(Math.min(1, Math.max(0, 1 - dbfs / METER_FLOOR_DB)) * 100);
