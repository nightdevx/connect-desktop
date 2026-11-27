import {
  EngineEvent,
  RoomEvent,
  Track,
  type ConnectionState,
  type RemoteTrack,
  type Room,
} from "livekit-client";
import { logLiveKitDebug } from "@/services/debug-log";
import { shouldSubscribePublication } from "./constants";
import type { SessionContext } from "./session-context";
import type { LiveKitConnectRequest, LiveKitConnectTrigger } from "./types";
import { withPerLayerPli } from "./video-profiles";

// What a join records about itself: the connect request, the time to the first
// remote audio, and the per-layer PLI the publisher's answers are given.

// How long a join may take to deliver the first remote audio before the
// diagnostics record that it did not. Far past any healthy join (the target is
// one second from the click); short enough that the event still describes the
// join rather than someone unmuting minutes later.
const FIRST_REMOTE_AUDIO_TIMEOUT_MS = 15_000;

export function recordConnectRequest(
  lobbyId: string,
  trigger: LiveKitConnectTrigger,
  outcome: "noop-alive" | "joined-in-flight" | "new-room" | "replaced-room",
  previousState?: ConnectionState,
): void {
  // logLiveKitDebug also writes the entry into the media diagnostics, so this
  // one call is both the dev console line and the session timeline row.
  logLiveKitDebug("session", "connect-request", {
    lobbyId,
    trigger,
    outcome,
    previousState: previousState ?? null,
  });
}

/**
 * Puts `x-google-per-layer-pli=1` into every answer the SFU gives the
 * publishing connection (video-profiles.ts, withPerLayerPli), so a keyframe
 * request for one simulcast layer stops costing an IDR on all of them. A
 * full reconnect builds a new publisher and raises TransportsCreated again.
 */
export function installPerLayerPli(room: Room): void {
  room.engine.on(EngineEvent.TransportsCreated, (publisher) => {
    if (!publisher) {
      return;
    }
    const setRemoteDescription = publisher.setRemoteDescription.bind(publisher);
    publisher.setRemoteDescription = (description, offerId) =>
      setRemoteDescription(
        description.type === "answer" && description.sdp
          ? { ...description, sdp: withPerLayerPli(description.sdp) }
          : description,
        offerId,
      );
  });
}

/**
 * Records how long this join took to make the room audible: from the request
 * (the click, or the start of a reconnect attempt) and from connect() to the
 * first remote audio track subscribed.
 *
 * Only armed when there is someone to hear — an audio publication already in
 * the room that this session will subscribe to; a deafened session subscribes
 * to no audio at all. Gives up after FIRST_REMOTE_AUDIO_TIMEOUT_MS and says
 * so: sitting in silence in a room where people are talking is the very
 * failure this exists to count.
 */
export function timeFirstRemoteAudio(
  ctx: SessionContext,
  room: Room,
  lobbyId: string,
  request: LiveKitConnectRequest,
  connectStartedAt: number,
): void {
  const deafened = ctx.remoteMediaHandler?.isDeafenedNow() ?? false;
  let audibleTracks = 0;
  let alreadySubscribed = false;
  for (const participant of room.remoteParticipants.values()) {
    for (const publication of participant.audioTrackPublications.values()) {
      const subscribes = shouldSubscribePublication({
        kind: publication.kind,
        source: publication.source,
        deafened,
        watchingScreen: ctx.watchedScreenIdentities.has(
          participant.identity,
        ),
      });
      if (!subscribes) {
        continue;
      }
      audibleTracks += 1;
      if (publication.isSubscribed) {
        alreadySubscribed = true;
      }
    }
  }
  if (audibleTracks === 0) {
    return;
  }

  let timer: ReturnType<typeof setTimeout> | undefined;
  const settle = (timedOut: boolean): void => {
    room.off(RoomEvent.TrackSubscribed, onTrackSubscribed);
    clearTimeout(timer);
    // Superseded by another room or a leave: whatever this would say is
    // about a session nobody is in any more.
    if (ctx.room !== room) {
      return;
    }
    const now = performance.now();
    logLiveKitDebug("session", "first-remote-audio", {
      lobbyId,
      trigger: request.trigger,
      sinceRequestMs: Math.round(now - request.requestedAt),
      sinceConnectMs: Math.round(now - connectStartedAt),
      audibleTracks,
      timedOut,
    });
  };
  const onTrackSubscribed = (track: RemoteTrack): void => {
    if (track.kind === Track.Kind.Audio) {
      settle(false);
    }
  };

  if (alreadySubscribed) {
    settle(false);
    return;
  }
  room.on(RoomEvent.TrackSubscribed, onTrackSubscribed);
  timer = setTimeout(() => settle(true), FIRST_REMOTE_AUDIO_TIMEOUT_MS);
}
