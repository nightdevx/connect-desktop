import { handle } from "../handle";
import { waitForVoiceEngine } from "../../ses-engine/voice-engine";
import {
  backendClient,
  streamHub,
  ok,
  fail,
  withAccessToken,
} from "../context";
import {
  guildScopeSchema,
  createLobbySchema,
  updateLobbySchema,
  deleteLobbySchema,
  lobbyJoinSchema,
  lobbyModerateSchema,
  lobbyMoveSchema,
  lobbyTimeoutSchema,
  lobbyBansSchema,
  lobbyModerateMuteSchema,
  lobbyLeaveSchema,
  lobbyMuteSchema,
  lobbyDeafenSchema,
  lobbyEnabledSchema,
  streamPreviewGetSchema,
  streamPreviewPutSchema,
  lobbyEmoteSchema,
  minigameActionSchema,
  minigameSoarSchema,
  minigameLeaderboardSchema,
  minigameScoreSchema,
  emoteUploadSchema,
  emoteIdSchema,
  lobbyStateSchema,
  lobbyMessagesListSchema,
  lobbyMessageSendSchema,
  lobbySearchSchema,
  lobbyMessageDeleteSchema,
  liveKitTokenSchema,
  initiateCallSchema,
  acceptCallSchema,
  rejectCallSchema,
  cancelCallSchema,
  callPeerSchema,
} from "../validators";

export function registerLobbyHandlers(): void {
  handle("desktop:lobbies-list", async () => {
    try {
      const result = await withAccessToken((accessToken) => {
        return backendClient.lobby.listLobbies(accessToken);
      });
      return ok(result);
    } catch (error) {
      return fail(error);
    }
  });

  handle("desktop:lobbies-states", async () => {
    try {
      const result = await withAccessToken((accessToken) => {
        return backendClient.lobby.listLobbyStates(accessToken);
      });
      return ok(result);
    } catch (error) {
      return fail(error);
    }
  });

  handle("desktop:lobbies-create", async (_event, payload: unknown) => {
    try {
      const parsed = createLobbySchema.parse(payload);
      const result = await withAccessToken((accessToken) => {
        return backendClient.lobby.createLobby(
          accessToken,
          parsed.name,
          parsed.isLocked,
          parsed.allowedUsers,
          parsed.password,
          parsed.isTextOnly,
          parsed.capacity,
          parsed.guildId,
        );
      });
      return ok(result);
    } catch (error) {
      return fail(error);
    }
  });

  handle("desktop:lobbies-update", async (_event, payload: unknown) => {
    try {
      const parsed = updateLobbySchema.parse(payload);
      const result = await withAccessToken((accessToken) => {
        return backendClient.lobby.updateLobby(
          accessToken,
          parsed.lobbyId,
          parsed.name,
          parsed.isLocked,
          parsed.allowedUsers,
          parsed.password,
          parsed.capacity,
          // Validated by the schema and expected by the client, but never
          // passed on: the room's feature switches did not reach the server.
          parsed.disabledFeatures,
          parsed.voiceEngine,
        );
      });
      return ok(result);
    } catch (error) {
      return fail(error);
    }
  });

  handle("desktop:lobbies-delete", async (_event, payload: unknown) => {
    try {
      const parsed = deleteLobbySchema.parse(payload);
      const result = await withAccessToken((accessToken) => {
        return backendClient.lobby.deleteLobby(accessToken, parsed.lobbyId);
      });
      return ok(result);
    } catch (error) {
      return fail(error);
    }
  });

  handle("desktop:lobbies-join", async (_event, payload: unknown) => {
    try {
      const parsed = lobbyJoinSchema.parse(payload);
      // The join tells the backend whether this client has a voice engine.
      await waitForVoiceEngine();
      const result = await withAccessToken((accessToken) => {
        return backendClient.lobby.joinLobby(accessToken, parsed.lobbyId, parsed.password);
      });
      return ok(result);
    } catch (error) {
      return fail(error);
    }
  });

  handle("desktop:lobbies-kick", async (_event, payload: unknown) => {
    try {
      const parsed = lobbyModerateSchema.parse(payload);
      const result = await withAccessToken((accessToken) => {
        return backendClient.lobby.kickLobbyMember(accessToken, parsed.lobbyId, parsed.userId);
      });
      return ok(result);
    } catch (error) {
      return fail(error);
    }
  });

  handle("desktop:lobbies-move-member", async (_event, payload: unknown) => {
    try {
      const parsed = lobbyMoveSchema.parse(payload);
      const result = await withAccessToken((accessToken) => {
        return backendClient.lobby.moveLobbyMember(
          accessToken,
          parsed.lobbyId,
          parsed.userId,
          parsed.targetLobbyId,
        );
      });
      return ok(result);
    } catch (error) {
      return fail(error);
    }
  });

  handle("desktop:lobbies-timeout-member", async (_event, payload: unknown) => {
    try {
      const parsed = lobbyTimeoutSchema.parse(payload);
      const result = await withAccessToken((accessToken) => {
        return backendClient.lobby.timeoutLobbyMember(
          accessToken,
          parsed.lobbyId,
          parsed.userId,
          parsed.durationSeconds,
        );
      });
      return ok(result);
    } catch (error) {
      return fail(error);
    }
  });

  handle("desktop:lobbies-clear-timeout", async (_event, payload: unknown) => {
    try {
      const parsed = lobbyModerateSchema.parse(payload);
      const result = await withAccessToken((accessToken) => {
        return backendClient.lobby.clearLobbyTimeout(accessToken, parsed.lobbyId, parsed.userId);
      });
      return ok(result);
    } catch (error) {
      return fail(error);
    }
  });

  handle("desktop:lobbies-list-timeouts", async (_event, payload: unknown) => {
    try {
      const parsed = lobbyBansSchema.parse(payload);
      const result = await withAccessToken((accessToken) => {
        return backendClient.lobby.listLobbyTimeouts(accessToken, parsed.lobbyId);
      });
      return ok(result);
    } catch (error) {
      return fail(error);
    }
  });

  handle("desktop:lobbies-mute-member", async (_event, payload: unknown) => {
    try {
      const parsed = lobbyModerateMuteSchema.parse(payload);
      const result = await withAccessToken((accessToken) => {
        return backendClient.lobby.muteLobbyMember(
          accessToken,
          parsed.lobbyId,
          parsed.userId,
          parsed.muted,
          parsed.durationSeconds,
        );
      });
      return ok(result);
    } catch (error) {
      return fail(error);
    }
  });

  handle("desktop:lobbies-leave", async (_event, payload: unknown) => {
    try {
      const parsed = lobbyLeaveSchema.parse(payload);
      const result = await withAccessToken((accessToken) => {
        return backendClient.lobby.leaveLobby(accessToken, parsed.lobbyId, parsed.reason);
      });
      return ok(result);
    } catch (error) {
      return fail(error);
    }
  });

  handle("desktop:lobbies-mute", async (_event, payload: unknown) => {
    try {
      const parsed = lobbyMuteSchema.parse(payload);
      const result = await withAccessToken((accessToken) => {
        return backendClient.lobby.setLobbyMuted(
          accessToken,
          parsed.lobbyId,
          parsed.muted,
        );
      });
      return ok(result);
    } catch (error) {
      return fail(error);
    }
  });

  handle("desktop:lobbies-deafen", async (_event, payload: unknown) => {
    try {
      const parsed = lobbyDeafenSchema.parse(payload);
      const result = await withAccessToken((accessToken) => {
        return backendClient.lobby.setLobbyDeafened(
          accessToken,
          parsed.lobbyId,
          parsed.deafened,
        );
      });
      return ok(result);
    } catch (error) {
      return fail(error);
    }
  });

  handle("desktop:lobbies-camera", async (_event, payload: unknown) => {
    try {
      const parsed = lobbyEnabledSchema.parse(payload);
      const result = await withAccessToken((accessToken) => {
        return backendClient.lobby.setLobbyCameraEnabled(
          accessToken,
          parsed.lobbyId,
          parsed.enabled,
        );
      });
      return ok(result);
    } catch (error) {
      return fail(error);
    }
  });

  handle("desktop:lobbies-screen", async (_event, payload: unknown) => {
    try {
      const parsed = lobbyEnabledSchema.parse(payload);
      const result = await withAccessToken((accessToken) => {
        return backendClient.lobby.setLobbyScreenSharing(
          accessToken,
          parsed.lobbyId,
          parsed.enabled,
        );
      });
      return ok(result);
    } catch (error) {
      return fail(error);
    }
  });

  handle("desktop:lobbies-stream-preview-put", async (_event, payload: unknown) => {
    try {
      const parsed = streamPreviewPutSchema.parse(payload);
      const result = await withAccessToken((accessToken) =>
        backendClient.lobby.putStreamPreview(accessToken, parsed.lobbyId, parsed.image),
      );
      return ok(result);
    } catch (error) {
      return fail(error);
    }
  });

  handle("desktop:lobbies-stream-preview-get", async (_event, payload: unknown) => {
    try {
      const parsed = streamPreviewGetSchema.parse(payload);
      const result = await withAccessToken((accessToken) =>
        backendClient.lobby.getStreamPreview(accessToken, parsed.lobbyId, parsed.userId),
      );
      return ok(result);
    } catch (error) {
      return fail(error);
    }
  });

  handle("desktop:emotes-list", async (_event, payload: unknown) => {
    try {
      const { guildId } = guildScopeSchema.parse(payload ?? {});
      const result = await withAccessToken((accessToken) => {
        return backendClient.lobby.listEmotes(accessToken, guildId);
      });
      return ok(result);
    } catch (error) {
      return fail(error);
    }
  });

  handle("desktop:emotes-sample", async (_event, payload: unknown) => {
    try {
      const parsed = emoteIdSchema.parse(payload);
      const result = await withAccessToken((accessToken) => {
        return backendClient.lobby.getEmoteSample(accessToken, parsed.emoteId);
      });
      return ok(result);
    } catch (error) {
      return fail(error);
    }
  });

  handle("desktop:emotes-upload", async (_event, payload: unknown) => {
    try {
      const parsed = emoteUploadSchema.parse(payload);
      const result = await withAccessToken((accessToken) => {
        return backendClient.lobby.uploadEmote(
          accessToken,
          parsed.name,
          parsed.dataUrl,
          parsed.guildId,
        );
      });
      return ok(result);
    } catch (error) {
      return fail(error);
    }
  });

  handle("desktop:emotes-delete", async (_event, payload: unknown) => {
    try {
      const parsed = emoteIdSchema.parse(payload);
      const result = await withAccessToken((accessToken) => {
        return backendClient.lobby.deleteEmote(accessToken, parsed.emoteId);
      });
      return ok(result);
    } catch (error) {
      return fail(error);
    }
  });

  handle("desktop:lobbies-emote", async (_event, payload: unknown) => {
    try {
      const parsed = lobbyEmoteSchema.parse(payload);
      const result = await withAccessToken((accessToken) => {
        return backendClient.lobby.sendLobbyEmote(
          accessToken,
          parsed.lobbyId,
          parsed.emote,
        );
      });
      return ok(result);
    } catch (error) {
      return fail(error);
    }
  });

  // Games live beside the lobby handlers rather than in a file of their own:
  // their frames ride the lobby websocket, so this is where somebody tracing
  // one back from the renderer looks first.
  handle("desktop:minigame-list", async () => {
    try {
      const result = await withAccessToken((accessToken) => {
        return backendClient.minigame.listTables(accessToken);
      });
      return ok(result);
    } catch (error) {
      return fail(error);
    }
  });

  handle("desktop:minigame-play", async (_event, payload: unknown) => {
    try {
      const body = minigameActionSchema.parse(payload);
      const result = await withAccessToken((accessToken) => {
        return backendClient.minigame.play(accessToken, body);
      });
      return ok(result);
    } catch (error) {
      return fail(error);
    }
  });

  handle("desktop:minigame-soar", async (_event, payload: unknown) => {
    try {
      const body = minigameSoarSchema.parse(payload);
      const result = await withAccessToken((accessToken) => {
        return backendClient.minigame.soar(accessToken, body);
      });
      return ok(result);
    } catch (error) {
      return fail(error);
    }
  });

  handle("desktop:minigame-scores", async (_event, payload: unknown) => {
    try {
      const { guildId } = guildScopeSchema.parse(payload ?? {});
      const result = await withAccessToken((accessToken) => {
        return backendClient.minigame.listScores(accessToken, guildId);
      });
      return ok(result);
    } catch (error) {
      return fail(error);
    }
  });

  handle(
    "desktop:minigame-score-submit",
    async (_event, payload: unknown) => {
      try {
        const parsed = minigameScoreSchema.parse(payload);
        const result = await withAccessToken((accessToken) => {
          return backendClient.minigame.submitScore(
            accessToken,
            parsed.game,
            parsed.score,
            parsed.guildId,
          );
        });
        return ok(result);
      } catch (error) {
        return fail(error);
      }
    },
  );

  handle("desktop:minigame-leaderboard", async (_event, payload: unknown) => {
    try {
      const parsed = minigameLeaderboardSchema.parse(payload);
      const result = await withAccessToken((accessToken) => {
        return backendClient.minigame.leaderboard(
          accessToken,
          parsed.game,
          parsed.limit,
          parsed.guildId,
        );
      });
      return ok(result);
    } catch (error) {
      return fail(error);
    }
  });

  handle("desktop:lobbies-stream-start", async (event) => {
    try {
      await withAccessToken(async (accessToken) => {
        await streamHub.start("lobby", event.sender, accessToken);
      });
      return ok({ started: true });
    } catch (error) {
      return fail(error);
    }
  });

  // The network came back or the machine woke: ask every stream socket whether
  // it is still there instead of redialling a healthy one. See StreamHub.probe.
  handle("desktop:streams-probe", async () => {
    try {
      streamHub.probe();
      return ok({ probed: true });
    } catch (error) {
      return fail(error);
    }
  });

  handle("desktop:lobbies-stream-stop", async (event) => {
    try {
      streamHub.stop("lobby", event.sender.id);
      return ok({ stopped: true });
    } catch (error) {
      return fail(error);
    }
  });

  handle("desktop:livekit-token", async (_event, payload: unknown) => {
    try {
      const parsed = liveKitTokenSchema.parse(payload);
      const result = await withAccessToken((accessToken) => {
        return backendClient.media.createLiveKitToken(accessToken, parsed.room, parsed.videoOnly);
      });
      return ok(result);
    } catch (error) {
      return fail(error);
    }
  });

  handle("desktop:livekit-network-test-token", async () => {
    try {
      const result = await withAccessToken((accessToken) => {
        return backendClient.media.createNetworkTestToken(accessToken);
      });
      return ok(result);
    } catch (error) {
      return fail(error);
    }
  });

  handle("desktop:lobbies-state", async (_event, payload: unknown) => {
    try {
      const parsed = lobbyStateSchema.parse(payload);
      const result = await withAccessToken((accessToken) => {
        return backendClient.lobby.getLobbyState(accessToken, parsed.lobbyId);
      });
      return ok(result);
    } catch (error) {
      return fail(error);
    }
  });

  handle("desktop:lobby-messages-list", async (_event, payload: unknown) => {
    try {
      const parsed = lobbyMessagesListSchema.parse(payload);
      const result = await withAccessToken((accessToken) => {
        return backendClient.chat.listLobbyMessages(
          accessToken,
          parsed.lobbyId,
          parsed.limit,
        );
      });
      return ok(result);
    } catch (error) {
      return fail(error);
    }
  });

  handle("desktop:lobby-messages-send", async (_event, payload: unknown) => {
    try {
      const parsed = lobbyMessageSendSchema.parse(payload);
      const result = await withAccessToken((accessToken) => {
        return backendClient.chat.sendLobbyMessage(accessToken, parsed.lobbyId, {
          body: parsed.body,
          replyToId: parsed.replyToId,
          attachment: parsed.attachment,
          clientNonce: parsed.clientNonce,
        });
      });
      return ok(result);
    } catch (error) {
      return fail(error);
    }
  });

  handle("desktop:lobby-messages-search", async (_event, payload: unknown) => {
    try {
      const parsed = lobbySearchSchema.parse(payload);
      const result = await withAccessToken((accessToken) => {
        return backendClient.chat.searchLobbyMessages(
          accessToken,
          parsed.lobbyId,
          parsed.query,
          parsed.limit,
        );
      });
      return ok(result);
    } catch (error) {
      return fail(error);
    }
  });

  handle("desktop:lobby-messages-delete", async (_event, payload: unknown) => {
    try {
      const parsed = lobbyMessageDeleteSchema.parse(payload);
      const result = await withAccessToken((accessToken) => {
        return backendClient.chat.deleteMessage(
          accessToken,
          parsed.messageId,
        );
      });
      return ok(result);
    } catch (error) {
      return fail(error);
    }
  });

  handle("desktop:call-initiate", async (_event, payload: unknown) => {
    try {
      const parsed = initiateCallSchema.parse(payload);
      const result = await withAccessToken((accessToken) => {
        return backendClient.media.initiateCall(accessToken, parsed.targetUserId);
      });
      return ok(result);
    } catch (error) {
      return fail(error);
    }
  });

  handle("desktop:call-accept", async (_event, payload: unknown) => {
    try {
      const parsed = acceptCallSchema.parse(payload);
      const result = await withAccessToken((accessToken) => {
        return backendClient.media.acceptCall(accessToken, parsed.callId, parsed.callerId);
      });
      return ok(result);
    } catch (error) {
      return fail(error);
    }
  });

  handle("desktop:call-reject", async (_event, payload: unknown) => {
    try {
      const parsed = rejectCallSchema.parse(payload);
      const result = await withAccessToken((accessToken) => {
        return backendClient.media.rejectCall(accessToken, parsed.callId, parsed.callerId);
      });
      return ok(result);
    } catch (error) {
      return fail(error);
    }
  });

  handle("desktop:call-cancel", async (_event, payload: unknown) => {
    try {
      const parsed = cancelCallSchema.parse(payload);
      const result = await withAccessToken((accessToken) => {
        return backendClient.media.cancelCall(accessToken, parsed.callId, parsed.targetUserId);
      });
      return ok(result);
    } catch (error) {
      return fail(error);
    }
  });

  handle("desktop:call-peer", async (_event, payload: unknown) => {
    try {
      const parsed = callPeerSchema.parse(payload);
      const result = await withAccessToken((accessToken) => {
        return backendClient.media.getCallPeerStatus(accessToken, parsed.callId);
      });
      return ok(result);
    } catch (error) {
      return fail(error);
    }
  });
}

