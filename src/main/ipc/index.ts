import { ipcMain } from "electron";
import { registerAdminOpsHandlers } from "./handlers/admin-ops-handlers";
import { registerAuthHandlers } from "./handlers/auth-handlers";
import { registerLobbyHandlers } from "./handlers/lobby-handlers";
import { registerDMHandlers } from "./handlers/dm-handlers";
import { registerAppHandlers } from "./handlers/app-handlers";
import { registerMusicHandlers } from "./handlers/music-handlers";
import { registerWatchHandlers } from "./handlers/watch-handlers";
import { registerMediaDiagnosticsHandlers } from "./handlers/media-diagnostics-handlers";
import { registerGuildHandlers } from "./handlers/guild-handlers";
import { registerScreenEngineHandlers } from "./handlers/screen-engine-handlers";
import { registerVoiceEngineHandlers } from "./handlers/voice-engine-handlers";
import {
  streamHub,
  getSessionStore,
  withAccessToken,
  backendClient,
} from "./context";
import { STREAM_PORT_REQUEST_CHANNEL } from "./stream-host-client";
import { isTrustedSender } from "./handle";
import { closeScreenEngineForQuit } from "../ekran-engine/instance";
import { closeVoiceEngineForQuit } from "../ses-engine/instance";

const IPC_INVOKE_CHANNELS = [
  "app:ping",
  "app:get-version",
  "desktop:get-version",
  "desktop:app-preferences-get",
  "desktop:app-preferences-set",
  "desktop:gif-enabled",
  "desktop:gif-search",
  "desktop:free-games",
  "desktop:notify",
  "desktop:app-relaunch",
  "desktop:update-check",
  "desktop:update-install",
  "desktop:update-state",
  "desktop:update-debug",
  "desktop:open-webrtc-internals",
  "desktop:screen-capture-sources",
  "desktop:open-screen-recording-settings",
  "desktop:open-microphone-settings",
  "desktop:running-game",
  "desktop:window-minimize",
  "desktop:window-toggle-maximize",
  "desktop:window-close",
  "desktop:window-attention",
  "desktop:window-show",
  "desktop:window-state",
  "desktop:auth-register",
  "desktop:auth-change-password",
  "desktop:auth-2fa-status",
  "desktop:auth-2fa-setup",
  "desktop:auth-2fa-enable",
  "desktop:auth-2fa-disable",
  "desktop:auth-2fa-recovery-codes",
  "desktop:auth-login",
  "desktop:auth-forgot-password",
  "desktop:auth-reset-password",
  "desktop:auth-send-verification-otp",
  "desktop:auth-verify-email",
  "desktop:auth-logout",
  "desktop:auth-delete-account",
  "desktop:auth-export-data",
  "desktop:auth-session",
  "desktop:auth-profile",
  "desktop:auth-profile-update",
  "desktop:auth-users",
  "desktop:auth-user-lookup",
  "desktop:auth-user-card",
  "desktop:auth-presence",
  "desktop:auth-blocks",
  "desktop:auth-block",
  "desktop:auth-unblock",
  "desktop:auth-friends",
  "desktop:auth-friend-requests",
  "desktop:auth-friend-request-send",
  "desktop:auth-friend-accept",
  "desktop:auth-friend-remove",
  "desktop:auth-privacy",
  "desktop:auth-privacy-update",
  "desktop:user-directory-stream-start",
  "desktop:user-directory-stream-stop",
  "desktop:streams-probe",
  "desktop:admin-list-users",
  "desktop:admin-get-user",
  "desktop:admin-update-user",
  "desktop:admin-reset-password",
  "desktop:admin-delete-user",
  "desktop:admin-ban-user",
  "desktop:admin-list-voice-mutes",
  "desktop:admin-set-voice-mute",
  "desktop:admin-list-timeouts",
  "desktop:admin-clear-timeout",
  "desktop:admin-get-settings",
  "desktop:admin-list-minigames",
  "desktop:admin-update-settings",
  "desktop:admin-clear-profile-media",
  "desktop:admin-set-email-verified",
  "desktop:admin-cancel-deletion",
  "desktop:admin-unban-user",
  "desktop:admin-list-lobbies",
  "desktop:admin-list-lobby-events",
  "desktop:admin-get-stats",
  "desktop:admin-force-logout",
  "desktop:admin-reset-two-factor",
  "desktop:admin-list-emotes",
  "desktop:admin-delete-emote",
  "desktop:admin-set-emote-quota",
  "desktop:admin-kick-user",
  "desktop:chat-message-edit",
  "desktop:chat-message-reaction",
  "desktop:chat-direct-search",
  "desktop:chat-attachment-get",
  "desktop:chat-attachment-save",
  "desktop:chat-image-save",
  "desktop:chat-conversations",
  "desktop:direct-messages-list",
  "desktop:direct-messages-send",
  "desktop:direct-read",
  "desktop:direct-unread",
  "desktop:direct-typing",
  "desktop:direct-messages-start",
  "desktop:direct-messages-stop",
  "desktop:lobbies-list",
  "desktop:lobbies-states",
  "desktop:lobbies-create",
  "desktop:lobbies-update",
  "desktop:lobbies-delete",
  "desktop:lobbies-join",
  "desktop:lobbies-kick",
  "desktop:lobbies-move-member",
  "desktop:lobbies-timeout-member",
  "desktop:lobbies-clear-timeout",
  "desktop:lobbies-list-timeouts",
  "desktop:lobbies-mute-member",
  "desktop:lobbies-leave",
  "desktop:lobbies-mute",
  "desktop:lobbies-deafen",
  "desktop:lobbies-camera",
  "desktop:lobbies-screen",
  "desktop:lobbies-stream-preview-put",
  "desktop:lobbies-stream-preview-get",
  "desktop:emotes-list",
  "desktop:emotes-sample",
  "desktop:emotes-upload",
  "desktop:emotes-delete",
  "desktop:lobbies-emote",
  "desktop:minigame-list",
  "desktop:minigame-play",
  "desktop:minigame-soar",
  "desktop:minigame-scores",
  "desktop:minigame-score-submit",
  "desktop:minigame-leaderboard",
  "desktop:lobbies-stream-start",
  "desktop:lobbies-stream-stop",
  "desktop:livekit-token",
  "desktop:livekit-network-test-token",
  "desktop:lobbies-state",
  "desktop:lobby-messages-list",
  "desktop:lobby-messages-send",
  "desktop:lobby-messages-search",
  "desktop:lobby-messages-delete",
  "desktop:call-initiate",
  "desktop:call-accept",
  "desktop:call-reject",
  "desktop:call-cancel",
  "desktop:call-peer",
  "desktop:music-catalog",
  "desktop:music-state",
  "desktop:music-command",
  "desktop:watch-player-url",
  "desktop:watch-resolve",
  "desktop:watch-state",
  "desktop:watch-start",
  "desktop:watch-play",
  "desktop:watch-pause",
  "desktop:watch-seek",
  "desktop:watch-describe",
  "desktop:watch-stop",
  "desktop:admin-list-music-djs",
  "desktop:admin-grant-music-dj",
  "desktop:admin-revoke-music-dj",
  "desktop:admin-user-sessions",
  "desktop:admin-revoke-session",
  "desktop:admin-user-relations",
  "desktop:admin-remove-friend",
  "desktop:admin-set-block",
  "desktop:admin-send-password-reset",
  "desktop:admin-send-verification",
  "desktop:admin-ban-user-detailed",
  "desktop:admin-set-deletion",
  "desktop:admin-list-audit",
  "desktop:media-diagnostics-upload",
  "desktop:media-diagnostics-context",
  "desktop:admin-diagnostics-sessions",
  "desktop:admin-diagnostics-session",
  "desktop:admin-diagnostics-export-session",
  "desktop:admin-diagnostics-export-range",
  "desktop:admin-search-chat",
  "desktop:admin-delete-chat-message",
  "desktop:admin-redact-chat-message",
  "desktop:admin-purge-chat",
  "desktop:admin-remove-chat-reaction",
  "desktop:admin-list-attachments",
  "desktop:admin-delete-attachment",
  "desktop:admin-list-reports",
  "desktop:admin-update-report",
  "desktop:admin-lobby-features",
  "desktop:admin-create-lobby",
  "desktop:admin-delete-lobby",
  "desktop:admin-transfer-lobby",
  "desktop:admin-move-member",
  "desktop:admin-announce",
  "desktop:admin-disconnect-media",
  "desktop:admin-force-track-off",
  "desktop:admin-live-media",
  "desktop:admin-media-health",
  "desktop:admin-close-table",
  "desktop:admin-remove-table-player",
  "desktop:admin-delete-score",
  "desktop:admin-reset-leaderboard",
  "desktop:admin-music-queue",
  "desktop:admin-clear-music-queue",
  "desktop:admin-remove-music-track",
  "desktop:admin-rename-emote",
  "desktop:admin-upload-emote",
  "desktop:admin-list-ip-bans",
  "desktop:admin-ban-ip",
  "desktop:admin-ban-user-ip",
  "desktop:admin-unban-ip",
  "desktop:admin-list-invites",
  "desktop:admin-create-invite",
  "desktop:admin-delete-invite",
  "desktop:guilds",
  "desktop:screen-engine-attach",
  "desktop:screen-engine-ticket",
  "desktop:screen-engine-probe",
  "desktop:screen-engine-start-share",
  "desktop:screen-engine-stop-share",
  "desktop:screen-engine-watch",
  "desktop:screen-engine-unwatch",
  "desktop:screen-engine-viewer-report",
  "desktop:screen-engine-frame-channel",
  "desktop:screen-engine-decode-failed",
  "desktop:screen-engine-decode-caps",
  "desktop:screen-engine-self-preview",
  "desktop:media-session",
  "desktop:voice-engine-attach",
  "desktop:voice-engine-join",
  "desktop:voice-engine-leave",
  "desktop:voice-engine-command",
  "desktop:voice-engine-net-test",
] as const;

const clearIpcInvokeHandlers = (): void => {
  for (const channel of IPC_INVOKE_CHANNELS) {
    ipcMain.removeHandler(channel);
  }
};

export async function cleanupBeforeAppQuit(): Promise<void> {
  streamHub.stopAll();
  // Alongside the lobby leave: the engines get their grace period while that runs.
  const enginesClosed = Promise.all([closeScreenEngineForQuit(), closeVoiceEngineForQuit()]);

  const current = getSessionStore().get();
  if (current) {
    try {
      await withAccessToken((accessToken) => {
        return backendClient.lobby.leaveLobby(accessToken, undefined, "quit");
      });
    } catch {
      // Best-effort cleanup; app shutdown should continue even if backend is unreachable.
    }
  }
  await enginesClosed;
}

export function registerIpcHandlers(): void {
  // Electron dev reload can invoke this multiple times in the same process.
  // Remove previous handlers to keep registration idempotent.
  clearIpcInvokeHandlers();

  registerAppHandlers();
  registerAuthHandlers();
  registerAdminOpsHandlers();
  registerLobbyHandlers();
  registerDMHandlers();
  registerMusicHandlers();
  registerWatchHandlers();
  registerMediaDiagnosticsHandlers();
  registerGuildHandlers();
  registerScreenEngineHandlers();
  registerVoiceEngineHandlers();

  // Every page load asks for its port to the stream host (see the preload).
  // A listener rather than a handler: the answer is a port, posted back.
  ipcMain.removeAllListeners(STREAM_PORT_REQUEST_CHANNEL);
  ipcMain.on(STREAM_PORT_REQUEST_CHANNEL, (event) => {
    // A port to the stream host is as good as an invoke channel: the same
    // test as handle() decides who gets one.
    if (!isTrustedSender(event)) {
      console.warn(`[security] refused a stream port to ${event.senderFrame?.url || "a frame that is gone"}`);
      return;
    }
    streamHub.attach(event.sender);
  });
}
