import { contextBridge, ipcRenderer } from "electron";
import type { DesktopApi } from "../shared/desktop-api-types";
import type { StreamingApi } from "../shared/streaming-contracts";
import type { StreamPortMessage } from "../shared/stream-host-contracts";

const STREAM_PORT_REQUEST_CHANNEL = "desktop:stream-port-request";
const STREAM_PORT_CHANNEL = "desktop:stream-port";
const DIRECT_MESSAGES_EVENT_CHANNEL = "desktop:direct-messages-event";
const LOBBY_STREAM_EVENT_CHANNEL = "desktop:lobbies-stream-event";
const USER_DIRECTORY_EVENT_CHANNEL = "desktop:user-directory-event";
const WINDOW_STATE_EVENT_CHANNEL = "desktop:window-state-changed";
const WINDOW_SHOWN_EVENT_CHANNEL = "desktop:window-shown-changed";
const SYSTEM_RESUMED_EVENT_CHANNEL = "desktop:system-resumed";
const UPDATE_EVENT_CHANNEL = "desktop:update-event";
const SCREEN_ENGINE_EVENT_CHANNEL = "desktop:screen-engine-event";
const SCREEN_ENGINE_HEALTH_CHANNEL = "desktop:screen-engine-health";
const VOICE_ENGINE_EVENT_CHANNEL = "desktop:voice-engine-event";
const SESSION_EXPIRED_CHANNEL = "desktop:session-expired";
const EMAIL_VERIFICATION_REQUIRED_CHANNEL = "desktop:email-verification-required";



// One ipcRenderer listener per channel, fanned out to every subscriber.
//
// The lobby stream has a dozen subscribers in the renderer (roster, chat,
// emotes, music, watch, games, unread counts, the membership watchdog...), and
// each used to add its own ipcRenderer listener: past ten, Node's
// MaxListenersExceededWarning fired on every session. One listener per
// channel, added with the first subscriber and removed with the last.
// Payloads that arrive on the stream port rather than over IPC, by channel.
const portDispatchers = new Map<string, (payload: unknown) => void>();

const createFanOut = <T>(channel: string) => {
  const listeners = new Set<(payload: T) => void>();
  const deliver = (payload: unknown): void => {
    for (const listener of [...listeners]) {
      listener(payload as T);
    }
  };
  const dispatch = (_event: Electron.IpcRendererEvent, payload: unknown): void => {
    deliver(payload);
  };
  portDispatchers.set(channel, deliver);
  return (listener: (payload: T) => void): (() => void) => {
    if (listeners.size === 0) {
      ipcRenderer.on(channel, dispatch);
    }
    listeners.add(listener);
    return () => {
      if (listeners.delete(listener) && listeners.size === 0) {
        ipcRenderer.removeListener(channel, dispatch);
      }
    };
  };
};

const subscribeLobbyStream = createFanOut<never>(LOBBY_STREAM_EVENT_CHANNEL);
const subscribeUserDirectory = createFanOut<never>(USER_DIRECTORY_EVENT_CHANNEL);
const subscribeDirectMessages = createFanOut<never>(DIRECT_MESSAGES_EVENT_CHANNEL);
const subscribeSystemResumed = createFanOut<never>(SYSTEM_RESUMED_EVENT_CHANNEL);
const subscribeScreenEngineEvent = createFanOut<never>(SCREEN_ENGINE_EVENT_CHANNEL);
const subscribeScreenEngineHealth = createFanOut<never>(SCREEN_ENGINE_HEALTH_CHANNEL);
const subscribeVoiceEngineEvent = createFanOut<never>(VOICE_ENGINE_EVENT_CHANNEL);

// The three streams' events come straight from the stream host, the utility
// process that holds their sockets, over a MessagePort: main is not on the
// path, so a busy main process no longer holds them up. Main hands this page
// its port when asked, and a new one whenever the host is restarted. Only a
// host restart still arrives over IPC: main tells each stream it was closed.
//
// The page's MessagePort, reduced to what is used here: the preload is compiled
// with main's settings, which carry no DOM types.
interface PagePort {
  onmessage: ((message: { data: StreamPortMessage }) => void) | null;
  close: () => void;
}
let streamPort: PagePort | null = null;
ipcRenderer.on(STREAM_PORT_CHANNEL, (event) => {
  streamPort?.close();
  streamPort = (event.ports[0] as PagePort | undefined) ?? null;
  if (streamPort) {
    streamPort.onmessage = (message) => {
      portDispatchers.get(message.data.channel)?.(message.data.payload);
    };
  }
});
ipcRenderer.send(STREAM_PORT_REQUEST_CHANNEL);

// Beats for main's freeze watch (src/main/page-recovery.ts): the timer beat
// says this page's thread still runs tasks, the frame beat after it that the
// page still draws. One animation frame a second, not a running loop, so an
// idle page stays idle; and only one asked for at a time, so a window left in
// the tray all night does not queue a frame for every second it was hidden.
// requestAnimationFrame comes through the same narrow view as PagePort.
const PAGE_BEAT_CHANNEL = "desktop:page-beat";
const pageFrames = globalThis as unknown as {
  requestAnimationFrame: (callback: () => void) => number;
};
let pageFrameAsked = false;
setInterval(() => {
  ipcRenderer.send(PAGE_BEAT_CHANNEL, "timer");
  if (!pageFrameAsked) {
    pageFrameAsked = true;
    pageFrames.requestAnimationFrame(() => {
      pageFrameAsked = false;
      ipcRenderer.send(PAGE_BEAT_CHANNEL, "frame");
    });
  }
}, 1_000);

const STREAMING_LOOPBACK_START_CHANNEL = "streaming:loopback-start";
const STREAMING_LOOPBACK_STOP_CHANNEL = "streaming:loopback-stop";
// Copies of streaming-contracts.ts: a sandboxed preload cannot import it.
const STREAMING_LOOPBACK_PORT_CHANNEL = "streaming:loopback-port";
const LOOPBACK_PORT_MESSAGE_TYPE = "connect:loopback-port";

// The PCM port goes on to the page, which moves it into its AudioWorklet
// (loopback-audio.ts). contextBridge cannot carry a MessagePort; posting it to
// this same window can, and only this window's listeners receive it.
const pageWindow = globalThis as unknown as {
  postMessage: (message: unknown, targetOrigin: string, transfer: unknown[]) => void;
};
ipcRenderer.on(STREAMING_LOOPBACK_PORT_CHANNEL, (event) => {
  if (event.ports[0]) {
    pageWindow.postMessage({ type: LOOPBACK_PORT_MESSAGE_TYPE }, "*", [event.ports[0]]);
  }
});

// The same way for the app's own sound to the voice engine (page-sound-contracts.ts).
// No port in the answer: the engine does not take it.
const SOUND_PORT_CHANNEL = "desktop:sound-port";
const SOUND_PORT_MESSAGE_TYPE = "connect:sound-port";
ipcRenderer.on(SOUND_PORT_CHANNEL, (event, id: number) => {
  pageWindow.postMessage({ type: SOUND_PORT_MESSAGE_TYPE, id }, "*", [...event.ports]);
});

const desktopApi: DesktopApi = {
  platform: process.platform,
  getAppVersion: async () => ipcRenderer.invoke("desktop:get-version"),
  getAppPreferences: async () =>
    ipcRenderer.invoke("desktop:app-preferences-get"),
  setAppPreferences: async (payload) =>
    ipcRenderer.invoke("desktop:app-preferences-set", payload),
  relaunchApp: async () => ipcRenderer.invoke("desktop:app-relaunch"),
  checkForAppUpdates: async () => ipcRenderer.invoke("desktop:update-check"),
  installDownloadedUpdate: async () =>
    ipcRenderer.invoke("desktop:update-install"),
  launchMockUpdateDebug: async () => ipcRenderer.invoke("desktop:update-debug"),
  openWebRtcInternals: async () => ipcRenderer.invoke("desktop:open-webrtc-internals"),
  getUpdateState: async () => ipcRenderer.invoke("desktop:update-state"),
  onUpdateEvent: (listener) => {
    const wrappedListener = (
      _event: Electron.IpcRendererEvent,
      payload: unknown,
    ) => {
      listener(payload as Parameters<typeof listener>[0]);
    };

    ipcRenderer.on(UPDATE_EVENT_CHANNEL, wrappedListener);

    return () => {
      ipcRenderer.removeListener(UPDATE_EVENT_CHANNEL, wrappedListener);
    };
  },
  ping: async () => ipcRenderer.invoke("app:ping"),
  register: async (payload) =>
    ipcRenderer.invoke("desktop:auth-register", payload),
  changePassword: async (payload) =>
    ipcRenderer.invoke("desktop:auth-change-password", payload),
  twoFactorStatus: async () => ipcRenderer.invoke("desktop:auth-2fa-status"),
  twoFactorSetup: async (payload) => ipcRenderer.invoke("desktop:auth-2fa-setup", payload),
  twoFactorEnable: async (payload) => ipcRenderer.invoke("desktop:auth-2fa-enable", payload),
  twoFactorDisable: async (payload) => ipcRenderer.invoke("desktop:auth-2fa-disable", payload),
  twoFactorRecoveryCodes: async (payload) =>
    ipcRenderer.invoke("desktop:auth-2fa-recovery-codes", payload),
  login: async (payload) => ipcRenderer.invoke("desktop:auth-login", payload),
  forgotPassword: async (payload) =>
    ipcRenderer.invoke("desktop:auth-forgot-password", payload),
  resetPassword: async (payload) =>
    ipcRenderer.invoke("desktop:auth-reset-password", payload),
  sendVerificationOTP: async (payload) =>
    ipcRenderer.invoke("desktop:auth-send-verification-otp", payload),
  verifyEmail: async (payload) =>
    ipcRenderer.invoke("desktop:auth-verify-email", payload),
  logout: async () => ipcRenderer.invoke("desktop:auth-logout"),
  deleteAccount: async (payload) =>
    ipcRenderer.invoke("desktop:auth-delete-account", payload),
  exportAccountData: async () => ipcRenderer.invoke("desktop:auth-export-data"),
  getSession: async () => ipcRenderer.invoke("desktop:auth-session"),
  // Push, not poll. The renderer re-reads the session only on mount, so without
  // main announcing it the workspace stayed mounted after the session died.
  onSessionExpired: (listener) => {
    const wrappedListener = (
      _event: Electron.IpcRendererEvent,
      payload: unknown,
    ) => {
      listener(payload as Parameters<typeof listener>[0]);
    };

    ipcRenderer.on(SESSION_EXPIRED_CHANNEL, wrappedListener);

    return () => {
      ipcRenderer.removeListener(SESSION_EXPIRED_CHANNEL, wrappedListener);
    };
  },
  onEmailVerificationRequired: (listener) => {
    const wrappedListener = (): void => listener();
    ipcRenderer.on(EMAIL_VERIFICATION_REQUIRED_CHANNEL, wrappedListener);
    return () => {
      ipcRenderer.removeListener(EMAIL_VERIFICATION_REQUIRED_CHANNEL, wrappedListener);
    };
  },
  getAuthProfile: async () => ipcRenderer.invoke("desktop:auth-profile"),
  updateAuthProfile: async (payload) =>
    ipcRenderer.invoke("desktop:auth-profile-update", payload),
  getRegisteredUsers: async () => ipcRenderer.invoke("desktop:auth-users"),
  lookupUserByUsername: async (payload) =>
    ipcRenderer.invoke("desktop:auth-user-lookup", payload),
  getUserCard: async (payload) =>
    ipcRenderer.invoke("desktop:auth-user-card", payload),
  startUserDirectoryStream: async () =>
    ipcRenderer.invoke("desktop:user-directory-stream-start"),
  stopUserDirectoryStream: async () =>
    ipcRenderer.invoke("desktop:user-directory-stream-stop"),
  onUserDirectoryEvent: (listener) => subscribeUserDirectory(listener),
  listLobbies: async () => ipcRenderer.invoke("desktop:lobbies-list"),
  startLobbyStream: async () =>
    ipcRenderer.invoke("desktop:lobbies-stream-start"),
  stopLobbyStream: async () =>
    ipcRenderer.invoke("desktop:lobbies-stream-stop"),
  onLobbyStreamEvent: (listener) => subscribeLobbyStream(listener),
  probeStreams: async () => ipcRenderer.invoke("desktop:streams-probe"),
  getLobbyStates: async () => ipcRenderer.invoke("desktop:lobbies-states"),
  createLobby: async (payload) =>
    ipcRenderer.invoke("desktop:lobbies-create", payload),
  updateLobby: async (payload) =>
    ipcRenderer.invoke("desktop:lobbies-update", payload),
  deleteLobby: async (payload) =>
    ipcRenderer.invoke("desktop:lobbies-delete", payload),
  joinLobby: async (payload) =>
    ipcRenderer.invoke("desktop:lobbies-join", payload),
  kickLobbyMember: async (payload) =>
    ipcRenderer.invoke("desktop:lobbies-kick", payload),
  moveLobbyMember: async (payload) =>
    ipcRenderer.invoke("desktop:lobbies-move-member", payload),
  timeoutLobbyMember: async (payload) =>
    ipcRenderer.invoke("desktop:lobbies-timeout-member", payload),
  clearLobbyTimeout: async (payload) =>
    ipcRenderer.invoke("desktop:lobbies-clear-timeout", payload),
  listLobbyTimeouts: async (payload) =>
    ipcRenderer.invoke("desktop:lobbies-list-timeouts", payload),
  muteLobbyMember: async (payload) =>
    ipcRenderer.invoke("desktop:lobbies-mute-member", payload),
  leaveLobby: async (payload) =>
    ipcRenderer.invoke("desktop:lobbies-leave", payload),
  setLobbyMuted: async (payload) =>
    ipcRenderer.invoke("desktop:lobbies-mute", payload),
  setLobbyDeafened: async (payload) =>
    ipcRenderer.invoke("desktop:lobbies-deafen", payload),
  setLobbyCameraEnabled: async (payload) =>
    ipcRenderer.invoke("desktop:lobbies-camera", payload),
  setLobbyScreenSharing: async (payload) =>
    ipcRenderer.invoke("desktop:lobbies-screen", payload),
  postStreamPreview: async (payload) =>
    ipcRenderer.invoke("desktop:lobbies-stream-preview-put", payload),
  getStreamPreview: async (payload) =>
    ipcRenderer.invoke("desktop:lobbies-stream-preview-get", payload),
  sendLobbyEmote: async (payload) =>
    ipcRenderer.invoke("desktop:lobbies-emote", payload),
  listMinigameTables: async () => ipcRenderer.invoke("desktop:minigame-list"),
  playMinigame: async (payload) =>
    ipcRenderer.invoke("desktop:minigame-play", payload),
  soarMinigame: async (payload) =>
    ipcRenderer.invoke("desktop:minigame-soar", payload),
  listMinigameScores: async (payload) => ipcRenderer.invoke("desktop:minigame-scores", payload ?? {}),
  submitMinigameScore: async (payload) =>
    ipcRenderer.invoke("desktop:minigame-score-submit", payload),
  getMinigameLeaderboard: async (payload) =>
    ipcRenderer.invoke("desktop:minigame-leaderboard", payload),
  listEmotes: async (payload) => ipcRenderer.invoke("desktop:emotes-list", payload ?? {}),
  getEmoteSample: async (payload) =>
    ipcRenderer.invoke("desktop:emotes-sample", payload),
  uploadEmote: async (payload) =>
    ipcRenderer.invoke("desktop:emotes-upload", payload),
  deleteEmote: async (payload) =>
    ipcRenderer.invoke("desktop:emotes-delete", payload),
  createLiveKitToken: async (payload) =>
    ipcRenderer.invoke("desktop:livekit-token", payload),
  createNetworkTestToken: async () =>
    ipcRenderer.invoke("desktop:livekit-network-test-token"),
  uploadMediaDiagnostics: async (payload) =>
    ipcRenderer.invoke("desktop:media-diagnostics-upload", payload),
  getMediaDiagnosticsContext: async () =>
    ipcRenderer.invoke("desktop:media-diagnostics-context"),
  initiateCall: async (payload) =>
    ipcRenderer.invoke("desktop:call-initiate", payload),
  acceptCall: async (payload) =>
    ipcRenderer.invoke("desktop:call-accept", payload),
  rejectCall: async (payload) =>
    ipcRenderer.invoke("desktop:call-reject", payload),
  cancelCall: async (payload) =>
    ipcRenderer.invoke("desktop:call-cancel", payload),
  getCallPeerStatus: async (payload) =>
    ipcRenderer.invoke("desktop:call-peer", payload),
  getMusicCatalog: async () => ipcRenderer.invoke("desktop:music-catalog"),
  getMusicState: async (payload) =>
    ipcRenderer.invoke("desktop:music-state", payload),
  sendMusicCommand: async (payload) =>
    ipcRenderer.invoke("desktop:music-command", payload),
  adminListMusicDJs: async (guildId) => ipcRenderer.invoke("desktop:admin-list-music-djs", { guildId }),
  adminGrantMusicDJ: async (userId, guildId) =>
    ipcRenderer.invoke("desktop:admin-grant-music-dj", { userId, guildId }),
  adminRevokeMusicDJ: async (userId, guildId) =>
    ipcRenderer.invoke("desktop:admin-revoke-music-dj", { userId, guildId }),
  getWatchPlayerUrl: async () => ipcRenderer.invoke("desktop:watch-player-url"),
  resolveWatchSource: async (payload) => ipcRenderer.invoke("desktop:watch-resolve", payload),
  getWatchState: async (payload) => ipcRenderer.invoke("desktop:watch-state", payload),
  startWatch: async (payload) => ipcRenderer.invoke("desktop:watch-start", payload),
  playWatch: async (payload) => ipcRenderer.invoke("desktop:watch-play", payload),
  pauseWatch: async (payload) => ipcRenderer.invoke("desktop:watch-pause", payload),
  seekWatch: async (payload) => ipcRenderer.invoke("desktop:watch-seek", payload),
  describeWatch: async (payload) => ipcRenderer.invoke("desktop:watch-describe", payload),
  stopWatch: async (payload) => ipcRenderer.invoke("desktop:watch-stop", payload),
  listScreenCaptureSources: async (options) =>
    ipcRenderer.invoke("desktop:screen-capture-sources", options),
  openScreenRecordingSettings: async () =>
    ipcRenderer.invoke("desktop:open-screen-recording-settings"),
  openMicrophoneSettings: async () => ipcRenderer.invoke("desktop:open-microphone-settings"),
  getRunningGame: async () => ipcRenderer.invoke("desktop:running-game"),
  getLobbyState: async (payload) =>
    ipcRenderer.invoke("desktop:lobbies-state", payload),
  listLobbyMessages: async (payload) =>
    ipcRenderer.invoke("desktop:lobby-messages-list", payload),
  sendLobbyMessage: async (payload) =>
    ipcRenderer.invoke("desktop:lobby-messages-send", payload),
  deleteLobbyMessage: async (payload) =>
    ipcRenderer.invoke("desktop:lobby-messages-delete", payload),
  editChatMessage: async (payload) =>
    ipcRenderer.invoke("desktop:chat-message-edit", payload),
  setChatReaction: async (payload) =>
    ipcRenderer.invoke("desktop:chat-message-reaction", payload),
  searchLobbyMessages: async (payload) =>
    ipcRenderer.invoke("desktop:lobby-messages-search", payload),
  searchDirectMessages: async (payload) =>
    ipcRenderer.invoke("desktop:chat-direct-search", payload),
  getChatAttachment: async (payload) =>
    ipcRenderer.invoke("desktop:chat-attachment-get", payload),
  saveChatAttachment: async (payload) =>
    ipcRenderer.invoke("desktop:chat-attachment-save", payload),
  saveChatImage: async (payload) =>
    ipcRenderer.invoke("desktop:chat-image-save", payload),
  listConversations: async () =>
    ipcRenderer.invoke("desktop:chat-conversations"),
  listDirectMessages: async (payload) =>
    ipcRenderer.invoke("desktop:direct-messages-list", payload),
  sendDirectMessage: async (payload) =>
    ipcRenderer.invoke("desktop:direct-messages-send", payload),
  startDirectMessagesStream: async () =>
    ipcRenderer.invoke("desktop:direct-messages-start"),
  stopDirectMessagesStream: async () =>
    ipcRenderer.invoke("desktop:direct-messages-stop"),
  onDirectMessagesEvent: (listener) => subscribeDirectMessages(listener),
  minimizeWindow: async () => ipcRenderer.invoke("desktop:window-minimize"),
  toggleMaximizeWindow: async () =>
    ipcRenderer.invoke("desktop:window-toggle-maximize"),
  closeWindow: async () => ipcRenderer.invoke("desktop:window-close"),
  setWindowAttention: async (payload) =>
    ipcRenderer.invoke("desktop:window-attention", payload),
  showWindow: async (payload) => ipcRenderer.invoke("desktop:window-show", payload),
  getWindowState: async () => ipcRenderer.invoke("desktop:window-state"),
  onSystemResumed: (listener) => subscribeSystemResumed(listener),
  screenEngineAttach: async () => ipcRenderer.invoke("desktop:screen-engine-attach"),
  screenEngineTicket: async (payload) => ipcRenderer.invoke("desktop:screen-engine-ticket", payload),
  screenEngineProbe: async (payload) => ipcRenderer.invoke("desktop:screen-engine-probe", payload),
  screenEngineStartShare: async (payload) => ipcRenderer.invoke("desktop:screen-engine-start-share", payload),
  screenEngineStopShare: async (payload) => ipcRenderer.invoke("desktop:screen-engine-stop-share", payload),
  screenEngineWatch: async (payload) => ipcRenderer.invoke("desktop:screen-engine-watch", payload),
  screenEngineUnwatch: async (payload) => ipcRenderer.invoke("desktop:screen-engine-unwatch", payload),
  screenEngineViewerReport: async (payload) =>
    ipcRenderer.invoke("desktop:screen-engine-viewer-report", payload),
  screenEngineFrameChannel: async () => ipcRenderer.invoke("desktop:screen-engine-frame-channel"),
  screenEngineDecodeFailed: async (payload) => ipcRenderer.invoke("desktop:screen-engine-decode-failed", payload),
  screenEngineDecodeCaps: async (payload) => ipcRenderer.invoke("desktop:screen-engine-decode-caps", payload),
  screenEngineSelfPreview: async (payload) => ipcRenderer.invoke("desktop:screen-engine-self-preview", payload),
  onScreenEngineEvent: (listener) => subscribeScreenEngineEvent(listener),
  onScreenEngineHealth: (listener) => subscribeScreenEngineHealth(listener),
  createMediaSession: async (payload) => ipcRenderer.invoke("desktop:media-session", payload),
  voiceEngineAttach: async () => ipcRenderer.invoke("desktop:voice-engine-attach"),
  voiceEngineJoin: async (payload) => ipcRenderer.invoke("desktop:voice-engine-join", payload),
  voiceEngineLeave: async () => ipcRenderer.invoke("desktop:voice-engine-leave"),
  voiceEngineCommand: async (command) => ipcRenderer.invoke("desktop:voice-engine-command", command),
  voiceEngineNetTest: async () => ipcRenderer.invoke("desktop:voice-engine-net-test"),
  onVoiceEngineEvent: (listener) => subscribeVoiceEngineEvent(listener),
  openSoundPort: (id, capture) => ipcRenderer.send(SOUND_PORT_CHANNEL, id, capture),
  onWindowStateChanged: (listener) => {
    const wrappedListener = (
      _event: Electron.IpcRendererEvent,
      payload: unknown,
    ) => {
      listener(payload as Parameters<typeof listener>[0]);
    };

    ipcRenderer.on(WINDOW_STATE_EVENT_CHANNEL, wrappedListener);

    return () => {
      ipcRenderer.removeListener(WINDOW_STATE_EVENT_CHANNEL, wrappedListener);
    };
  },
  onWindowShownChanged: (listener) => {
    const wrappedListener = (_event: Electron.IpcRendererEvent, shown: unknown) => {
      listener(shown === true);
    };

    ipcRenderer.on(WINDOW_SHOWN_EVENT_CHANNEL, wrappedListener);

    return () => {
      ipcRenderer.removeListener(WINDOW_SHOWN_EVENT_CHANNEL, wrappedListener);
    };
  },
  setPresence: async (payload) =>
    ipcRenderer.invoke("desktop:auth-presence", payload),
  listBlockedUsers: async () => ipcRenderer.invoke("desktop:auth-blocks"),
  blockUser: async (payload) => ipcRenderer.invoke("desktop:auth-block", payload),
  unblockUser: async (payload) =>
    ipcRenderer.invoke("desktop:auth-unblock", payload),
  listFriends: async () => ipcRenderer.invoke("desktop:auth-friends"),
  listFriendRequests: async () =>
    ipcRenderer.invoke("desktop:auth-friend-requests"),
  sendFriendRequest: async (payload) =>
    ipcRenderer.invoke("desktop:auth-friend-request-send", payload),
  acceptFriendRequest: async (payload) =>
    ipcRenderer.invoke("desktop:auth-friend-accept", payload),
  removeFriend: async (payload) =>
    ipcRenderer.invoke("desktop:auth-friend-remove", payload),
  getPrivacySettings: async () => ipcRenderer.invoke("desktop:auth-privacy"),
  updatePrivacySettings: async (payload) =>
    ipcRenderer.invoke("desktop:auth-privacy-update", payload),
  markDirectRead: async (payload) =>
    ipcRenderer.invoke("desktop:direct-read", payload),
  getDirectUnreadCounts: async (payload) =>
    ipcRenderer.invoke("desktop:direct-unread", payload),
  sendDirectTyping: async (payload) =>
    ipcRenderer.invoke("desktop:direct-typing", payload),
  isGifPickerEnabled: async () => ipcRenderer.invoke("desktop:gif-enabled"),
  searchGifs: async (payload) => ipcRenderer.invoke("desktop:gif-search", payload),
  getFreeGames: async (payload) => ipcRenderer.invoke("desktop:free-games", payload),
  onFreeGamesUpdated: (listener) => {
    const wrappedListener = (
      _event: Electron.IpcRendererEvent,
      payload: unknown,
    ) => {
      listener(payload as Parameters<typeof listener>[0]);
    };

    ipcRenderer.on("desktop:free-games-updated", wrappedListener);

    return () => {
      ipcRenderer.removeListener("desktop:free-games-updated", wrappedListener);
    };
  },
  notify: async (payload) => ipcRenderer.invoke("desktop:notify", payload),
  onNotificationActivated: (listener) => {
    const wrappedListener = (
      _event: Electron.IpcRendererEvent,
      payload: unknown,
    ) => {
      listener(payload as Parameters<typeof listener>[0]);
    };

    ipcRenderer.on("desktop:notification-activated", wrappedListener);

    return () => {
      ipcRenderer.removeListener(
        "desktop:notification-activated",
        wrappedListener,
      );
    };
  },
  onHotkey: (listener) => {
    const wrappedListener = (
      _event: Electron.IpcRendererEvent,
      payload: unknown,
    ) => {
      listener(payload as Parameters<typeof listener>[0]);
    };

    ipcRenderer.on("desktop:hotkey", wrappedListener);

    return () => {
      ipcRenderer.removeListener("desktop:hotkey", wrappedListener);
    };
  },
  adminListUsers: async (params) => ipcRenderer.invoke("desktop:admin-list-users", params),
  adminGetUser: async (userId) => ipcRenderer.invoke("desktop:admin-get-user", userId),
  adminUpdateUser: async (userId, payload) => ipcRenderer.invoke("desktop:admin-update-user", { userId, payload }),
  adminResetPassword: async (userId, newPassword) => ipcRenderer.invoke("desktop:admin-reset-password", { userId, newPassword }),
  adminDeleteUser: async (userId, reason) => ipcRenderer.invoke("desktop:admin-delete-user", { userId, reason }),
  adminBanUser: async (userId) => ipcRenderer.invoke("desktop:admin-ban-user", userId),
  adminListVoiceMutes: async () => ipcRenderer.invoke("desktop:admin-list-voice-mutes"),
  adminSetVoiceMute: async (payload) =>
    ipcRenderer.invoke("desktop:admin-set-voice-mute", payload),
  adminListTimeouts: async () => ipcRenderer.invoke("desktop:admin-list-timeouts"),
  adminClearTimeout: async (payload) =>
    ipcRenderer.invoke("desktop:admin-clear-timeout", payload),
  guilds: async (action, payload) => ipcRenderer.invoke("desktop:guilds", action, payload),
  adminOps: {
    userSessions: async (payload) => ipcRenderer.invoke("desktop:admin-user-sessions", payload),
    revokeSession: async (payload) => ipcRenderer.invoke("desktop:admin-revoke-session", payload),
    userRelations: async (payload) => ipcRenderer.invoke("desktop:admin-user-relations", payload),
    removeFriend: async (payload) => ipcRenderer.invoke("desktop:admin-remove-friend", payload),
    setBlock: async (payload) => ipcRenderer.invoke("desktop:admin-set-block", payload),
    sendPasswordReset: async (payload) => ipcRenderer.invoke("desktop:admin-send-password-reset", payload),
    sendVerification: async (payload) => ipcRenderer.invoke("desktop:admin-send-verification", payload),
    banUser: async (payload) => ipcRenderer.invoke("desktop:admin-ban-user-detailed", payload),
    setDeletion: async (payload) => ipcRenderer.invoke("desktop:admin-set-deletion", payload),
    listAudit: async (payload) => ipcRenderer.invoke("desktop:admin-list-audit", payload),
    searchChat: async (payload) => ipcRenderer.invoke("desktop:admin-search-chat", payload),
    deleteChatMessage: async (payload) => ipcRenderer.invoke("desktop:admin-delete-chat-message", payload),
    redactChatMessage: async (payload) => ipcRenderer.invoke("desktop:admin-redact-chat-message", payload),
    purgeChat: async (payload) => ipcRenderer.invoke("desktop:admin-purge-chat", payload),
    removeChatReaction: async (payload) => ipcRenderer.invoke("desktop:admin-remove-chat-reaction", payload),
    listAttachments: async (payload) => ipcRenderer.invoke("desktop:admin-list-attachments", payload),
    deleteAttachment: async (payload) => ipcRenderer.invoke("desktop:admin-delete-attachment", payload),
    listReports: async (payload) => ipcRenderer.invoke("desktop:admin-list-reports", payload),
    updateReport: async (payload) => ipcRenderer.invoke("desktop:admin-update-report", payload),
    lobbyFeatures: async () => ipcRenderer.invoke("desktop:admin-lobby-features", {}),
    createLobby: async (payload) => ipcRenderer.invoke("desktop:admin-create-lobby", payload),
    deleteLobby: async (payload) => ipcRenderer.invoke("desktop:admin-delete-lobby", payload),
    transferLobby: async (payload) => ipcRenderer.invoke("desktop:admin-transfer-lobby", payload),
    moveMember: async (payload) => ipcRenderer.invoke("desktop:admin-move-member", payload),
    announce: async (payload) => ipcRenderer.invoke("desktop:admin-announce", payload),
    disconnectMedia: async (payload) => ipcRenderer.invoke("desktop:admin-disconnect-media", payload),
    forceTrackOff: async (payload) => ipcRenderer.invoke("desktop:admin-force-track-off", payload),
    liveMedia: async () => ipcRenderer.invoke("desktop:admin-live-media", {}),
    mediaHealth: async () => ipcRenderer.invoke("desktop:admin-media-health", {}),
    closeTable: async (payload) => ipcRenderer.invoke("desktop:admin-close-table", payload),
    removeTablePlayer: async (payload) => ipcRenderer.invoke("desktop:admin-remove-table-player", payload),
    deleteScore: async (payload) => ipcRenderer.invoke("desktop:admin-delete-score", payload),
    resetLeaderboard: async (payload) => ipcRenderer.invoke("desktop:admin-reset-leaderboard", payload),
    musicQueue: async (payload) => ipcRenderer.invoke("desktop:admin-music-queue", payload),
    clearMusicQueue: async (payload) => ipcRenderer.invoke("desktop:admin-clear-music-queue", payload),
    removeMusicTrack: async (payload) => ipcRenderer.invoke("desktop:admin-remove-music-track", payload),
    renameEmote: async (payload) => ipcRenderer.invoke("desktop:admin-rename-emote", payload),
    uploadEmote: async (payload) => ipcRenderer.invoke("desktop:admin-upload-emote", payload),
    listIpBans: async () => ipcRenderer.invoke("desktop:admin-list-ip-bans", {}),
    banIp: async (payload) => ipcRenderer.invoke("desktop:admin-ban-ip", payload),
    banUserIp: async (payload) => ipcRenderer.invoke("desktop:admin-ban-user-ip", payload),
    unbanIp: async (payload) => ipcRenderer.invoke("desktop:admin-unban-ip", payload),
    listInvites: async () => ipcRenderer.invoke("desktop:admin-list-invites", {}),
    createInvite: async (payload) => ipcRenderer.invoke("desktop:admin-create-invite", payload),
    deleteInvite: async (payload) => ipcRenderer.invoke("desktop:admin-delete-invite", payload),
    listDiagnosticSessions: async (payload) => ipcRenderer.invoke("desktop:admin-diagnostics-sessions", payload),
    getDiagnosticSession: async (payload) => ipcRenderer.invoke("desktop:admin-diagnostics-session", payload),
    exportDiagnosticSession: async (payload) => ipcRenderer.invoke("desktop:admin-diagnostics-export-session", payload),
    exportDiagnosticRange: async (payload) => ipcRenderer.invoke("desktop:admin-diagnostics-export-range", payload),
  },
  adminGetSettings: async () => ipcRenderer.invoke("desktop:admin-get-settings"),
  adminListMinigames: async () => ipcRenderer.invoke("desktop:admin-list-minigames"),
  adminUpdateSettings: async (patch) =>
    ipcRenderer.invoke("desktop:admin-update-settings", patch),
  adminClearProfileMedia: async (userId) =>
    ipcRenderer.invoke("desktop:admin-clear-profile-media", userId),
  adminSetEmailVerified: async (payload) =>
    ipcRenderer.invoke("desktop:admin-set-email-verified", payload),
  adminCancelDeletion: async (userId) =>
    ipcRenderer.invoke("desktop:admin-cancel-deletion", userId),
  adminUnbanUser: async (userId) => ipcRenderer.invoke("desktop:admin-unban-user", userId),
  adminListLobbies: async (params) => ipcRenderer.invoke("desktop:admin-list-lobbies", params),
  adminListLobbyEvents: async (payload) => ipcRenderer.invoke("desktop:admin-list-lobby-events", payload),
  adminGetStats: async () => ipcRenderer.invoke("desktop:admin-get-stats"),
  adminKickUser: async (lobbyId, userId) => ipcRenderer.invoke("desktop:admin-kick-user", { lobbyId, userId }),
  adminForceLogout: async (userId) => ipcRenderer.invoke("desktop:admin-force-logout", { userId }),
  adminResetTwoFactor: async (userId) =>
    ipcRenderer.invoke("desktop:admin-reset-two-factor", { userId }),
  adminListEmotes: async () => ipcRenderer.invoke("desktop:admin-list-emotes"),
  adminDeleteEmote: async (emoteId) => ipcRenderer.invoke("desktop:admin-delete-emote", { emoteId }),
  adminSetEmoteQuota: async (payload) => ipcRenderer.invoke("desktop:admin-set-emote-quota", payload),
};

const streamingApi: StreamingApi = {
  startSystemAudioLoopback: async () =>
    ipcRenderer.invoke(STREAMING_LOOPBACK_START_CHANNEL),
  stopSystemAudioLoopback: async () =>
    ipcRenderer.invoke(STREAMING_LOOPBACK_STOP_CHANNEL),
};

contextBridge.exposeInMainWorld("desktopApi", desktopApi);
contextBridge.exposeInMainWorld("streaming", streamingApi);
