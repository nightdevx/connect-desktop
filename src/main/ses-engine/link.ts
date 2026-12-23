import type { EngineKind } from "../engine-process";

// Everything that depends on what the voice engine says and hears. Only `ready`
// is settled so far; the room commands come with the engine's own protocol.

export type VoiceEngineCommand = { type: string } & Record<string, unknown>;
export type VoiceEngineEvent = { type: string } & Record<string, unknown>;
export interface VoiceEngineReady extends VoiceEngineEvent {
  type: "ready";
  protocol: typeof VOICE_ENGINE_PROTOCOL_VERSION;
}

export const VOICE_ENGINE_PROTOCOL_VERSION = 1;

export const VOICE_ENGINE_KIND: EngineKind<VoiceEngineEvent, VoiceEngineReady> = {
  name: "voice engine",
  logPrefix: "[ses-engine]",
  isReady: (event): event is VoiceEngineReady =>
    event.type === "ready" && event.protocol === VOICE_ENGINE_PROTOCOL_VERSION,
  fatalExitCodes: [2],
};

/** How a room is entered and left. */
export interface VoiceEngineLink {
  /** Asks the backend for a new ticket: one lets in once, so every entry needs its own. */
  joinCommand: (roomId: string) => Promise<VoiceEngineCommand>;
  leaveCommand: (roomId: string) => VoiceEngineCommand;
}

/** Null until the room commands exist: without them the engine is not started and `ses-1` not announced. */
export const voiceEngineLink: VoiceEngineLink | null = null;
