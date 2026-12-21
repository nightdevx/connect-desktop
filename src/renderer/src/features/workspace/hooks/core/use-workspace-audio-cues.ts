import { useEffect, useRef } from "react";
import type { LobbyStateMember } from "@shared/desktop-api-types";
import {
  useScreenWatchersStore,
  type LiveKitConnectionStatus,
  type ParticipantMediaMap,
} from "@/features/livekit";
import { soundEffectManager } from "@/features/sound-effects";

interface UseWorkspaceAudioCuesProps {
  activeLobbyId: string | null;
  currentUserId: string;
  lobbyMembers: LobbyStateMember[];
  /** This client's own voice connection, for the lost / back cues. */
  liveKitConnectionState: LiveKitConnectionStatus;
  /**
   * LiveKit's own view of the room, which is where the camera and screen cues
   * come from now.
   *
   * The roster is the authority on WHO is in a room, and it arrives on a
   * snapshot about once a second — fine for an arrival, and a second late for
   * "somebody just went live", which is a thing you are meant to look up at.
   * Publications reach this client as events instead, so the media map knows
   * within a frame of it happening.
   */
  remoteParticipantStreams: ParticipantMediaMap;
}

// How long a departure has to hold before anyone hears it.
//
// These cues are derived from roster diffs, so a member who blinks out and back
// — a reconcile pass taken mid-reconnect, a snapshot that raced a rejoin — used
// to ring a "left" and a "joined" chime for everybody in the room. The audible
// symptom of a problem that had already been fixed everywhere else.
//
// Holding the departure briefly makes a flap silent: if they are back before
// the timer fires, both sounds are cancelled, because nothing actually happened.
//
// Briefly is the word. It was 2 seconds, which made every "Ayrıl" two seconds
// late, and a moderator dragging someone out and back within that window rang
// nothing at all. The server already holds a dropped media session for 12
// seconds before it touches the roster, so the flaps left for this to absorb
// are snapshot races, which are over in a few hundred milliseconds.
const MEMBER_LEFT_HOLD_MS = 300;

// How long the voice connection has to stay down before "connection lost"
// plays. LiveKit resumes most drops by itself within a second or two, and a
// cue for each of those would be noise about something that fixed itself.
const CONNECTION_LOST_HOLD_MS = 2_000;

// Whether `userId` shares their screen. A share on the own screen system
// (ekran) publishes nothing on LiveKit: a room's roster names it, and in a 1:1
// call the peer's attribute carries its id.
const isSharingScreen = (
  userId: string,
  media: ParticipantMediaMap[string] | undefined,
  members: LobbyStateMember[],
): boolean =>
  Boolean(media?.screenAvailable) ||
  Boolean(media?.ekranShareId) ||
  members.some((member) => member.userId === userId && member.screenSharing && member.screenProvider === "ekran");

export function useWorkspaceAudioCues({
  activeLobbyId,
  currentUserId,
  lobbyMembers,
  liveKitConnectionState,
  remoteParticipantStreams,
}: UseWorkspaceAudioCuesProps) {
  const observedLobbyIdRef = useRef<string | null>(null);
  const previousLobbyMembersRef = useRef<Map<string, LobbyStateMember>>(new Map());
  const pendingLeaveTimersRef = useRef<Map<string, number>>(new Map());

  useEffect(() => {
    const pendingLeaveTimers = pendingLeaveTimersRef.current;

    const cancelPendingLeave = (userId: string): boolean => {
      const timer = pendingLeaveTimers.get(userId);
      if (timer === undefined) {
        return false;
      }
      window.clearTimeout(timer);
      pendingLeaveTimers.delete(userId);
      return true;
    };

    const clearAllPendingLeaves = (): void => {
      for (const timer of pendingLeaveTimers.values()) {
        window.clearTimeout(timer);
      }
      pendingLeaveTimers.clear();
    };

    if (!activeLobbyId) {
      observedLobbyIdRef.current = null;
      previousLobbyMembersRef.current = new Map();
      clearAllPendingLeaves();
      return;
    }

    const currentMembers = new Map<string, LobbyStateMember>(
      lobbyMembers.map((member) => [member.userId, member]),
    );

    if (observedLobbyIdRef.current !== activeLobbyId) {
      observedLobbyIdRef.current = activeLobbyId;
      previousLobbyMembersRef.current = currentMembers;
      clearAllPendingLeaves();
      return;
    }

    // Arrivals only. Camera and screen used to be diffed here as well, off this
    // same once-a-second snapshot; they are LiveKit publications now — see the
    // effect below — because a cue that means "look up, something just started"
    // is worth nothing a second after it started.
    const previousMembers = previousLobbyMembersRef.current;
    for (const [userId] of currentMembers) {
      if (previousMembers.has(userId) || userId === currentUserId) {
        continue;
      }

      // Back inside the hold window: this was a blink, not an arrival. Swallow
      // the pending "left" instead of adding a "joined" to it.
      if (!cancelPendingLeave(userId)) {
        soundEffectManager.playMemberJoined();
      }
    }

    for (const [userId] of previousMembers) {
      if (currentMembers.has(userId) || userId === currentUserId) {
        continue;
      }
      if (pendingLeaveTimers.has(userId)) {
        continue;
      }

      const timer = window.setTimeout(() => {
        pendingLeaveTimers.delete(userId);
        soundEffectManager.playMemberLeft();
      }, MEMBER_LEFT_HOLD_MS);
      pendingLeaveTimers.set(userId, timer);
    }

    previousLobbyMembersRef.current = currentMembers;
  }, [activeLobbyId, currentUserId, lobbyMembers]);

  // Camera and screen, straight off LiveKit (an engine share off the roster or
  // the call attribute, isSharingScreen).
  //
  // Publications arrive as events, so this fires within a frame of somebody
  // going live rather than on the next roster snapshot. It reads screen
  // AVAILABILITY, not subscription: watching a share is opt-in, so screenEnabled
  // stays false until this user opens it, and a cue keyed to that would only
  // ever announce your own click.
  //
  // Somebody who was ALREADY sharing when they appeared gets no cue: their
  // arrival is its own sound, and stacking two on one event is the noise this
  // pass is meant to remove.
  const previousMediaRef = useRef<Map<string, { camera: boolean; screen: boolean }>>(
    new Map(),
  );

  useEffect(() => {
    if (!activeLobbyId) {
      previousMediaRef.current = new Map();
      return;
    }

    const previous = previousMediaRef.current;
    const next = new Map<string, { camera: boolean; screen: boolean }>();

    for (const [userId, media] of Object.entries(remoteParticipantStreams)) {
      const state = {
        camera: Boolean(media.cameraEnabled),
        screen: isSharingScreen(userId, media, lobbyMembers),
      };
      next.set(userId, state);

      if (userId === currentUserId) {
        continue;
      }

      const before = previous.get(userId);
      if (!before) {
        continue;
      }

      if (!before.camera && state.camera) {
        soundEffectManager.playCameraEnabled();
      }
      if (!before.screen && state.screen) {
        soundEffectManager.playScreenEnabled();
      }
      // Only while they are still here: somebody who leaves mid-share drops out
      // of this map altogether, and their leave cue is the news.
      if (before.screen && !state.screen) {
        soundEffectManager.playScreenDisabled();
      }
    }

    previousMediaRef.current = next;
  }, [activeLobbyId, currentUserId, lobbyMembers, remoteParticipantStreams]);

  // What the watcher diff below needs to know without re-running on every
  // media or roster push.
  const streamsRef = useRef(remoteParticipantStreams);
  const membersRef = useRef(lobbyMembers);
  useEffect(() => {
    streamsRef.current = remoteParticipantStreams;
    membersRef.current = lobbyMembers;
  });

  // Who is watching whose share.
  //
  // Two different cues, because the two sides of it are different events: you
  // opening somebody's stream is a confirmation of your own click, and somebody
  // opening yours is news. The second one is heard by the broadcaster AND by
  // everyone already watching — a share is a place people gather, and arrivals
  // there are worth the same announcement arrivals in the room are.
  const watchersByUserId = useScreenWatchersStore(
    (state) => state.watchersByUserId,
  );
  const observedWatchLobbyIdRef = useRef<string | null>(null);
  const previousWatchersRef = useRef<Record<string, string[]>>({});

  useEffect(() => {
    if (!activeLobbyId) {
      observedWatchLobbyIdRef.current = null;
      previousWatchersRef.current = {};
      return;
    }

    // First map of a room announces nothing: people already watching a share
    // when you walk in did not just start.
    if (observedWatchLobbyIdRef.current !== activeLobbyId) {
      observedWatchLobbyIdRef.current = activeLobbyId;
      previousWatchersRef.current = watchersByUserId;
      return;
    }

    const previous = previousWatchersRef.current;
    previousWatchersRef.current = watchersByUserId;

    let selfStartedWatching = false;
    let someoneElseStartedWatching = false;

    for (const [ownerUserId, viewers] of Object.entries(watchersByUserId)) {
      const before = previous[ownerUserId] ?? [];
      const arrived = viewers.filter((viewer) => !before.includes(viewer));
      if (arrived.length === 0) {
        continue;
      }

      // Only the two parties the change concerns hear anything: the person
      // sharing, and the people who are in that share's audience. A third
      // party's viewer count is not this user's business.
      const isOwnShare = ownerUserId === currentUserId;
      if (!isOwnShare && !viewers.includes(currentUserId)) {
        continue;
      }

      if (arrived.includes(currentUserId)) {
        selfStartedWatching = true;
      }
      if (arrived.some((viewer) => viewer !== currentUserId)) {
        someoneElseStartedWatching = true;
      }
    }

    // And the other way: somebody stopped watching. Heard by the same two
    // parties, and only for a viewer who stopped while the share is still on
    // and they are still in the room. A share ending drops its whole audience,
    // and a viewer leaving the room drops out of it too; both already have a
    // cue of their own, and your own click on "stop watching" needs none.
    let someoneElseStoppedWatching = false;
    const owners = new Set([...Object.keys(previous), ...Object.keys(watchersByUserId)]);
    for (const ownerUserId of owners) {
      const viewers = watchersByUserId[ownerUserId] ?? [];
      const isOwnShare = ownerUserId === currentUserId;
      if (!isOwnShare && !viewers.includes(currentUserId)) {
        continue;
      }
      if (!isSharingScreen(ownerUserId, streamsRef.current[ownerUserId], membersRef.current)) {
        continue;
      }
      const stillHere = (userId: string): boolean =>
        membersRef.current.some((member) => member.userId === userId);
      if (
        (previous[ownerUserId] ?? []).some(
          (viewer) =>
            viewer !== currentUserId && !viewers.includes(viewer) && stillHere(viewer),
        )
      ) {
        someoneElseStoppedWatching = true;
      }
    }

    if (selfStartedWatching) {
      soundEffectManager.playStreamWatchStarted();
    }
    if (someoneElseStartedWatching) {
      soundEffectManager.playStreamViewerJoined();
    }
    if (someoneElseStoppedWatching) {
      soundEffectManager.playStreamViewerLeft();
    }
  }, [activeLobbyId, currentUserId, watchersByUserId]);

  // Your own voice connection: lost, and back.
  //
  // Only after this room has been connected once, so joining (which starts
  // "disconnected") is not a loss, and only once the drop has lasted
  // CONNECTION_LOST_HOLD_MS. "Back" plays only after "lost" did. A room change
  // goes through "connecting", never through a drop, and leaving clears it all.
  const connectedOnceRef = useRef(false);
  const lostCuePlayedRef = useRef(false);
  const lostTimerRef = useRef<number | null>(null);
  useEffect(() => {
    const clearLostTimer = (): void => {
      if (lostTimerRef.current !== null) {
        window.clearTimeout(lostTimerRef.current);
        lostTimerRef.current = null;
      }
    };

    if (!activeLobbyId) {
      clearLostTimer();
      connectedOnceRef.current = false;
      lostCuePlayedRef.current = false;
      return;
    }

    if (liveKitConnectionState === "connected") {
      clearLostTimer();
      connectedOnceRef.current = true;
      if (lostCuePlayedRef.current) {
        lostCuePlayedRef.current = false;
        soundEffectManager.playConnectionRestored();
      }
      return;
    }

    const dropped =
      liveKitConnectionState === "reconnecting" ||
      liveKitConnectionState === "disconnected";
    if (
      !dropped ||
      !connectedOnceRef.current ||
      lostCuePlayedRef.current ||
      lostTimerRef.current !== null
    ) {
      return;
    }
    lostTimerRef.current = window.setTimeout(() => {
      lostTimerRef.current = null;
      lostCuePlayedRef.current = true;
      soundEffectManager.playConnectionLost();
    }, CONNECTION_LOST_HOLD_MS);
  }, [activeLobbyId, liveKitConnectionState]);

  useEffect(
    () => () => {
      if (lostTimerRef.current !== null) {
        window.clearTimeout(lostTimerRef.current);
      }
    },
    [],
  );

  // Unmounting mid-hold must not fire a chime into a workspace that is gone.
  useEffect(() => {
    const pendingLeaveTimers = pendingLeaveTimersRef.current;
    return () => {
      for (const timer of pendingLeaveTimers.values()) {
        window.clearTimeout(timer);
      }
      pendingLeaveTimers.clear();
    };
  }, []);
}



