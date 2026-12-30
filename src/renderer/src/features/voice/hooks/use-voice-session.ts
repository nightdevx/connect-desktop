import { useEffect, useRef, useState } from "react";
import {
  EMPTY_MEDIA_STATS,
  useCallEncryptionStore,
  useMediaStatsStore,
  usePausedTracksStore,
  useScreenWatchersStore,
  type LiveKitVideoSession,
  type ParticipantMediaMap,
  type VideoPublishPreferences,
} from "@/features/livekit";
import type { ActiveNoiseSuppressionMode } from "@/features/voice-processing";
import { createEngineVoice } from "../engine-voice";
import { createLiveKitVoice, type LiveKitVideoEvents, type LiveKitVideoLink } from "../livekit-voice";
import { useConnectionQualityStore } from "../store/connection-quality-store";
import { useSpeakingStore } from "../store/speaking-store";
import { useVoiceEngineDevicesStore } from "../store/voice-engine-devices";
import { useVoiceStatsStore } from "../store/voice-stats-store";
import {
  EMPTY_VOICE_STATS,
  type VoiceAudioPreferences,
  type VoiceConnectionState,
  type VoiceMemberMap,
  type VoiceParticipantAudio,
  type VoiceSession,
  type VoiceSessionEvents,
} from "../voice-session";
import { createVoiceSwitch, type AdoptedVoiceRoom, type VoiceSwitch } from "../voice-switch";
import { useUiStore } from "@/store/ui-store";
import { mediaDiagnostics } from "@/services/media-diagnostics";
import { startPageSound, stopPageSound } from "@/services/page-sound";

// Deliberately NOT imported from the workspace feature's reconnect hook, which
// is where the full key union lives. The workspace composes voice, so an
// import the other way is a layer inversion — and a cycle waiting to happen the
// moment either side grows a value import. This hook only ever reports one key,
// so it declares that one. A caller whose function accepts the wider union is
// still assignable here; contravariance works in our favour.
type LiveKitReconnectStatusKey = "livekit";

// Only one reason originates here: the media transport itself dropped. Named
// rather than `string` so the scheduler's accepted set and this call site cannot
// drift apart — a typo used to be a silently dead trigger.
type LiveKitReconnectTrigger = (
  reason: "livekit-disconnected",
  immediate?: boolean,
) => void;

// Per-participant playback preferences survive a restart.
//
// The stream manager already re-applies them across a reconnect, but the map
// lives inside the session object and the session is rebuilt on every mount —
// so "turn that one loud person down to 40%" lasted exactly as long as the app
// did, and every launch handed the whole room back at 100%.
//
// ponytail: localStorage, not the backend. These are one machine's playback
// choices, like the output device beside them in ct.settings.audio; syncing
// them across devices needs a server-side per-user blob that nothing else
// wants yet.
const PARTICIPANT_AUDIO_STORAGE_KEY = "ct.settings.participant-audio";

const clampPercent = (value: unknown, fallback: number): number => {
  return typeof value === "number" && Number.isFinite(value)
    ? Math.min(200, Math.max(0, Math.round(value)))
    : fallback;
};

const readStoredParticipantAudio = (): Record<
  string,
  VoiceParticipantAudio
> => {
  try {
    const raw = localStorage.getItem(PARTICIPANT_AUDIO_STORAGE_KEY);
    if (!raw) {
      return {};
    }

    const parsed = JSON.parse(raw) as Record<string, unknown>;
    const restored: Record<string, VoiceParticipantAudio> = {};

    // Rebuilt field by field rather than trusted wholesale: this is parsed
    // input, and a volumePercent of NaN reaches a GainNode as an exception that
    // takes the whole audio pipeline down.
    for (const [userId, value] of Object.entries(parsed)) {
      if (!userId || typeof value !== "object" || value === null) {
        continue;
      }
      const entry = value as Partial<VoiceParticipantAudio>;
      restored[userId] = {
        muted: entry.muted === true,
        volumePercent: clampPercent(entry.volumePercent, 100),
        cameraHidden: entry.cameraHidden === true,
        screenAudioMuted: entry.screenAudioMuted === true,
        screenAudioVolumePercent: clampPercent(
          entry.screenAudioVolumePercent,
          100,
        ),
        emoteMuted: entry.emoteMuted === true,
      };
    }

    return restored;
  } catch {
    return {};
  }
};

// Everything at its default is not worth a row: a lobby the user never touched
// would otherwise grow the blob by one entry per person they have ever sat with.
//
// EVERY field of VoiceParticipantAudio has to be tested here, and
// every field has to be rebuilt in readStoredParticipantAudio above.
//
// emoteMuted was in neither. Silencing a person's soundboard therefore counted
// as "no preference at all": the row was dropped on the way out, and would have
// been dropped again on the way back in. The mute held for the rest of the
// session and was silently gone at the next launch — which is what was reported
// as "muting their emotes does nothing". check-participant-audio.cjs now fails
// if a field is added to the type and missed in either half.
const isDefaultPreference = (
  preference: VoiceParticipantAudio,
): boolean =>
  !preference.muted &&
  preference.volumePercent === 100 &&
  !preference.cameraHidden &&
  !preference.screenAudioMuted &&
  (preference.screenAudioVolumePercent ?? 100) === 100 &&
  !preference.emoteMuted;

const saveStoredParticipantAudio = (
  preferences: Record<string, VoiceParticipantAudio>,
): void => {
  try {
    const persistable = Object.fromEntries(
      Object.entries(preferences).filter(
        ([, preference]) => !isDefaultPreference(preference),
      ),
    );
    localStorage.setItem(
      PARTICIPANT_AUDIO_STORAGE_KEY,
      JSON.stringify(persistable),
    );
  } catch {
    // A full or unavailable quota costs the user a remembered slider, nothing
    // more — never the session.
  }
};

export function useVoiceSession(
  currentUserId: string,
  // The voice-owned subset, not the workspace's AudioPreferences: this feature
  // must not import the one that composes it. The caller passes a superset,
  // which is assignable, and the six fields this actually reads are named here
  // rather than left as `any` for the reader to reverse-engineer.
  audioPreferences: VoiceAudioPreferences,
  shouldEmitReconnectStatus: (
    key: LiveKitReconnectStatusKey,
    cooldownMs: number,
  ) => boolean,
  activeLobbyRef: React.MutableRefObject<string | null>,
  scheduleActiveLobbyReconnect: LiveKitReconnectTrigger,
  kickedLobbyIdRef: React.MutableRefObject<string | null>,
  videoPreferences: VideoPublishPreferences,
) {
  const setStatus = useUiStore((state) => state.setStatus);
  const [remoteParticipantStreams, setRemoteParticipantStreams] =
    useState<ParticipantMediaMap>({});
  const [
    remoteParticipantAudioPreferences,
    setRemoteParticipantAudioPreferences,
  ] = useState<Record<string, VoiceParticipantAudio>>(
    readStoredParticipantAudio,
  );
  const [activeNoiseSuppressionMode, setActiveNoiseSuppressionMode] =
    useState<ActiveNoiseSuppressionMode>("none");
  const [voiceMembers, setVoiceMembers] = useState<VoiceMemberMap>({});
  const [voiceConnectionState, setVoiceConnectionState] =
    useState<VoiceConnectionState>("disconnected");
  const voiceSessionRef = useRef<VoiceSession | null>(null);
  // Cameras and screen shares, which stay with LiveKit (see voice-session.ts).
  const liveKitSessionRef = useRef<LiveKitVideoSession | null>(null);
  const remoteParticipantAudioPreferencesRef = useRef<
    Record<string, VoiceParticipantAudio>
  >({});
  useEffect(() => {
    remoteParticipantAudioPreferencesRef.current =
      remoteParticipantAudioPreferences;
    saveStoredParticipantAudio(remoteParticipantAudioPreferences);
  }, [remoteParticipantAudioPreferences]);

  // The room this page found its voice in after a reload.
  const [adoptedVoiceRoom, setAdoptedVoiceRoom] = useState<AdoptedVoiceRoom | null>(null);
  // How often an admin switched the microphone off; its button is the shell's.
  const [micSwitchedOff, setMicSwitchedOff] = useState(0);
  // What the shell knows about the rooms goes in here, and the way into one
  // comes out; everything else about the session is voiceSessionRef's.
  const voiceSwitchRef = useRef<VoiceSwitch | null>(null);

  // Stable initialization of the session
  useEffect(() => {
    let liveKitLink: LiveKitVideoLink | undefined;
    const voiceEvents: VoiceSessionEvents = {
      onMembersChanged: setVoiceMembers,
      onSpeakingChanged: (userIds) => {
        // A session on its way out must not light a ring after the reset below.
        if (voiceSwitchRef.current === voiceSwitch) {
          useSpeakingStore.getState().setSpeakingUserIds(userIds);
        }
      },
      onConnectionStateChanged: (state, { expected }) => {
        mediaDiagnostics.record("session", "connection-state", {
          state,
          expected,
        });
        setVoiceConnectionState(state);

        // This client left on purpose. The badge has been updated above; there
        // is nothing to recover and nobody to warn.
        if (expected) {
          return;
        }

        // Ended by the server. Stop here — the reconnect chain would either
        // fail repeatedly or, for a duplicate identity, evict the very session
        // it just created and loop. The manager has already explained which
        // decision it was through onWarning; do not overwrite that with a
        // vaguer message.
        if (state === "closed") {
          return;
        }

        if (state === "reconnecting") {
          if (shouldEmitReconnectStatus("livekit", 7_000)) {
            setStatus("Ses bağlantısı yeniden kuruluyor...", "warn");
          }
          return;
        }

        if (state === "disconnected" && activeLobbyRef.current) {
          // A server-enforced kick also disconnects voice. Don't claim
          // we're "reconnecting" (we're not — the reconnect loop itself
          // refuses to rejoin a lobby the user was just kicked from).
          if (kickedLobbyIdRef.current === activeLobbyRef.current) {
            return;
          }

          if (shouldEmitReconnectStatus("livekit", 7_000)) {
            setStatus(
              "Ses bağlantısı koptu, yeniden bağlanılıyor…",
              "warn",
            );
          }
          // Trigger the active-lobby reconnect chain (fresh token + reconnect).
          // The stream manager tears down the dead room on unexpected disconnect,
          // so performPostJoinSynchronization -> connect() will rebuild it.
          scheduleActiveLobbyReconnect("livekit-disconnected", true);
        }
      },
      onWarning: (message: string) => {
        mediaDiagnostics.recordWarning(message);
        // Removed from this room: the membership watchdog has said why.
        if (activeLobbyRef.current && kickedLobbyIdRef.current === activeLobbyRef.current) {
          return;
        }
        setStatus(message, "warn");
      },
      // A moderator mute is the one thing that silences someone without their
      // own client knowing. The session republishes the microphone by itself
      // when the grant comes back; this is only so the person is told, in both
      // directions — being inaudible with your own mic button showing "on" and
      // no explanation is what sent people out of the room and back in.
      onMicrophonePermissionChanged: (allowed: boolean) => {
        setStatus(
          allowed
            ? "Mikrofon kısıtlamanız kaldırıldı."
            : "Bir yetkili mikrofonunuzu kapattı.",
          allowed ? "ok" : "warn",
        );
      },
      onMicrophoneSwitchedOff: () => setMicSwitchedOff((times) => times + 1),
      onNoiseSuppressionModeChanged: (mode: ActiveNoiseSuppressionMode) => {
        setActiveNoiseSuppressionMode(mode);
      },
      onStats: (stats) => {
        useVoiceStatsStore.getState().setStats(stats);
        liveKitLink?.setVoiceRoundTrip(stats.rttMs);
      },
      onConnectionQualityChanged: (userId, quality) => {
        useConnectionQualityStore.getState().setQuality(userId, quality);
      },
      // One diagnostics session per room. A room rebuilt for the same lobby —
      // after a drop, or in place of one that died — continues the session, so
      // the drop and the recovery read as one timeline (the connect-request
      // entry says what happened). Any other room starts a session of its own,
      // which closes the previous one, so every room keeps its own lobby,
      // summary and problem tags.
      //
      // Moving rooms used to be written into the running session as
      // "lobby-changed" — but the teardown had already ended that session, so
      // the marker and everything the new room did after it were lost.
      onRoomStarted: (roomId, client, provider) => {
        useVoiceEngineDevicesStore.setState({ carrier: provider ?? null });
        if (!mediaDiagnostics.isActiveFor(roomId)) {
          mediaDiagnostics.startSession(roomId, client);
        }
        if (provider) {
          mediaDiagnostics.setVoiceProvider(provider);
        }
      },
      onRoomEnded: () => {
        useVoiceEngineDevicesStore.setState({ carrier: null });
        void mediaDiagnostics.endSession();
      },
    };
    const videoEvents: LiveKitVideoEvents = {
      onRemoteStreamsChanged: setRemoteParticipantStreams,
      // Straight into the store, not React state: this fires once a second for
      // the whole time the user is in a room, and only the connection card and
      // the two panels behind it read a single number out of it.
      onMediaStats: (snapshot) => {
        useMediaStatsStore.getState().setSnapshot(snapshot);
      },
      // Same reasoning, different shape: only the badge on a share tile and
      // the cue that reacts to it care who is watching.
      onScreenWatchersChanged: (watchers) => {
        useScreenWatchersStore.getState().setWatchers(watchers);
      },
      onCallEncryptionChanged: (state) => {
        useCallEncryptionStore.getState().setEncryption(state);
      },
      onPausedTracksChanged: (paused) => {
        usePausedTracksStore.getState().setPaused(paused);
      },
    };
    const stopEngineDiagnostics = window.desktopApi?.onVoiceEngineEvent?.((event) =>
      mediaDiagnostics.recordEngineEvent(event),
    );
    const voiceSwitch: VoiceSwitch = createVoiceSwitch({
      userId: currentUserId,
      events: voiceEvents,
      videoEvents,
      bridge: {
        attach: () => window.desktopApi.voiceEngineAttach(),
        onEvent: (listener) => window.desktopApi.onVoiceEngineEvent(listener),
        command: (command) => window.desktopApi.voiceEngineCommand(command),
        createMediaSession: (request) => window.desktopApi.createMediaSession(request),
        createLiveKitToken: (payload) => window.desktopApi.createLiveKitToken(payload),
      },
      createLiveKit: (...args) => {
        const liveKit = createLiveKitVoice(...args);
        liveKitLink = liveKit.link;
        return liveKit;
      },
      createEngine: createEngineVoice,
      pageSound: { start: startPageSound, stop: stopPageSound },
      onAdopted: setAdoptedVoiceRoom,
    });
    const { voice, video } = voiceSwitch;

    voiceSwitchRef.current = voiceSwitch;
    voiceSessionRef.current = voice;
    liveKitSessionRef.current = video;

    video.setVideoPublishPreferences(videoPreferences);

    // Apply any current audio preferences immediately
    voice.setAudioPreferences({
      enhancedNoiseSuppressionEnabled:
        audioPreferences.enhancedNoiseSuppressionEnabled,
      echoCancellationEnabled: audioPreferences.echoCancellationEnabled,
      noiseSuppressionPreset: audioPreferences.noiseSuppressionPreset,
      selectedAudioInputDeviceId: audioPreferences.selectedAudioInputDeviceId,
      selectedAudioOutputDeviceId: audioPreferences.selectedAudioOutputDeviceId,
      masterVolume: audioPreferences.masterVolume,
      microphoneVolume: audioPreferences.microphoneVolume,
      voiceLevellingEnabled: audioPreferences.voiceLevellingEnabled,
      engine: audioPreferences.engine,
    });

    // The expensive, room-independent half of the microphone chain: an
    // AudioContext, two AudioWorklet modules and the RNNoise WASM. Doing it here
    // takes it off the join path entirely — it used to run after room.connect()
    // resolved, which is the window where you can hear everyone and nobody can
    // hear you. Fire-and-forget: a failure falls back to the browser filters and
    // the publish path retries it anyway.
    void voice.warmUp();
    void video.warmUpVideoEncoders();

    void (async () => {
      const context = await window.desktopApi?.getMediaDiagnosticsContext?.();
      if (context?.ok && context.data) {
        mediaDiagnostics.setClientContext({
          ...context.data,
          cpuThreads: navigator.hardwareConcurrency ?? null,
          deviceMemoryGb:
            (navigator as Navigator & { deviceMemory?: number }).deviceMemory ??
            null,
        });
      }
    })();

    // Hand the restored (or, if this is a re-created session, the current)
    // per-participant choices to the fresh session. Without this the manager's
    // own map starts empty and the first person to publish audio comes in at
    // 100% no matter what the menu shows.
    for (const [participantUserId, preference] of Object.entries(
      remoteParticipantAudioPreferencesRef.current,
    )) {
      voice.setParticipantAudio(participantUserId, preference);
    }

    return () => {
      voiceSwitchRef.current = null;
      voiceSessionRef.current = null;
      liveKitSessionRef.current = null;
      useMediaStatsStore.getState().setSnapshot(EMPTY_MEDIA_STATS);
      useVoiceStatsStore.getState().setStats(EMPTY_VOICE_STATS);
      useScreenWatchersStore.getState().setWatchers({});
      usePausedTracksStore.getState().reset();
      useSpeakingStore.getState().setSpeakingUserIds([]);
      useConnectionQualityStore.getState().reset();
      stopEngineDiagnostics?.();
      void voiceSwitch.dispose();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    currentUserId,
    setStatus,
    shouldEmitReconnectStatus,
    activeLobbyRef,
    scheduleActiveLobbyReconnect,
    kickedLobbyIdRef,
  ]);

  // Codec / hardware preference changes apply to the next publish, so this can
  // safely run without recreating the session.
  useEffect(() => {
    liveKitSessionRef.current?.setVideoPublishPreferences(videoPreferences);
    // The two fields, not the object: the caller builds it with useMemo but the
    // whole point is that only a codec or hardware change matters here, and a
    // fresh object identity must not push preferences the SFU already has.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [videoPreferences.codec, videoPreferences.hardwareAcceleration]);

  // Sync preferences without recreating the session
  useEffect(() => {
    if (voiceSessionRef.current) {
      voiceSessionRef.current.setAudioPreferences({
        enhancedNoiseSuppressionEnabled:
          audioPreferences.enhancedNoiseSuppressionEnabled,
        echoCancellationEnabled: audioPreferences.echoCancellationEnabled,
        noiseSuppressionPreset: audioPreferences.noiseSuppressionPreset,
        selectedAudioInputDeviceId: audioPreferences.selectedAudioInputDeviceId,
        selectedAudioOutputDeviceId:
          audioPreferences.selectedAudioOutputDeviceId,
        masterVolume: audioPreferences.masterVolume,
        microphoneVolume: audioPreferences.microphoneVolume,
        voiceLevellingEnabled: audioPreferences.voiceLevellingEnabled,
        engine: audioPreferences.engine,
      });
    }
  }, [
    audioPreferences.enhancedNoiseSuppressionEnabled,
    audioPreferences.echoCancellationEnabled,
    audioPreferences.noiseSuppressionPreset,
    audioPreferences.selectedAudioInputDeviceId,
    audioPreferences.selectedAudioOutputDeviceId,
    audioPreferences.masterVolume,
    audioPreferences.microphoneVolume,
    audioPreferences.voiceLevellingEnabled,
    audioPreferences.engine,
  ]);

  return {
    voiceSessionRef,
    voiceSwitchRef,
    adoptedVoiceRoom,
    micSwitchedOff,
    voiceMembers,
    liveKitSessionRef,
    remoteParticipantStreams,
    remoteParticipantAudioPreferences,
    setRemoteParticipantAudioPreferences,
    activeNoiseSuppressionMode,
    remoteParticipantAudioPreferencesRef,
    voiceConnectionState,
  };
}
