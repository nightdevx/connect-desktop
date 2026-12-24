import { app } from "electron";
import type { LiveKitTokenPayload } from "../../shared/desktop-api-types";
import type { VoiceRoomRef } from "../../shared/voice-engine-bridge";
import { DesktopApiError } from "../clients/base-client";
import { backendClient, withAccessToken } from "../ipc/context";
import { mediaSessionAnswerSchema } from "../ipc/validators";
import type { VoiceTicket } from "./voice-control";

// The engine itself takes a plain ws: only to these.
const LOOPBACK = ["127.0.0.1", "[::1]"];

const requireSecureServerUrl = (serverUrl: string): void => {
  const { protocol, hostname } = new URL(serverUrl);
  if (protocol !== "wss:" && (app.isPackaged || !LOOPBACK.includes(hostname))) {
    throw new DesktopApiError("VALIDATION_ERROR", 400, "serverUrl must be a wss URL");
  }
};

/** Asks the backend how to enter a room's voice. Not logged: the answer is a credential. */
export const requestMediaSession = async (
  room: VoiceRoomRef | { kind: "test" },
  withoutVoiceEngine = false,
): Promise<VoiceTicket | { voiceProvider: "livekit"; livekit: LiveKitTokenPayload }> => {
  const answer = mediaSessionAnswerSchema.parse(
    await withAccessToken((token) => backendClient.media.createMediaSession(token, room, withoutVoiceEngine)),
  );
  if (answer.voiceProvider === "livekit") {
    return { voiceProvider: "livekit", livekit: answer.livekit as unknown as LiveKitTokenPayload };
  }
  requireSecureServerUrl(answer.serverUrl);
  return {
    voiceProvider: "ses",
    ticket: answer.ticket,
    serverUrl: answer.serverUrl,
    canSpeak: answer.canSpeak,
    roomId: answer.room.id,
  };
};
