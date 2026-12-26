export type UserRole = "owner" | "admin" | "moderator" | "member";

export const USER_ROLES: readonly UserRole[] = ["owner", "admin", "moderator", "member"];

const ROLE_RANK: Record<UserRole, number> = { owner: 40, admin: 30, moderator: 20, member: 10 };

export const roleRank = (role: string): number => ROLE_RANK[role as UserRole] ?? 0;

export const rankAtLeast = (role: string, minimum: UserRole): boolean =>
  roleRank(role) >= ROLE_RANK[minimum];

export const ROLE_LABELS: Record<UserRole, string> = {
  owner: "Sahip",
  admin: "Yönetici",
  moderator: "Moderatör",
  member: "Üye",
};

export interface UserProfile {
  id: string;
  username: string;
  displayName: string;
  avatarUrl?: string | null;
  /**
   * The profile card's cover image.
   *
   * Only ever present on a single-user payload — this profile, or the signed-in
   * user's own session. Deliberately absent from UserDirectoryEntry and from
   * every roster: a cover image is far larger than a 40px face, and the avatar
   * column already taught that lesson.
   */
  bannerUrl?: string | null;
  role: UserRole;
  createdAt: string;
}

export interface AuthTokens {
  accessToken: string;
  refreshToken: string;
}

export interface LoginRequest {
  username: string;
  password: string;
  // The second step for an account with two-step sign-in: a code from the
  // authenticator app or a recovery code. Sent only after TOTP_REQUIRED.
  totpCode?: string;
}

export interface RegisterRequest {
  email: string;
  username: string;
  password: string;
}

export interface ChangePasswordRequest {
  currentPassword: string;
  newPassword: string;
}

// Who may reach a user. The recipient's setting is what counts, checked one
// way: a friends-only user may still message a stranger, not the reverse.
export type PrivacyAudience = "everyone" | "friends";

export interface PrivacySettings {
  allowDirectMessagesFrom: PrivacyAudience;
  allowCallsFrom: PrivacyAudience;
  allowFriendRequests: boolean;
}

// Every field optional: omitted means "leave unchanged". This is why privacy
// has its own PATCH /auth/privacy instead of riding /auth/profile, whose nil
// fields CLEAR the column.
export interface UpdatePrivacyRequest {
  allowDirectMessagesFrom?: PrivacyAudience;
  allowCallsFrom?: PrivacyAudience;
  allowFriendRequests?: boolean;
}

// A named user id. The directory only lists friends and self, so anything that
// must render a name for someone outside that set — a pending request, a block,
// an exact-username lookup — carries the name in its own payload. No avatar: it
// rides the users-WS on every friend event and avatars are data URLs.
export interface FriendEntry {
  userId: string;
  username: string;
  displayName: string;
}

export interface FriendRequestLists {
  incoming: FriendEntry[];
  outgoing: FriendEntry[];
}

export interface UserSettingsProfile {
  displayName: string;
  email: string | null;
  emailVerified?: boolean;
  bio: string | null;
  avatarUrl: string | null;
  bannerUrl: string | null;
  updatedAt: string;
  // Read-only here; writes go to PATCH /auth/privacy. Optional so a client
  // talking to a backend without the field still parses.
  privacy?: PrivacySettings;
  // Which of the fields above an operator has locked. The server refuses the
  // write either way; this is so the control is greyed out instead of the save
  // failing after the fact.
  restrictions?: UserRestriction[];
}

// The region of the cover picture that gets kept, as fractions of the source.
//
// Fractions rather than pixels: the picture is re-encoded on the way in, so a
// pixel rectangle would mean a different thing on each side of the wire.
export interface ImageCropRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface UpdateProfileRequest {
  displayName: string;
  email?: string | null;
  bio?: string | null;
  avatarUrl?: string | null;
  bannerUrl?: string | null;
  // Only ever sent with an ANIMATED cover. Anything a canvas can re-encode is
  // cropped before it leaves, so a rect here as well would crop it twice.
  bannerCrop?: ImageCropRect;
  // Required by the backend when the email changes or is removed: the address
  // is where password resets go (CURRENT_PASSWORD_REQUIRED without it).
  currentPassword?: string;
}

export const OTP_CODE_LENGTH = 8;

export interface ForgotPasswordRequest {
  email: string;
}

export interface ResetPasswordRequest {
  email: string;
  code: string;
  newPassword: string;
}

export interface SendVerificationOTPRequest {
  email: string;
}

export interface VerifyEmailRequest {
  email: string;
  code: string;
}

export interface AuthResponse {
  user: UserProfile;
  tokens: AuthTokens;
}

// What the user is telling other people, as opposed to appOnline, which is
// merely whether a socket exists. "offline" is derived, never chosen.
export type PresenceStatus = "online" | "idle" | "dnd" | "offline";
// Every status a user may pick for themselves, which is now all of them:
// "offline" is the invisible option. It used to be derived from connection
// state alone, so being present without announcing it was not expressible. The
// alias stays because the distinction is still worth naming at call sites — the
// server decides what OTHER people see, and it reports someone who picked this
// as offline in both halves of the pair (see Service.visiblePresence).
export type SelectablePresenceStatus = PresenceStatus;

export interface UserActivity {
  name: string;
  startedAt: string;
}

export interface UserDirectoryEntry {
  userId: string;
  username: string;
  displayName: string;
  avatarUrl?: string | null;
  role: UserRole;
  createdAt: string;
  appOnline?: boolean;
  presence?: PresenceStatus;
  activity?: UserActivity | null;
}

export interface LobbyDescriptor {
  id: string;
  /** The server the room belongs to. Absent from a backend before servers: NIGHT. */
  guildId?: string;
  name: string;
  createdAt: string;
  createdBy: string;
  createdByUsername?: string;
  memberCount: number;
  isLocked?: boolean;
  allowedUsers?: string;
  hasPassword?: boolean;
  // Chat-only room: no LiveKit token, no voice reconciler. Fixed at creation.
  isTextOnly?: boolean;
  // The room's member ceiling. Optional: an older server omits it.
  capacity?: number;
  disabledFeatures?: string[];
  // Who carries the room's voice ("ses" is the own voice server) and a number
  // that grows with every change of it. Absent: LiveKit, as it always was.
  voiceProvider?: string;
  voiceEpoch?: number;
  // The admin's switch for this one room: its voice goes through the own voice
  // server whatever the general setting says.
  voiceEngine?: boolean;
}

// Server-reported lobby membership. Deliberately has no `speaking` flag: the
// backend cannot know it (LiveKit does not report speaking state), so the field
// was always false on the wire. Speaking is derived client-side from LiveKit's
// ActiveSpeakersChanged — see LobbyParticipantView.
//
// Lives here rather than in desktop-api-types because the admin contracts below
// need it, and that file already imports this one.
export interface LobbyStateMember {
  userId: string;
  username: string;
  joinedAt: string;
  muted: boolean;
  serverMuted: boolean;
  deafened: boolean;
  cameraEnabled: boolean;
  screenSharing: boolean;
  // Which server carries the screen share: "ekran" for the own screen system,
  // whose share id screenProducerId then is; absent for LiveKit. An ekran
  // share is sent only to clients that say ekran-share.
  screenProducerId?: string;
  screenProvider?: string;
  // The member's picture by version, for everyone in the room (friends or
  // not); absent for none, and from a backend that predates it.
  avatarVersion?: string;
}

// The quoted message shown above a reply. Denormalised by the server so a
// reply still renders after the original scrolls out of the loaded page.
// The operator knobs the admin panel turns. All of them used to be a
// compile-time constant or an environment variable, so changing one was a
// redeploy that dropped everybody in a voice room.
// Who uses the own voice server. An empty list limits nothing; guildIds and
// lobbyIds together name the rooms.
export interface SesMotorSettings {
  enabled: boolean;
  calls: boolean;
  lobbyIds: string[];
  guildIds: string[];
  userIds: string[];
}

export interface AdminRuntimeSettings {
  registrationOpen: boolean;
  maxLobbies: number;
  maxLobbiesPerUser: number;
  lobbyCapacity: number;
  // Server ceilings; absent from a backend before servers.
  guildsPerUser?: number;
  membersPerGuild?: number;
  roomsPerGuild?: number;
  // True stops members creating servers; absent from a backend before it.
  guildCreationClosed?: boolean;
  disabledMinigames: string[];
  maintenanceMode: boolean;
  maintenanceMessage: string;
  readOnly: boolean;
  inviteOnly: boolean;
  emailDomains: string[];
  chatRetentionDays: number;
  maxQueuePerUser: number;
  musicSources: string[];
  // Oldest desktop build let in; "" = no floor. Absent from a server older
  // than the version gate.
  minDesktopVersion?: string;
  // Absent from a backend before the own voice server.
  sesMotor?: SesMotorSettings;
}

// Every field optional: omitted means "leave unchanged", so the panel can send
// one switch at a time.
export interface AdminRuntimeSettingsPatch {
  registrationOpen?: boolean;
  maxLobbies?: number;
  maxLobbiesPerUser?: number;
  lobbyCapacity?: number;
  guildsPerUser?: number;
  membersPerGuild?: number;
  roomsPerGuild?: number;
  guildCreationClosed?: boolean;
  disabledMinigames?: string[];
  maintenanceMode?: boolean;
  maintenanceMessage?: string;
  readOnly?: boolean;
  inviteOnly?: boolean;
  emailDomains?: string[];
  chatRetentionDays?: number;
  maxQueuePerUser?: number;
  musicSources?: string[];
  minDesktopVersion?: string;
  // Omitted fields keep their value; a list replaces the whole list.
  sesMotor?: Partial<SesMotorSettings>;
}

// A voice mute as the admin panel sees it: the username resolved, because the
// restriction is stored by id and nobody moderates a list of UUIDs.
export interface AdminVoiceMute {
  userId: string;
  username: string;
  mutedBy: string;
  mutedAt: string;
  expiresAt?: string | null;
}

// The same for timeouts, across every lobby at once rather than one room's view.
export interface AdminLobbyTimeout {
  lobbyId: string;
  lobbyName: string;
  userId: string;
  username: string;
  bannedBy: string;
  bannedAt: string;
  expiresAt?: string | null;
}

// A moderator timeout: this person may not enter this lobby.
//
// expiresAt absent means it stands until somebody lifts it from the admin panel,
// which is the same convention the server stores (a NULL expiry column).
export interface LobbyTimeout {
  lobbyId: string;
  userId: string;
  bannedBy: string;
  bannedAt: string;
  expiresAt?: string | null;
}

export interface ChatReplyPreview {
  id: string;
  userId?: string;
  username?: string;
  body?: string;
  // True when the quoted message has since been deleted.
  deleted?: boolean;
}

// Metadata only. Bytes come from getChatAttachment, which returns a data URL.
export interface ChatAttachment {
  id: string;
  name: string;
  mimeType: string;
  size: number;
  isImage: boolean;
}

// userIds rather than a "mine" flag: the same payload is broadcast to every
// client, so the viewer-relative answer has to be derived on the client.
export interface ChatReaction {
  emoji: string;
  count: number;
  userIds: string[];
}

export interface ChatMessage {
  id: string;
  channel: string;
  userId: string;
  username: string;
  body: string;
  createdAt: string;
  // Set once the author has edited it; rendered as a "(düzenlendi)" marker.
  editedAt?: string;
  replyTo?: ChatReplyPreview | null;
  attachment?: ChatAttachment | null;
  reactions?: ChatReaction[];
  // Marks a re-publish of an existing message (edit or reaction) so the client
  // replaces by id instead of appending.
  updated?: boolean;
  // On a deletion event: purged (with an empty id) says a bulk purge removed
  // messages from this channel, and the client reloads it.
  deleted?: boolean;
  purged?: boolean;
  // The sender's id for the send, echoed so its own client can match the event
  // to the message it is already showing (see hooks/chat/pending-sends.ts).
  clientNonce?: string;
  // Client-only, never from the server: a message of ours shown before the
  // server has it (pending-sends.ts).
  localState?: "sending" | "failed";
}

// Two-step sign-in, as GET /auth/2fa reports it. required: the account's rank
// makes it mandatory (admin and owner), and the admin routes refuse it until on.
export interface TwoFactorStatus {
  enabled: boolean;
  required: boolean;
  recoveryCodesLeft: number;
}

// What the authenticator scans. Nothing is stored until a code from it comes
// back through twoFactorEnable.
export interface TwoFactorSetup {
  secret: string;
  otpauthUrl: string;
}

export interface TwoFactorConfirmRequest {
  password: string;
  code: string;
}

export interface AdminUserDetail {
  id: string;
  username: string;
  displayName: string;
  email: string | null;
  emailVerified: boolean;
  bio: string | null;
  avatarUrl: string | null;
  bannerUrl?: string | null;
  role: UserRole;
  bannedAt: string | null;
  bannedUntil?: string | null;
  banReason?: string;
  bannedBy?: string;
  adminNote?: string;
  allowDmFrom?: PrivacyAudience;
  allowCallsFrom?: PrivacyAudience;
  allowFriendRequests?: boolean;
  // Non-null while the account is inside its self-service deletion window.
  deletionScheduledAt?: string | null;
  createdAt: string;
  updatedAt: string;
  // The address the account last signed in from. Empty for an account that has
  // not signed in since the column existed, which is what makes "ban this
  // person's IP" refusable rather than a guess.
  lastIp?: string;
  restrictions?: UserRestriction[];
  // The real connection, which the member-facing directory hides for someone
  // who chose to look offline. Absent from a server that predates the column.
  appOnline?: boolean;
  presence?: PresenceStatus;
}

// Profile fields an operator can lock an account out of editing.
//
// A ban was the only tool for "stop changing your display name every ten
// minutes", and it is far too big for it. Kept as a const array so the panel
// renders a switch per entry without a second list to keep in step.
export const USER_RESTRICTIONS = [
  { id: "displayName", label: "Görünen ad" },
  { id: "avatar", label: "Profil resmi" },
  { id: "banner", label: "Afiş" },
  { id: "bio", label: "Hakkında" },
  { id: "email", label: "E-posta" },
] as const;

// "guildCreate" is not a profile field: it closes "Sunucu kur" for the account
// (the admin panel labels it itself).
export type UserRestriction = (typeof USER_RESTRICTIONS)[number]["id"] | "guildCreate";

export const USER_RESTRICTION_IDS: UserRestriction[] = [
  ...USER_RESTRICTIONS.map((entry) => entry.id),
  "guildCreate",
];

export const isRestricted = (
  restrictions: UserRestriction[] | undefined,
  restriction: UserRestriction,
): boolean => (restrictions ?? []).includes(restriction);

export interface AdminUpdateUserRequest {
  username?: string;
  displayName?: string;
  email?: string | null;
  emailVerified?: boolean;
  bio?: string | null;
  avatarUrl?: string | null;
  bannerUrl?: string | null;
  role?: UserRole;
  allowDmFrom?: PrivacyAudience;
  allowCallsFrom?: PrivacyAudience;
  allowFriendRequests?: boolean;
  adminNote?: string;
  // Omitted leaves the locks alone; an empty array clears them.
  restrictions?: UserRestriction[];
  reason?: string;
}

export interface AdminLobbySnapshot {
  lobby: LobbyDescriptor;
  members: LobbyStateMember[];
  size: number;
  revision: number;
  // The allow-list resolved to usernames, in the same order as the
  // lobby.allowedUsers CSV. Admin-only, so it lives here and not on the
  // descriptor that every authenticated user gets from GET /lobby/rooms.
  allowedUsernames?: string[];
  // The ids behind those usernames, same order — sent alongside them, so the
  // panel does not have to re-split the CSV to know which id a name is.
  allowedUserIds?: string[];
}

export interface AdminLobbyEvent {
  id: number;
  // Open set — the server keeps adding verbs. Known today: create, edit,
  // delete, join, join-admin, ban, timeout-leave, kicked, banned,
  // lobby-deleted, media-timeout, heartbeat-timeout, moved,
  // moved-by-moderator, self.
  eventType: string;
  lobbyId: string;
  lobbyName: string;
  userId: string;
  username: string;
  occurredAt: string;
}

export interface AdminStats {
  totalUsers: number;
  // Counted server-side, where the user table already is. The dashboard used to
  // fetch every user (avatars included) every 10 seconds to count these itself.
  adminUsers?: number;
  memberUsers?: number;
  verifiedUsers?: number;
  bannedUsers?: number;
  onlineUsers: number;
  totalLobbies: number;
  activeMembers: number;
  todayEvents: number;
  dbStatus?: string;
  liveKitStatus?: string;
  apiUrl?: string;
  envMode?: string;
  liveKitUrl?: string;
  activityTrend?: number[];
}
