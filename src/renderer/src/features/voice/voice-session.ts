import type { ActiveNoiseSuppressionMode } from "@/features/voice-processing";
import type {
  LiveKitAudioProcessingPreferences,
  LiveKitConnectionStatus,
  LiveKitConnectRequest,
  ParticipantMicrophoneState,
  RemoteParticipantAudioPreference,
} from "@/features/livekit";
import type { MediaDiagnosticsClient, MediaDiagnosticsVoiceProvider } from "@shared/media-diagnostics";
import type { IcePathKind, MouthToEarEstimate } from "@shared/media-stats";
import type { VoiceRoomRef } from "@shared/voice-engine-bridge";
import type { SetProcessingCommand } from "@shared/voice-engine-protocol";

// The line between the UI and the voice system. Everything the UI needs from
// voice goes through VoiceSession (what it asks for) and VoiceSessionEvents
// (what it is told); it never learns which system carries the sound.
//
// Written so that a voice system outside this page can stand behind it:
// - commands are requests. Only the ones a caller waits for return a promise;
//   the rest report trouble through onWarning.
// - state is pushed, never pulled: members, speakers, stats and connection
//   state arrive as events. isRoomAliveFor is the one question answered at
//   once, from state the implementation keeps in step itself.
// - people are account ids. Whatever a system numbers them by stays inside it.
//
// Cameras and screen shares are not here: they stay with LiveKit
// (LiveKitVideoSession), also in a room whose voice does not.

export type VoiceConnectionState = LiveKitConnectionStatus;
export type VoiceConnectRequest = LiveKitConnectRequest;

/** What only the voice engine knows; LiveKit's voice ignores it. */
export interface VoiceEnginePreferences {
  /** The engine's device ids, which are not the browser's. Null: the system's device for calls. */
  inputDeviceId: string | null;
  outputDeviceId: string | null;
  echo: SetProcessingCommand["echo"];
  /** Ids of the microphones whose Windows sound processing stays on. */
  windowsProcessing: string[];
}

/** The two selected…DeviceId are the browser's ids. */
export type VoiceAudioPreferences = LiveKitAudioProcessingPreferences & {
  engine?: VoiceEnginePreferences;
};
export type VoiceParticipantAudio = RemoteParticipantAudioPreference;
export type VoiceConnectionQuality = "excellent" | "good" | "poor" | "lost" | "unknown";

/** What it takes to enter a room. Each voice system adds its own variant. */
export type VoiceCredentials =
  | {
      provider: "livekit";
      serverUrl: string;
      token: string;
      iceServers?: RTCIceServer[];
    }
  /** Main keeps the ticket (voice-engine-bridge.ts). */
  | { provider: "ses"; room: VoiceRoomRef };

/** Somebody connected to the room's voice, this user included. */
export interface VoiceMember {
  isLocal: boolean;
  microphone: ParticipantMicrophoneState;
  cameraEnabled: boolean;
  /** Broadcasting their screen, whether or not this user watches it. */
  screenAvailable: boolean;
  /** A 1:1 call peer's share on our own screen system, else null. */
  ekranShareId: string | null;
}

/** Keyed by account id. */
export type VoiceMemberMap = Record<string, VoiceMember>;

export interface VoiceStats {
  /** Date.now() of the sample; 0 before the first one. */
  at: number;
  rttMs: number | null;
  /** The worse of this machine's two directions. */
  packetLossPct: number | null;
  /** This machine's own line; null when only a speaker's could be measured. */
  jitterMs: number | null;
  /** The worst path the voice is on. */
  transportPath: IcePathKind | null;
  latency: MouthToEarEstimate | null;
}

export const EMPTY_VOICE_STATS: VoiceStats = {
  at: 0,
  rttMs: null,
  packetLossPct: null,
  jitterMs: null,
  transportPath: null,
  latency: null,
};

export interface VoiceSession {
  /**
   * Enters a room, leaving the current one. Joins an attempt already under way
   * for the same room, and does nothing while that room is alive. Rejects when
   * the room could not be entered.
   */
  connect(
    roomId: string,
    credentials: VoiceCredentials,
    request?: VoiceConnectRequest,
  ): Promise<void>;
  disconnect(): Promise<void>;
  /** The room is up, being entered, or being restored by the voice system itself. */
  isRoomAliveFor(roomId: string): boolean;
  /** The next disconnect is a move to another room, not a removal. */
  expectRoomChange(): void;

  // The wishes below hold across rooms and reconnects, and may be set before
  // there is a room.
  setMicrophoneEnabled(enabled: boolean): Promise<void>;
  setDeafened(deafened: boolean): void;
  setParticipantAudio(userId: string, audio: VoiceParticipantAudio): void;
  setAudioPreferences(preferences: VoiceAudioPreferences): void;
  /** Rebuilds a live microphone after its processing settings changed. */
  refreshMicrophone(): Promise<void>;
  /** Prepares the microphone chain ahead of the first room. */
  warmUp(): Promise<void>;
}

export interface VoiceSessionEvents {
  onConnectionStateChanged(
    state: VoiceConnectionState,
    /** `expected`: this client left on purpose, so it is not a drop. */
    detail: { expected: boolean },
  ): void;
  onMembersChanged(members: VoiceMemberMap): void;
  /** Everyone talking right now, sorted. May repeat the same set. */
  onSpeakingChanged(userIds: string[]): void;
  onConnectionQualityChanged(userId: string, quality: VoiceConnectionQuality): void;
  /** A moderator took this user's microphone away, or gave it back. */
  onMicrophonePermissionChanged(allowed: boolean): void;
  /** An admin switched this user's microphone off; the user may switch it on again. */
  onMicrophoneSwitchedOff(): void;
  onNoiseSuppressionModeChanged(mode: ActiveNoiseSuppressionMode): void;
  onStats(stats: VoiceStats): void;
  onWarning(message: string): void;
  /**
   * A room is being entered, before anything about it is logged; again when the
   * same room is rebuilt after a drop. Starts the diagnostics session.
   */
  onRoomStarted(
    roomId: string,
    client: Partial<MediaDiagnosticsClient>,
    /** Added by the switch, which knows whose room it is. */
    provider?: MediaDiagnosticsVoiceProvider,
  ): void;
  /** Left for good; a move to another room reports only the new room's start. */
  onRoomEnded(): void;
}
