import { useEffect, useMemo, useRef } from "react";
import { useVoiceEngineDevices } from "@/features/voice";
import type { VoiceDevice } from "@shared/voice-engine-protocol";
import type { StatusTone } from "@/store/ui-store";
import type { AudioPreferences } from "../../components/settings/settings-main-panel-types";
import {
  engineDeviceLabel,
  enginePreferencesOf,
  migrateToVoiceEngine,
  missingEngineDevices,
} from "../../voice-engine-preferences";

interface VoiceEngineDevicePreferencesOptions {
  audioPreferences: AudioPreferences;
  saveAudioPreferences: (next: AudioPreferences) => void;
  audioInputDevices: MediaDeviceInfo[];
  audioOutputDevices: MediaDeviceInfo[];
  setStatus: (message: string, tone: StatusTone) => void;
}

/**
 * Carries the browser's device choice over to the engine once, and says when a
 * picked device is unplugged. The choice itself is kept: the engine goes to the
 * system's device by itself, and back when the picked one returns.
 */
export function useVoiceEngineDevicePreferences({
  audioPreferences,
  saveAudioPreferences,
  audioInputDevices,
  audioOutputDevices,
  setStatus,
}: VoiceEngineDevicePreferencesOptions): void {
  const { available, devices } = useVoiceEngineDevices();
  const { engine, selectedAudioInputDeviceId, selectedAudioOutputDeviceId } = audioPreferences;

  useEffect(() => {
    if (!available || !devices || engine) {
      return;
    }
    // The browser's list comes on its own time, and its names are needed.
    const listed = [...audioInputDevices, ...audioOutputDevices].some((device) => device.label);
    if (!listed && (selectedAudioInputDeviceId || selectedAudioOutputDeviceId)) {
      return;
    }
    const migrated = migrateToVoiceEngine(
      audioPreferences,
      audioInputDevices,
      audioOutputDevices,
      devices,
    );
    saveAudioPreferences({ ...audioPreferences, engine: migrated.engine });
    if (migrated.lost) {
      setStatus("Seçtiğin ses cihazı bulunamadı, sistem varsayılanına geçildi.", "warn");
    }
  }, [
    available,
    devices,
    engine,
    selectedAudioInputDeviceId,
    selectedAudioOutputDeviceId,
    audioInputDevices,
    audioOutputDevices,
    audioPreferences,
    saveAudioPreferences,
    setStatus,
  ]);

  const missingRef = useRef<string[]>([]);
  useEffect(() => {
    if (!available || !devices || !engine) {
      return;
    }
    const missing = missingEngineDevices(engine, devices);
    const told = missingRef.current;
    missingRef.current = missing;
    if (missing.some((direction) => !told.includes(direction))) {
      setStatus("Seçili ses cihazı çıkarıldı, varsayılan cihaza geçildi.", "warn");
    }
  }, [available, devices, engine, setStatus]);
}

export interface AudioDeviceChoices {
  audioInputDevices: MediaDeviceInfo[];
  audioOutputDevices: MediaDeviceInfo[];
  selectedAudioInputDeviceId: string | null;
  selectedAudioOutputDeviceId: string | null;
}

const asMediaDevice = (device: VoiceDevice, kind: MediaDeviceKind): MediaDeviceInfo => {
  const info = { deviceId: device.id, groupId: "", kind, label: engineDeviceLabel(device) };
  return { ...info, toJSON: () => info };
};

/** What the microphone and headphone menus offer: the engine's devices while it is there. */
export function useAudioDeviceChoices(
  audioPreferences: AudioPreferences,
  audioInputDevices: MediaDeviceInfo[],
  audioOutputDevices: MediaDeviceInfo[],
): AudioDeviceChoices {
  const { available, devices } = useVoiceEngineDevices();
  return useMemo(() => {
    if (!available) {
      return {
        audioInputDevices,
        audioOutputDevices,
        selectedAudioInputDeviceId: audioPreferences.selectedAudioInputDeviceId,
        selectedAudioOutputDeviceId: audioPreferences.selectedAudioOutputDeviceId,
      };
    }
    const engine = enginePreferencesOf(audioPreferences);
    return {
      audioInputDevices: (devices?.inputs ?? []).map((device) => asMediaDevice(device, "audioinput")),
      audioOutputDevices: (devices?.outputs ?? []).map((device) =>
        asMediaDevice(device, "audiooutput"),
      ),
      selectedAudioInputDeviceId: engine.inputDeviceId,
      selectedAudioOutputDeviceId: engine.outputDeviceId,
    };
  }, [available, devices, audioPreferences, audioInputDevices, audioOutputDevices]);
}
