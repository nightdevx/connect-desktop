import type { LiveKitTokenPayload } from "./livekit-contracts";
import type {
  EchoDecisionEvent,
  MicTestCommand,
  NeedTicketEvent,
  RoomMessageCommand,
  SetAttributesCommand,
  SetDeafenedCommand,
  SetDevicesCommand,
  SetE2eeKeyCommand,
  SetLevellingCommand,
  SetMasterVolumeCommand,
  SetMutedCommand,
  SetProcessingCommand,
  SetVolumeCommand,
  VoiceConnectionEvent,
  VoiceDevicesEvent,
  VoiceDeviceStateEvent,
  VoiceEngineErrorEvent,
  VoiceEngineEvent,
  VoiceEngineReadyEvent,
  VoiceRoomEvent,
  VoiceSpeakersEvent,
} from "./voice-engine-protocol";

// What the page and main pass over the voice engine bridge
// (main/ipc/handlers/voice-engine-handlers.ts).
//
// Main owns the engine and its room, so the voice goes on while the page
// reloads. It fetches the tickets, answers needTicket, brings a crashed engine
// back into its room with the latest settings, and remembers the echo
// decisions; none of that reaches the page. The page asks and is told.

/** The room of a voice session: a lobby's, or a 1:1 call's. */
export interface VoiceRoomRef {
  kind: "room" | "call";
  id: string;
}

export interface MediaSessionRequest {
  room: VoiceRoomRef;
  /** After `unreachable`: asks as a client without a voice engine, which moves the room to LiveKit. */
  withoutVoiceEngine?: boolean;
}

/**
 * Which system carries the room's voice (POST /media/session). A ticket for the
 * voice server stays in main: the page enters the room with voiceEngineJoin.
 */
export type MediaSession =
  | { provider: "ses"; canSpeak: boolean }
  | { provider: "livekit"; livekit: LiveKitTokenPayload };

/** Attributes the app gives a member. The call's own two are in features/livekit. */
export const VOICE_ATTRIBUTE = {
  /** "1" while the microphone is off. Main sends it together with setMuted. */
  muted: "muted",
  /** "1" from just before a camera is published until it is off. */
  camera: "ct.camera",
  /** The same for an old-style screen share, in a 1:1 call only: a room has its roster for that. */
  screen: "ct.screen",
} as const;

/** What the page may tell the engine itself; everything else goes through main. */
export type VoicePageCommand =
  | SetE2eeKeyCommand
  | SetMutedCommand
  | SetDeafenedCommand
  | SetVolumeCommand
  | SetMasterVolumeCommand
  | SetLevellingCommand
  | SetDevicesCommand
  | SetProcessingCommand
  | SetAttributesCommand
  | RoomMessageCommand
  | MicTestCommand;

/** Everything a page needs to show the voice as it is, also right after a reload. */
export interface VoiceEngineSnapshot {
  /** Whether this client says `ses-1`; false: LiveKit carries every room's voice. */
  available: boolean;
  /** The room main keeps the engine in, also while it is entered or restored. */
  room: VoiceRoomRef | null;
  muted: boolean;
  deafened: boolean;
  /** The last event of each kind; null before the first, and outside a room. */
  connection: VoiceConnectionEvent | null;
  members: VoiceRoomEvent | null;
  speakers: VoiceSpeakersEvent | null;
  devices: VoiceDevicesEvent | null;
  input: VoiceDeviceStateEvent | null;
  output: VoiceDeviceStateEvent | null;
}

export type VoiceRoomLostReason =
  /** The engine crashed and did not get back in. */
  | "engine"
  /** The voice server did not answer for 10 s. */
  | "unreachable"
  /** The backend named the other voice system. */
  | "providerChanged";

/** The engine's events the page gets, and two of main's own. */
export type VoiceBridgeEvent =
  | Exclude<
      VoiceEngineEvent,
      VoiceEngineReadyEvent | NeedTicketEvent | EchoDecisionEvent | VoiceEngineErrorEvent
    >
  /** `ses-1` is said from now on, or no longer. */
  | { type: "available"; available: boolean }
  /**
   * Main will not bring the engine back into this room. The page joins again
   * with createMediaSession, which may name the other voice system.
   */
  | { type: "roomLost"; room: VoiceRoomRef; reason: VoiceRoomLostReason };
