import type { LobbyFeatureId } from "@shared/desktop-api-types";
import { useRef, useState, type ReactNode } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { Popover, Tooltip } from "antd";
import {
  AudioMutedOutlined,
  CustomerServiceOutlined,
  VideoCameraOutlined,
  TeamOutlined,
  KeyOutlined,
  LockOutlined,
  CrownOutlined,
  MessageOutlined,
  SoundOutlined,
  RightOutlined,
} from "@ant-design/icons";
import type { LobbyDescriptor } from "@shared/auth-contracts";
import type {
  DesktopResult,
  LobbyStateMember,
} from "@shared/desktop-api-types";
import type { UseQueryResult } from "@tanstack/react-query";
import { ConfirmActionModal, UnfriendConfirmModal } from "../common";
import {
  UserProfileCardAnchor,
  UserProfileCardPopover,
} from "../user/user-profile-card";
import { LobbyMemberContextMenu } from "./parts/LobbyMemberContextMenu";
import { buildRoomMenu } from "./parts/room-menu";
import { RoomSettingsDialog } from "./parts/room-settings-dialog";
import { OdakMenu } from "@/ui/odak-menu";
import { LobbyMemberAvatar } from "./parts/LobbyMemberAvatar";
import { StreamPreviewImage } from "./stream-preview-image";
import { fetchUserCard } from "../../hooks/user/use-user-cards";
import {
  DEFAULT_REMOTE_PARTICIPANT_AUDIO_PREFERENCE,
  isRemoteParticipantMuted,
} from "../../hooks/media/use-remote-participant-audio";
import type { VoiceParticipantAudio } from "@/features/voice";
import type { FriendsController } from "../../hooks/user/use-friends";
import { getApiErrorMessage } from "../../workspace-utils";
import { canManageLobby, isAdminRole } from "@/features/auth";
import { useUiStore } from "@/store/ui-store";
import { useMusicRoom } from "@/features/music";
import { MUSIC_BOT_NAME, isMusicBotIdentity } from "@shared/music";
import { GameActivityBadge, useGameActivityByUser } from "@/features/minigames";
import type { ViewPreferences } from "@/store/view-preferences";
import workspaceService from "../../services";
import { describeDuration } from "./parts/moderation-durations";
import {
  MEMBER_DRAG_TYPE,
  buildMoveTargets,
  canDropMemberOn,
  decodeMemberDrag,
  encodeMemberDrag,
  type MemberDragPayload,
} from "./parts/member-move";
import { toast } from "@/services/toast";
import { TransientQueryError } from "@/services/query-client";

interface LobbiesSidebarPanelProps {
  lobbiesQuery: UseQueryResult<
    DesktopResult<{ lobbies: LobbyDescriptor[] }>,
    Error
  >;
  lobbies: LobbyDescriptor[];
  /** The server these rooms belong to: its role badges show on the cards. */
  guildId?: string | null;
  lobbyMembersById: Record<string, LobbyStateMember[]>;
  avatarByUserId: Record<string, string | null | undefined>;
  activeLobbyId: string | null;
  /** The open text room. It is read, not joined, so it is never activeLobbyId. */
  openTextRoomId: string | null;
  /** The row's chat button: read a voice room's chat without joining it. */
  onOpenRoomChat?: (lobbyId: string) => void;
  joiningLobbyId: string | null;
  /** Unread chat messages per lobby, for rooms not currently being read. */
  unreadByLobbyId?: Record<string, number>;
  /** The room menu's "Okundu işaretle". */
  onMarkLobbyRead?: (lobbyId: string) => void;
  /** Opens a room: joins it if it is a voice lobby, just displays it if not. */
  onJoinLobby: (lobbyId: string) => void;
  onUpdateLobby: (
    lobbyId: string,
    name: string,
    isLocked?: boolean,
    allowedUsers?: string[],
    password?: string | null,
    capacity?: number,
    disabledFeatures?: LobbyFeatureId[],
    voiceEngine?: boolean,
  ) => Promise<boolean>;
  onDeleteLobby: (lobbyId: string) => Promise<boolean>;
  renamingLobbyId: string | null;
  deletingLobbyId: string | null;
  currentUserId: string;
  currentUserRole: string;
  /** The account's own role, not the one in this server. */
  accountRole: string;
  allUsers: Array<{ id: string; username: string; displayName: string }>;
  // A roster row is the one place a stranger's name appears with nothing behind
  // it; the profile card is what turns it into a person you can add.
  friends: FriendsController;
  /** Opens the DM thread with this person. Undefined disables the menu item. */
  onOpenConversation?: (userId: string) => void;
  /** Per-participant playback, for members of the room this client is in. */
  participantAudio?: {
    preferences: Record<string, VoiceParticipantAudio>;
    setMuted: (userId: string, muted: boolean) => void;
    setVolume: (userId: string, volumePercent: number) => void;
    setEmoteMuted: (userId: string, muted: boolean) => void;
  };
}

export function LobbiesSidebarPanel({
  lobbiesQuery,
  lobbies,
  guildId,
  lobbyMembersById,
  avatarByUserId,
  activeLobbyId,
  openTextRoomId,
  onOpenRoomChat,
  joiningLobbyId,
  unreadByLobbyId = {},
  onMarkLobbyRead,
  onJoinLobby,
  onUpdateLobby,
  onDeleteLobby,
  renamingLobbyId,
  deletingLobbyId,
  currentUserId,
  currentUserRole,
  accountRole,
  allUsers,
  friends,
  onOpenConversation,
  participantAudio,
}: LobbiesSidebarPanelProps) {
  const queryClient = useQueryClient();
  const gameActivityByUser = useGameActivityByUser();
  // Persisted, like every other fold in this app: the panel is unmounted the
  // moment the workspace switches section, so a useState here would forget which
  // categories were closed on the way back from Ayarlar.
  const isVoiceCategoryOpen = useUiStore(
    (state) => state.viewPreferences.lobbyVoiceCategoryOpen,
  );
  const isTextCategoryOpen = useUiStore(
    (state) => state.viewPreferences.lobbyTextCategoryOpen,
  );
  const setViewPreference = useUiStore((state) => state.setViewPreference);
  // Where the last right-click landed, so "Profili Gör" opens the card there.
  const lastContextPointRef = useRef({ x: 0, y: 0 });
  // The member currently being dragged, and the row under the cursor.
  //
  // State rather than dataTransfer, because dragover is not allowed to READ the
  // payload — the browser only hands it over on drop. Without a local copy a
  // row cannot tell whether it is a legal destination, so it would have to
  // light up for every drag, including a file dropped in from the desktop.
  const [draggedMember, setDraggedMember] = useState<MemberDragPayload | null>(
    null,
  );
  const [dropTargetLobbyId, setDropTargetLobbyId] = useState<string | null>(
    null,
  );
  const [profileCardTarget, setProfileCardTarget] = useState<{
    userId: string;
    name: string;
    x: number;
    y: number;
  } | null>(null);

  // The music bot holds no seat on the server roster — it occupies no slot,
  // cannot be kicked and must not count against capacity — so the sidebar never
  // listed it. It is a real participant in the room with a real audio track,
  // and the one surface that says who is in a lobby was the one place it was
  // invisible. Only the room this client is in: musicState covers that one.
  const { state: musicState } = useMusicRoom(activeLobbyId);

  const membersOf = (lobbyId: string): LobbyStateMember[] => {
    const roster = lobbyMembersById[lobbyId] ?? [];
    if (lobbyId !== activeLobbyId || !musicState.connected) {
      return roster;
    }
    return [
      ...roster,
      {
        userId: musicState.botIdentity,
        username: MUSIC_BOT_NAME,
        joinedAt: roster[0]?.joinedAt ?? new Date(0).toISOString(),
        muted: false,
        serverMuted: false,
        deafened: false,
        cameraEnabled: false,
        screenSharing: false,
      },
    ];
  };

  const friendStateOf = (userId: string): "friend" | "requested" | "none" => {
    if (friends.friendIds.includes(userId)) {
      return "friend";
    }
    if (friends.outgoingRequests.some((entry) => entry.userId === userId)) {
      return "requested";
    }
    return "none";
  };

  // The roster carries a DISPLAY name, and sendRequest is keyed by handle, so
  // the handle is read from the profile card first — usually a cache hit,
  // because the same card feeds this row's avatar.
  const handleAddFriend = async (userId: string): Promise<void> => {
    const card = await fetchUserCard(queryClient, userId);
    if (!card?.username) {
      toast.error("Kullanıcı bulunamadı");
      return;
    }

    const result = await friends.sendRequest(card.username);
    if (result.ok) {
      toast.success(result.message);
    } else {
      toast.error(result.message);
    }
  };

  const handleRemoveFriend = async (userId: string): Promise<void> => {
    const removed = await friends.removeFriend(userId);
    if (removed) {
      toast.success("Arkadaşlıktan çıkarıldı");
    }
  };
  const [editingLobby, setEditingLobby] = useState<LobbyDescriptor | null>(
    null,
  );
  // Unfriending from a member row asks first, with the same window as the
  // friends page and the stage: the person cannot undo it on their own.
  const [pendingUnfriend, setPendingUnfriend] = useState<{
    userId: string;
    name: string;
    username: string;
    avatarUrl?: string | null;
  } | null>(null);
  const [pendingDeleteLobby, setPendingDeleteLobby] =
    useState<LobbyDescriptor | null>(null);


  const isDefaultLobby = (lobby: LobbyDescriptor): boolean => {
    return lobby.id === "main-lobby" || lobby.createdBy === "system";
  };

  // Moving somebody is the same decision from two directions: this menu item,
  // and dropping their row on a lobby. Both land here so a failed move reads
  // the same either way — and it does fail, on purpose, whenever the
  // destination's own rules would have refused the person being moved.
  const handleMoveMember = async (
    sourceLobbyId: string,
    userId: string,
    username: string,
    targetLobbyId: string,
  ): Promise<void> => {
    const targetName =
      lobbies.find((lobby) => lobby.id === targetLobbyId)?.name ?? "odaya";

    const result = await workspaceService.moveLobbyMember({
      lobbyId: sourceLobbyId,
      userId,
      targetLobbyId,
    });

    if (result.ok) {
      toast.success(`${username}, "${targetName}" odasına taşındı.`);
    } else {
      toast.error(`Taşınamadı: ${getApiErrorMessage(result.error)}`);
    }
  };

  const handleKickMember = async (
    lobbyId: string,
    userId: string,
    username: string,
  ): Promise<void> => {
    const result = await workspaceService.kickLobbyMember({ lobbyId, userId });
    if (result.ok) {
      toast.success(`${username} odadan atıldı`);
    } else {
      toast.error(`Odadan atılamadı: ${getApiErrorMessage(result.error)}`);
    }
  };

  const handleTimeoutMember = async (
    lobbyId: string,
    userId: string,
    username: string,
    durationSeconds?: number,
  ): Promise<void> => {
    const result = await workspaceService.timeoutLobbyMember({
      lobbyId,
      userId,
      durationSeconds,
    });
    if (result.ok) {
      toast.success(
        `${username} ${describeDuration(durationSeconds)} boyunca odaya giremeyecek.`,
      );
    } else {
      toast.error(`Zaman aşımı verilemedi: ${getApiErrorMessage(result.error)}`);
    }
  };

  const handleMuteMember = async (
    lobbyId: string,
    userId: string,
    username: string,
    muted: boolean,
    durationSeconds?: number,
  ): Promise<void> => {
    const result = await workspaceService.muteLobbyMember({
      lobbyId,
      userId,
      muted,
      durationSeconds,
    });
    if (result.ok) {
      toast.success(
        muted
          ? `${username} susturuldu (${describeDuration(durationSeconds)})`
          : `${username} sesi açıldı`,
      );
    } else {
      toast.error(`Susturma uygulanamadı: ${getApiErrorMessage(result.error)}`);
    }
  };


  const handleDeleteConfirm = async (): Promise<void> => {
    if (!pendingDeleteLobby) {
      return;
    }

    const deleted = await onDeleteLobby(pendingDeleteLobby.id);
    if (deleted) {
      // Opened from Oda ayarları too: the settings of a room that is gone
      // close with it.
      if (editingLobby?.id === pendingDeleteLobby.id) {
        setEditingLobby(null);
      }
      setPendingDeleteLobby(null);
    }
  };


  // The room on screen — the same answer `isDisplayed` computes per row, hoisted
  // because a collapsed category needs it to decide what it may not hide.
  const displayedLobbyId = openTextRoomId ?? activeLobbyId;

  // Two kinds of room, two groups. Voice and text used to be interleaved in one
  // flat column with only their glyph telling them apart, which in a 280px
  // sidebar with a dozen rooms read as one undifferentiated list.
  const categories: Array<{
    key: string;
    label: string;
    icon: ReactNode;
    lobbies: LobbyDescriptor[];
    open: boolean;
    preferenceKey: keyof ViewPreferences;
  }> = [
    {
      key: "voice",
      label: "Sesli Odalar",
      icon: <SoundOutlined />,
      lobbies: lobbies.filter((lobby) => !lobby.isTextOnly),
      open: isVoiceCategoryOpen,
      preferenceKey: "lobbyVoiceCategoryOpen",
    },
    {
      key: "text",
      label: "Mesaj Odaları",
      icon: <MessageOutlined />,
      lobbies: lobbies.filter((lobby) => lobby.isTextOnly),
      open: isTextCategoryOpen,
      preferenceKey: "lobbyTextCategoryOpen",
    },
  ];

  // One room's row, drawn the same way in either category. It used to be the
  // body of `lobbies.map(...)` inline; it is a function now because the list is
  // no longer one flat column — the same markup is rendered under "Sesli Odalar"
  // and under "Mesaj Odaları".
  const renderLobby = (lobby: LobbyDescriptor) => {
          const isEditing = renamingLobbyId === lobby.id;
          const isDeleting = deletingLobbyId === lobby.id;
          const members = membersOf(lobby.id);
          // The seat count is the SERVER's roster: the bot takes no seat, so
          // counting it would show 4/10 in a room four people are sitting in.
          const seatCount = (lobbyMembersById[lobby.id] ?? []).length;
          // Two different kinds of "current", and they used to be drawn with
          // the same highlight: connected to a voice lobby, and reading a room.
          // They can be true of two different rows at once — sitting in voice
          // while reading a text channel — so each gets its own mark: the
          // selected row is the one on screen, the live dot is the room your
          // microphone is in.
          const isJoined = activeLobbyId === lobby.id;
          // Clicking the voice lobby you are already connected to while reading
          // a text room has to stay live: that click is how you get back to it.
          const isDisplayed = openTextRoomId
            ? openTextRoomId === lobby.id
            : activeLobbyId === lobby.id;
          const creatorPresent = members.some((m) => m.userId === lobby.createdBy);
          const isDisabled = isEditing || isDeleting || joiningLobbyId !== null;
          const unreadCount = unreadByLobbyId[lobby.id] ?? 0;
          // A drop is a moderation action on BOTH rooms: you may not deposit
          // somebody in a room you have no say over, so the destination is
          // checked here as well as on the server.
          const acceptsDrop =
            canDropMemberOn(draggedMember, lobby) &&
            canManageLobby(lobby.createdBy, currentUserId, currentUserRole);
          const isDropTarget = acceptsDrop && dropTargetLobbyId === lobby.id;

          const handleLobbyClick = (): void => {
            // A voice room shown only for its chat is not joined: clicking its
            // row is the way in. Without this the row counted as "already on
            // screen" and swallowed the click.
            const isChatOnlyView = openTextRoomId === lobby.id && !lobby.isTextOnly;
            if (isDisabled || (isDisplayed && !isChatOnlyView)) {
              return;
            }

            onJoinLobby(lobby.id);
          };

          // Open to everybody: the way in for anyone, settings and deletion
          // for whoever manages the room. The main lobby is settable but not
          // deletable. It used to have no menu at all, which meant the one
          // room everybody lands in was the one room whose name, capacity and
          // feature switches nothing could reach.
          const isOwner = canManageLobby(
            lobby.createdBy,
            currentUserId,
            currentUserRole,
          );
          const roomMenu = buildRoomMenu({
            lobby,
            isDisplayed,
            isJoined,
            busy: isDisabled ? (isDeleting ? "siliniyor" : "bekle") : undefined,
            onJoin: handleLobbyClick,
            onMarkRead:
              unreadCount > 0 && onMarkLobbyRead
                ? () => onMarkLobbyRead(lobby.id)
                : undefined,
            onSettings: isOwner ? () => setEditingLobby(lobby) : undefined,
            onDelete:
              isOwner && !isDefaultLobby(lobby)
                ? () => setPendingDeleteLobby(lobby)
                : undefined,
          });

          // The row itself is a real button now. It used to be a <li
          // role="option"> with a tabIndex and a hand-written Enter/Space
          // handler, wrapped around the profile buttons and the member list —
          // an option is not allowed to contain either.
          const lobbyRow = (
            <button
              type="button"
              className={[
                "ct-lobby-row",
                // A channel, not a room with the sound off: the modifier is what
                // lets the stylesheet drop the room affordances (the occupancy
                // slot, the heavier hover) for something nobody joins.
                lobby.isTextOnly ? "text-room" : "",
                isDisplayed ? "active" : "",
                isJoined ? "joined" : "",
                isDisabled ? "busy" : "",
              ]
                .filter(Boolean)
                .join(" ")}
              // aria-disabled, not disabled: a disabled button swallows
              // contextmenu as well, and the settings menu hanging off this row
              // has to stay reachable while some other room is being joined.
              aria-disabled={isDisabled || undefined}
              aria-current={isDisplayed ? "true" : undefined}
              onClick={handleLobbyClick}
            >
              {/* The room's KIND, in the slot the "#" used to occupy: a
                  speaker for a voice lobby, a chat bubble for a message room.
                  The hash said the same thing about both, so the one glyph on
                  the row carried no information at all. */}
              <span
                className="ct-lobby-row-icon"
                title={
                  lobby.isTextOnly
                    ? "Yazılı sohbet — sesli bağlantı yok"
                    : "Sesli lobi"
                }
              >
                {/* "#" for a channel, a speaker for a room. The hash used to be
                    on both, which made it decoration; on one of them it is the
                    thing that says which is which. */}
                {lobby.isTextOnly ? (
                  <span className="ct-lobby-row-hash" aria-hidden="true">
                    #
                  </span>
                ) : (
                  <SoundOutlined />
                )}
              </span>

              <span className="ct-lobby-row-name">{lobby.name}</span>

              {lobby.isLocked && (
                <LockOutlined
                  className="ct-lobby-row-flag warn"
                  title="Bu lobi kilitlidir"
                />
              )}

              {/* The password used to be readable only from inside the
                  settings modal, so the row said nothing about the prompt
                  waiting behind the click. */}
              {lobby.hasPassword && (
                <KeyOutlined
                  className="ct-lobby-row-flag warn"
                  title="Şifre korumalı oda"
                />
              )}

              {creatorPresent && (
                <CrownOutlined
                  className="ct-lobby-row-flag ok"
                  title="Kurucu şu an lobide"
                />
              )}

              {unreadCount > 0 && (
                <span
                  className="ct-lobby-unread"
                  title={`${unreadCount} okunmamış mesaj`}
                >
                  {unreadCount > 99 ? "99+" : unreadCount}
                </span>
              )}

              {/* Every voice room says how full it is, an empty one too:
                  "0/6" is an answer, a missing count was a question. */}
              {!lobby.isTextOnly && (
                <span
                  className="ct-lobby-row-count"
                  title={
                    lobby.capacity ? "Üye sayısı / kapasite" : "Üye sayısı"
                  }
                >
                  {lobby.capacity ? `${seatCount}/${lobby.capacity}` : seatCount}
                </span>
              )}
            </button>
          );

          return (
            <li
              key={lobby.id}
              className={`ct-lobby-group ${isDropTarget ? "drop-target" : ""}`}
              // preventDefault is what MAKES this a drop target; without it the
              // browser refuses the drop and the drag snaps back with no clue
              // as to why. Only called when the room can actually take them,
              // so an illegal destination stays visibly inert.
              onDragOver={(event) => {
                if (!acceptsDrop) {
                  return;
                }
                event.preventDefault();
                event.dataTransfer.dropEffect = "move";
                setDropTargetLobbyId(lobby.id);
              }}
              onDragLeave={() => {
                setDropTargetLobbyId((previous) =>
                  previous === lobby.id ? null : previous,
                );
              }}
              onDrop={(event) => {
                event.preventDefault();
                setDropTargetLobbyId(null);
                // The payload is read back from the drag rather than trusted
                // from state: state is this window's guess, dataTransfer is
                // what was actually dropped.
                const payload =
                  decodeMemberDrag(event.dataTransfer.getData(MEMBER_DRAG_TYPE)) ??
                  draggedMember;
                if (!payload || !canDropMemberOn(payload, lobby)) {
                  return;
                }
                void handleMoveMember(
                  payload.sourceLobbyId,
                  payload.userId,
                  payload.username,
                  lobby.id,
                );
              }}
            >
              <div className="ct-lobby-row-wrap">
                <OdakMenu trigger="contextMenu" items={roomMenu}>
                  {lobbyRow}
                </OdakMenu>

                {/* On hover: this room's chat, read and written without joining
                    the voice. Not for a room already joined (its chat is one
                    click away there), nor for a message room (the row is its
                    chat), nor for one the person cannot read: a locked or
                    password room refuses its chat to anybody not let in. */}
                {onOpenRoomChat &&
                  !lobby.isTextOnly &&
                  !isJoined &&
                  !isDisabled &&
                  (!(lobby.isLocked || lobby.hasPassword) || isOwner) && (
                    <Tooltip title="Katılmadan sohbeti aç" placement="right">
                      <button
                        type="button"
                        className={`ct-lobby-row-chat${openTextRoomId === lobby.id ? " active" : ""}`}
                        aria-label={`${lobby.name} sohbetini aç`}
                        onClick={() => onOpenRoomChat(lobby.id)}
                      >
                        <MessageOutlined aria-hidden="true" />
                      </button>
                    </Tooltip>
                  )}
              </div>

              {/* A message room has no occupancy at all — nobody is ever "in"
                  one — and an empty voice lobby says so only on the row being
                  looked at. Ten rooms each repeating "Lobide kimse yok." was
                  ten lines of noise in a 280px column; the absent count already
                  says the same thing. */}
              {isDisplayed && !lobby.isTextOnly && members.length === 0 && (
                <p className="ct-lobby-empty">Lobide kimse yok.</p>
              )}

              {members.length > 0 && (
                  <ul
                    className="ct-lobby-members"
                    aria-label={`${lobby.name} üyeleri`}
                  >
                    {members.map((member) => {
                      const micOpen = !member.muted && !member.serverMuted;
                      const headphoneOpen = !member.deafened;
                      const isSelf = member.userId === currentUserId;
                      const isBot = isMusicBotIdentity(member.userId);
                      // Read for every row, not just the active room's: the
                      // preference is keyed by person and survives lobbies, so
                      // a row that does not show it is hiding the reason this
                      // person will be silent when you next sit with them.
                      const locallyMuted =
                        !isSelf &&
                        isRemoteParticipantMuted(
                          participantAudio?.preferences[member.userId],
                        );
                      const canModerate =
                        !isBot &&
                        canManageLobby(lobby.createdBy, currentUserId, currentUserRole) &&
                        member.userId !== currentUserId;

                      const memberRow = (
                        <li
                          key={member.userId}
                          className={`ct-lobby-member ${
                            canModerate ? "draggable" : ""
                          }`}
                          // Only a moderator can drag: for everybody else the
                          // row would pick up, follow the cursor and drop into
                          // a refusal. The menu makes the same offer, and both
                          // are gated on the same answer.
                          draggable={canModerate}
                          onDragStart={(event) => {
                            if (!canModerate) {
                              return;
                            }
                            const payload = {
                              userId: member.userId,
                              username: member.username,
                              sourceLobbyId: lobby.id,
                            };
                            event.dataTransfer.setData(
                              MEMBER_DRAG_TYPE,
                              encodeMemberDrag(payload),
                            );
                            // text/plain as well, so dropping the drag outside
                            // the app pastes a name rather than nothing.
                            event.dataTransfer.setData(
                              "text/plain",
                              member.username,
                            );
                            event.dataTransfer.effectAllowed = "move";
                            setDraggedMember(payload);
                          }}
                          onDragEnd={() => {
                            setDraggedMember(null);
                            setDropTargetLobbyId(null);
                          }}
                          // The position is kept because "Profili Gör" opens the
                          // card where the right-click landed.
                          //
                          // Nothing has to be stopped from bubbling here any
                          // more: the lobby's own row is a SIBLING button now,
                          // not this row's ancestor, so a click aimed at a
                          // person can no longer fall through and join the room
                          // they happen to be standing in.
                          onContextMenu={(event) => {
                            lastContextPointRef.current = {
                              x: event.clientX,
                              y: event.clientY,
                            };
                          }}
                        >
                          {/* The trigger stretches across the row — avatar,
                              name and the empty space after it — rather than
                              hugging the text. A 60px-wide target inside a
                              240px row meant most clicks aimed at a person
                              missed and hit the lobby underneath. */}
                          {isBot ? (
                            // No profile behind it: the bot has no account, and
                            // a card that asks the server for one answers 404.
                            <span className="ct-lobby-member-identity">
                              <LobbyMemberAvatar
                                userId={member.userId}
                                username={member.username}
                                avatarUrl={null}
                              />

                              <span className="ct-lobby-member-name">
                                {member.username}
                              </span>
                            </span>
                          ) : (
                          <UserProfileCardPopover
                            userId={member.userId}
                            fallbackName={member.username}
                            currentUserId={currentUserId}
                            friends={friends}
                            guildId={guildId}
                          >
                            <button
                              type="button"
                              className="ct-profile-trigger ct-lobby-member-identity"
                              aria-label={`${member.username} profilini aç`}
                            >
                              <LobbyMemberAvatar
                                userId={member.userId}
                                username={member.username}
                                avatarUrl={avatarByUserId[member.userId]}
                              />

                              <span className="ct-lobby-member-name">
                                {member.username}
                              </span>

                              {member.userId === lobby.createdBy && (
                                <CrownOutlined
                                  title="Lobi sahibi"
                                  className="ct-lobby-member-flag on"
                                />
                              )}
                            </button>
                          </UserProfileCardPopover>
                          )}

                          <div className="ct-lobby-member-icons">
                            <GameActivityBadge
                              activity={gameActivityByUser.get(member.userId)}
                            />

                            {/* Your own mute wins the icon: it is the only one
                                of the three states you can act on, and it holds
                                whether or not their microphone is open. Amber
                                rather than the red a moderator mute uses —
                                different act, different consequence. */}
                            {/* Only what is out of the ordinary: an open
                                microphone and working headphones are what
                                everybody has, and a column of them on every row
                                buried the states worth seeing. */}
                            {locallyMuted ? (
                              <AudioMutedOutlined
                                className="ct-lobby-member-flag self-muted"
                                title="Sen susturdun · sağ tık: sesi aç"
                              />
                            ) : micOpen ? null : (
                              <AudioMutedOutlined
                                className={`ct-lobby-member-flag ${member.serverMuted ? "forced" : "off"}`}
                                title={
                                  member.serverMuted
                                    ? "Yönetici tarafından susturuldu"
                                    : "Mikrofon kapalı"
                                }
                              />
                            )}

                            {/* Same glyph in both states, struck through when
                                off. It used to become MutedOutlined, which is a
                                crossed-out speaker -- a different device. The
                                bot has no ears; only the speaker icon above
                                says anything true about it. */}
                            {!isBot && !headphoneOpen && (
                              <CustomerServiceOutlined
                                className="ct-lobby-member-flag off ct-icon-slashed"
                                title="Kulaklık kapalı"
                              />
                            )}

                            {/* Broadcasting is the loud state on this row:
                                a blue camera, a red "CANLI" for a screen. */}
                            {member.cameraEnabled && (
                              <VideoCameraOutlined
                                className="ct-lobby-member-flag camera"
                                title="Kamera açık"
                              />
                            )}

                            {member.screenSharing && (
                              // Hovering the chip shows what is on the screen,
                              // from any room's row. destroyOnHidden: the frame
                              // is polled only while the card is open.
                              <Popover
                                placement="right"
                                mouseEnterDelay={0.25}
                                destroyOnHidden
                                content={
                                  <div className="ct-sidebar-stream-preview">
                                    <StreamPreviewImage
                                      lobbyId={lobby.id}
                                      userId={member.userId}
                                      className="ct-sidebar-stream-preview-image"
                                      fallback={
                                        <span className="ct-sidebar-stream-preview-empty">
                                          Önizleme hazırlanıyor…
                                        </span>
                                      }
                                    />
                                    <span className="ct-sidebar-stream-preview-caption">
                                      {member.username} ekranını paylaşıyor
                                    </span>
                                  </div>
                                }
                              >
                                <span className="ct-lobby-member-live">CANLI</span>
                              </Popover>
                            )}
                          </div>
                        </li>
                      );

                      // Offered from any row, not only the active room's. The
                      // preference is keyed by person and persisted, so muting
                      // somebody two lobbies over is a real choice that holds
                      // when they walk into yours — and a row drawn as muted
                      // has to carry the way back out of it.
                      const audio =
                        !isSelf && participantAudio
                          ? {
                              preference:
                                participantAudio.preferences[member.userId] ??
                                DEFAULT_REMOTE_PARTICIPANT_AUDIO_PREFERENCE,
                              onMute: (muted: boolean) =>
                                participantAudio.setMuted(member.userId, muted),
                              onVolume: (volumePercent: number) =>
                                participantAudio.setVolume(
                                  member.userId,
                                  volumePercent,
                                ),
                              onEmoteMute: (muted: boolean) =>
                                participantAudio.setEmoteMuted(
                                  member.userId,
                                  muted,
                                ),
                            }
                          : undefined;

                      return (
                        <LobbyMemberContextMenu
                          key={member.userId}
                          userId={member.userId}
                          username={member.username}
                          avatarUrl={avatarByUserId[member.userId]}
                          roomName={lobby.name}
                          isSelf={isSelf}
                          onShowProfile={() =>
                            setProfileCardTarget({
                              userId: member.userId,
                              name: member.username,
                              ...lastContextPointRef.current,
                            })
                          }
                          onSendMessage={() => onOpenConversation?.(member.userId)}
                          friendState={friendStateOf(member.userId)}
                          isFriendActionPending={friends.pendingUserIds.includes(
                            member.userId,
                          )}
                          onAddFriend={() => void handleAddFriend(member.userId)}
                          onRemoveFriend={() =>
                            setPendingUnfriend({
                              userId: member.userId,
                              name: member.username,
                              username: member.username,
                              avatarUrl: avatarByUserId[member.userId],
                            })
                          }
                          audio={audio}
                          canModerate={canModerate}
                          isBot={isBot}
                          isServerMuted={Boolean(member.serverMuted)}
                          onServerMute={(muted, durationSeconds) =>
                            void handleMuteMember(
                              lobby.id,
                              member.userId,
                              member.username,
                              muted,
                              durationSeconds,
                            )
                          }
                          // Only rooms this moderator may also moderate: a
                          // destination they have no say over answers 403, and
                          // offering it is offering a click that cannot work.
                          moveTargets={buildMoveTargets(
                            lobbies.filter((candidate) =>
                              canManageLobby(
                                candidate.createdBy,
                                currentUserId,
                                currentUserRole,
                              ),
                            ),
                            lobby.id,
                          )}
                          onMove={(targetLobbyId) =>
                            void handleMoveMember(
                              lobby.id,
                              member.userId,
                              member.username,
                              targetLobbyId,
                            )
                          }
                          onKick={() =>
                            void handleKickMember(
                              lobby.id,
                              member.userId,
                              member.username,
                            )
                          }
                          onTimeout={(durationSeconds) =>
                            void handleTimeoutMember(
                              lobby.id,
                              member.userId,
                              member.username,
                              durationSeconds,
                            )
                          }
                        >
                          {memberRow}
                        </LobbyMemberContextMenu>
                      );
                    })}
                  </ul>
              )}
            </li>
          );
  };

  // The rooms come from the stream while it is up; this query is its backstop,
  // so its failure is news only when there is nothing to list. An error line
  // over a working list read as if the app had broken. A request that never got
  // an answer says so plainly, and the query keeps trying on its own.
  const lobbyListError = lobbiesQuery.isPending
    ? null
    : lobbiesQuery.isError
      ? lobbiesQuery.error instanceof TransientQueryError
        ? lobbiesQuery.error.message
        : `Lobiler alınamadı: ${lobbiesQuery.error.message}`
      : lobbiesQuery.data?.ok === false
        ? `Lobiler alınamadı: ${getApiErrorMessage(lobbiesQuery.data.error)}`
        : null;

  return (
    <>
      {/* Not role="listbox" any more: every row carries a button, a nested
          member list and its own menus, and an option is not allowed to hold
          interactive content — a screen reader read the whole column as one
          broken select. A list of rooms is a list. */}
      <div className="ct-lobby-list">
        {lobbies.length === 0 && lobbiesQuery.isPending && (
          <div className="ct-list-state">Lobiler yükleniyor...</div>
        )}

        {lobbies.length === 0 && lobbyListError && (
          <div className="ct-list-state error">{lobbyListError}</div>
        )}

        {!lobbiesQuery.isPending &&
          !lobbiesQuery.isError &&
          lobbiesQuery.data?.ok &&
          lobbies.length === 0 && (
            <div className="ct-list-state">
              <TeamOutlined className="ct-list-state-icon" />
              <p>Aktif lobi bulunamadı.</p>
            </div>
          )}

        {categories.map((category) => {
          if (category.lobbies.length === 0) {
            return null;
          }

          // A collapsed category still shows the room you are standing in.
          // Folding "Sesli Odalar" away while connected otherwise hid the one
          // row that says where your microphone is — and the roster with it.
          const visible = category.open
            ? category.lobbies
            : category.lobbies.filter(
                (lobby) =>
                  lobby.id === activeLobbyId || lobby.id === displayedLobbyId,
              );
          const hiddenUnread = category.open
            ? 0
            : category.lobbies.reduce(
                (total, lobby) =>
                  visible.some((shown) => shown.id === lobby.id)
                    ? total
                    : total + (unreadByLobbyId[lobby.id] ?? 0),
                0,
              );

          return (
            <section
              key={category.key}
              className={`ct-lobby-category ${category.open ? "open" : ""}`}
            >
              <button
                type="button"
                className="ct-lobby-category-header"
                aria-expanded={category.open}
                onClick={() =>
                  setViewPreference(category.preferenceKey, !category.open)
                }
              >
                <RightOutlined className="ct-lobby-category-chevron" />
                <span className="ct-lobby-category-icon">{category.icon}</span>
                <span className="ct-lobby-category-label">
                  {category.label}
                </span>
                <span className="ct-lobby-category-count">
                  {category.lobbies.length}
                </span>
                {hiddenUnread > 0 && (
                  <span
                    className="ct-lobby-unread"
                    title={`${hiddenUnread} okunmamış mesaj`}
                  >
                    {hiddenUnread > 99 ? "99+" : hiddenUnread}
                  </span>
                )}
              </button>

              {visible.length > 0 && (
                <ul
                  className="ct-lobby-category-items"
                  aria-label={category.label}
                >
                  {visible.map(renderLobby)}
                </ul>
              )}
            </section>
          );
        })}
      </div>

      <RoomSettingsDialog
        lobby={editingLobby}
        onClose={() => setEditingLobby(null)}
        onUpdateLobby={onUpdateLobby}
        isSaving={editingLobby !== null && renamingLobbyId === editingLobby.id}
        onDelete={
          editingLobby && !isDefaultLobby(editingLobby)
            ? () => setPendingDeleteLobby(editingLobby)
            : undefined
        }
        currentUserId={currentUserId}
        isAdmin={isAdminRole(accountRole)}
        allUsers={allUsers}
      />

      <ConfirmActionModal
        isOpen={pendingDeleteLobby !== null}
        title="Odayı sil"
        message={pendingDeleteLobby ? `“${pendingDeleteLobby.name}”` : undefined}
        consequences={[
          "Oda listeden herkes için kalkar.",
          "İçindeki herkesin bağlantısı kesilir.",
          "Geri alınamaz.",
        ]}
        confirmLabel="Odayı sil"
        isProcessing={
          pendingDeleteLobby !== null &&
          deletingLobbyId === pendingDeleteLobby.id
        }
        onCancel={() => setPendingDeleteLobby(null)}
        onConfirm={handleDeleteConfirm}
      />

      <UnfriendConfirmModal
        person={pendingUnfriend}
        isProcessing={
          pendingUnfriend !== null &&
          friends.pendingUserIds.includes(pendingUnfriend.userId)
        }
        onConfirm={() => {
          if (!pendingUnfriend) return;
          void handleRemoveFriend(pendingUnfriend.userId).then(() =>
            setPendingUnfriend(null),
          );
        }}
        onCancel={() => setPendingUnfriend(null)}
      />

      {/* Anchored at the cursor rather than at the row: the sidebar scrolls and
          the row is 24px tall, so a popover hung off it lands half off-screen
          for anyone near the bottom of a long list. */}
      {profileCardTarget && (
        <UserProfileCardAnchor
          x={profileCardTarget.x}
          y={profileCardTarget.y}
          userId={profileCardTarget.userId}
          fallbackName={profileCardTarget.name}
          currentUserId={currentUserId}
          friends={friends}
          guildId={guildId}
          onClose={() => setProfileCardTarget(null)}
        />
      )}
    </>
  );
}


