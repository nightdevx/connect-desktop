import { ConnectionState, Track } from "livekit-client";
import { logLiveKitDebug } from "@/services/debug-log";
import {
  isScreenSource as isScreenSourceKind,
  shouldSubscribePublication,
} from "./constants";
import {
  buildWatcherMap,
  decodeWatchState,
  encodeWatchState,
  watcherMapsEqual,
  type ScreenWatcherMap,
} from "./screen-watchers";
import type { SessionContext } from "./session-context";
import { pausedTrackKey, type PausedTrackKind } from "./types";

/**
 * What this client subscribes to, and who is watching whose screen share: the
 * opt-in screen subscriptions, the watch state exchanged over the data channel,
 * and the tracks the SFU has paused.
 */
export class RemoteSubscriptions {
  // What everyone ELSE says they are watching, keyed by their identity.
  // Replaced wholesale per sender; see ./screen-watchers.ts for why the wire
  // format is whole state rather than deltas.
  private readonly watchStateByViewer = new Map<string, string[]>();
  // Last audience reported upward, so a re-announcement that changed nothing
  // does not re-render every tile in the room.
  private lastEmittedWatchers: ScreenWatcherMap = {};
  private readonly pausedTracks = new Set<string>();

  public constructor(
    private readonly ctx: SessionContext,
    private readonly updateMediaMap: () => void,
  ) {}

  /** What everyone else was watching belonged to a room that is gone. */
  public forgetViewers(): void {
    this.watchStateByViewer.clear();
    this.lastEmittedWatchers = {};
  }

  public handlePeerDisconnected(identity: string): void {
    if (this.watchStateByViewer.delete(identity)) {
      this.emitScreenWatchers();
    }
  }

  public subscribeToExistingTracks(): void {
    if (!this.ctx.room) {
      return;
    }

    const deafened = this.ctx.remoteMediaHandler?.isDeafenedNow() ?? false;

    for (const participant of this.ctx.room.remoteParticipants.values()) {
      for (const publication of participant.trackPublications.values()) {
        // Screen shares restore whatever the user had chosen to watch before
        // the reconnect, rather than resubscribing everyone by default.
        void publication.setSubscribed(
          shouldSubscribePublication({
            kind: publication.kind,
            source: publication.source,
            deafened,
            watchingScreen: this.ctx.watchedScreenIdentities.has(
              participant.identity,
            ),
            videoOnly: this.ctx.videoOnly,
          }),
        );
      }
    }
  }

  /** Reports whether this user is currently watching the given screen share. */
  public isWatchingScreen(identity: string): boolean {
    return this.ctx.watchedScreenIdentities.has(identity);
  }

  /**
   * Starts or stops watching one participant's screen share.
   *
   * Subscribing pulls the video (and its system audio, if any); unsubscribing
   * stops the bytes at the SFU, so declining to watch actually costs nothing
   * rather than merely hiding a stream that is still being delivered.
   */
  public setScreenSubscription(identity: string, watch: boolean): void {
    const normalized = identity.trim();
    if (!normalized) {
      return;
    }

    if (watch) {
      this.ctx.watchedScreenIdentities.add(normalized);
    } else {
      this.ctx.watchedScreenIdentities.delete(normalized);
    }

    const participant = this.ctx.room?.remoteParticipants.get(normalized);
    if (participant) {
      for (const publication of participant.trackPublications.values()) {
        if (!isScreenSourceKind(publication.source)) {
          continue;
        }
        void publication.setSubscribed(watch);
      }
    }

    this.updateMediaMap();
    // Tell the room, then recompute locally. Both are needed: the publisher
    // learns about this viewer from the broadcast, and this viewer's own tile
    // has to count itself without waiting for its own packet to come back.
    this.publishWatchState();
    this.emitScreenWatchers();
  }

  /**
   * Announces the whole set of shares this client is watching.
   *
   * Reliable rather than lossy: this is state, not a sample, and a dropped
   * frame would leave somebody's audience wrong until the next toggle. Fired
   * on every change and once more whenever anybody joins, because the data
   * channel delivers nothing to a participant who was not there yet.
   */
  public publishWatchState(): void {
    const room = this.ctx.room;
    // Without LiveKit's voice the watch state goes over the voice server.
    if (!room || this.ctx.videoOnly || room.state !== ConnectionState.Connected) {
      return;
    }

    void room.localParticipant
      .publishData(encodeWatchState(this.ctx.watchedScreenIdentities), {
        reliable: true,
      })
      .catch((error: unknown) => {
        // Not fatal and not worth a user-facing warning: the only casualty
        // is a viewer count that is one person short until the next change.
        logLiveKitDebug("stream-manager", "watch-state-publish-failed", {
          error: String(error),
        });
      });
  }

  /** A data frame from the room; anything that is not ours is ignored. */
  public handleWatchStateData(
    payload: Uint8Array,
    senderIdentity: string | undefined,
  ): void {
    if (!senderIdentity) {
      // Server-originated data has no participant. Nothing here sends any.
      return;
    }

    const targets = decodeWatchState(payload);
    if (targets === null) {
      return;
    }

    this.watchStateByViewer.set(senderIdentity, targets);
    this.emitScreenWatchers();
  }

  public handleTrackStreamState(
    identity: string,
    source: Track.Source,
    paused: boolean,
  ): void {
    let kind: PausedTrackKind;
    if (source === Track.Source.ScreenShare) {
      kind = "screen";
    } else if (source === Track.Source.Camera) {
      kind = "camera";
    } else {
      return;
    }

    const key = pausedTrackKey(identity, kind);
    if (paused === this.pausedTracks.has(key)) {
      return;
    }

    if (paused) {
      this.pausedTracks.add(key);
      logLiveKitDebug("stream-manager", "track-stream-paused", {
        identity,
        kind,
      });
    } else {
      this.pausedTracks.delete(key);
      logLiveKitDebug("stream-manager", "track-stream-resumed", {
        identity,
        kind,
      });
    }

    this.emitPausedTracks();
  }

  private emitPausedTracks(): void {
    const paused: Record<string, boolean> = {};
    for (const key of this.pausedTracks) {
      paused[key] = true;
    }
    this.ctx.callbacks.onPausedTracksChanged?.(paused);
  }

  public clearPausedTracks(): void {
    if (this.pausedTracks.size === 0) {
      return;
    }
    this.pausedTracks.clear();
    this.ctx.callbacks.onPausedTracksChanged?.({});
  }

  /** Recomputes the audiences and reports them if they moved. */
  public emitScreenWatchers(): void {
    const next = buildWatcherMap(
      this.watchStateByViewer,
      this.ctx.room?.localParticipant.identity ?? "",
      this.ctx.watchedScreenIdentities,
    );

    if (watcherMapsEqual(next, this.lastEmittedWatchers)) {
      return;
    }

    this.lastEmittedWatchers = next;
    this.ctx.callbacks.onScreenWatchersChanged?.(next);
  }
}
