import { useMemo, type MutableRefObject } from "react";
import type { LobbyStateMember } from "@shared/desktop-api-types";
import { pickPlaybackDevice, type LiveKitVideoSession } from "@/features/livekit";
import type { VoiceParticipantAudio } from "@/features/voice";
import { useEkranWatches, type EkranWatchTarget } from "@/features/screen-engine";

// The own screen system's shares this viewer watches (F7.5), with the same
// sound settings a LiveKit share gets: the per-share control, deafen, the
// output volume and the voices' output device.

export interface EkranWatchSyncOptions {
  activeLobbyId: string | null;
  members: LobbyStateMember[];
  currentUserId: string;
  isWatchingScreen: (userId: string) => boolean;
  stopWatchingScreen: (userId: string) => void;
  preferences: Record<string, VoiceParticipantAudio>;
  headphoneEnabled: boolean;
  masterVolume: number;
  audioInputDevices: MediaDeviceInfo[];
  audioOutputDevices: MediaDeviceInfo[];
  selectedAudioOutputDeviceId: string | null;
  selectedAudioInputDeviceId: string | null;
  liveKitSessionRef: MutableRefObject<LiveKitVideoSession | null>;
}

export function useEkranWatchSync(options: EkranWatchSyncOptions): void {
  const { members, currentUserId, isWatchingScreen, preferences, audioInputDevices, audioOutputDevices } = options;
  const targets = useMemo<EkranWatchTarget[]>(
    () =>
      members.flatMap((member) =>
        member.userId !== currentUserId &&
        member.screenSharing &&
        member.screenProvider === "ekran" &&
        member.screenProducerId &&
        isWatchingScreen(member.userId)
          ? [
              {
                userId: member.userId,
                shareId: member.screenProducerId,
                volumePercent: preferences[member.userId]?.screenAudioVolumePercent ?? 100,
                muted: preferences[member.userId]?.screenAudioMuted ?? false,
              },
            ]
          : [],
      ),
    [members, currentUserId, isWatchingScreen, preferences],
  );
  // Where the room's voices play, as a LiveKit share's sound does.
  const { selectedAudioOutputDeviceId: outputId, selectedAudioInputDeviceId: inputId } = options;
  const sinkId = useMemo(
    () => pickPlaybackDevice([...audioInputDevices, ...audioOutputDevices], outputId, inputId).deviceId,
    [audioInputDevices, audioOutputDevices, outputId, inputId],
  );

  useEkranWatches({
    roomId: options.activeLobbyId,
    targets,
    deafened: !options.headphoneEnabled,
    masterPercent: options.masterVolume,
    sinkId,
    callFrameKey: () => options.liveKitSessionRef.current?.getCallFrameKey() ?? null,
    onWatchFailed: options.stopWatchingScreen,
  });
}
