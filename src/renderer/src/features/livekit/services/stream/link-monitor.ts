import {
  EngineEvent,
  Track,
  VideoQuality,
  type RemoteTrackPublication,
  type Room,
} from "livekit-client";
import { logLiveKitDebug } from "@/services/debug-log";
import {
  EMPTY_ICE_PATHS,
  classifyIcePath,
  estimateMouthToEar,
  icePathKey,
  voiceJitterBufferMs,
  type MediaIcePaths,
  type MouthToEarEstimate,
} from "@shared/media-stats";
import {
  guardedBitrate,
  inQpBandGroup,
  initialAudioGuard,
  initialQpBand,
  qpBandFloorBps,
  stalledBitrate,
  stepAudioGuard,
  stepDownlink,
  stepQpBand,
  topEncodingIndex,
  type AudioGuardState,
  type QpBandState,
} from "./link-guards";
import type { SessionContext } from "./session-context";
import type { MediaStatsSnapshot } from "./stats-collector";

// Watched screen shares drop to their lowest layer for this long after the
// download stops dropping packets, and the downlink warning repeats at most
// this often.
const DOWNLINK_LOW_QUALITY_MS = 30_000;
const DOWNLINK_WARNING_INTERVAL_MS = 5 * 60_000;

/**
 * The network side of the media session: the transports' ICE state and path,
 * the audio guard and QP band on the share's sender (link-guards.ts), the
 * downlink diagnosis, and the mouth-to-ear estimate.
 */
export class LinkMonitor {
  // The network path each connection was last seen on, so a switch (direct UDP
  // to TCP, or onto a relay) is recorded once, when it happens.
  private lastIcePaths: MediaIcePaths = EMPTY_ICE_PATHS;
  // The audio guard (link-guards.ts) and the screen sender it is guarding. A
  // new sender is a new publish -- a new preset -- and starts from its full
  // ceiling; audioGuardCaps is that ceiling, read before the first cut.
  private audioGuard: AudioGuardState = initialAudioGuard();
  private audioGuardSender: RTCRtpSender | null = null;
  private audioGuardCaps: (number | null)[] | null = null;
  // The publishing connection's ICE is disconnected: a stall, as far as the
  // audio guard is concerned.
  private publisherIceDisconnected = false;
  // The voice's round trip where the voice is not LiveKit's, each used once.
  private voiceRttMs: number | null = null;
  // The QP band (link-guards.ts): the top layer's lowered ceiling on a calm
  // screen. Reset with the audio guard's caps, which hold the preset it cuts from.
  private qpBand: QpBandState = initialQpBand();
  // Downlink diagnosis: how many samples in a row everybody arrived damaged,
  // which watched shares were lowered for it, and when that ends.
  private downlinkStreak = 0;
  private downlinkWarnedAt = 0;
  private downlinkRestoreTimer: ReturnType<typeof setTimeout> | null = null;
  private readonly loweredScreens = new Set<RemoteTrackPublication>();

  public constructor(private readonly ctx: SessionContext) {}

  /** A new room starts every guard from scratch. */
  public resetForRoom(): void {
    this.lastIcePaths = EMPTY_ICE_PATHS;
    this.audioGuard = initialAudioGuard();
    this.qpBand = initialQpBand();
    this.publisherIceDisconnected = false;
    this.voiceRttMs = null;
    this.downlinkStreak = 0;
  }

  /**
   * A new ladder on the guarded sender is a new preset for the audio guard: its
   * ceiling is re-read and it starts uncut.
   */
  public resetAudioGuardFor(sender: RTCRtpSender): void {
    if (sender === this.audioGuardSender) {
      this.audioGuardCaps = null;
      this.audioGuard = { ...this.audioGuard, over: 0, calm: 0, factor: 1, stalled: false };
      this.qpBand = initialQpBand();
    }
  }

  /** The lowered shares belong to the room going away; nothing to restore. */
  public clearLoweredScreens(): void {
    if (this.downlinkRestoreTimer !== null) {
      clearTimeout(this.downlinkRestoreTimer);
      this.downlinkRestoreTimer = null;
    }
    this.loweredScreens.clear();
  }

  /**
   * Writes each ICE connection state change of both transports into the
   * session timeline, with the time since this room started connecting.
   *
   * The SFU logged "short ice connection" for sessions whose ICE dropped 18-28
   * seconds after joining, and the client kept no trace of that moment — only
   * of LiveKit's reconnect when one followed, and nothing at all when ICE came
   * back by itself. livekit-client raises no event for it, so this chains onto
   * the transport's own callback (its PCTransportManager installs it just
   * before TransportsCreated) and always calls that first. A full reconnect
   * builds new transports and raises TransportsCreated again.
   */
  public watchIceStates(room: Room, connectStartedAt: number): void {
    room.engine.on(EngineEvent.TransportsCreated, (publisher, subscriber) => {
      this.publisherIceDisconnected = false;
      for (const [connection, transport] of [
        ["publisher", publisher],
        ["subscriber", subscriber],
      ] as const) {
        if (!transport) {
          continue;
        }
        const forward = transport.onIceConnectionStateChange;
        transport.onIceConnectionStateChange = (state) => {
          forward?.(state);
          if (this.ctx.room !== room) {
            return;
          }
          if (connection === "publisher") {
            this.publisherIceDisconnected = state === "disconnected" || state === "failed";
          }
          logLiveKitDebug("stream-manager", "ice-state", {
            connection,
            state,
            sinceConnectMs: Math.round(performance.now() - connectStartedAt),
          });
        };
      }
    });
  }

  public setVoiceRoundTrip(rttMs: number | null): void {
    this.voiceRttMs = rttMs;
  }

  /**
   * The fast layer in front of the preset step-down: cuts the share's bitrate
   * ceiling on the live sender while the microphone's round trip shows the
   * uplink queue filling, and hands it back slowly. See link-guards.ts.
   */
  public evaluateAudioGuard(snapshot: MediaStatsSnapshot): void {
    const sender =
      this.ctx.room?.localParticipant.getTrackPublication(Track.Source.ScreenShare)
        ?.track?.sender ?? null;
    if (sender !== this.audioGuardSender) {
      this.audioGuardSender = sender;
      this.audioGuardCaps = null;
      this.audioGuard = { ...this.audioGuard, over: 0, calm: 0, factor: 1, stalled: false };
      this.qpBand = initialQpBand();
    }

    const bandChanged = sender !== null && this.stepShareQpBand(snapshot, sender);
    // Without a microphone here the snapshot only knows the video's own.
    const rttMs = this.ctx.videoOnly ? this.voiceRttMs : snapshot.rttMs;
    this.voiceRttMs = null;
    const step = stepAudioGuard(
      this.audioGuard,
      rttMs,
      this.ctx.desiredScreenEnabled && sender !== null,
      this.publisherIceDisconnected,
    );
    this.audioGuard = step.state;
    if (!sender || (!step.action && !bandChanged)) {
      return;
    }

    if (step.action) {
      logLiveKitDebug("stream-manager", "audio-guard", {
        action: step.action,
        factor: step.state.factor,
        rttMs,
        baselineMs: step.baselineMs,
        iceDisconnected: this.publisherIceDisconnected,
      });
    }
    void this.applyAudioGuardCeiling(sender, step.state.factor, step.state.stalled);
  }

  /**
   * One QP band tick on the share's top layer. H.264 only, and only for the
   * half of publishers in the field trial (PLAN F8.2c). True when the top
   * layer's ceiling changed and has to be applied.
   */
  private stepShareQpBand(snapshot: MediaStatsSnapshot, sender: RTCRtpSender): boolean {
    const identity = this.ctx.room?.localParticipant.identity ?? "";
    const stats = snapshot.outbound.find(
      (entry) => entry.trackKey === `local:${Track.Source.ScreenShare}`,
    );
    const top = stats?.layers?.[0];
    if (!identity || !inQpBandGroup(identity) || stats?.codec !== "H264" || !top || top.active === false) {
      return false;
    }
    const encodings = sender.getParameters().encodings ?? [];
    // The preset: nothing has cut the sender while the caps are unread.
    this.audioGuardCaps ??= encodings.map((encoding) => encoding.maxBitrate ?? null);
    const presetCapBps = this.audioGuardCaps[topEncodingIndex(encodings)];
    if (typeof presetCapBps !== "number") {
      return false;
    }
    const step = stepQpBand(
      this.qpBand,
      top.qpAvg,
      top.bitrateBps,
      presetCapBps,
      qpBandFloorBps(top.framesPerSecond),
    );
    this.qpBand = step.state;
    if (step.changed) {
      logLiveKitDebug("stream-manager", "qp-band", {
        capBps: step.state.capBps,
        presetCapBps,
        qp: top.qpAvg,
        bitrateBps: top.bitrateBps,
      });
    }
    return step.changed;
  }

  private async applyAudioGuardCeiling(
    sender: RTCRtpSender,
    factor: number,
    stalled: boolean,
  ): Promise<void> {
    try {
      const parameters = sender.getParameters();
      const encodings = parameters.encodings ?? [];
      // What the publish set is the preset; read before the first cut.
      if (!this.audioGuardCaps) {
        this.audioGuardCaps = encodings.map((encoding) => encoding.maxBitrate ?? null);
      }
      const caps = this.audioGuardCaps;
      const top = topEncodingIndex(encodings);
      const bandCap = this.qpBand.capBps;
      encodings.forEach((encoding, index) => {
        const cap = caps[index];
        if (typeof cap === "number") {
          // Everything cuts the same ceiling; the lowest one wins.
          const guarded = guardedBitrate(cap, factor);
          encoding.maxBitrate =
            index !== top
              ? guarded
              : stalled
                ? stalledBitrate(cap)
                : Math.min(guarded, bandCap ?? guarded);
        }
      });
      await sender.setParameters(parameters);
    } catch (error) {
      // A sender replaced mid-update; the next tick starts over on the new one.
      logLiveKitDebug("stream-manager", "audio-guard-failed", { error });
    }
  }

  /**
   * Everybody arriving damaged at once is this machine's download. Says so --
   * nothing else on screen can, since the numbers look the same for a remote
   * with a bad uplink -- and lowers the shares being watched, the largest
   * thing coming down the link, until it has been clean for a while.
   */
  public evaluateDownlink(snapshot: MediaStatsSnapshot): void {
    const suffix = `:${Track.Source.Microphone}`;
    const remotes = snapshot.inbound
      .filter((entry) => entry.kind === "audio" && entry.trackKey.endsWith(suffix))
      .map((entry) => ({
        identity: entry.trackKey.slice(0, -suffix.length),
        packetLossPct: entry.packetLossPct,
        bitrateBps: entry.bitrateBps,
      }));

    const step = stepDownlink(this.downlinkStreak, remotes);
    this.downlinkStreak = step.streak;

    if (step.started) {
      logLiveKitDebug("stream-manager", "downlink-loss", {
        remotes: remotes.map((remote) => ({
          identity: remote.identity.slice(0, 8),
          packetLossPct: remote.packetLossPct,
        })),
      });
      const now = Date.now();
      if (now - this.downlinkWarnedAt >= DOWNLINK_WARNING_INTERVAL_MS) {
        this.downlinkWarnedAt = now;
        this.ctx.callbacks.onWarning?.(
          "Sesler kesik geliyor. İnternet bağlantını kontrol et; Wi-Fi yerine kablo çoğu zaman çözer.",
        );
      }
    }

    if (step.active) {
      this.lowerWatchedScreens();
    }
  }

  private lowerWatchedScreens(): void {
    const room = this.ctx.room;
    if (!room) {
      return;
    }
    for (const identity of this.ctx.watchedScreenIdentities) {
      const publication = room.remoteParticipants
        .get(identity)
        ?.getTrackPublication(Track.Source.ScreenShare);
      if (publication?.isSubscribed) {
        publication.setVideoQuality(VideoQuality.LOW);
        this.loweredScreens.add(publication);
      }
    }
    if (this.downlinkRestoreTimer !== null) {
      clearTimeout(this.downlinkRestoreTimer);
    }
    this.downlinkRestoreTimer = setTimeout(
      () => this.restoreLoweredScreens(),
      DOWNLINK_LOW_QUALITY_MS,
    );
  }

  private restoreLoweredScreens(): void {
    if (this.downlinkRestoreTimer !== null) {
      clearTimeout(this.downlinkRestoreTimer);
      this.downlinkRestoreTimer = null;
    }
    for (const publication of this.loweredScreens) {
      if (publication.isSubscribed) {
        publication.setVideoQuality(VideoQuality.HIGH);
      }
    }
    this.loweredScreens.clear();
  }

  /**
   * The connection panel's mouth-to-ear estimate: this machine's round trip,
   * what its jitter buffers hold for the voices arriving now, and what the
   * playback bus adds. estimateMouthToEar says what is assumed.
   */
  public estimateLatency(snapshot: MediaStatsSnapshot): MouthToEarEstimate | null {
    const playout = this.ctx.remoteMediaHandler?.playoutLatency();
    return estimateMouthToEar({
      rttMs: snapshot.rttMs,
      jitterBufferMs: voiceJitterBufferMs(snapshot.inbound),
      outputMs: playout?.outputMs ?? null,
      playbackDynamicsStages: playout?.dynamicsStages ?? 0,
    });
  }

  /**
   * Records each connection's network path when it first appears and whenever
   * it changes — the full candidate record once, rather than in every sample.
   *
   * This is the client-side view of what the SFU logged as "ice reconnected or
   * switched pair": a session moving onto a relay, or being pinned to TCP after
   * a short UDP failure, now shows up in the session's own timeline.
   */
  public trackIcePaths(paths: MediaIcePaths): void {
    const next: MediaIcePaths = { ...this.lastIcePaths };
    let changed = false;

    for (const connection of ["publisher", "subscriber"] as const) {
      const path = paths[connection];
      const key = icePathKey(path);
      if (key === null || key === icePathKey(this.lastIcePaths[connection])) {
        continue;
      }

      const detail = {
        connection,
        from: icePathKey(this.lastIcePaths[connection]),
        to: key,
        kind: classifyIcePath(path),
        ...path,
      };
      // Also lands in the media diagnostics: logLiveKitDebug records there.
      logLiveKitDebug("stream-manager", "ice-path-changed", detail);

      next[connection] = path;
      changed = true;
    }

    if (changed) {
      this.lastIcePaths = next;
    }
  }
}
