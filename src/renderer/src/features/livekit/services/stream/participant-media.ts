import {
  LocalParticipant,
  Track,
  type Participant,
  type TrackPublication,
} from "livekit-client";
import { EKRAN_SHARE_ATTRIBUTE } from "./call-attributes";
import { visibleScreenTrack } from "./constants";
import type { SessionContext } from "./session-context";
import type { ParticipantMediaMap, ParticipantMediaState } from "./types";

const isSameParticipantMediaState = (
  left: ParticipantMediaState,
  right: ParticipantMediaState,
): boolean => {
  return (
    left.isLocal === right.isLocal &&
    left.microphone.published === right.microphone.published &&
    left.microphone.subscribed === right.microphone.subscribed &&
    left.microphone.muted === right.microphone.muted &&
    left.cameraEnabled === right.cameraEnabled &&
    left.screenEnabled === right.screenEnabled &&
    // screenAvailable was missing here. Because screen shares are opt-in,
    // starting one changes nothing else about the publisher from a viewer's
    // point of view: screenEnabled stays false (nobody has subscribed yet) and
    // screen/screenStream stay null (no track). So this comparator reported
    // "unchanged", updateMediaMap skipped the callback, and the viewer's React
    // state never learned that anyone had started broadcasting.
    left.screenAvailable === right.screenAvailable &&
    left.ekranShareId === right.ekranShareId &&
    left.camera === right.camera &&
    left.screen === right.screen &&
    left.cameraStream === right.cameraStream &&
    left.screenStream === right.screenStream
  );
};

/** The per-participant media map the UI renders from, and the streams it hands out. */
export class ParticipantMediaTracker {
  private mediaMap: ParticipantMediaMap = {};
  private readonly streamCache = new Map<string, MediaStream>();

  public constructor(
    private readonly ctx: SessionContext,
    private readonly updateLocalAudioSource: (stream: MediaStream | null) => Promise<void>,
  ) {}

  public get map(): ParticipantMediaMap {
    return this.mediaMap;
  }

  /** The room is gone: nothing to show, nothing to keep. */
  public reset(): void {
    this.mediaMap = {};
    this.streamCache.clear();
  }

  // Reuses the previous per-participant object whenever nothing about that
  // participant changed, and skips the callback entirely when nothing changed
  // at all. Without this every sample produced a fresh object graph and React
  // re-rendered every tile, which is what made the old 60fps loop so expensive.
  public updateMediaMap(): void {
    if (!this.ctx.room) return;

    const previous = this.mediaMap;
    const nextMap: ParticipantMediaMap = {};
    const participants = [
      this.ctx.room.localParticipant,
      ...Array.from(this.ctx.room.remoteParticipants.values()),
    ];

    let changed = participants.length !== Object.keys(previous).length;

    for (const participant of participants) {
      const built = this.buildParticipantMediaState(participant);
      const existing = previous[participant.identity];

      if (existing && isSameParticipantMediaState(existing, built)) {
        nextMap[participant.identity] = existing;
        continue;
      }

      nextMap[participant.identity] = built;
      changed = true;
    }

    this.mediaMap = nextMap;
    if (changed) {
      this.ctx.callbacks.onRemoteStreamsChanged?.(nextMap);
    }
  }

  private buildParticipantMediaState(p: Participant): ParticipantMediaState {
    const cameraPub = p.getTrackPublication(Track.Source.Camera);
    const screenPub = p.getTrackPublication(Track.Source.ScreenShare);
    const micPub = p.getTrackPublication(Track.Source.Microphone);
    
    // Use the track itself for 'camera' and 'screen' properties if available.
    // LiveKit Track objects have stable identities and .attach() methods,
    // which prevents flickering in React components.
    const cameraTrack = cameraPub?.track ?? null;
    const screenTrack = visibleScreenTrack(screenPub, p instanceof LocalParticipant);

    const cameraStream = this.getStreamFromPub(cameraPub);
    const screenStream = screenTrack ? this.getStreamFromPub(screenPub) : null;

    if (p instanceof LocalParticipant) {
      const micStream = this.getStreamFromPub(micPub);
      void this.updateLocalAudioSource(micStream);
    }

    // "Available" is publication state; "enabled" is subscription state. For
    // the local participant the two coincide — you always see your own share.
    const screenAvailable =
      !!(screenPub && !screenPub.isMuted) ||
      (p instanceof LocalParticipant && p.isScreenShareEnabled);

    return {
      isLocal: p.isLocal,
      microphone: {
        published: micPub !== undefined,
        subscribed: micPub?.isSubscribed === true,
        muted: micPub?.isMuted === true,
      },
      cameraEnabled: !!(cameraPub?.isSubscribed && !cameraPub?.isMuted) || (p instanceof LocalParticipant && p.isCameraEnabled),
      screenEnabled: !!(screenPub?.isSubscribed && !screenPub?.isMuted) || (p instanceof LocalParticipant && p.isScreenShareEnabled),
      screenAvailable,
      ekranShareId: p.attributes?.[EKRAN_SHARE_ATTRIBUTE] || null,
      camera: cameraTrack || cameraStream,
      screen: screenTrack || screenStream,
      cameraStream,
      screenStream,
    };
  }

  public getStreamFromPub(pub?: TrackPublication): MediaStream | null {
    const track = pub?.track;
    if (!track || !track.mediaStreamTrack) return null;

    const trackId = track.mediaStreamTrack.id;
    let stream = this.streamCache.get(trackId);
    
    if (!stream) {
      stream = new MediaStream([track.mediaStreamTrack]);
      this.streamCache.set(trackId, stream);
      
      // Cleanup when the underlying MediaStreamTrack ends
      const cleanup = () => {
        if (this.streamCache.get(trackId) === stream) {
          this.streamCache.delete(trackId);
        }
      };
      
      track.mediaStreamTrack.addEventListener("ended", cleanup, { once: true });
    }

    return stream;
  }
}
