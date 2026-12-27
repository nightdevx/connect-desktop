import { z } from "zod";

import { LOBBY_FEATURE_IDS, type LobbyFeatureId } from "../../shared/desktop-api-types";
import { USER_RESTRICTION_IDS, type AdminRuntimeSettingsPatch, type UserRestriction } from "../../shared/auth-contracts";
import type { Bound, ContractDrift } from "../../shared/api-contracts";
import type * as Auth from "../../shared/generated/auth";
import type * as Chat from "../../shared/generated/chat";
import type {
  EkranTicket,
  ScreenEngineProbePayload,
  ScreenEngineStartSharePayload,
  ScreenEngineStopSharePayload,
  ScreenEngineTicketPayload,
  ScreenEngineUnwatchPayload,
  ScreenEngineViewerReportPayload,
  ScreenEngineDecodeFailedPayload,
  ScreenEngineDecodeCapsPayload,
  ScreenEngineSelfPreviewPayload,
  ScreenEngineWatchPayload,
} from "../../shared/screen-engine-bridge";
import type { MediaSessionRequest, VoicePageCommand } from "../../shared/voice-engine-bridge";

export const loginSchema = z.object({
  username: z.string().min(3).max(64),
  password: z.string().min(8).max(256),
  totpCode: z.string().trim().min(1).max(32).optional(),
});

export const registerSchema = z.object({
  email: z.string().email().max(128),
  username: z.string().min(3).max(64),
  // 72 bytes, matching bcrypt's hard limit. Anything longer used to pass here
  // and then fail server-side with an unexplained 500.
  password: z.string().min(8).max(72),
});

export const forgotPasswordSchema = z.object({
  email: z.string().email().max(128),
});

// Codes are 8 digits now. The 6..8 range keeps any code issued just before a
// deploy usable for the rest of its 10-minute window.
const otpCode = z.string().regex(/^\d{6,8}$/, "code must be 6-8 digits");

export const resetPasswordSchema = z.object({
  email: z.string().email().max(128),
  code: otpCode,
  newPassword: z.string().min(8).max(72),
});

export const sendVerificationOTPSchema = z.object({
  email: z.string().email().max(128),
});

export const verifyEmailSchema = z.object({
  email: z.string().email().max(128),
  code: otpCode,
});

// Six digits or a recovery code; the server normalizes spaces, dashes, case.
const twoFactorCode = z.string().trim().min(6).max(12);

export const twoFactorSetupSchema = z.object({
  password: z.string().min(8).max(72),
});

export const twoFactorEnableSchema = z.object({
  code: twoFactorCode,
});

export const twoFactorConfirmSchema = z.object({
  password: z.string().min(8).max(72),
  code: twoFactorCode,
});

export const changePasswordSchema = z.object({
  currentPassword: z.string().min(8).max(72),
  newPassword: z.string().min(8).max(72),
});

export const updateProfileSchema = z.object({
  displayName: z.string().min(3).max(32),
  email: z.string().max(128).nullable().optional(),
  bio: z.string().max(240).nullable().optional(),
  // 14,000,000 characters of base64 ≈ a 10 MB picture, matching the backend's
  // maxAvatarDataURLLength. Keep the two in step: a value that passes here and
  // fails there is a 400 the user cannot act on.
  //
  // bannerUrl is not optional decoration here. z.object STRIPS keys it does not
  // declare, so leaving it out silently deleted the banner from every profile
  // save — and the backend reads an absent banner as "clear it", which is
  // exactly what a stripped key looks like from the other side.
  avatarUrl: z.string().max(14_000_000).nullable().optional(),
  bannerUrl: z.string().max(14_000_000).nullable().optional(),
  // Fractions of the source, so every one of them is inside 0..1. The server
  // clamps as well; this is what stops a malformed rect reaching it at all.
  bannerCrop: z
    .object({
      x: z.number().min(0).max(1),
      y: z.number().min(0).max(1),
      width: z.number().min(0).max(1),
      height: z.number().min(0).max(1),
    })
    .optional(),
  currentPassword: z.string().min(1).max(256).optional(),
});

export const deleteAccountSchema = z.object({
  password: z.string().min(8).max(72),
});

// Attachments ride inline as base64. 7,000,000 characters ≈ the 5 MB the
// backend accepts after decoding.
const attachmentUploadSchema = z.object({
  name: z.string().min(1).max(120),
  mimeType: z.string().max(128).optional().default(""),
  dataBase64: z.string().min(1).max(7_000_000),
});

// A message may be body-only or attachment-only, so the body floor is 0 here
// and the "not both empty" rule is enforced by the backend.
const messageBody = z.string().max(1200);
const messageId = z.string().min(2).max(128);
const searchQuery = z.string().min(1).max(128);
// Emoji are frequently multi-codepoint (ZWJ, skin tone); bound the length
// rather than demanding one character.
const reactionEmoji = z.string().min(1).max(64);

export const messageEditSchema = z.object({
  messageId,
  body: z.string().min(1).max(1200),
});

export const messageReactionSchema = z.object({
  messageId,
  emoji: reactionEmoji,
  // true adds, false removes. Explicit rather than a toggle so a double-click
  // race cannot flip it back on.
  add: z.boolean(),
});

export const attachmentFetchSchema = z.object({
  attachmentId: messageId,
});

// A remote image URL out of a message body. The handler re-checks it against
// the GIF provider allowlist before fetching — this only bounds the length.
export const saveImageUrlSchema = z.object({
  url: z.string().url().max(2048),
});

export const saveAttachmentSchema = z.object({
  attachmentId: messageId,
  // Only a default for the save dialog; the real name was already sanitized
  // server-side at upload.
  fileName: z.string().min(1).max(120),
});

export const lobbySearchSchema = z.object({
  lobbyId: z.string().min(2).max(128),
  query: searchQuery,
  limit: z.number().int().min(1).max(100).optional().default(40),
});

export const directSearchSchema = z.object({
  peerUserId: z.string().min(2).max(128),
  query: searchQuery,
  limit: z.number().int().min(1).max(100).optional().default(40),
});

// The server a room, a sound or a score belongs to. Omitted: NIGHT, which is
// what a backend from before servers assumes anyway.
export const guildIdSchema = z.string().min(1).max(128).optional();

export const createLobbySchema = z.object({
  guildId: guildIdSchema,
  name: z.string().min(2).max(64),
  isLocked: z.boolean().optional(),
  allowedUsers: z.array(z.string()).optional(),
  password: z.string().max(128).optional(),
  // Immutable after creation, so it has no counterpart in updateLobbySchema.
  isTextOnly: z.boolean().optional(),
  // The room's own member ceiling. Omitted means "use the server's default";
  // the server clamps the rest, so the bounds here only keep obvious nonsense
  // off the wire.
  capacity: z.number().int().min(2).max(100).optional(),
});

export const updateLobbySchema = z.object({
  lobbyId: z.string().min(2).max(128),
  name: z.string().min(2).max(64),
  isLocked: z.boolean().optional(),
  allowedUsers: z.array(z.string()).optional(),
  // undefined = keep current, "" = clear, string = set new password.
  password: z.string().max(128).nullable().optional(),
  // undefined = keep current, 0 = follow the server default, a number = set it.
  capacity: z.number().int().min(0).max(100).optional(),
  // The WHOLE list of features this room has switched off. undefined leaves it
  // alone; [] turns everything back on.
  disabledFeatures: z.array(z.enum(LOBBY_FEATURE_IDS as [LobbyFeatureId, ...LobbyFeatureId[]])).optional(),
  // undefined leaves it alone. Admins only: the server refuses it otherwise.
  voiceEngine: z.boolean().optional(),
});

export const deleteLobbySchema = z.object({
  lobbyId: z.string().min(2).max(128),
});

export const lobbyJoinSchema = z.object({
  lobbyId: z.string().min(2).max(128),
  password: z.string().max(128).optional(),
});

export const lobbyModerateSchema = z.object({
  lobbyId: z.string().min(2).max(128),
  userId: z.string().min(2).max(128),
});

// The destination is the one field a moderation action has ever needed beyond
// "who, where". Bounded like every other lobby id: the server resolves it
// against the real room list, so anything longer is not a room name.
export const lobbyMoveSchema = lobbyModerateSchema.extend({
  targetLobbyId: z.string().min(2).max(128),
});

// How long a restriction lasts. Omitted means indefinite — until a moderator
// lifts it — which is what every caller got before this existed. The ceiling
// matches maxRestrictionDuration on the server; a value past it is refused
// there rather than silently overflowing into a timestamp in the past.
const restrictionDurationSeconds = z
  .number()
  .int()
  .min(0)
  .max(365 * 24 * 60 * 60)
  .optional();

// A timeout keeps someone OUT of the lobby; a kick only removes them and lets
// them back after the cooldown. Two different decisions, two different routes.
export const lobbyTimeoutSchema = lobbyModerateSchema.extend({
  durationSeconds: restrictionDurationSeconds,
});

// Admin moderation and settings. Bounds mirror the server so a value that
// passes here and fails there is a 400 nobody can act on.
export const adminVoiceMuteSchema = z.object({
  userId: z.string().min(2).max(128),
  muted: z.boolean(),
  durationSeconds: restrictionDurationSeconds,
});

export const adminClearTimeoutSchema = z.object({
  lobbyId: z.string().min(2).max(128),
  userId: z.string().min(2).max(128),
});

export const adminEmailVerifiedSchema = z.object({
  userId: z.string().min(2).max(128),
  verified: z.boolean(),
});

// z.object STRIPS keys it does not list, silently. This schema named five of
// the panel's fields, so eight more -- maintenance, read-only, invite-only,
// e-mail domains, chat retention, queue size, music sources and the minimum
// app version -- left the panel, reached the server as an empty patch, and
// came back "Ayar uygulandı" unchanged. The type check below fails the build
// if a field is added to AdminRuntimeSettingsPatch and not here.
export const adminSettingsPatchSchema = z.object({
  registrationOpen: z.boolean().optional(),
  maxLobbies: z.number().int().min(1).max(1000).optional(),
  maxLobbiesPerUser: z.number().int().min(1).max(200).optional(),
  lobbyCapacity: z.number().int().min(2).max(100).optional(),
  guildsPerUser: z.number().int().min(1).max(100).optional(),
  membersPerGuild: z.number().int().min(2).max(100_000).optional(),
  roomsPerGuild: z.number().int().min(1).max(1000).optional(),
  guildCreationClosed: z.boolean().optional(),
  disabledMinigames: z.array(z.string().min(1).max(32)).max(64).optional(),
  maintenanceMode: z.boolean().optional(),
  maintenanceMessage: z.string().max(280).optional(),
  readOnly: z.boolean().optional(),
  inviteOnly: z.boolean().optional(),
  emailDomains: z.array(z.string().min(1).max(253)).max(64).optional(),
  chatRetentionDays: z.number().int().min(0).max(3650).optional(),
  maxQueuePerUser: z.number().int().min(1).max(500).optional(),
  musicSources: z.array(z.string().min(1).max(32)).max(32).optional(),
  minDesktopVersion: z
    .string()
    .regex(/^(\d+(\.\d+){1,3})?$/, "Sürüm 0.2.5 biçiminde olmalı.")
    .optional(),
  sesMotor: z
    .object({
      enabled: z.boolean(),
      calls: z.boolean(),
      lobbyIds: z.array(z.string().min(1).max(128)).max(500),
      guildIds: z.array(z.string().min(1).max(128)).max(500),
      userIds: z.array(z.string().min(1).max(128)).max(500),
    })
    .partial()
    .optional(),
});

const adminSettingsPatchCoversEveryField: [
  Exclude<keyof AdminRuntimeSettingsPatch, keyof typeof adminSettingsPatchSchema.shape>,
] extends [never]
  ? true
  : never = true;
void adminSettingsPatchCoversEveryField;

export const lobbyBansSchema = z.object({
  lobbyId: z.string().min(2).max(128),
});

export const lobbyModerateMuteSchema = lobbyModerateSchema.extend({
  muted: z.boolean().optional().default(true),
  durationSeconds: restrictionDurationSeconds,
});

export const lobbyStateSchema = z.object({
  lobbyId: z.string().min(2).max(128),
});

export const lobbyMessagesListSchema = z.object({
  lobbyId: z.string().min(2).max(128),
  limit: z.number().int().min(1).max(200).optional().default(80),
});

// The sender's id for one send, kept across its retries: the backend answers a
// repeat with the first message instead of a second copy. At most 64.
const clientNonce = z.string().min(1).max(64).optional();

export const lobbyMessageSendSchema = z.object({
  lobbyId: z.string().min(2).max(128),
  body: messageBody,
  replyToId: messageId.optional(),
  attachment: attachmentUploadSchema.optional(),
  clientNonce,
});

export const lobbyMessageDeleteSchema = z.object({
  messageId: z.string().min(2).max(128),
});

export const lobbyLeaveSchema = z.object({
  lobbyId: z.string().min(2).max(128).optional(),
  reason: z.enum(["user", "switch", "kicked", "quit"]).optional(),
}).optional().default({});

export const lobbyMuteSchema = z.object({
  lobbyId: z.string().min(2).max(128),
  muted: z.boolean(),
});

export const lobbyDeafenSchema = z.object({
  lobbyId: z.string().min(2).max(128),
  deafened: z.boolean(),
});

export const lobbyEnabledSchema = z.object({
  lobbyId: z.string().min(2).max(128),
  enabled: z.boolean(),
});

// The backend caps the JPEG at 160 KB; base64 adds a third.
export const streamPreviewPutSchema = z.object({
  lobbyId: z.string().min(2).max(128),
  image: z.string().startsWith("data:image/jpeg;base64,").max(230_000),
});

export const streamPreviewGetSchema = z.object({
  lobbyId: z.string().min(2).max(128),
  userId: z.string().min(2).max(128),
});

// The emote set is enforced by the backend, which is the only authority that
// matters; this bound just keeps an unbounded string out of the request body.
export const lobbyEmoteSchema = z.object({
  lobbyId: z.string().min(2).max(128),
  // Long enough for "custom:<nanosecond-timestamp>-<counter>"; the server is
  // what decides whether the id resolves.
  emote: z.string().min(1).max(96),
});

// Every rule the server cares about — whose turn, whether the cell is free,
// whether the caller is even seated — is enforced there. This shape only keeps
// a malformed body from becoming a round trip, and pins `action` to the five
// verbs so a typo fails at the bridge rather than as a 400 the page has to
// explain.
//
// No lobby id: a game table is its own lobby and belongs to no room.
export const minigameActionSchema = z.object({
  action: z.enum([
    "open",
    "configure",
    "join",
    "pick",
    "team",
    "start",
    "move",
    "restart",
    "leave",
    "watch",
    "unwatch",
  ]),
  // Validated against the catalogue server-side; this bound only stops an
  // unbounded string.
  game: z.string().min(1).max(32).optional(),
  tableId: z.string().min(1).max(64).optional(),
  // Table settings, for "configure". Bounded here only to stop nonsense
  // reaching the wire -- the server owns the real range and re-checks it,
  // because a client may send anything.
  handSize: z.number().int().min(1).max(64).optional(),
  // Loose on purpose, and looser than any game in the catalogue: this is here
  // to stop nonsense reaching the wire, not to be the rule. It WAS the rule by
  // accident -- an 8 written when the biggest table seated four -- and it
  // refused nine and ten seats at Uno before the server ever saw them, which
  // reads as the game rejecting a number it offers.
  maxSeats: z.number().int().min(2).max(32).optional(),
  mode: z.enum(["hizli", "klasik", "sinirsiz"]).optional(),
  teams: z.boolean().optional(),
  // The figure, for "pick"; the server knows how many there are.
  pawn: z.number().int().min(0).max(64).optional(),
  // The side to play on, for "team".
  team: z.number().int().min(1).max(8).optional(),
  // The largest board in the catalogue is 20x20, but the ceiling is
  // deliberately loose: a tighter one here would have to be edited every time a
  // bigger board is added, and the server rejects an out-of-range cell anyway.
  cell: z.number().int().min(0).max(4096).optional(),
  // Every non-grid move: a verb and its colon-separated arguments ("roll",
  // "keep:1,3,5", "place:12:4,5,6"), with chess's UCI as the degenerate case of
  // a verb with no arguments.
  //
  // It used to be min(4).max(5), which was exactly UCI and nothing else — a
  // bound that was correct while chess was the only game with a move string and
  // that silently refused every dice roll the moment one was not. The ceiling
  // is now the longest real move, a five-square blokus placement on a 20x20
  // board, with room to spare. The server parses it and rejects anything it
  // does not recognise, so this is a shape bound and not a rule.
  move: z.string().min(1).max(256).optional(),
});

export const minigameSoarSchema = z.object({
  tableId: z.string().min(1).max(64),
  on: z.boolean(),
  x: z.number().finite().optional(),
  z: z.number().finite().optional(),
});

// The real bounds are per game and live in internal/minigame/score.go, which
// knows a snake cannot be longer than its board. This is only the outer wall:
// a finite non-negative integer, so a NaN or an Infinity never becomes a round
// trip.
export const minigameScoreSchema = z.object({
  guildId: guildIdSchema,
  game: z.string().min(1).max(32),
  score: z.number().int().min(0).max(10_000_000),
});

export const minigameLeaderboardSchema = z.object({
  guildId: guildIdSchema,
  game: z.string().min(1).max(32),
  limit: z.number().int().min(1).max(100).optional(),
});

// The upload. Every bound here is also enforced server-side — this only stops
// an obviously bad request from becoming a round trip.
export const emoteUploadSchema = z.object({
  guildId: guildIdSchema,
  name: z.string().min(1).max(24),
  // 400 KB of base64, matching maxEmoteDataURLLength in the backend.
  dataUrl: z
    .string()
    .min(16)
    .max(400_000)
    .regex(/^data:audio\/[a-z0-9.+-]+;base64,/i, "audio data URL required"),
});

export const emoteIdSchema = z.object({
  emoteId: z.string().min(1).max(96),
});

export const adminEmoteQuotaSchema = z.object({
  userId: z.string().min(1).max(128).optional(),
  quota: z.number().int().min(0).max(50).nullable(),
});

export const liveKitTokenSchema = z.object({
  room: z.string().min(2).max(128).optional(),
  videoOnly: z.boolean().optional(),
}).optional().default({});

// "offline" is the invisible option (SelectablePresenceStatus). It was missing
// here, so choosing "Çevrimdışı görün" failed this parse, never reached the
// server, and friends kept seeing the user online.
export const setPresenceSchema = z.object({
  status: z.enum(["online", "idle", "dnd", "offline"]),
});

export const directTypingSchema = z.object({
  peerUserId: z.string().min(2).max(128),
});

export const directMessagesListSchema = z.object({
  peerUserId: z.string().min(2).max(128),
  limit: z.number().int().min(1).max(200).optional().default(80),
  // Message id cursor for the older-than page.
  before: z.string().min(2).max(128).optional(),
});

export const blockUserSchema = z.object({
  userId: z.string().min(2).max(128),
});

// Friend requests target a username, not an id; the backend pattern is
// ^[a-z0-9_.-]{3,32}$, so the length bound matches it rather than the id one.
export const friendRequestSendSchema = z.object({
  username: z.string().min(3).max(32),
});

// Every field optional: an omitted key means "leave unchanged", which is why
// this cannot be folded into updateProfileSchema's PUT semantics.
export const updatePrivacySchema = z.object({
  allowDirectMessagesFrom: z.enum(["everyone", "friends"]).optional(),
  allowCallsFrom: z.enum(["everyone", "friends"]).optional(),
  allowFriendRequests: z.boolean().optional(),
});

export const unreadCountsSchema = z.object({
  // Bounded: this becomes one query parameter per id.
  peerUserIds: z.array(z.string().min(2).max(128)).max(500),
});

export const markDirectReadSchema = z.object({
  peerUserId: z.string().min(2).max(128),
});

export const sendDirectMessageSchema = z.object({
  peerUserId: z.string().min(2).max(128),
  body: messageBody,
  replyToId: messageId.optional(),
  attachment: attachmentUploadSchema.optional(),
  clientNonce,
});

export const windowAttentionSchema = z.object({
  enabled: z.boolean(),
});

export const windowShowSchema = z.object({
  window: z.enum(["app", "game"]),
});

export const appPreferencesSchema = z.object({
  launchOnStartup: z.boolean().optional(),
  minimizeToTray: z.boolean().optional(),
  closeToTray: z.boolean().optional(),
  hardwareAcceleration: z.boolean().optional(),
  desktopNotifications: z.boolean().optional(),
  // Accelerators reach globalShortcut.register, so they are bounded here as
  // well as in the preference store's own sanitizer.
  hotkeyToggleMute: z.string().max(64).optional(),
  hotkeyToggleDeafen: z.string().max(64).optional(),
  pushToTalk: z.boolean().optional(),
  pushToTalkKey: z.string().max(100).optional(),
  freeGameNotifications: z.boolean().optional(),
  shareGameActivity: z.boolean().optional(),
});

// The query is user input that ends up in a URL the main process builds, so it
// is bounded here at the trust boundary. Empty is legal and means "trending".
// 100 characters is far past any real GIF search and short enough that the
// request line stays sane.
// The only field is a flag, and even that is bounded: main applies its own
// cooldown, so a renderer stuck in a loop cannot turn this into traffic.
export const freeGamesSchema = z
  .object({ refresh: z.boolean().optional() })
  .optional()
  .default({});

export const gifSearchSchema = z.object({
  query: z.string().max(100).optional(),
}).optional().default({});

export const notifySchema = z.object({
  // "free-game" is deliberately absent: that toast is raised by main's own
  // poller, and nothing the renderer sends should be able to impersonate it.
  kind: z.enum(["direct-message", "incoming-call", "lobby-message"]),
  // Rendered straight into an OS toast, so keep it to a sane length.
  title: z.string().min(1).max(120),
  body: z.string().min(1).max(400),
  peerUserId: z.string().min(2).max(128).optional(),
  lobbyId: z.string().min(1).max(128).optional(),
});

export const initiateCallSchema = z.object({
  targetUserId: z.string().min(2).max(128),
});

export const acceptCallSchema = z.object({
  callId: z.string().min(2).max(128),
  callerId: z.string().min(2).max(128),
});

export const rejectCallSchema = z.object({
  callId: z.string().min(2).max(128),
  callerId: z.string().min(2).max(128),
});

export const cancelCallSchema = z.object({
  callId: z.string().min(2).max(128),
  targetUserId: z.string().min(2).max(128),
});

export const callPeerSchema = z.object({
  callId: z.string().min(2).max(128),
});

// Every field the admin edit form sends. zod drops keys it does not know, and
// this schema once named only four of them: username, e-mail verification,
// the privacy choices, the admin note and the locked profile fields all
// vanished here, so "Kaydet" said done and the account never changed. strict()
// turns a future omission into an error instead of silence.
export const adminUpdateUserSchema = z.object({
  userId: z.string().min(2).max(128),
  payload: z
    .object({
      username: z.string().trim().min(3).max(32).optional(),
      displayName: z.string().min(3).max(32).optional(),
      email: z.string().max(128).nullable().optional(),
      emailVerified: z.boolean().optional(),
      bio: z.string().max(240).nullable().optional(),
      avatarUrl: z.string().max(4_000_000).nullable().optional(),
      bannerUrl: z.string().max(4_000_000).nullable().optional(),
      // Who may be given which role is the server's rank rule, not this one's.
      role: z.enum(["owner", "admin", "moderator", "member"]).optional(),
      allowDmFrom: z.enum(["everyone", "friends"]).optional(),
      allowCallsFrom: z.enum(["everyone", "friends"]).optional(),
      allowFriendRequests: z.boolean().optional(),
      adminNote: z.string().max(2000).optional(),
      restrictions: z.array(z.enum(USER_RESTRICTION_IDS as [UserRestriction, ...UserRestriction[]])).optional(),
      reason: z.string().max(280).optional(),
    })
    .strict(),
});

export const adminResetPasswordSchema = z.object({
  userId: z.string().min(2).max(128),
  newPassword: z.string().min(8).max(256),
});

export const adminDeleteUserSchema = z.object({
  userId: z.string().min(2).max(128),
  reason: z.string().trim().min(1).max(280),
});

export const adminListLobbyEventsSchema = z.object({
  limit: z.number().int().min(1).max(200).optional(),
  offset: z.number().int().min(0).optional(),
  lobbyId: z.string().min(2).max(128).optional().or(z.literal("")),
  userId: z.string().min(2).max(128).optional().or(z.literal("")),
  eventType: z.string().max(128).optional().or(z.literal("")),
  search: z.string().max(256).optional().or(z.literal("")),
}).optional().default({});


// The two admin list endpoints used to take `params?: any` and hand it straight
// to the backend. The backend validates too, but "the other side checks it" is
// not a reason for this side to accept anything — these are the shapes the
// renderer actually sends, and a value outside them is a bug worth failing on
// here rather than a query string the backend has to guess at.
export const adminListUsersSchema = z
  .object({
    search: z.string().max(256).optional(),
    role: z.enum(["all", "admin", "member"]).optional(),
    status: z.enum(["all", "active", "banned", "unverified"]).optional(),
    limit: z.number().int().min(1).max(200).optional(),
    offset: z.number().int().min(0).optional(),
  })
  .optional()
  .default({});

export const adminListLobbiesSchema = z
  .object({
    search: z.string().max(256).optional(),
    locked: z.enum(["all", "true", "false"]).optional(),
    // Voice rooms and text channels are listed apart in the panel: they are
    // different things to operate and half the columns mean nothing for the
    // other kind.
    kind: z.enum(["all", "voice", "text"]).optional(),
    limit: z.number().int().min(1).max(200).optional(),
    offset: z.number().int().min(0).optional(),
  })
  .optional()
  .default({});

export const musicLobbySchema = z.object({
  lobbyId: z.string().min(2).max(128),
});

export const musicCommandSchema = z.object({
  lobbyId: z.string().min(2).max(128),
  command: z.string().min(1).max(332),
});

export const musicUserSchema = z.object({
  userId: z.string().min(1).max(128),
  guildId: guildIdSchema,
});

export const guildScopeSchema = z.object({ guildId: guildIdSchema });

export const watchLobbySchema = z.object({
  lobbyId: z.string().min(2).max(128),
});

export const watchStartSchema = z.object({
  lobbyId: z.string().min(2).max(128),
  // The server does the real parsing; this only keeps something absurd off the
  // wire. Matches watch.maxLinkLength.
  link: z.string().min(1).max(500),
});

// position is optional for play/pause — absent means "resume from wherever the
// server thinks we are" — and required for seek, which the handler enforces.
export const watchPositionSchema = z.object({
  lobbyId: z.string().min(2).max(128),
  position: z.number().finite().min(0).max(36000).optional(),
});

// The share dialog wants previews; starting a share and the "Ekran değiştir"
// menu only need ids and names, which skips the capture of every window.
export const screenCaptureSourcesSchema = z
  .object({ previews: z.boolean().optional() })
  .optional();

export const watchSeekSchema = z.object({
  lobbyId: z.string().min(2).max(128),
  position: z.number().finite().min(0).max(36000),
});

export const watchResolveSchema = z.object({
  pageUrl: z.string().min(1).max(500),
});

export const watchDescribeSchema = z.object({
  lobbyId: z.string().min(2).max(128),
  videoId: z.string().min(1).max(64),
  title: z.string().max(200),
  durationSeconds: z.number().int().min(0).max(36000),
});

// The schemas whose output becomes a request body, bound to the Go struct that
// reads it (see shared/api-contracts.ts): a key here the server does not read
// is a value the user typed and the server drops. Ids that name the route
// rather than ride the body are the desktop's own.
type _LoginBody = Bound<ContractDrift<z.output<typeof loginSchema>, Auth.LoginRequest>>;
type _RegisterBody = Bound<ContractDrift<z.output<typeof registerSchema>, Auth.RegisterRequest>>;
type _ForgotPasswordBody = Bound<ContractDrift<z.output<typeof forgotPasswordSchema>, Auth.ForgotPasswordRequest>>;
type _ResetPasswordBody = Bound<ContractDrift<z.output<typeof resetPasswordSchema>, Auth.ResetPasswordRequest>>;
type _SendVerificationBody = Bound<
  ContractDrift<z.output<typeof sendVerificationOTPSchema>, Auth.SendVerificationOTPRequest>
>;
type _VerifyEmailBody = Bound<ContractDrift<z.output<typeof verifyEmailSchema>, Auth.VerifyEmailRequest>>;
type _ChangePasswordBody = Bound<ContractDrift<z.output<typeof changePasswordSchema>, Auth.ChangePasswordRequest>>;
type _UpdateProfileBody = Bound<ContractDrift<z.output<typeof updateProfileSchema>, Auth.UpdateProfileRequest>>;
type _UpdatePrivacyBody = Bound<ContractDrift<z.output<typeof updatePrivacySchema>, Auth.UpdatePrivacyRequest>>;
type _AdminUpdateUserBody = Bound<
  ContractDrift<z.output<typeof adminUpdateUserSchema>["payload"], Auth.AdminUpdateUserRequest>
>;
type _LobbyMessageBody = Bound<
  ContractDrift<z.output<typeof lobbyMessageSendSchema>, Chat.SendLobbyMessageRequest, "lobbyId">
>;
type _DirectMessageBody = Bound<
  ContractDrift<z.output<typeof sendDirectMessageSchema>, Chat.SendLobbyMessageRequest, "peerUserId">
>;
type _EditMessageBody = Bound<ContractDrift<z.output<typeof messageEditSchema>, Chat.EditMessageRequest, "messageId">>;

// --- screen engine bridge ----------------------------------------------------
// The renderer is less trusted than main: every command is rebuilt from these
// schemas (strict, so a field the engine does not know is an error, not
// something passed on). Limits are generous; the engine checks the rest.

const engineText = (max: number) => z.string().min(1).max(max);
const engineId = engineText(64);
const engineInt = (min: number, max: number) => z.number().int().min(min).max(max);
const engineCount = z.number().int().min(0).max(1_000_000_000);

const engineControlUrl = engineText(2048).refine((value) => {
  try {
    return ["ws:", "wss:"].includes(new URL(value).protocol);
  } catch {
    return false;
  }
}, "controlUrl must be a ws or wss URL");

const engineViewport = z
  .object({
    w: z.number().min(0).max(16384),
    h: z.number().min(0).max(16384),
    dpr: z.number().gt(0).max(16),
    fullscreen: z.boolean(),
    pip: z.boolean(),
    refreshHz: z.number().gt(0).max(1000),
  })
  .strict();

const engineSource = z.discriminatedUnion("kind", [
  z
    .object({
      kind: z.literal("display"),
      displayId: engineText(128),
      rect: z
        .object({
          x: engineInt(-100_000, 100_000),
          y: engineInt(-100_000, 100_000),
          w: engineInt(1, 100_000),
          h: engineInt(1, 100_000),
        })
        .strict(),
    })
    .strict(),
  z.object({ kind: z.literal("screen"), index: engineInt(0, 9_999) }).strict(),
  z.object({ kind: z.literal("window"), hwnd: z.string().regex(/^\d{1,20}$/) }).strict(),
]);

// The DM shared secret: base64 of exactly 32 bytes, the only length the engine takes.
const engineE2eeKey = z
  .string()
  .regex(/^[A-Za-z0-9+/]{43}=$/)
  .nullable()
  .optional();

export const screenEngineProbeSchema = z.object({ id: engineId.optional() }).strict();

export const screenEngineStartShareSchema = z
  .object({
    id: engineId.optional(),
    shareId: engineId,
    ticket: engineText(4096),
    controlUrl: engineControlUrl,
    source: engineSource,
    preset: z
      .object({
        width: engineInt(1, 8192),
        height: engineInt(1, 8192),
        fps: engineInt(1, 60),
        maxBitrateKbps: engineInt(1, 200_000),
      })
      .strict(),
    audio: z.boolean(),
    roomKind: z.enum(["room", "call"]),
    e2eeKey: engineE2eeKey,
  })
  .strict()
  // A 1:1 share without its frame key would reach the server unencrypted end to end.
  .refine((payload) => payload.roomKind !== "call" || !!payload.e2eeKey);

export const screenEngineStopShareSchema = z.object({ id: engineId.optional(), shareId: engineId }).strict();

const engineDecodeCaps = z
  .array(
    z
      .object({
        codec: z.enum(["h264", "hevc", "av1"]),
        hw: z.boolean(),
        maxW: engineInt(1, 16384),
        maxH: engineInt(1, 16384),
        maxFps: engineInt(1, 240),
      })
      .strict(),
  )
  .max(8);

export const screenEngineWatchSchema = z
  .object({
    id: engineId.optional(),
    shareId: engineId,
    ticket: engineText(4096),
    controlUrl: engineControlUrl,
    e2eeKey: engineE2eeKey,
    decode: engineDecodeCaps,
    viewport: engineViewport,
  })
  .strict();

export const screenEngineUnwatchSchema = screenEngineStopShareSchema;

export const screenEngineViewerReportSchema = z
  .object({
    id: engineId.optional(),
    shareId: engineId,
    viewport: engineViewport,
    decodeMsP95: z.number().min(0).max(100_000),
    droppedFrames: engineCount,
    freezes: engineCount,
  })
  .strict();

export const screenEngineDecodeFailedSchema = z
  .object({
    id: engineId.optional(),
    shareId: engineId,
    stream: engineInt(0, 255),
    frameNo: engineInt(0, 4_294_967_295),
    reset: z.boolean(),
  })
  .strict();

export const screenEngineDecodeCapsSchema = z
  .object({ id: engineId.optional(), shareId: engineId, decode: engineDecodeCaps })
  .strict();

// The box is the shown element's size in device pixels; the engine clamps it to 1280x720.
export const screenEngineSelfPreviewSchema = z
  .object({
    id: engineId.optional(),
    shareId: engineId,
    on: z.boolean(),
    maxWidth: engineInt(0, 16384),
    maxHeight: engineInt(0, 16384),
  })
  .strict();

// A ticket request: a publish names the picked source and never a shareId (the
// backend mints it); a watch names the share and no source.
export const screenEngineTicketSchema = z
  .object({
    kind: z.enum(["publish", "watch"]),
    room: z.object({ kind: z.enum(["lobby", "call"]), id: engineText(128) }).strict(),
    shareId: engineId.regex(/^[A-Za-z0-9_-]+$/).optional(),
    source: z.object({ id: engineText(256), displayId: engineText(128).nullable() }).strict().optional(),
  })
  .strict()
  .refine(
    (request) => (request.kind === "publish" ? !!request.source && !request.shareId : !!request.shareId && !request.source),
    "a publish needs a source and no shareId; a watch needs a shareId and no source",
  );

// The backend's answer, checked before any of it reaches the engine.
export const ekranTicketAnswerSchema = z.object({
  ticket: engineText(4096),
  controlUrl: engineControlUrl,
  expiresAt: engineText(64),
  shareId: engineId,
});

// The bridge payloads (screen-engine-bridge.ts) and these schemas, both ways:
// a field added on one side only does not compile.
type _ProbePayload = Bound<ContractDrift<z.output<typeof screenEngineProbeSchema>, ScreenEngineProbePayload>>;
type _ProbeSchema = Bound<ContractDrift<ScreenEngineProbePayload, z.output<typeof screenEngineProbeSchema>>>;
type _StartSharePayload = Bound<
  ContractDrift<z.output<typeof screenEngineStartShareSchema>, ScreenEngineStartSharePayload>
>;
type _StartShareSchema = Bound<
  ContractDrift<ScreenEngineStartSharePayload, z.output<typeof screenEngineStartShareSchema>>
>;
type _StopSharePayload = Bound<ContractDrift<z.output<typeof screenEngineStopShareSchema>, ScreenEngineStopSharePayload>>;
type _StopShareSchema = Bound<ContractDrift<ScreenEngineStopSharePayload, z.output<typeof screenEngineStopShareSchema>>>;
type _WatchPayload = Bound<ContractDrift<z.output<typeof screenEngineWatchSchema>, ScreenEngineWatchPayload>>;
type _WatchSchema = Bound<ContractDrift<ScreenEngineWatchPayload, z.output<typeof screenEngineWatchSchema>>>;
type _UnwatchPayload = Bound<ContractDrift<z.output<typeof screenEngineUnwatchSchema>, ScreenEngineUnwatchPayload>>;
type _UnwatchSchema = Bound<ContractDrift<ScreenEngineUnwatchPayload, z.output<typeof screenEngineUnwatchSchema>>>;
type _ViewerReportPayload = Bound<
  ContractDrift<z.output<typeof screenEngineViewerReportSchema>, ScreenEngineViewerReportPayload>
>;
type _ViewerReportSchema = Bound<
  ContractDrift<ScreenEngineViewerReportPayload, z.output<typeof screenEngineViewerReportSchema>>
>;
type _DecodeFailedPayload = Bound<
  ContractDrift<z.output<typeof screenEngineDecodeFailedSchema>, ScreenEngineDecodeFailedPayload>
>;
type _DecodeFailedSchema = Bound<
  ContractDrift<ScreenEngineDecodeFailedPayload, z.output<typeof screenEngineDecodeFailedSchema>>
>;
type _DecodeCapsPayload = Bound<ContractDrift<z.output<typeof screenEngineDecodeCapsSchema>, ScreenEngineDecodeCapsPayload>>;
type _DecodeCapsSchema = Bound<ContractDrift<ScreenEngineDecodeCapsPayload, z.output<typeof screenEngineDecodeCapsSchema>>>;
type _SelfPreviewPayload = Bound<
  ContractDrift<z.output<typeof screenEngineSelfPreviewSchema>, ScreenEngineSelfPreviewPayload>
>;
type _SelfPreviewSchema = Bound<
  ContractDrift<ScreenEngineSelfPreviewPayload, z.output<typeof screenEngineSelfPreviewSchema>>
>;
type _TicketPayload = Bound<ContractDrift<z.output<typeof screenEngineTicketSchema>, ScreenEngineTicketPayload>>;
type _TicketSchema = Bound<ContractDrift<ScreenEngineTicketPayload, z.output<typeof screenEngineTicketSchema>>>;
type _TicketAnswer = Bound<ContractDrift<z.output<typeof ekranTicketAnswerSchema>, EkranTicket>>;
type _TicketAnswerSchema = Bound<ContractDrift<EkranTicket, z.output<typeof ekranTicketAnswerSchema>>>;

// --- voice engine bridge -----------------------------------------------------
// Strict like the screen engine's. Sizes are the voice server's limits.

export const voiceRoomSchema = z.object({ kind: z.enum(["room", "call"]), id: engineText(128) }).strict();

export const mediaSessionSchema = z
  .object({ room: voiceRoomSchema, withoutVoiceEngine: z.boolean().optional() })
  .strict();

const voicePercent = z.number().min(0).max(200);
const voiceDeviceId = engineText(512);
const voiceCommand = <Type extends string, Shape extends z.ZodRawShape>(type: Type, shape: Shape) =>
  z.object({ type: z.literal(type), id: engineId.optional(), ...shape }).strict();

export const voicePageCommandSchema = z.discriminatedUnion("type", [
  voiceCommand("setE2eeKey", { key: engineE2eeKey.unwrap() }),
  voiceCommand("setMuted", { on: z.boolean() }),
  voiceCommand("setDeafened", { on: z.boolean() }),
  voiceCommand("setVolume", { userId: engineText(128), percent: voicePercent }),
  voiceCommand("setMasterVolume", { percent: voicePercent }),
  voiceCommand("setLevelling", { on: z.boolean() }),
  voiceCommand("setDevices", {
    input: voiceDeviceId.nullable(),
    output: voiceDeviceId.nullable(),
    windowsProcessing: z.array(voiceDeviceId).max(64),
  }),
  voiceCommand("setProcessing", {
    noise: z.enum(["off", "natural", "balanced", "aggressive"]),
    echo: z.enum(["auto", "always", "off"]),
    gain: z.boolean(),
    microphonePercent: voicePercent,
  }),
  voiceCommand("setAttributes", { set: z.record(engineText(64), z.string().max(512)) }),
  voiceCommand("roomMessage", {
    topic: engineText(64),
    data: z.string().max(8192),
    to: z.array(engineText(128)).max(256).optional(),
  }),
  voiceCommand("micTest", { on: z.boolean() }),
]);

// The backend's answer, checked before any of it reaches the engine.
export const mediaSessionAnswerSchema = z.discriminatedUnion("voiceProvider", [
  z.object({
    voiceProvider: z.literal("ses"),
    room: z.object({ id: engineText(128) }),
    ticket: engineText(4096),
    serverUrl: engineControlUrl,
    canSpeak: z.boolean(),
  }),
  z.object({ voiceProvider: z.literal("livekit"), livekit: z.looseObject({}) }),
]);

type Mismatch<A, B> = [A, B] extends [B, A] ? never : "mismatch";
type _VoicePageCommand = Bound<Mismatch<z.output<typeof voicePageCommandSchema>, VoicePageCommand>>;
type _MediaSession = Bound<Mismatch<z.output<typeof mediaSessionSchema>, MediaSessionRequest>>;
