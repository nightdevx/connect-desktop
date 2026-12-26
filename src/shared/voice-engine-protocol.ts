// What main and the voice engine (ses-engine.exe) say to each other: one JSON
// object per line, commands on the engine's stdin, events on its stdout.
//
// A mirror of the engine's IPC schema, protocol 1. voice-engine-ipc.schema.json
// next to this file is a copy of the engine's own; scripts/check-voice-engine.cjs
// compares every type here with it. What each message does is described in the
// engine's docs/ses-engine-ipc.md.

export const VOICE_ENGINE_PROTOCOL_VERSION = 1;

/** Free-form and visible to the whole room. An empty value removes a key. */
export type VoiceAttributes = Record<string, string>;

export type EchoPath = "bypass" | "cancel";

export type VoiceEndReason =
  | "replaced"
  | "kicked"
  | "roomDeleted"
  | "banned"
  | "moved"
  | "serverShutdown"
  | "providerChanged"
  | "sessionEnded";

export type VoiceServerErrorCode =
  | "bad_ticket"
  | "version_mismatch"
  | "not_allowed"
  | "room_full"
  | "rate_limited"
  | "internal";

export type VoiceDeviceError =
  | "permission-denied"
  | "device-busy"
  | "no-device"
  | "device-lost"
  | "service-down"
  | "unsupported-format"
  | "other";

// --- commands (stdin) --------------------------------------------------------

/** Enters the ticket's room; also the answer to needTicket. */
export interface JoinCommand {
  type: "join";
  id?: string;
  url: string;
  ticket: string;
  /** A 1:1 call: nothing is sent or played before setE2eeKey. */
  e2ee?: boolean;
}

/** Goes to the ticket's room; the old one is heard until then. */
export interface SwitchRoomCommand {
  type: "switchRoom";
  id?: string;
  ticket: string;
}

export interface LeaveCommand {
  type: "leave";
  id?: string;
}

export interface SetE2eeKeyCommand {
  type: "setE2eeKey";
  id?: string;
  /** 32 bytes in base64; null: no sound until the next key. */
  key: string | null;
}

export interface SetMutedCommand {
  type: "setMuted";
  id?: string;
  on: boolean;
}

export interface SetDeafenedCommand {
  type: "setDeafened";
  id?: string;
  on: boolean;
}

export interface SetVolumeCommand {
  type: "setVolume";
  id?: string;
  userId: string;
  /** 0 to 200. */
  percent: number;
}

export interface SetMasterVolumeCommand {
  type: "setMasterVolume";
  id?: string;
  /** 0 to 200. */
  percent: number;
}

export interface SetLevellingCommand {
  type: "setLevelling";
  id?: string;
  on: boolean;
}

export interface SetDevicesCommand {
  type: "setDevices";
  id?: string;
  /** Null: the system's device for calls. */
  input: string | null;
  output: string | null;
  /** Ids of the microphones whose Windows sound processing stays on. */
  windowsProcessing: string[];
}

export interface SetProcessingCommand {
  type: "setProcessing";
  id?: string;
  noise: "off" | "natural" | "balanced" | "aggressive";
  echo: "auto" | "always" | "off";
  /** Automatic gain. */
  gain: boolean;
  /** 0 to 200. */
  microphonePercent: number;
}

/** The latest echoDecision of every output device, by device id. */
export interface SetEchoMemoryCommand {
  type: "setEchoMemory";
  id?: string;
  devices: Record<string, EchoPath>;
}

/** Merged into the own attributes. */
export interface SetAttributesCommand {
  type: "setAttributes";
  id?: string;
  set: VoiceAttributes;
}

export interface RoomMessageCommand {
  type: "roomMessage";
  id?: string;
  topic: string;
  data: string;
  /** User ids; missing or empty: everyone in the room. */
  to?: string[];
}

/** The processed microphone goes to the own speaker and not to the room. */
export interface MicTestCommand {
  type: "micTest";
  id?: string;
  on: boolean;
}

/** Tries the way to the server; a running room goes on beside it. */
export interface NetTestCommand {
  type: "netTest";
  id?: string;
  url: string;
  ticket: string;
}

export type VoiceEngineCommand =
  | JoinCommand
  | SwitchRoomCommand
  | LeaveCommand
  | SetE2eeKeyCommand
  | SetMutedCommand
  | SetDeafenedCommand
  | SetVolumeCommand
  | SetMasterVolumeCommand
  | SetLevellingCommand
  | SetDevicesCommand
  | SetProcessingCommand
  | SetEchoMemoryCommand
  | SetAttributesCommand
  | RoomMessageCommand
  | MicTestCommand
  | NetTestCommand;

// --- events (stdout) ---------------------------------------------------------

export interface VoiceEngineReadyEvent {
  type: "ready";
  version: string;
  protocol: typeof VOICE_ENGINE_PROTOCOL_VERSION;
  pid: number;
  /** Named pipe for the app's own sound; missing if it could not be opened. */
  soundPipe?: string;
}

export interface VoiceConnectionEvent {
  type: "connection";
  /** waiting: lost, the next attempt follows by itself. */
  state: "idle" | "connecting" | "joined" | "switching" | "waiting";
}

export interface VoiceRoomMember {
  userId: string;
  canSpeak: boolean;
  deafened: boolean;
  /** The music bot. */
  music: boolean;
  /** Null until the server has judged it. */
  quality: "good" | "fair" | "poor" | "lost" | null;
  attributes: VoiceAttributes;
}

/** The whole room: on entering it and after every change. */
export interface VoiceRoomEvent {
  type: "room";
  roomId: string;
  epoch: number;
  /** The own user id. */
  you: string;
  members: VoiceRoomMember[];
}

/** Everyone talking now, loudest first, this user included. */
export interface VoiceSpeakersEvent {
  type: "speakers";
  userIds: string[];
}

export interface VoiceRoomMessageEvent {
  type: "roomMessage";
  from: string;
  topic: string;
  data: string;
}

/** Get a new ticket for the room and send join; repeated until then. */
export interface NeedTicketEvent {
  type: "needTicket";
}

/** Out of the room; it does not go back by itself. */
export interface VoiceEndedEvent {
  type: "ended";
  reason: VoiceEndReason;
  /** newSession: ask the backend, which names the room and the voice system. */
  next: "stop" | "newSession";
}

export interface VoiceServerErrorEvent {
  type: "serverError";
  code: VoiceServerErrorCode;
  message: string;
}

export interface VoiceDevice {
  id: string;
  name: string;
  default: boolean;
  /** The system's default device for calls. */
  communications: boolean;
  /** A Bluetooth headset's call profile. */
  handsFree: boolean;
}

/** All devices: after the start and after every change. */
export interface VoiceDevicesEvent {
  type: "devices";
  inputs: VoiceDevice[];
  outputs: VoiceDevice[];
}

export interface VoiceDeviceStateEvent {
  type: "deviceState";
  direction: "input" | "output";
  state: "open" | "failed" | "closed";
  /** Id of the open device, which may be another than the wanted one. */
  device: string | null;
  /** Windows effects that stay active on it. */
  effects: string[];
  /** Set when failed. */
  error: VoiceDeviceError | null;
}

/** To be remembered for this output device and given back with setEchoMemory. */
export interface EchoDecisionEvent {
  type: "echoDecision";
  device: string;
  path: EchoPath;
}

/** During micTest: peaks since the last event, in dBFS; -100 is nothing. */
export interface VoiceLevelsEvent {
  type: "levels";
  raw: number;
  processed: number;
}

export interface VoiceLeg {
  lossPct: number;
  jitterMs: number;
}

/** Somebody heard here. The counts run since the person entered. */
export interface VoiceTalker {
  userId: string;
  delayMs: number;
  targetMs: number;
  /** Samples, 48,000 a second. */
  played: number;
  concealed: number;
  /** Frames. */
  late: number;
  skipped: number;
}

/** Once a second in a room. */
export interface VoiceEngineStatsEvent {
  type: "stats";
  rttMs: number | null;
  path: "udp" | "tunnel" | null;
  /** The own packets, as the server receives them. */
  up: VoiceLeg | null;
  /** The server's packets, as they arrive here. */
  down: VoiceLeg | null;
  protection: "clean" | "scattered" | "burst" | "scatteredNarrow" | "burstNarrow" | "congested" | "starved";
  noiseTier: "full" | "light" | "off";
  echoPath: EchoPath;
  echoLeakDb: number | null;
  /** 10 ms blocks the devices lost since they were opened. */
  missedInput: number;
  missedOutput: number;
  /** Null while nobody talks. */
  latency: {
    totalMs: number;
    networkMs: number;
    jitterBufferMs: number;
    outputMs: number;
    processingMs: number;
  } | null;
  talkers: VoiceTalker[];
}

/** Steps of netTest, in this order; the test ends with the last. */
export interface NetTestStepEvent {
  type: "netTestStep";
  step: "control" | "udp" | "voice" | "tunnel" | "reconnect";
  state: "running" | "passed" | "failed";
  rttMs: number | null;
  lossPct: number | null;
  jitterMs: number | null;
}

/** A command was refused; the engine goes on. */
export interface VoiceEngineErrorEvent {
  type: "error";
  id?: string;
  code: "bad_json" | "line_too_long" | "unknown_command" | "invalid_command" | "internal";
  message: string;
}

export type VoiceEngineEvent =
  | VoiceEngineReadyEvent
  | VoiceConnectionEvent
  | VoiceRoomEvent
  | VoiceSpeakersEvent
  | VoiceRoomMessageEvent
  | NeedTicketEvent
  | VoiceEndedEvent
  | VoiceServerErrorEvent
  | VoiceDevicesEvent
  | VoiceDeviceStateEvent
  | EchoDecisionEvent
  | VoiceLevelsEvent
  | VoiceEngineStatsEvent
  | NetTestStepEvent
  | VoiceEngineErrorEvent;
