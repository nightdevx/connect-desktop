import { gzipSync } from "node:zlib";
import type { LiveKitTokenPayload } from "../../shared/desktop-api-types";
import type { MediaDiagnosticsBatchWire } from "../../shared/media-diagnostics";
import type { EkranTicket, EkranTicketRequest } from "../../shared/screen-engine-bridge";
import type { VoiceRoomRef } from "../../shared/voice-engine-bridge";
import { VOICE_FEATURE } from "../ses-engine/voice-engine";
import { DesktopApiError, FEATURES_HEADER, getClientFeatures, type BaseClient } from "./base-client";

export class MediaClient {
  public constructor(private readonly baseClient: BaseClient) {}

  public async createLiveKitToken(
    accessToken: string,
    room?: string,
    videoOnly?: boolean,
  ): Promise<LiveKitTokenPayload> {
    const payload = { ...(room ? { room } : {}), ...(videoOnly ? { videoOnly } : {}) };
    return this.baseClient.request<LiveKitTokenPayload>("/media/livekit/token", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${accessToken}`,
      },
      body: JSON.stringify(payload),
    });
  }

  /**
   * How to enter a room's voice, whichever system carries it; the answer is not
   * checked here. A backend that does not know the route has only LiveKit.
   */
  public async createMediaSession(
    accessToken: string,
    room: VoiceRoomRef | { kind: "test" },
    withoutVoiceEngine: boolean,
  ): Promise<unknown> {
    const features = getClientFeatures().split(",");
    try {
      return await this.baseClient.request<unknown>("/media/session", {
        method: "POST",
        headers: {
          Authorization: `Bearer ${accessToken}`,
          [FEATURES_HEADER]: features.filter((name) => !withoutVoiceEngine || name !== VOICE_FEATURE).join(","),
        },
        body: JSON.stringify({ room }),
      });
    } catch (error) {
      if (room.kind === "test" || !(error instanceof DesktopApiError) || error.statusCode !== 404) {
        throw error;
      }
      const livekit = await this.createLiveKitToken(accessToken, room.kind === "call" ? `call_${room.id}` : room.id);
      return { voiceProvider: "livekit", livekit };
    }
  }

  /** A ticket for the screen server; 403 (ekran_disabled and others) means LiveKit. */
  public async createEkranTicket(accessToken: string, body: EkranTicketRequest): Promise<EkranTicket> {
    return this.baseClient.request<EkranTicket>("/ekran/ticket", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${accessToken}`,
      },
      body: JSON.stringify(body),
    });
  }

  public async createNetworkTestToken(accessToken: string): Promise<LiveKitTokenPayload> {
    return this.baseClient.request<LiveKitTokenPayload>("/media/livekit/network-test", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${accessToken}`,
      },
    });
  }

  public async initiateCall(
    accessToken: string,
    targetUserId: string,
  ): Promise<{ callId: string }> {
    return this.baseClient.request<{ callId: string }>("/media/livekit/call/initiate", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${accessToken}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ targetUserId }),
    });
  }

  public async acceptCall(
    accessToken: string,
    callId: string,
    callerId: string,
  ): Promise<{ ok: boolean }> {
    return this.baseClient.request<{ ok: boolean }>("/media/livekit/call/accept", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${accessToken}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ callId, callerId }),
    });
  }

  public async rejectCall(
    accessToken: string,
    callId: string,
    callerId: string,
  ): Promise<{ ok: boolean }> {
    return this.baseClient.request<{ ok: boolean }>("/media/livekit/call/reject", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${accessToken}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ callId, callerId }),
    });
  }

  public async cancelCall(
    accessToken: string,
    callId: string,
    targetUserId: string,
  ): Promise<{ ok: boolean }> {
    return this.baseClient.request<{ ok: boolean }>("/media/livekit/call/cancel", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${accessToken}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ callId, targetUserId }),
    });
  }

  // Whether the call's other party is connected to its room, as the SFU sees
  // it. Asked when hanging up, because this client's own room lists nobody
  // while it is being rebuilt. A GET with nothing in the body, so a server
  // that does not know the route answers 404 and the caller keeps its own view.
  public async getCallPeerStatus(
    accessToken: string,
    callId: string,
  ): Promise<{ peerConnected: boolean }> {
    return this.baseClient.request<{ peerConnected: boolean }>(
      `/media/livekit/call/${encodeURIComponent(callId)}/peer`,
      {
        method: "GET",
        headers: {
          Authorization: `Bearer ${accessToken}`,
        },
      },
    );
  }

  public async uploadDiagnostics(
    accessToken: string,
    batch: MediaDiagnosticsBatchWire,
  ): Promise<{ stored: boolean; enabled: boolean }> {
    return this.baseClient.request<{ stored: boolean; enabled: boolean }>(
      "/media-diagnostics",
      {
        method: "POST",
        headers: {
          Authorization: `Bearer ${accessToken}`,
          "Content-Type": "application/json",
          // 13-16 KB of JSON every 20 s shrinks about 13x; the server unpacks it.
          "Content-Encoding": "gzip",
        },
        body: gzipSync(JSON.stringify(batch)),
      },
      15_000,
    );
  }
}
