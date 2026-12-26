import { useEffect, useRef, type MutableRefObject } from "react";
import type { VoiceSession } from "@/features/voice";
import type { AudioPreferences } from "@/features/workspace";
import type { StatusTone } from "@/store/ui-store";

// Pushes the user's audio settings into a live media session.
//
// Split from the settings screen on purpose: the preferences are owned by the
// workspace and persisted there, while the session that has to honour them only
// exists while the user is in a room. This is the one place that knows both.

export interface AudioPreferenceSyncOptions {
  audioPreferences: AudioPreferences;
  activeLobbyId: string | null;
  micEnabled: boolean;
  voiceSessionRef: MutableRefObject<VoiceSession | null>;
  setStatus: (message: string, tone: StatusTone) => void;
}

export function useAudioPreferenceSync({
  audioPreferences,
  activeLobbyId,
  micEnabled,
  voiceSessionRef,
  setStatus,
}: AudioPreferenceSyncOptions): void {
  const previousRef = useRef(audioPreferences);

  useEffect(() => {
    const previous = previousRef.current;
    const next = audioPreferences;

    if (next === previous) {
      return;
    }

    // Only these three change the capture graph itself. Volume and the output
    // device are applied by setAudioProcessingPreferences without republishing,
    // and republishing for them would drop a word out of every conversation
    // where somebody nudged a slider.
    const shouldRefreshMicProcessing =
      Boolean(activeLobbyId) &&
      micEnabled &&
      (next.enhancedNoiseSuppressionEnabled !==
        previous.enhancedNoiseSuppressionEnabled ||
        next.echoCancellationEnabled !== previous.echoCancellationEnabled ||
        next.noiseSuppressionPreset !== previous.noiseSuppressionPreset ||
        next.selectedAudioInputDeviceId !== previous.selectedAudioInputDeviceId);

    if (activeLobbyId && voiceSessionRef.current) {
      voiceSessionRef.current.setAudioPreferences({
        enhancedNoiseSuppressionEnabled: next.enhancedNoiseSuppressionEnabled,
        echoCancellationEnabled: next.echoCancellationEnabled,
        noiseSuppressionPreset: next.noiseSuppressionPreset,
        selectedAudioInputDeviceId: next.selectedAudioInputDeviceId,
        selectedAudioOutputDeviceId: next.selectedAudioOutputDeviceId,
        masterVolume: next.masterVolume,
        microphoneVolume: next.microphoneVolume,
        voiceLevellingEnabled: next.voiceLevellingEnabled,
        engine: next.engine,
      });

      if (shouldRefreshMicProcessing) {
        voiceSessionRef.current
          .refreshMicrophone()
          .catch((error: unknown) => {
            console.error("[audio-sync] mic refresh failed:", error);
            setStatus("Mikrofon yenilenemedi. Ses ayarlarından tekrar seç.", "warn");
          });
      }
    }

    previousRef.current = next;
  }, [audioPreferences, activeLobbyId, micEnabled, voiceSessionRef, setStatus]);
}
