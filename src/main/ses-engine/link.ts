import type { VoiceRoomRef } from "../../shared/voice-engine-bridge";
import {
  VOICE_ENGINE_PROTOCOL_VERSION,
  type JoinCommand,
  type SwitchRoomCommand,
  type VoiceEngineCommand,
  type VoiceEngineEvent,
  type VoiceEngineReadyEvent,
} from "../../shared/voice-engine-protocol";
import type { EngineKind } from "../engine-process";

// Everything of the supervisor that depends on what the voice engine says and hears.

export const VOICE_ENGINE_KIND: EngineKind<VoiceEngineEvent, VoiceEngineReadyEvent> = {
  name: "voice engine",
  logPrefix: "[ses-engine]",
  isReady: (event): event is VoiceEngineReadyEvent =>
    event.type === "ready" && event.protocol === VOICE_ENGINE_PROTOCOL_VERSION,
  fatalExitCodes: [2],
};

/** What the supervisor asks for when it sets an engine up (voice-control.ts). */
export interface VoiceEngineLink {
  /** Sent to every new engine process, before it enters a room. */
  settings: () => VoiceEngineCommand[];
  /** Gets a ticket: one lets in once, so every entry needs its own. */
  entryCommand: (room: VoiceRoomRef) => Promise<JoinCommand | SwitchRoomCommand>;
}
