import {
  LiveKitMediaSession,
  type LiveKitStreamManagerCallbacks,
  type LiveKitVideoSession,
  type MediaStatsSnapshot,
  type ParticipantMediaMap,
} from "@/features/livekit";
import {
  classifyIcePath,
  downlinkVoiceJitterMs,
  downlinkVoiceLossPct,
  poolPacketLossPct,
  type IcePathKind,
  type MediaIcePaths,
} from "@shared/media-stats";
import type {
  VoiceConnectionQuality,
  VoiceMemberMap,
  VoiceSession,
  VoiceSessionEvents,
  VoiceStats,
} from "./voice-session";

/** What the LiveKit room reports besides voice: tracks, shares, call encryption. */
export type LiveKitVideoEvents = Pick<
  LiveKitStreamManagerCallbacks,
  | "onRemoteStreamsChanged"
  | "onMediaStats"
  | "onScreenWatchersChanged"
  | "onCallEncryptionChanged"
  | "sharedCallKeys"
  | "onPausedTracksChanged"
>;

/** What the voice switch does with the session in a room whose voice is not LiveKit's. */
export type LiveKitVideoLink = Pick<
  LiveKitMediaSession,
  "connect" | "standDown" | "isRoomAliveFor" | "watchedScreens" | "setVoiceRoundTrip"
>;

const toVoiceMembers = (media: ParticipantMediaMap): VoiceMemberMap =>
  Object.fromEntries(
    Object.entries(media).map(
      ([userId, { isLocal, microphone, cameraEnabled, screenAvailable, ekranShareId }]) => [
        userId,
        { isLocal, microphone, cameraEnabled, screenAvailable, ekranShareId },
      ],
    ),
  );

const PATH_SEVERITY: Record<IcePathKind, number> = {
  udp: 0,
  tcp: 1,
  relay: 2,
};

// The publisher and subscriber connections are separate and can land on
// different paths; the one that is worse is what the user hears.
const worstTransportPath = (paths: MediaIcePaths): IcePathKind | null => {
  let worst: IcePathKind | null = null;
  for (const kind of [
    classifyIcePath(paths.publisher),
    classifyIcePath(paths.subscriber),
  ]) {
    if (kind && (worst === null || PATH_SEVERITY[kind] > PATH_SEVERITY[worst])) {
      worst = kind;
    }
  }
  return worst;
};

const windowsOf = (
  tracks: { window: { packets: number; packetsLost: number } | null }[],
): { packets: number; packetsLost: number }[] => {
  const windows: { packets: number; packetsLost: number }[] = [];
  for (const track of tracks) {
    if (track.window) {
      windows.push(track.window);
    }
  }
  return windows;
};

const maxOrNull = (values: (number | null)[]): number | null => {
  let best: number | null = null;
  for (const value of values) {
    if (value === null) {
      continue;
    }
    best = best === null ? value : Math.max(best, value);
  }
  return best;
};

const toVoiceStats = (snapshot: MediaStatsSnapshot): VoiceStats => {
  // Voice quality is what the badge is about: a struggling 1440p screen share
  // is expected to shed bitrate and must not paint the call as broken.
  const audioOut = snapshot.outbound.filter((entry) => entry.kind === "audio");
  const audioIn = snapshot.inbound.filter((entry) => entry.kind === "audio");

  return {
    at: snapshot.at,
    rttMs: snapshot.rttMs,
    // The worse of this machine's two directions. Uplink is pooled over what it
    // sends. Download is not pooled over every inbound track: the SFU forwards
    // a speaker's own uplink loss as a gap, so one remote on bad Wi-Fi painted
    // everyone else's card. downlinkVoiceLossPct says why the lowest voice is
    // this machine's share.
    packetLossPct: maxOrNull([
      poolPacketLossPct(windowsOf(audioOut)),
      downlinkVoiceLossPct(audioIn),
    ]),
    // Not the worst inbound track: that counted muted microphones, whose
    // jitter freezes at whatever their last packet left, screen-share audio,
    // and any one remote's bad uplink. downlinkVoiceJitterMs says why.
    jitterMs: downlinkVoiceJitterMs(snapshot.inbound),
    transportPath: worstTransportPath(snapshot.icePaths),
    latency: snapshot.latency ?? null,
  };
};

/**
 * Voice over LiveKit. One LiveKit room carries the voice and the video, so this
 * hands out both sides of the same session.
 */
export const createLiveKitVoice = (
  events: VoiceSessionEvents,
  videoEvents: LiveKitVideoEvents,
): { voice: VoiceSession; video: LiveKitVideoSession; link: LiveKitVideoLink } => {
  // The two halves of "who is talking": either callback can fire on its own and
  // the answer needs both.
  let media: ParticipantMediaMap = {};
  let activeSpeakers: string[] = [];
  let measuredSpeaking: string[] = [];

  // The same answer the stage's own tiles arrive at, published once for
  // everything that draws a ring somewhere else (the sidebar roster).
  //
  // Measured audio first, the server's list only for people this client is
  // not receiving at all — deafened, or not yet subscribed — because that is
  // the one window where there is nothing local to measure.
  const publishSpeaking = (): void => {
    const speaking = new Set<string>(measuredSpeaking);
    for (const userId of activeSpeakers) {
      if (!media[userId]) {
        speaking.add(userId);
      }
    }
    events.onSpeakingChanged([...speaking].sort());
  };

  const session = new LiveKitMediaSession({
    ...videoEvents,
    onRemoteStreamsChanged: (next) => {
      media = next;
      events.onMembersChanged(toVoiceMembers(next));
      videoEvents.onRemoteStreamsChanged?.(next);
      publishSpeaking();
    },
    onSpeakingChanged: (identities) => {
      measuredSpeaking = identities;
      publishSpeaking();
    },
    onActiveSpeakersChanged: (speakerIds) => {
      activeSpeakers = speakerIds;
      publishSpeaking();
    },
    onMediaStats: (snapshot) => {
      videoEvents.onMediaStats?.(snapshot);
      events.onStats(toVoiceStats(snapshot));
    },
    onConnectionStateChanged: (state, detail) =>
      events.onConnectionStateChanged(state, { expected: detail?.expected === true }),
    onConnectionQualityChanged: (identity, quality) =>
      events.onConnectionQualityChanged(identity, quality as VoiceConnectionQuality),
    onMicrophonePermissionChanged: (allowed) => events.onMicrophonePermissionChanged(allowed),
    onNoiseSuppressionModeChanged: (mode) => events.onNoiseSuppressionModeChanged(mode),
    onWarning: (message) => events.onWarning(message),
    onRoomStarted: (roomId, client) => events.onRoomStarted(roomId, client),
    onRoomEnded: () => events.onRoomEnded(),
  });

  const voice: VoiceSession = {
    connect: (roomId, credentials, request) =>
      credentials.provider === "livekit"
        ? session.connect(credentials.serverUrl, credentials.token, roomId, credentials.iceServers, request)
        : Promise.reject(new Error(`not a LiveKit room: ${credentials.provider}`)),
    disconnect: () => session.disconnect(),
    isRoomAliveFor: (roomId) => session.isRoomAliveFor(roomId),
    expectRoomChange: () => session.expectRoomChange(),
    setMicrophoneEnabled: (enabled) => session.setMicrophoneEnabled(enabled),
    setDeafened: (deafened) => session.setDeafened(deafened),
    setParticipantAudio: (userId, audio) =>
      session.setRemoteParticipantAudioPreference(userId, audio),
    setAudioPreferences: (preferences) => session.setAudioProcessingPreferences(preferences),
    refreshMicrophone: () => session.refreshMicrophoneProcessing(),
    warmUp: () => session.warmUpMicrophoneChain(),
  };

  return { voice, video: session, link: session };
};
