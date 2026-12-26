import type { LobbyFeatureId } from "@shared/desktop-api-types";
import {
  useState,
  type Dispatch,
  type MutableRefObject,
  type SetStateAction,
} from "react";
import type { UseQueryResult } from "@tanstack/react-query";
import type { LobbyDescriptor } from "@shared/auth-contracts";
import type { DesktopResult } from "@shared/desktop-api-types";
import {
  voiceConnectRequest,
  type VoiceConnectRequest,
  type VoiceSession,
} from "@/features/voice";
import type { LobbyLeaveReason } from "@shared/desktop-api-types";
import { soundEffectManager } from "@/features/sound-effects";

// Why the renderer leaves a room; the server records it for diagnostics. "quit"
// is the main process's own, sent from the shutdown path.
export type LobbyLeaveIntent = Exclude<LobbyLeaveReason, "quit">;
import workspaceService from "../../services";
import {
  isLobbyTransitionBusy,
  noteOwnMove,
  takeOwnMove,
  type LobbyTransitionState,
} from "./lobby-transition";
import type {
  PostJoinOptions,
  ScheduleActiveLobbyReconnect,
} from "./use-workspace-lobbies";
import { getApiErrorMessage } from "@/features/workspace/workspace-utils";
import { useGuildUi } from "@/features/guilds";

type StatusTone = "ok" | "warn" | "error";

interface UseWorkspaceLobbyActionsParams {
  activeLobbyId: string | null;
  setActiveLobbyId: Dispatch<SetStateAction<string | null>>;
  currentUserId: string;
  lobbies: LobbyDescriptor[];
  lobbiesQuery: UseQueryResult<
    DesktopResult<{ lobbies: LobbyDescriptor[] }>,
    Error
  >;
  setKnownLobbies: Dispatch<SetStateAction<LobbyDescriptor[]>>;
  setStatus: (message: string, tone: StatusTone) => void;
  performPostJoinSynchronization: (
    lobbyId: string,
    request?: VoiceConnectRequest,
    options?: PostJoinOptions,
  ) => Promise<void>;
  clearActiveLobbyReconnectTimer: () => void;
  // Armed when the media bring-up fails before room.connect() is reached: no
  // connection state ever changes in that case, so nothing else would retry.
  scheduleActiveLobbyReconnect: ScheduleActiveLobbyReconnect;
  activeLobbyReconnectAttemptRef: MutableRefObject<number>;
  activeLobbyReconnectInFlightRef: MutableRefObject<boolean>;
  resetLocalMediaCapture: () => void;
  voiceSessionRef: MutableRefObject<VoiceSession | null>;
  kickedLobbyIdRef: MutableRefObject<string | null>;
  // Claimed synchronously by joinLobby/leaveActiveLobby so the background
  // reconnect scheduler stands down for the duration. See lobby-transition.ts.
  lobbyTransitionRef: MutableRefObject<LobbyTransitionState>;
  // The password that got the user into the room they are in. Every unattended
  // re-join — the reconnect chain and the membership-recovery probe — has to
  // present it, or a password-protected room can never be recovered into.
  activeLobbyPasswordRef: MutableRefObject<string | null>;
  // True while the lobby websocket is delivering snapshots. See
  // refreshLobbiesIfUnstreamed below.
  hasLiveSnapshotRef: MutableRefObject<boolean>;
}

export interface WorkspaceLobbyActionsState {
  isCreatingLobby: boolean;
  renamingLobbyId: string | null;
  deletingLobbyId: string | null;
  joiningLobbyId: string | null;
  isLeavingLobby: boolean;
  createLobby: (
    name: string,
    isLocked?: boolean,
    allowedUsers?: string[],
    password?: string,
    isTextOnly?: boolean,
    capacity?: number,
    disabledFeatures?: LobbyFeatureId[],
    voiceEngine?: boolean,
  ) => Promise<boolean>;
  updateLobby: (
    lobbyId: string,
    name: string,
    isLocked?: boolean,
    allowedUsers?: string[],
    password?: string | null,
    capacity?: number,
    disabledFeatures?: LobbyFeatureId[],
    voiceEngine?: boolean,
  ) => Promise<boolean>;
  deleteLobby: (lobbyId: string) => Promise<boolean>;
  joinLobby: (lobbyId: string, password?: string) => Promise<void>;
  /** moved: false when the moves ended in the room they started from. */
  followModeratorMove: (lobbyId: string, moved: boolean) => void;
  leaveActiveLobby: (reason?: LobbyLeaveIntent) => Promise<void>;
  pendingPasswordLobby: { lobbyId: string; wrong: boolean } | null;
  cancelPasswordPrompt: () => void;
}

export const useWorkspaceLobbyActions = ({
  activeLobbyId,
  setActiveLobbyId,
  lobbiesQuery,
  setKnownLobbies,
  setStatus,
  performPostJoinSynchronization,
  clearActiveLobbyReconnectTimer,
  scheduleActiveLobbyReconnect,
  activeLobbyReconnectAttemptRef,
  activeLobbyReconnectInFlightRef,
  resetLocalMediaCapture,
  voiceSessionRef,
  kickedLobbyIdRef,
  lobbyTransitionRef,
  activeLobbyPasswordRef,
  hasLiveSnapshotRef,
}: UseWorkspaceLobbyActionsParams): WorkspaceLobbyActionsState => {
  const [isCreatingLobby, setIsCreatingLobby] = useState(false);
  const [renamingLobbyId, setRenamingLobbyId] = useState<string | null>(null);
  const [deletingLobbyId, setDeletingLobbyId] = useState<string | null>(null);
  const [joiningLobbyId, setJoiningLobbyId] = useState<string | null>(null);
  const [isLeavingLobby, setIsLeavingLobby] = useState(false);
  const [pendingPasswordLobby, setPendingPasswordLobby] = useState<{
    lobbyId: string;
    wrong: boolean;
  } | null>(null);

  // Every one of these mutations already writes the server's own answer into
  // knownLobbies, and while the websocket is up the next snapshot — under a
  // second away — is authoritative for the whole list anyway. So the refetch
  // that used to follow each of them re-read a list nobody was waiting on, and
  // in create/update/delete it was awaited, holding the dialog's spinner open
  // for an extra round trip after the work was done.
  //
  // It still runs when the stream is not delivering: then REST is the only
  // thing that can correct the list.
  const refreshLobbiesIfUnstreamed = (): void => {
    if (hasLiveSnapshotRef.current) {
      return;
    }

    void lobbiesQuery.refetch();
  };

  const createLobby = async (
    name: string,
    isLocked?: boolean,
    allowedUsers?: string[],
    password?: string,
    // Create-only: there is no edit path, so updateLobby has no counterpart.
    isTextOnly?: boolean,
    // The member ceiling. It used to stop at the sidebar's modal: this function
    // had no parameter for it, so every new room took the server's default.
    capacity?: number,
    // Switched off from the start. The create route has no such field, so it
    // is applied right after, as the same update the settings dialog sends.
    disabledFeatures?: LobbyFeatureId[],
    // The same way: the room's own voice engine switch.
    voiceEngine?: boolean,
  ): Promise<boolean> => {
    const trimmed = name.trim();
    if (trimmed.length < 2) {
      setStatus("Lobi adı en az 2 karakter olmalı", "warn");
      return false;
    }

    const { viewingGuildId, selectedGuildId } = useGuildUi.getState();
    setIsCreatingLobby(true);
    try {
      const result = await workspaceService.createLobby({
        // The server on screen (viewed, or picked in the column): the room list shows its rooms.
        guildId: viewingGuildId ?? selectedGuildId ?? undefined,
        name: trimmed,
        isLocked,
        allowedUsers,
        password,
        isTextOnly,
        capacity,
      });
      if (!result.ok) {
        setStatus(
          `Oda oluşturulamadı: ${getApiErrorMessage(result.error)}`,
          "error",
        );
        return false;
      }

      if (result.data?.lobby) {
        const createdLobby = result.data.lobby;
        setKnownLobbies((previous) => {
          const existingIndex = previous.findIndex(
            (lobby) => lobby.id === createdLobby.id,
          );

          if (existingIndex >= 0) {
            const next = [...previous];
            next[existingIndex] = createdLobby;
            return next;
          }

          return [...previous, createdLobby];
        });

        // The switches chosen in the create dialog: the same PATCH the settings
        // dialog sends. If it fails the room exists as every new room starts,
        // and the owner is told where to finish.
        if (disabledFeatures?.length || voiceEngine) {
          const switchResult = await workspaceService.updateLobby({
            lobbyId: createdLobby.id,
            name: createdLobby.name,
            disabledFeatures,
            // Off is how a new room starts, and only an admin may name it.
            voiceEngine: voiceEngine || undefined,
          });
          if (switchResult.ok && switchResult.data?.lobby) {
            const switched = switchResult.data.lobby;
            setKnownLobbies((previous) =>
              previous.map((lobby) => (lobby.id === switched.id ? switched : lobby)),
            );
          } else {
            setStatus(
              `"${trimmed}" odası oluşturuldu ama seçtiğin ayarlar kaydedilemedi. Oda ayarlarından tekrar dene.`,
              "warn",
            );
            refreshLobbiesIfUnstreamed();
            return true;
          }
        }
      }

      setStatus(`"${trimmed}" odası oluşturuldu`, "ok");
      refreshLobbiesIfUnstreamed();
      return true;
    } finally {
      setIsCreatingLobby(false);
    }
  };

  const updateLobby = async (
    lobbyId: string,
    nextName: string,
    isLocked?: boolean,
    allowedUsers?: string[],
    password?: string | null,
    // Undefined keeps the room ceiling where it is; 0 returns it to the server
    // default. Same shape as password, for the same reason.
    capacity?: number,
    disabledFeatures?: LobbyFeatureId[],
    voiceEngine?: boolean,
  ): Promise<boolean> => {
    const trimmedName = nextName.trim();
    if (trimmedName.length < 2) {
      setStatus("Lobi adı en az 2 karakter olmalı", "warn");
      return false;
    }

    setRenamingLobbyId(lobbyId);
    try {
      const result = await workspaceService.updateLobby({
        lobbyId,
        name: trimmedName,
        isLocked,
        allowedUsers,
        password,
        capacity,
        disabledFeatures,
        voiceEngine,
      });

      if (!result.ok) {
        setStatus(
          `Oda güncellenemedi: ${getApiErrorMessage(result.error)}`,
          "error",
        );
        return false;
      }

      if (result.data?.lobby) {
        const updatedLobby = result.data.lobby;
        setKnownLobbies((previous) => {
          return previous.map((lobby) => {
            if (lobby.id !== updatedLobby.id) {
              return lobby;
            }

            return updatedLobby;
          });
        });
      }

      setStatus("Oda güncellendi", "ok");
      refreshLobbiesIfUnstreamed();
      return true;
    } finally {
      setRenamingLobbyId(null);
    }
  };

  const deleteLobby = async (lobbyId: string): Promise<boolean> => {
    setDeletingLobbyId(lobbyId);
    try {
      const result = await workspaceService.deleteLobby({ lobbyId });
      if (!result.ok) {
        setStatus(
          `Oda silinemedi: ${getApiErrorMessage(result.error)}`,
          "error",
        );
        return false;
      }

      setKnownLobbies((previous) => {
        return previous.filter((lobby) => lobby.id !== lobbyId);
      });

      if (activeLobbyId === lobbyId) {
        setActiveLobbyId(null);
      }

      setStatus("Oda silindi", "ok");
      refreshLobbiesIfUnstreamed();
      return true;
    } finally {
      setDeletingLobbyId(null);
    }
  };

  const joinLobby = async (lobbyId: string, password?: string): Promise<void> => {
    // The ref, not the state, decides. State lands a commit later, and a
    // reconnect timer firing inside that window would see "idle" and race this.
    if (activeLobbyId === lobbyId) {
      return;
    }

    if (isLobbyTransitionBusy(lobbyTransitionRef.current)) {
      // Silently returning here is what produced "the lobby button does
      // nothing": the row is only disabled while a JOIN is in flight, so a click
      // during the leave leg of a switch reached this guard and died with no
      // spinner, no toast and no state change.
      setStatus("Oda değişimi sürüyor, birazdan tekrar dene", "warn");
      return;
    }

    soundEffectManager.prime();

    // The time to first remote audio is measured from the click, not from
    // room.connect(): the join round trip and the token fetch are part of what
    // the user sits through.
    const connectRequest = voiceConnectRequest("user-join");

    lobbyTransitionRef.current.joiningLobbyId = lobbyId;
    setJoiningLobbyId(lobbyId);
    if (activeLobbyId) {
      noteOwnMove(lobbyTransitionRef.current, activeLobbyId, lobbyId);
    }
    try {
      const result = await workspaceService.joinLobby({ lobbyId, password });
      if (!result.ok) {
        if (activeLobbyId) {
          takeOwnMove(lobbyTransitionRef.current, activeLobbyId, lobbyId);
        }
        // Password-protected room: surface a prompt instead of a scary error.
        const code = result.error?.code;
        if (code === "LOBBY_PASSWORD_REQUIRED" || code === "LOBBY_PASSWORD_INCORRECT") {
          setPendingPasswordLobby({
            lobbyId,
            wrong: code === "LOBBY_PASSWORD_INCORRECT",
          });
          return;
        }
        setStatus(
          `Odaya katılınamadı: ${getApiErrorMessage(result.error)}`,
          "error",
        );
        return;
      }

      setPendingPasswordLobby(null);

      // Remembered for the life of the membership: an automatic re-join has
      // nobody to prompt, so this is the only place the password can come from.
      activeLobbyPasswordRef.current = password ?? null;

      // A deliberate (re)join means any prior kick from this lobby no longer
      // applies — clear the marker so the reconnect guard doesn't block us.
      kickedLobbyIdRef.current = null;

      setActiveLobbyId(lobbyId);
      clearActiveLobbyReconnectTimer();
      activeLobbyReconnectAttemptRef.current = 0;
      activeLobbyReconnectInFlightRef.current = false;

      // The reconnect chain only retries what fails AFTER room.connect() — it
      // is driven by connection-state changes. A token request that times out,
      // or a microphone that throws, rejects before the room exists, so
      // swallowing it left the user on the roster, with a "you joined" toast,
      // and no audio in either direction until the server timed them out ~50s
      // later. Hand those failures to the same scheduler instead.
      void performPostJoinSynchronization(lobbyId, connectRequest).catch(() => {
        scheduleActiveLobbyReconnect("livekit-disconnected", true);
      });

      soundEffectManager.playSelfJoinedLobby();

      refreshLobbiesIfUnstreamed();
    } finally {
      lobbyTransitionRef.current.joiningLobbyId = null;
      setJoiningLobbyId(null);
    }
  };

  /**
   * Takes the media to the room a moderator has already put this account in.
   *
   * Not a join. The server made the move before telling us, so there is
   * nothing to ask it, and asking is what undid fast moves: following used to be
   * a full join with a POST /lobby/join per move, and when a moderator dragged
   * someone out and back, each of those landed after the moderator's next move
   * and put the person back where they had just been taken from. Everyone else
   * heard the roster flap, or, inside the member-left hold, nothing at all.
   */
  const followModeratorMove = (lobbyId: string, moved: boolean): void => {
    const connectRequest = voiceConnectRequest("moderator-move");
    activeLobbyPasswordRef.current = null;
    kickedLobbyIdRef.current = null;
    setActiveLobbyId(lobbyId);
    clearActiveLobbyReconnectTimer();
    activeLobbyReconnectAttemptRef.current = 0;
    activeLobbyReconnectInFlightRef.current = false;
    void performPostJoinSynchronization(lobbyId, connectRequest).catch(() => {
      scheduleActiveLobbyReconnect("livekit-disconnected", true);
    });
    // Its own cue, not the join chime: walking in and being put somewhere are
    // different news. Nothing when the moves ended where they began.
    if (moved) {
      soundEffectManager.playSelfMoved();
    }
    refreshLobbiesIfUnstreamed();
  };

  const leaveActiveLobby = async (reason: LobbyLeaveIntent = "user"): Promise<void> => {
    if (!activeLobbyId || lobbyTransitionRef.current.isLeaving) {
      return;
    }

    soundEffectManager.prime();

    lobbyTransitionRef.current.isLeaving = true;
    setIsLeavingLobby(true);
    clearActiveLobbyReconnectTimer();
    activeLobbyReconnectAttemptRef.current = 0;
    activeLobbyReconnectInFlightRef.current = false;
    try {
      const leavingLobbyId = activeLobbyId;
      const result = await workspaceService.leaveLobby({
        lobbyId: leavingLobbyId,
        reason,
      });
      // A deleted room is a room left: stopping here would keep its voice card
      // and the microphone, and report a failure about a room that is gone.
      if (!result.ok && result.error?.code !== "LOBBY_NOT_FOUND") {
        setStatus(
          `Odadan ayrılınamadı: ${getApiErrorMessage(result.error)}`,
          "error",
        );
        return;
      }

      // The moment the server has let you go, not after the media teardown:
      // that waits on the microphone mute and LiveKit's goodbye, and the cue
      // confirming the click used to arrive behind both.
      soundEffectManager.playSelfLeftLobby();
      setActiveLobbyId(null);
      activeLobbyPasswordRef.current = null;
      resetLocalMediaCapture();
      // Awaited: ensureCleanRoomTransition awaits this function before joining
      // the next room, and a teardown still in flight when the next connect()
      // starts used to take the new room down with it.
      await voiceSessionRef.current?.disconnect();
      // The kick warning already told the user what happened; a second
      // contradicting "ok" toast right after is confusing, not informative.
      refreshLobbiesIfUnstreamed();
    } finally {
      lobbyTransitionRef.current.isLeaving = false;
      setIsLeavingLobby(false);
    }
  };

  return {
    isCreatingLobby,
    renamingLobbyId,
    deletingLobbyId,
    joiningLobbyId,
    isLeavingLobby,
    createLobby,
    updateLobby,
    deleteLobby,
    joinLobby,
    followModeratorMove,
    leaveActiveLobby,
    pendingPasswordLobby,
    cancelPasswordPrompt: () => setPendingPasswordLobby(null),
  };
};



