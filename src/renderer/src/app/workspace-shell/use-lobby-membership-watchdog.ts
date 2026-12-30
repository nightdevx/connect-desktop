import { useCallback, useEffect, useRef, type MutableRefObject } from "react";
import {
  isLobbyTransitionBusy,
  takeOwnMove,
  workspaceService,
  type LobbyTransitionState,
} from "@/features/workspace";
import type { LobbyStateMember } from "@shared/desktop-api-types";
import { toast } from "@/services/toast";

// Staying in a room you did not leave.
//
// There are exactly two ways to learn that we are no longer in a room, and they
// answer different questions.
//
//   1. The server tells us, with a reason (`lobby-removed`). Authoritative and
//      immediate — but only deliverable while the socket is alive, which is
//      precisely not the case for a heartbeat timeout.
//   2. We notice we are missing from the roster. Always available, never
//      self-explanatory: a kick and a hiccup look identical.
//
// The old code had only (2) and treated it as (1) — after a few seconds of
// absence it left the room for real and marked the lobby un-rejoinable, so every
// transient became a permanent departure. That is the "people fall out of the
// lobby for no reason" report, and tuning the delay cannot fix it.
//
// Now (1) decides, and (2) recovers: on unexplained absence we re-join rather
// than leave. Re-joining is a no-op for someone who is still a member and is
// refused, with a specific code, exactly when the departure was real.

// Join refusals that mean "you are genuinely not in this room any more".
//
// Anything not listed here — a network failure, a 5xx, LOBBY_FULL, an access
// token that expired mid-refresh — is a failed probe, not a verdict, and must
// leave the user exactly where they are.
// Consecutive absent observations before we challenge the server. Snapshots
// arrive about once a second while the stream is healthy, so this is ~4s of real
// evidence — and zero seconds of evidence when the stream is down, which is the
// point.
const ABSENT_OBSERVATIONS_BEFORE_CHALLENGE = 4;

export interface LobbyMembershipWatchdogOptions {
  activeLobbyId: string | null;
  /** The room this page came back into after a reload, without a join. */
  adoptedLobbyId: string | null;
  currentUserId: string;
  /** The websocket roster snapshot, a new object identity per push. */
  lobbyMembersById: Record<string, LobbyStateMember[]>;
  activeLobbyRef: MutableRefObject<string | null>;
  kickedLobbyIdRef: MutableRefObject<string | null>;
  /** The password the user actually entered, so a silent re-join can present it. */
  activeLobbyPasswordRef: MutableRefObject<string | null>;
  lobbyTransitionRef: MutableRefObject<LobbyTransitionState>;
  leaveActiveLobby: (reason?: "kicked" | "user") => Promise<void> | void;
  /**
   * Follows a moderator's move into the room they put this account in.
   *
   * A ref for the same reason performPostJoinSyncRef is one: the join path is
   * built further down the shell than this hook is called, and re-registering
   * the removal listener on every render of it would drop frames.
   */
  followModeratorMoveRef: MutableRefObject<
    (lobbyId: string, movedBy: string | null) => void
  >;
  /**
   * Recovery, delegated.
   *
   * This hook used to POST /lobby/join itself, in parallel with the reconnect
   * scheduler in use-workspace-lobbies doing the same thing with different stop
   * conditions, different interlocks and different backoff — two unattended join
   * loops that could land on top of each other and pull the user back into a
   * room they had just left. Now there is one, and this asks it to run.
   */
  scheduleActiveLobbyReconnect: (
    reason: "membership-lost",
    immediate?: boolean,
  ) => void;
  /**
   * Where the scheduler reports a refusal that will never stop being true.
   *
   * The hook publishes departFromLobby into it, so a ban discovered by the
   * background re-join ends the same way a ban announced over the socket does:
   * one message, one proper leave.
   */
  membershipDepartureRef: MutableRefObject<
    ((lobbyId: string, reason: string) => void) | null
  >;
}

export function useLobbyMembershipWatchdog({
  activeLobbyId,
  adoptedLobbyId,
  currentUserId,
  lobbyMembersById,
  activeLobbyRef,
  kickedLobbyIdRef,
  activeLobbyPasswordRef,
  lobbyTransitionRef,
  leaveActiveLobby,
  followModeratorMoveRef,
  scheduleActiveLobbyReconnect,
  membershipDepartureRef,
}: LobbyMembershipWatchdogOptions): void {
  const hasSeenActiveLobbyStateRef = useRef<Record<string, boolean>>({});
  const hasSeenCurrentUserInLobbyRef = useRef(false);
  // How many CONSECUTIVE roster observations have failed to list us. Counted in
  // observations, not milliseconds — see the recovery effect at the bottom.
  const absentRosterObservationsRef = useRef(0);
  // The roster object this hook has already judged. lobbyMembersById gets a new
  // identity per push, so comparing references is what makes the effect
  // snapshot-driven instead of render-driven.
  const judgedRosterRef = useRef<unknown>(null);
  // Where the last moderator move sent this account. See the removal listener.
  const moderatorDestinationRef = useRef<string | null>(null);

  const leaveActiveLobbyRef = useRef(leaveActiveLobby);
  useEffect(() => {
    leaveActiveLobbyRef.current = leaveActiveLobby;
  });

  // Changing rooms invalidates every count and flag above; a lobby we are no
  // longer in must not keep a "we have seen its state" mark that would let one
  // stale snapshot eject us from the next room.
  useEffect(() => {
    const activeId = activeLobbyId;
    hasSeenCurrentUserInLobbyRef.current = false;
    absentRosterObservationsRef.current = 0;
    judgedRosterRef.current = null;
    for (const key of Object.keys(hasSeenActiveLobbyStateRef.current)) {
      if (key !== activeId) {
        delete hasSeenActiveLobbyStateRef.current[key];
      }
    }
    // The page before the reload has seen this user in the room. If the server
    // no longer does, that is a lost membership and not one still to come.
    if (activeId !== null && activeId === adoptedLobbyId) {
      hasSeenActiveLobbyStateRef.current[activeId] = true;
      hasSeenCurrentUserInLobbyRef.current = true;
    }
  }, [activeLobbyId, adoptedLobbyId]);

  const departFromLobby = useCallback(
    (lobbyId: string, reason: string): void => {
      // Reset synchronously rather than waiting for the activeLobbyId -> null
      // commit, so a push landing before leaveActiveLobby's REST call resolves
      // cannot re-enter this path.
      hasSeenCurrentUserInLobbyRef.current = false;
      absentRosterObservationsRef.current = 0;
      delete hasSeenActiveLobbyStateRef.current[lobbyId];
      kickedLobbyIdRef.current = lobbyId;
      activeLobbyPasswordRef.current = null;
      // Under the status line's key: the voice session reports the same removal
      // there, and one of the two is enough.
      toast.warning({ key: "ct-status", title: reason });
      void leaveActiveLobbyRef.current("kicked");
    },
    [activeLobbyPasswordRef, kickedLobbyIdRef],
  );

  // Publish the departure handler for the scheduler, which is created earlier
  // in the shell and cannot see this closure directly.
  useEffect(() => {
    membershipDepartureRef.current = departFromLobby;
    return () => {
      membershipDepartureRef.current = null;
    };
  }, [departFromLobby, membershipDepartureRef]);

  const recoverMembership = useCallback(
    (lobbyId: string, why: string): void => {
      // A deliberate join/leave is already changing rooms; it owns the outcome.
      // The scheduler re-checks this when its timer fires too, but checking here
      // as well keeps a burst of absent snapshots from arming it repeatedly.
      if (isLobbyTransitionBusy(lobbyTransitionRef.current)) return;

      console.log(
        `[membership-watchdog] ${why} — asking the reconnect scheduler to re-join ${lobbyId}`,
      );

      // Everything this used to do by hand — the password replay, the "did we
      // move rooms mid-flight" check, the backoff, the post-join sync, and now
      // the departure table — lives in scheduleActiveLobbyReconnect. All that is
      // left here is noticing.
      absentRosterObservationsRef.current = 0;
      scheduleActiveLobbyReconnect("membership-lost", true);
    },
    [lobbyTransitionRef, scheduleActiveLobbyReconnect],
  );

  // (1) The server said so. No waiting, no counting, no inference.
  useEffect(() => {
    return workspaceService.onLobbyStreamEvent((event) => {
      if (event.type !== "lobby-removed") return;

      // Before any look at the active room: it may have changed again since.
      if (
        event.reason === "moved" &&
        event.movedTo &&
        takeOwnMove(lobbyTransitionRef.current, event.lobbyId, event.movedTo)
      ) {
        return;
      }

      // A moderator's move names the room it took us out of. When moves come
      // faster than the follow (which waits for them to settle), that is the
      // room the previous move sent us to, which is not the active room yet,
      // and dropping the frame left the person wherever the earlier move had
      // put them.
      const onTheWay =
        event.reason === "moved-by-moderator" &&
        event.lobbyId === moderatorDestinationRef.current;
      const lobbyId = onTheWay ? event.lobbyId : activeLobbyRef.current;
      // Only frames about the room we are actually standing in matter. A frame
      // for any other room is either stale or about a session we already left.
      if (!lobbyId || lobbyId !== event.lobbyId) return;

      switch (event.reason) {
        case "kicked":
          departFromLobby(lobbyId, "Odadan atıldınız.");
          return;
        case "banned":
          departFromLobby(lobbyId, "Bu odadan yasaklandınız.");
          return;
        case "lobby-deleted":
          departFromLobby(lobbyId, "Oda kapatıldı.");
          return;
        case "moved": {
          // Joins are exclusive, so OUR OWN room change produces one of these.
          // movedTo is what separates the two cases: if the destination is the
          // room we are switching to (or already in), this frame is describing
          // something we did on purpose. Without the check, two devices signed
          // into one account push each other back and forth forever, each
          // recovery probe undoing the other's join.
          const destination = event.movedTo ?? "";
          if (
            !destination ||
            destination === lobbyId ||
            destination === lobbyTransitionRef.current.joiningLobbyId
          ) {
            return;
          }
          departFromLobby(
            lobbyId,
            "Hesabınız başka bir cihazdan farklı bir odaya katıldı.",
          );
          return;
        }
        case "moved-by-moderator": {
          // Somebody else's decision, and the state behind it has already been
          // made: the server put this account in the destination before sending
          // this. So there is nothing to agree to — the only question is whether
          // the media follows, and if it does not, the user sits in a room the
          // roster says they left.
          const destination = event.movedTo ?? "";
          if (!destination) {
            // Cannot follow what does not say where. Treat it as the removal it
            // literally is rather than staying in a room we are no longer in.
            departFromLobby(lobbyId, "Odadan çıkarıldınız.");
            return;
          }

          // Told once the moves settle, by the follow, not once per drag.
          moderatorDestinationRef.current = destination;
          followModeratorMoveRef.current(destination, event.movedBy ?? null);
          return;
        }
        case "media-timeout":
        case "heartbeat-timeout":
          // Not a decision — the server lost sight of us. Re-join at once
          // instead of waiting for four absent snapshots to prove it.
          recoverMembership(lobbyId, `server reported ${event.reason}`);
          return;
        default:
          return;
      }
    });
  }, [
    activeLobbyRef,
    departFromLobby,
    followModeratorMoveRef,
    lobbyTransitionRef,
    recoverMembership,
  ]);

  // (2) We noticed. Recovery only — this path can no longer decide to leave.
  //
  // Two rules, both learned the hard way:
  //   * Count OBSERVATIONS, not milliseconds. The old version compared wall
  //     clock inside an effect that re-runs on every render (leaveActiveLobby is
  //     a fresh closure each time, and media stats re-render the shell at ≥1Hz),
  //     so the render loop was the timer. One bad frame plus six seconds of
  //     unrelated renders was enough to eject, even if the stream had gone
  //     silent right after. Silence must not be a kick.
  //   * Only judge a roster once. judgedRosterRef is what makes that true.
  useEffect(() => {
    if (!activeLobbyId || activeLobbyId.startsWith("call_")) return;
    if (judgedRosterRef.current === lobbyMembersById) return;
    judgedRosterRef.current = lobbyMembersById;

    const noteAbsent = (lobbyId: string, why: string): void => {
      absentRosterObservationsRef.current += 1;
      if (
        absentRosterObservationsRef.current < ABSENT_OBSERVATIONS_BEFORE_CHALLENGE
      ) {
        return;
      }
      recoverMembership(lobbyId, why);
    };

    // Listed where a moderator just sent us, with the follow still settling: not
    // lost, on the way. A re-join of the old room from here would undo the move.
    const awaited = moderatorDestinationRef.current;
    if (
      awaited &&
      awaited !== activeLobbyId &&
      lobbyMembersById[awaited]?.some((member) => member.userId === currentUserId)
    ) {
      return;
    }

    const members = lobbyMembersById[activeLobbyId];
    if (members) {
      hasSeenActiveLobbyStateRef.current[activeLobbyId] = true;

      if (members.some((member) => member.userId === currentUserId)) {
        hasSeenCurrentUserInLobbyRef.current = true;
        absentRosterObservationsRef.current = 0;
        return;
      }

      // An empty roster for a lobby we believe we are sitting in contradicts
      // itself: if everyone else had left we would still be listed. Treat it as
      // a bad frame, not as a removal.
      if (members.length === 0) {
        return;
      }

      // Only meaningful once we have actually been seen in this lobby.
      if (hasSeenCurrentUserInLobbyRef.current) {
        noteAbsent(
          activeLobbyId,
          "Current user missing from the active lobby roster",
        );
      }
      return;
    }

    // The lobby is absent from the snapshot entirely. Same treatment: only after
    // we have seen its state, and only if it stays gone.
    if (hasSeenActiveLobbyStateRef.current[activeLobbyId]) {
      noteAbsent(activeLobbyId, "Active lobby missing from the snapshot");
    }
  }, [activeLobbyId, lobbyMembersById, currentUserId, recoverMembership]);
}
