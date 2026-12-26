import {
  useState,
  useCallback,
  useEffect,
  useRef,
  type MutableRefObject,
} from "react";
import { type LobbyStateMember } from "@shared/desktop-api-types";
import type { VoiceSession } from "@/features/voice";
import { soundEffectManager } from "@/features/sound-effects";
import workspaceService from "../../services";
import { readAudioPreferences } from "../../workspace-media-utils";

// Re-assert cadence for the drift watchdog. Comfortably longer than the
// server's mutedDeclarationTTL (12s) so a correction and the reconciler can
// never ping-pong.
const AUDIO_REASSERT_INTERVAL_MS = 15_000;

interface UseAudioControlsParams {
  currentUserId: string;
  activeLobbyRef: MutableRefObject<string | null>;
  voiceSessionRef: MutableRefObject<VoiceSession | null>;
  setStatus: (message: string, tone: "ok" | "warn" | "error") => void;
  patchLobbyMemberState: (
    userId: string,
    patch: Partial<Pick<LobbyStateMember, "muted" | "deafened">>
  ) => void;
}

export const useAudioControls = ({
  currentUserId,
  activeLobbyRef,
  voiceSessionRef,
  setStatus,
  patchLobbyMemberState,
}: UseAudioControlsParams) => {
  const [micEnabled, setMicEnabled] = useState<boolean>(
    () => readAudioPreferences().defaultMicEnabled
  );
  const [headphoneEnabled, setHeadphoneEnabled] = useState<boolean>(
    () => readAudioPreferences().defaultHeadphoneEnabled
  );

  // What the user wants now, for the join: it holds on to the render it began
  // in, and what was muted or deafened while it waited must not be undone.
  const micEnabledRef = useRef(micEnabled);
  micEnabledRef.current = micEnabled;
  const headphoneEnabledRef = useRef(headphoneEnabled);
  headphoneEnabledRef.current = headphoneEnabled;

  // A moderator has taken this user's microphone away.
  //
  // Kept apart from micEnabled on purpose: micEnabled is what the person WANTS,
  // and it has to survive the restriction — the session republishes from it the
  // moment the grant comes back, which is what stopped a lifted mute needing a
  // leave-and-rejoin. This is the other half of that: the button must not offer
  // an action the server will refuse, and it must say why.
  const [micLocked, setMicLocked] = useState(false);
  const micLockedRef = useRef(false);
  micLockedRef.current = micLocked;

  // 0. Continuous state synchronization with the active LiveKit session
  useEffect(() => {
    void voiceSessionRef.current?.setMicrophoneEnabled(micEnabled);
  }, [voiceSessionRef, micEnabled]);

  useEffect(() => {
    voiceSessionRef.current?.setDeafened(!headphoneEnabled);
  }, [voiceSessionRef, headphoneEnabled]);

  // declareAudioState pushes BOTH flags, always.
  //
  // It used to send only the non-default half ("if muted, say muted"), which
  // meant a rejoin could never correct the server back to unmuted/undeafened:
  // whatever stale value was left on the roster from the previous session
  // survived, and everyone else kept rendering it.
  const declareAudioState = useCallback(
    async (lobbyId: string, mic: boolean, headphones: boolean): Promise<void> => {
      if (lobbyId.startsWith("call_")) {
        // 1:1 call rooms have no lobby state to declare against.
        return;
      }

      const [muteResult, deafenResult] = await Promise.all([
        workspaceService.setLobbyMuted({ lobbyId, muted: !mic }),
        workspaceService.setLobbyDeafened({ lobbyId, deafened: !headphones }),
      ]);

      if (!muteResult.ok) {
        setStatus(
          "Mikrofon durumun diğer kişilere iletilemedi.",
          "warn",
        );
      }
      if (!deafenResult.ok) {
        setStatus(
          "Kulaklık durumun diğer kişilere iletilemedi.",
          "warn",
        );
      }
    },
    [setStatus],
  );

  const syncLobbyAudioState = useCallback(
    async (lobbyId: string, declare = true): Promise<void> => {
      // Ensure the LiveKit session reflects the current UI state immediately.
      //
      // Deafen only. The microphone is owned by the join path (the token ->
      // mic -> connect chain in performPostJoinSynchronization) and re-applied
      // by restorePublishingState after connect; firing a second, identical
      // setMicrophoneEnabled here queued a full redundant apply behind — or in
      // front of — the real one in the serialised mic queue, and left a dropped
      // promise on every join.
      voiceSessionRef.current?.setDeafened(!headphoneEnabledRef.current);

      if (declare) {
        await declareAudioState(lobbyId, micEnabledRef.current, headphoneEnabledRef.current);
      }
    },
    [voiceSessionRef, declareAudioState],
  );

  // Drift watchdog.
  //
  // Everything above is fire-and-forget over HTTP: a declaration can be lost to
  // a dropped request, a server restart, or a reconcile pass that ran while the
  // room was mid-reconnect. The local user's own tile always renders local
  // state, so a disagreement is invisible to the person causing it and shows up
  // only on everyone else's screen — which is exactly the reported bug.
  //
  // So compare what the roster says about US with what we believe, and re-send
  // if they differ. Throttled, because the roster arrives about once a second.
  const lastReassertAtRef = useRef(0);
  const reconcileDeclaredAudioState = useCallback(
    (
      rosterMuted: boolean | undefined,
      rosterDeafened: boolean | undefined,
      // The moderator restriction, which is a different flag from rosterMuted:
      // one is what this person chose, the other is what was done to them.
      rosterServerMuted?: boolean,
    ): void => {
      const lobbyId = activeLobbyRef.current;
      // Before the early returns below. A moderator mute is a lobby restriction,
      // so leaving the room is also how it stops applying to this button —
      // returning early would leave it locked in the next room.
      setMicLocked(Boolean(lobbyId) && !lobbyId?.startsWith("call_") && Boolean(rosterServerMuted));

      if (!lobbyId || lobbyId.startsWith("call_")) {
        return;
      }
      if (rosterMuted === undefined && rosterDeafened === undefined) {
        return;
      }

      const agrees =
        rosterMuted === !micEnabled && rosterDeafened === !headphoneEnabled;
      if (agrees) {
        return;
      }

      const now = Date.now();
      // Longer than the server's own mutedDeclarationTTL, so a re-assert cannot
      // fight the reconciler in a loop.
      if (now - lastReassertAtRef.current < AUDIO_REASSERT_INTERVAL_MS) {
        return;
      }
      lastReassertAtRef.current = now;

      void declareAudioState(lobbyId, micEnabled, headphoneEnabled);
    },
    [activeLobbyRef, micEnabled, headphoneEnabled, declareAudioState],
  );

  // The side effects run OUTSIDE the state updater.
  //
  // React treats updaters as pure and re-invokes them freely; StrictMode does so
  // on every call in development. With the sound, the query-cache write and the
  // REST call inside, one click on the mic button played the toggle twice,
  // wrote the cache twice and sent two setLobbyMuted requests that could land
  // out of order — leaving the server roster showing the opposite of the UI.
  const applyMicState = useCallback(
    (next: boolean): void => {
      soundEffectManager.playMicToggle(next);

      const activeLobbyId = activeLobbyRef.current;
      if (!activeLobbyId) {
        return;
      }

      patchLobbyMemberState(currentUserId, { muted: !next });

      void voiceSessionRef.current
        ?.setMicrophoneEnabled(next)
        .catch(() => {
          setStatus(
            "Mikrofon yayını güncellenemedi. Tekrar dene.",
            "warn"
          );
        });

      if (!activeLobbyId.startsWith("call_")) {
        void workspaceService
          .setLobbyMuted({ lobbyId: activeLobbyId, muted: !next })
          .then((result) => {
            if (!result.ok) {
              setStatus(
                "Mikrofon durumun diğer kişilere iletilemedi.",
                "warn"
              );
            }
          });
      }
    },
    [activeLobbyRef, currentUserId, voiceSessionRef, patchLobbyMemberState, setStatus]
  );

  // Turning the microphone ON while a moderator mute stands is the one thing
  // this hook refuses.
  //
  // Not cosmetic: the SFU drops the publish, POST /lobby/mute answers 403, and
  // the capture attempt surfaces as a device warning — three failures for one
  // press, none of which say what is actually going on. Turning it OFF is always
  // allowed; a restriction is not a reason to force somebody's microphone open.
  const refuseWhileLocked = useCallback(
    (next: boolean): boolean => {
      if (!next || !micLockedRef.current) {
        return false;
      }
      setStatus("Bir yetkili mikrofonunuzu kapattı; açamazsınız.", "warn");
      return true;
    },
    [setStatus],
  );

  const handleMicToggle = useCallback((): void => {
    const next = !micEnabled;
    if (refuseWhileLocked(next)) {
      return;
    }
    setMicEnabled(next);
    applyMicState(next);
  }, [micEnabled, applyMicState, refuseWhileLocked]);

  // Absolute set rather than a toggle. Push-to-talk needs it: a key-repeat or a
  // missed keyup must never leave the mic in the opposite state to the key.
  const setMicState = useCallback(
    (next: boolean): void => {
      if (next === micEnabled) {
        return;
      }
      // Silently, unlike the button: push-to-talk is held down, and a warning
      // per key repeat would bury the screen in toasts.
      if (next && micLockedRef.current) {
        return;
      }
      setMicEnabled(next);
      applyMicState(next);
    },
    [micEnabled, applyMicState],
  );

  const handleHeadphoneToggle = useCallback((): void => {
    const next = !headphoneEnabled;
    setHeadphoneEnabled(next);

    soundEffectManager.playHeadphoneToggle(next);

    // LiveKit sync: when deafened (next=false), silence all remote audio.
    voiceSessionRef.current?.setDeafened(!next);

    // Deafening also mutes the mic. Set it directly instead of scheduling
    // handleMicToggle on a timeout — the old version read a `micEnabled` that
    // could already be stale by the time the callback ran.
    if (!next && micEnabled) {
      setMicEnabled(false);
      applyMicState(false);
    }

    const activeLobbyId = activeLobbyRef.current;
    if (!activeLobbyId) {
      return;
    }

    patchLobbyMemberState(currentUserId, { deafened: !next });

    if (!activeLobbyId.startsWith("call_")) {
      void workspaceService
        .setLobbyDeafened({ lobbyId: activeLobbyId, deafened: !next })
        .then((result) => {
          if (!result.ok) {
            setStatus(
              "Kulaklık durumun diğer kişilere iletilemedi.",
              "warn"
            );
          }
        });
    }
  }, [
    activeLobbyRef,
    currentUserId,
    patchLobbyMemberState,
    setStatus,
    voiceSessionRef,
    micEnabled,
    headphoneEnabled,
    applyMicState,
  ]);

  return {
    micEnabled,
    micEnabledRef,
    micLocked,
    setMicEnabled,
    headphoneEnabled,
    setHeadphoneEnabled,
    handleMicToggle,
    setMicState,
    handleHeadphoneToggle,
    syncLobbyAudioState,
    reconcileDeclaredAudioState,
  };
};




