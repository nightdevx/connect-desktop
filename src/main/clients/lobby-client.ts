import type { LobbyDescriptor, LobbyTimeout } from "../../shared/auth-contracts";
import type {
  CustomEmoteSummary,
  LobbyJoinResult,
  LobbyLeaveReason,
} from "../../shared/desktop-api-types";
import { guildQuery, type BaseClient } from "./base-client";

// Frames kept for If-None-Match: one per (room, sharer) someone is looking at.
const MAX_HELD_PREVIEWS = 50;

export class LobbyClient {
  private readonly previews = new Map<
    string,
    { etag: string; frame: { image: string; capturedAt: string } }
  >();

  public constructor(private readonly baseClient: BaseClient) {}

  public async listLobbies(
    accessToken: string,
  ): Promise<{ lobbies: LobbyDescriptor[] }> {
    return this.baseClient.request<{ lobbies: LobbyDescriptor[] }>("/lobby/rooms", {
      method: "GET",
      headers: {
        Authorization: `Bearer ${accessToken}`,
      },
    });
  }

  public async createLobby(
    accessToken: string,
    name: string,
    isLocked?: boolean,
    allowedUsers?: string[],
    password?: string,
    isTextOnly?: boolean,
    capacity?: number,
    guildId?: string,
  ): Promise<{ lobby: LobbyDescriptor }> {
    return this.baseClient.request<{ lobby: LobbyDescriptor }>("/lobby/rooms", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${accessToken}`,
      },
      // isTextOnly is create-only: there is no edit path for it, so updateLobby
      // deliberately does not carry it.
      body: JSON.stringify({ guildId, name, isLocked, allowedUsers, password, isTextOnly, capacity }),
    });
  }

  public async updateLobby(
    accessToken: string,
    lobbyId: string,
    name: string,
    isLocked?: boolean,
    allowedUsers?: string[],
    password?: string | null,
    capacity?: number,
    disabledFeatures?: string[],
    voiceEngine?: boolean,
  ): Promise<{ lobby: LobbyDescriptor }> {
    const encodedLobbyID = encodeURIComponent(lobbyId);
    // password: undefined -> omit (keep current); string ("" clears) -> send.
    const body: Record<string, unknown> = { name, isLocked, allowedUsers, voiceEngine };
    if (password !== undefined) {
      body.password = password;
    }
    // Same rule as password: an omitted key leaves the room's ceiling alone, and
    // 0 hands it back to the server default.
    if (capacity !== undefined) {
      body.capacity = capacity;
    }
    if (disabledFeatures !== undefined) {
      body.disabledFeatures = disabledFeatures;
    }
    return this.baseClient.request<{ lobby: LobbyDescriptor }>(
      `/lobby/rooms/${encodedLobbyID}`,
      {
        method: "PATCH",
        headers: {
          Authorization: `Bearer ${accessToken}`,
        },
        body: JSON.stringify(body),
      },
    );
  }

  public async deleteLobby(
    accessToken: string,
    lobbyId: string,
  ): Promise<{ deleted: boolean; lobbyId: string }> {
    const encodedLobbyID = encodeURIComponent(lobbyId);
    return this.baseClient.request<{ deleted: boolean; lobbyId: string }>(
      `/lobby/rooms/${encodedLobbyID}`,
      {
        method: "DELETE",
        headers: {
          Authorization: `Bearer ${accessToken}`,
        },
      },
    );
  }

  public async joinLobby(
    accessToken: string,
    lobbyId: string,
    password?: string,
  ): Promise<LobbyJoinResult> {
    return this.baseClient.request<LobbyJoinResult>("/lobby/join", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${accessToken}`,
      },
      body: JSON.stringify({ lobbyId, password }),
    });
  }

  // A kick is only a removal. They are back in as soon as the 30-second
  // cooldown lapses, which is the point of it — keeping somebody out is
  // timeoutLobbyMember below, and it is a decision with a duration on it.
  public async kickLobbyMember(
    accessToken: string,
    lobbyId: string,
    userId: string,
  ): Promise<{ kicked: boolean }> {
    const room = encodeURIComponent(lobbyId);
    const target = encodeURIComponent(userId);
    return this.baseClient.request<{ kicked: boolean }>(
      `/media/livekit/lobbies/${room}/kick/${target}`,
      {
        method: "POST",
        headers: {
          Authorization: `Bearer ${accessToken}`,
        },
      },
    );
  }

  // Moves somebody from the room they are in into another one. Server-enforced
  // the same way a kick is: the target's client is told and follows, and its old
  // media session is evicted whether it follows or not.
  public async moveLobbyMember(
    accessToken: string,
    lobbyId: string,
    userId: string,
    targetLobbyId: string,
  ): Promise<{ moved: boolean; targetLobbyId: string }> {
    const room = encodeURIComponent(lobbyId);
    const target = encodeURIComponent(userId);
    return this.baseClient.request<{ moved: boolean; targetLobbyId: string }>(
      `/media/livekit/lobbies/${room}/move/${target}`,
      {
        method: "POST",
        headers: {
          Authorization: `Bearer ${accessToken}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ targetLobbyId }),
      },
    );
  }

  // durationSeconds omitted means the timeout stands until it is lifted by hand,
  // from the admin panel.
  public async timeoutLobbyMember(
    accessToken: string,
    lobbyId: string,
    userId: string,
    durationSeconds?: number,
  ): Promise<{ banned: boolean }> {
    const room = encodeURIComponent(lobbyId);
    const target = encodeURIComponent(userId);
    return this.baseClient.request<{ banned: boolean }>(
      `/lobby/rooms/${room}/bans/${target}`,
      {
        method: "POST",
        headers: {
          Authorization: `Bearer ${accessToken}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ durationSeconds }),
      },
    );
  }

  public async clearLobbyTimeout(
    accessToken: string,
    lobbyId: string,
    userId: string,
  ): Promise<{ unbanned: boolean }> {
    const room = encodeURIComponent(lobbyId);
    const target = encodeURIComponent(userId);
    return this.baseClient.request<{ unbanned: boolean }>(
      `/lobby/rooms/${room}/bans/${target}`,
      {
        method: "DELETE",
        headers: {
          Authorization: `Bearer ${accessToken}`,
        },
      },
    );
  }

  public async listLobbyTimeouts(
    accessToken: string,
    lobbyId: string,
  ): Promise<{ bans: LobbyTimeout[] }> {
    const room = encodeURIComponent(lobbyId);
    return this.baseClient.request<{ bans: LobbyTimeout[] }>(
      `/lobby/rooms/${room}/bans`,
      {
        method: "GET",
        headers: {
          Authorization: `Bearer ${accessToken}`,
        },
      },
    );
  }

  public async muteLobbyMember(
    accessToken: string,
    lobbyId: string,
    userId: string,
    muted: boolean,
    durationSeconds?: number,
  ): Promise<{ muted: boolean }> {
    const room = encodeURIComponent(lobbyId);
    const target = encodeURIComponent(userId);
    return this.baseClient.request<{ muted: boolean }>(
      `/media/livekit/lobbies/${room}/mute/${target}`,
      {
        method: "POST",
        headers: {
          Authorization: `Bearer ${accessToken}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ muted, durationSeconds }),
      },
    );
  }

  public async leaveLobby(
    accessToken: string,
    lobbyId?: string,
    reason?: LobbyLeaveReason,
  ): Promise<{ accepted: boolean; lobbyId: string }> {
    // The metadata rides the query string, never the body. The server's body
    // decoder refuses unknown fields, so a field added there would have every
    // leave refused by a server from before it existed; an older server simply
    // ignores the query. No lobbyId means everything, and says so with all=1.
    const query = new URLSearchParams();
    if (!lobbyId) {
      query.set("all", "1");
    }
    if (reason) {
      query.set("reason", reason);
    }
    const suffix = query.toString();
    return this.baseClient.request<{ accepted: boolean; lobbyId: string }>(
      suffix ? `/lobby/leave?${suffix}` : "/lobby/leave",
      {
        method: "POST",
        headers: {
          Authorization: `Bearer ${accessToken}`,
        },
        body: JSON.stringify(lobbyId ? { lobbyId } : {}),
      },
    );
  }

  public async setLobbyMuted(
    accessToken: string,
    lobbyId: string,
    muted: boolean,
  ): Promise<{ accepted: boolean; lobbyId: string }> {
    return this.baseClient.request<{ accepted: boolean; lobbyId: string }>("/lobby/mute", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${accessToken}`,
      },
      body: JSON.stringify({ lobbyId, muted }),
    });
  }

  public async setLobbyDeafened(
    accessToken: string,
    lobbyId: string,
    deafened: boolean,
  ): Promise<{ accepted: boolean; lobbyId: string }> {
    return this.baseClient.request<{ accepted: boolean; lobbyId: string }>(
      "/lobby/deafen",
      {
        method: "POST",
        headers: {
          Authorization: `Bearer ${accessToken}`,
        },
        body: JSON.stringify({ lobbyId, deafened }),
      },
    );
  }

  public async setLobbyCameraEnabled(
    accessToken: string,
    lobbyId: string,
    enabled: boolean,
  ): Promise<{ accepted: boolean; lobbyId: string }> {
    return this.baseClient.request<{ accepted: boolean; lobbyId: string }>(
      "/lobby/camera",
      {
        method: "POST",
        headers: {
          Authorization: `Bearer ${accessToken}`,
        },
        body: JSON.stringify({ lobbyId, enabled }),
      },
    );
  }

  public async setLobbyScreenSharing(
    accessToken: string,
    lobbyId: string,
    enabled: boolean,
  ): Promise<{ accepted: boolean; lobbyId: string }> {
    return this.baseClient.request<{ accepted: boolean; lobbyId: string }>(
      "/lobby/screen",
      {
        method: "POST",
        headers: {
          Authorization: `Bearer ${accessToken}`,
        },
        body: JSON.stringify({ lobbyId, enabled }),
      },
    );
  }

  public async putStreamPreview(
    accessToken: string,
    lobbyId: string,
    image: string,
  ): Promise<{ accepted: boolean }> {
    return this.baseClient.request<{ accepted: boolean }>(
      `/lobby/rooms/${encodeURIComponent(lobbyId)}/stream-preview`,
      {
        method: "POST",
        headers: { Authorization: `Bearer ${accessToken}` },
        body: JSON.stringify({ image }),
      },
    );
  }

  // Previews come back with an ETag; sending it again turns an unchanged frame
  // into a bodiless 304 and we answer with the frame we already hold.
  public async getStreamPreview(
    accessToken: string,
    lobbyId: string,
    userId: string,
  ): Promise<{ image: string; capturedAt: string }> {
    const key = `${lobbyId}/${userId}`;
    const held = this.previews.get(key);
    try {
      const { status, etag, body } = await this.baseClient.requestConditional<{
        image: string;
        capturedAt: string;
      }>(
        `/lobby/rooms/${encodeURIComponent(lobbyId)}/stream-preview/${encodeURIComponent(userId)}`,
        {
          method: "GET",
          headers: {
            Authorization: `Bearer ${accessToken}`,
            ...(held ? { "If-None-Match": held.etag } : {}),
          },
        },
      );
      if (status === 304 && held) {
        return held.frame;
      }
      if (!body) {
        throw new Error("empty stream preview");
      }
      this.previews.delete(key); // re-insert so the oldest entry is the first key
      if (etag) {
        this.previews.set(key, { etag, frame: body });
        if (this.previews.size > MAX_HELD_PREVIEWS) {
          this.previews.delete(this.previews.keys().next().value as string);
        }
      }
      return body;
    } catch (error) {
      this.previews.delete(key);
      throw error;
    }
  }

  // The emote id is validated server-side against a closed set; nothing here
  // needs to know what the sounds are.
  public async sendLobbyEmote(
    accessToken: string,
    lobbyId: string,
    emote: string,
  ): Promise<{ accepted: boolean }> {
    return this.baseClient.request<{ accepted: boolean }>(
      `/lobby/rooms/${encodeURIComponent(lobbyId)}/emote`,
      {
        method: "POST",
        headers: {
          Authorization: `Bearer ${accessToken}`,
        },
        body: JSON.stringify({ emote }),
      },
    );
  }

  // The uploaded soundboard. Listing carries no audio — see the sample call
  // below, which is the one that moves bytes and is read once per id.
  public async listEmotes(
    accessToken: string,
    guildId?: string,
  ): Promise<{ emotes: CustomEmoteSummary[]; quota: number; used: number }> {
    return this.baseClient.request(`/lobby/emotes${guildQuery(guildId)}`, {
      method: "GET",
      headers: { Authorization: `Bearer ${accessToken}` },
    });
  }

  public async getEmoteSample(
    accessToken: string,
    emoteId: string,
  ): Promise<{ id: string; name: string; mimeType: string; dataUrl: string }> {
    return this.baseClient.request(
      `/lobby/emotes/${encodeURIComponent(emoteId)}/sample`,
      {
        method: "GET",
        headers: { Authorization: `Bearer ${accessToken}` },
      },
    );
  }

  public async uploadEmote(
    accessToken: string,
    name: string,
    dataUrl: string,
    guildId?: string,
  ): Promise<{ emote: CustomEmoteSummary; quota: number; used: number }> {
    return this.baseClient.request(
      `/lobby/emotes`,
      {
        method: "POST",
        headers: { Authorization: `Bearer ${accessToken}` },
        body: JSON.stringify({ guildId, name, dataUrl }),
      },
      // A 400 KB body on a slow uplink is not a hung request; the default 8s
      // budget is sized for control-plane calls.
      30_000,
    );
  }

  public async deleteEmote(
    accessToken: string,
    emoteId: string,
  ): Promise<{ deleted: boolean }> {
    return this.baseClient.request(
      `/lobby/emotes/${encodeURIComponent(emoteId)}`,
      {
        method: "DELETE",
        headers: { Authorization: `Bearer ${accessToken}` },
      },
    );
  }

  public async getLobbyState(
    accessToken: string,
    lobbyId: string,
  ): Promise<{
    lobbyId: string;
    members: Array<{
      userId: string;
      username: string;
      joinedAt: string;
      muted: boolean;
      serverMuted: boolean;
      deafened: boolean;

      cameraEnabled: boolean;
      screenSharing: boolean;
    }>;
    size: number;
    revision: number;
  }> {
    const encodedLobbyId = encodeURIComponent(lobbyId);
    return this.baseClient.request<{
      lobbyId: string;
      members: Array<{
        userId: string;
        username: string;
        joinedAt: string;
        muted: boolean;
        serverMuted: boolean;
        deafened: boolean;
        cameraEnabled: boolean;
        screenSharing: boolean;
      }>;
      size: number;
      revision: number;
    }>(`/lobby/state?lobbyId=${encodedLobbyId}`, {
      method: "GET",
      headers: {
        Authorization: `Bearer ${accessToken}`,
      },
    });
  }

  public async listLobbyStates(accessToken: string): Promise<{
    lobbies: Array<{
      lobbyId: string;
      members: Array<{
        userId: string;
        username: string;
        joinedAt: string;
        muted: boolean;
        serverMuted: boolean;
        deafened: boolean;
        cameraEnabled: boolean;
        screenSharing: boolean;
      }>;
      size: number;
      revision: number;
    }>;
  }> {
    return this.baseClient.request<{
      lobbies: Array<{
        lobbyId: string;
        members: Array<{
          userId: string;
          username: string;
          joinedAt: string;
          muted: boolean;
          serverMuted: boolean;
          deafened: boolean;

          cameraEnabled: boolean;
          screenSharing: boolean;
        }>;
        size: number;
        revision: number;
      }>;
    }>("/lobby/states", {
      method: "GET",
      headers: {
        Authorization: `Bearer ${accessToken}`,
      },
    });
  }
}
