import { LocalVideoTrack, Track, type LocalTrackPublication, type TrackPublishOptions, type VideoCodec } from "livekit-client";
import { logLiveKitDebug } from "@/services/debug-log";
import { screenShareLiveEncodings } from "@shared/video-layers";
import type { EncoderWatch } from "./encoder-watch";
import type { LinkMonitor } from "./link-monitor";
import { usableScreenTracks } from "./screen-stream-guard";
import type { SessionContext } from "./session-context";
import type { MediaStatsSnapshot } from "./stats-collector";
import type { ScreenShareMode, VideoPublishQuality } from "./types";
import {
  buildVideoPublishPlan,
  resolveCodecTarget,
  type VideoContentMode,
  type VideoPublishTarget,
} from "./video-profiles";
import { resolveVideoTarget, verifyPublishedEncodings } from "./video-targets";

const SCREEN_AUDIO_PUBLISH_OPTIONS: TrackPublishOptions = {
  name: "screen_audio",
  source: Track.Source.ScreenShareAudio,
  dtx: false,
  red: false,
  forceStereo: true,
  // Below the microphone. livekit-client gives every audio track "high" unless
  // told otherwise, so a shared game or film competed with the voice on equal
  // terms whenever the uplink ran short; the voice is what a call is for.
  audioPreset: { maxBitrate: 96_000, priority: "medium" },
};

const SOFTWARE_SVC_TICKS = 2;

/**
 * The screen share: publishing the capture (video and its system audio),
 * swapping it live, re-laying its ladder, and the codec fallback when the
 * hardware encoder refuses AV1/VP9.
 */
export class ScreenPublisher {
  private softwareSvcTicks = 0;
  private screenCodecFallback: VideoCodec | null = null;
  private codecFallbackInFlight = false;
  // The capture size the live screen ladder was laid out for. See
  // evaluateScreenLadder.
  private screenLadderSize: { width: number; height: number } | null = null;

  public constructor(
    private readonly ctx: SessionContext,
    private readonly link: LinkMonitor,
    private readonly encoder: EncoderWatch,
  ) {}

  public resetSoftwareSvcTicks(): void {
    this.softwareSvcTicks = 0;
  }

  public async setScreenEnabled(
    enabled: boolean,
    stream: MediaStream | null = null,
    mode: ScreenShareMode = "slides",
    quality: VideoPublishQuality | null = null,
  ): Promise<void> {
    if (!enabled || stream !== this.ctx.desiredScreenStream) {
      this.screenCodecFallback = null;
      this.softwareSvcTicks = 0;
      // A new share (or none) starts with a clean record, the bandwidth note
      // included.
      this.encoder.resetGuards();
      this.screenLadderSize = null;
    }
    this.ctx.desiredScreenEnabled = enabled;
    this.ctx.desiredScreenStream = stream;
    this.ctx.desiredScreenMode = mode;
    if (quality) this.ctx.desiredScreenQuality = quality;
    try {
      await this.applyScreenState();
    } catch (error) {
      // A failed publish is not a share: the caller stops the capture in its
      // catch, and leaving desiredScreenEnabled true with a stream whose tracks
      // are ended made the next reconnect republish a dead track.
      if (enabled && this.ctx.desiredScreenStream === stream) {
        this.ctx.desiredScreenEnabled = false;
        this.ctx.desiredScreenStream = null;
      }
      throw error;
    }
  }

  public applyScreenState(): Promise<void> {
    return this.ctx.enqueueVideo(() => this.applyScreenStateInternal());
  }

  public evaluateScreenEncoderCodec(snapshot: MediaStatsSnapshot): void {
    if (
      !this.ctx.desiredScreenEnabled ||
      this.screenCodecFallback ||
      this.codecFallbackInFlight ||
      // With hardware acceleration off a software encode is what was asked for.
      !this.ctx.videoPublishPreferences.hardwareAcceleration
    ) {
      return;
    }

    const codec = this.resolveScreenCodec();
    if (codec !== "av1" && codec !== "vp9") {
      return;
    }

    const screen = snapshot.outbound.find(
      (entry) =>
        entry.kind === "video" &&
        entry.trackKey === `local:${Track.Source.ScreenShare}`,
    );

    if (!screen || screen.hardwareEncoder !== false) {
      this.softwareSvcTicks = 0;
      return;
    }

    this.softwareSvcTicks += 1;
    if (this.softwareSvcTicks < SOFTWARE_SVC_TICKS) {
      return;
    }

    this.softwareSvcTicks = 0;
    // H.264, not resolvedVideoCodec: with av1/vp9 picked explicitly in settings
    // that is the same codec, and the share was republished unchanged under a
    // toast saying it had moved to H.264.
    this.screenCodecFallback = "h264";
    this.codecFallbackInFlight = true;

    logLiveKitDebug("stream-manager", "screen-codec-fallback", {
      from: codec,
      to: this.screenCodecFallback,
      implementation: screen.encoderImplementation,
    });
    console.warn("[stream-manager] hardware encoder refused the codec; falling back to H.264");

    void this.ctx.enqueueVideo(async () => {
      try {
        await this.unpublishScreenTracks();
        await this.applyScreenStateInternal();
      } catch (error) {
        logLiveKitDebug("stream-manager", "screen-codec-fallback-failed", {
          error,
        });
      } finally {
        this.codecFallbackInFlight = false;
      }
    });
  }

  /**
   * Lays the live screen ladder out again once the capture shows its real size.
   *
   * An Electron desktop capture reports the size it was ASKED for (the max
   * constraints) until its first frame: 1920x1080 for a 2560x1080 monitor whose
   * frames come out 1920x810. The publish is sized from that report, here and in
   * livekit-client alike, so on that monitor the low rung was laid out for 1080
   * and came out 640x270, which Chromium encodes in software (production, 0.2.2).
   * The track's settings are right once frames flow, and a window resized
   * mid-share changes them again; either way the ladder follows on the live
   * sender, the same way a quality change does.
   */
  public evaluateScreenLadder(): void {
    const laidOut = this.screenLadderSize;
    const publication = this.ctx.room?.localParticipant.getTrackPublication(
      Track.Source.ScreenShare,
    );
    const track = publication?.track?.mediaStreamTrack;
    if (!laidOut || !publication || !track || !this.ctx.desiredScreenEnabled) {
      return;
    }
    const { width, height } = track.getSettings();
    if (!width || !height || (width === laidOut.width && height === laidOut.height)) {
      return;
    }

    this.screenLadderSize = { width, height };
    const target = this.resolveScreenTarget(track);
    logLiveKitDebug("stream-manager", "screen-ladder-resized", {
      from: `${laidOut.width}x${laidOut.height}`,
      to: `${width}x${height}`,
    });
    void this.ctx.enqueueVideo(async () => {
      // A republish or a swap in between laid out its own ladder.
      if (publication.track?.mediaStreamTrack !== track) {
        return;
      }
      await this.applyLiveScreenEncodings(
        publication,
        resolveCodecTarget(target, this.resolveScreenCodec()),
      );
    });
  }

  private async unpublishScreenTracks(): Promise<void> {
    const participant = this.ctx.room?.localParticipant;
    if (!participant) {
      return;
    }
    const publications = Array.from(participant.trackPublications.values()).filter(
      (publication) =>
        publication.source === Track.Source.ScreenShare ||
        publication.source === Track.Source.ScreenShareAudio,
    );
    for (const publication of publications) {
      if (publication.track) {
        await participant.unpublishTrack(publication.track);
      }
    }
  }

  /**
   * The screen share's codec. The automatic setting no longer moves to VP9/AV1
   * on its own: the encoder probe said "hardware" for paths that then encoded
   * in software or froze (bench, 2026-10-16), so until AV1 is gated per machine
   * class the probe only reports. A fallback, once taken, wins in every mode.
   */
  public resolveScreenCodec(): VideoCodec {
    return this.screenCodecFallback ?? this.ctx.resolvedVideoCodec;
  }

  private resolveScreenTarget(track: MediaStreamTrack): VideoPublishTarget {
    return resolveVideoTarget(track, this.ctx.desiredScreenQuality, {
      width: 1920,
      height: 1080,
      maxFramerate: 30,
      maxBitrateBps: 3_000_000,
    });
  }

  /**
   * Re-applies the screen-share ladder to a sender that is already live.
   *
   * Publish options are read once, when the track is published, so changing the
   * quality of a running share used to mean republishing it — which every
   * viewer sees as the stream going black while the SFU hands out a new track.
   * The sender keeps the encodings it was published with (lowest first);
   * screenShareLiveEncodings gives each its bitrate, frame rate and, for the
   * low rung, the scale that keeps it 360 on the short side of the new capture.
   */
  private async applyLiveScreenEncodings(
    publication: LocalTrackPublication,
    target: VideoPublishTarget,
  ): Promise<void> {
    const sender = publication.track?.sender;
    if (!sender) {
      return;
    }

    try {
      const parameters = sender.getParameters();
      const encodings = parameters.encodings ?? [];
      const specs = screenShareLiveEncodings(target, encodings.length);

      encodings.forEach((encoding, index) => {
        const spec = specs[index];
        encoding.maxBitrate = spec.maxBitrate;
        encoding.maxFramerate = spec.maxFramerate;
        encoding.scaleResolutionDownBy = spec.scaleResolutionDownBy;
      });

      await sender.setParameters(parameters);

      // A new ladder on the same sender is a new preset for the audio guard:
      // its ceiling is re-read and it starts uncut.
      this.link.resetAudioGuardFor(sender);
    } catch (error) {
      console.warn("[LiveKitMediaSession] screen live encoding update failed:", error);
    }
  }

  private async replaceScreenStreamInternal(
    stream: MediaStream,
    mode: ScreenShareMode,
    quality: VideoPublishQuality | null,
  ): Promise<boolean> {
    const participant = this.ctx.room?.localParticipant;
    const publication = participant?.getTrackPublication(
      Track.Source.ScreenShare,
    );
    const publishedTrack = publication?.track;
    const nextTrack = stream.getVideoTracks()[0];

    // desiredScreenEnabled is cleared synchronously by unpublishScreen, while
    // the unpublish itself is queued behind us on the video queue. Without this
    // check a swap that was already running when the user hit stop would happily
    // replace the track on a sender that is about to be torn down, and report
    // success for a share nobody is meant to be broadcasting any more.
    if (!this.ctx.desiredScreenEnabled || !publication || !publishedTrack || !nextTrack) {
      return false;
    }

    const contentMode: VideoContentMode = mode === "motion" ? "motion" : "detail";
    try {
      nextTrack.contentHint = contentMode;
    } catch {
      // no-op
    }

    // userProvidedTrack: the capture is owned by the caller, which stops the
    // outgoing track itself once the swap has landed.
    await publishedTrack.replaceTrack(nextTrack, true);

    // The desired* fields are what restorePublishingState republishes from, so
    // they have to describe the new capture — otherwise a reconnect a second
    // later silently puts the old screen back.
    //
    // Written only after the replace resolved: when it rejects (sender torn
    // down mid-reconnect) the caller stops the new capture and keeps sharing
    // the old one, and these fields used to already point at the stream whose
    // only video track was just stopped. The next blip republished that ended
    // track and viewers got a permanently black tile.
    this.ctx.desiredScreenStream = stream;
    this.ctx.desiredScreenMode = mode;
    if (quality) this.ctx.desiredScreenQuality = quality;

    const codec = this.resolveScreenCodec();
    const target = this.resolveScreenTarget(nextTrack);
    const plan = buildVideoPublishPlan({
      target,
      codec,
      contentMode,
      isScreenShare: true,
    });

    await this.applyLiveScreenEncodings(publication, resolveCodecTarget(target, codec));
    this.screenLadderSize = { width: target.width, height: target.height };

    // livekit-client writes the degradation preference once, when the sender is
    // assigned at publish. A swap between "Hareket" and "Metin" changed the
    // content hint and left the old preference in force, so a text share kept
    // dropping resolution (or a game kept dropping frames) under load.
    if (publishedTrack instanceof LocalVideoTrack && plan.degradationPreference) {
      await publishedTrack.setDegradationPreference(plan.degradationPreference);
    }

    logLiveKitDebug("stream-manager", "replace-screen", {
      mode,
      contentHint: nextTrack.contentHint,
      ...target,
      codec: plan.videoCodec,
      layers: plan.screenShareSimulcastLayers?.length ?? 0,
    });

    verifyPublishedEncodings(
      "screen-replace",
      publication,
      resolveCodecTarget(target, codec),
    );

    return true;
  }

  /**
   * Swaps the live screen share's video track in place — a different monitor, a
   * different resolution, a different framerate — without unpublishing.
   * The sender and the track SID survive, so viewers see no gap.
   *
   * Returns false when there is nothing to replace — no publication, or the
   * share has already been stopped. Callers must treat that as "abandon the
   * swap and stop the capture you just took", NOT as "publish it instead":
   * falling back to a publish here is how a share the user had stopped ended up
   * live on the SFU again with the UI insisting it was off.
   */
  public replaceScreenStream(
    stream: MediaStream,
    mode: ScreenShareMode = "slides",
    quality: VideoPublishQuality | null = null,
  ): Promise<boolean> {
    return this.ctx.enqueueVideo(() =>
      this.replaceScreenStreamInternal(stream, mode, quality),
    );
  }

  /**
   * Adds or removes the screen share's audio track while the video keeps
   * running. Pass null to go silent.
   *
   * Audio used to be fixed at capture time: the only way to add it to a running
   * share was to stop and restart the whole thing, which drops the video for
   * everyone watching. The video publication is untouched here.
   *
   * Goes through the video queue because it mutates desiredScreenStream, which
   * a source/quality swap reads and rebuilds — the two racing would either
   * publish a stopped track or lose the audio the swap was carrying over.
   *
   * Returns false when there is no live share to attach anything to.
   */
  public setScreenAudioTrack(track: MediaStreamTrack | null): Promise<boolean> {
    return this.ctx.enqueueVideo(() => this.setScreenAudioTrackInternal(track));
  }

  private async setScreenAudioTrackInternal(
    track: MediaStreamTrack | null,
  ): Promise<boolean> {
    const participant = this.ctx.room?.localParticipant;
    const stream = this.ctx.desiredScreenStream;
    if (!participant || !stream || !this.ctx.desiredScreenEnabled) {
      return false;
    }

    const published = Array.from(participant.trackPublications.values()).filter(
      (publication) => publication.source === Track.Source.ScreenShareAudio,
    );
    for (const publication of published) {
      if (publication.track) {
        await participant.unpublishTrack(publication.track);
      }
    }

    // The desired stream is the reconnect's source of truth, so the old track
    // has to leave it too — otherwise a reconnect republishes audio the user
    // just switched off. Stopped as well: for the loopback path the track's
    // "ended" listener is what shuts the native WASAPI capture down.
    for (const existing of stream.getAudioTracks()) {
      stream.removeTrack(existing);
      existing.stop();
    }

    if (!track) {
      logLiveKitDebug("stream-manager", "screen-audio-removed", {});
      return true;
    }

    stream.addTrack(track);
    await participant.publishTrack(track, SCREEN_AUDIO_PUBLISH_OPTIONS);
    logLiveKitDebug("stream-manager", "screen-audio-added", {
      trackId: track.id,
    });
    return true;
  }

  private async applyScreenStateInternal(): Promise<void> {
    if (!this.ctx.room) return;
    const participant = this.ctx.room.localParticipant;
    
    if (!this.ctx.desiredScreenEnabled) {
      if (participant.isScreenShareEnabled) {
        await participant.setScreenShareEnabled(false);
      }
      return;
    }

    const screenTrack = this.ctx.desiredScreenStream?.getVideoTracks()[0];
    if (screenTrack) {
      // A capture stopped while no room held it (a room switch) is not a share.
      // End it through the app's own "capture ended" handler instead of
      // publishing a stream that sends nothing.
      const usable = usableScreenTracks(this.ctx.desiredScreenStream);
      if (!usable) {
        const dead = this.ctx.desiredScreenStream;
        logLiveKitDebug("stream-manager", "screen-share-dead", {
          videoTrackId: screenTrack.id,
          videoReadyState: screenTrack.readyState,
          audioReadyStates: dead?.getAudioTracks().map((t) => t.readyState) ?? [],
        });
        this.ctx.desiredScreenEnabled = false;
        this.ctx.desiredScreenStream = null;
        // stop() fires no event, so this is what turns the UI's share state off.
        dead?.getTracks().forEach((t) => t.stop());
        screenTrack.dispatchEvent(new Event("ended"));
        return;
      }
      // Check if this specific track is already published
      const isAlreadyPublished = Array.from(participant.trackPublications.values()).some(
        (pub) => pub.track?.mediaStreamTrack === screenTrack
      );

      if (isAlreadyPublished) return;

      // Unpublish existing screen tracks first
      const existingPubs = Array.from(participant.trackPublications.values()).filter(
        (pub) => pub.source === Track.Source.ScreenShare || pub.source === Track.Source.ScreenShareAudio
      );
      for (const pub of existingPubs) {
        if (pub.track) {
          await participant.unpublishTrack(pub.track);
        }
      }

      // Tune encoder to the captured content: motion (game/video) prioritises
      // framerate, slides/text prioritises sharpness. contentHint steers the
      // WebRTC encoder; degradationPreference governs what to drop under load.
      const contentMode: VideoContentMode =
        this.ctx.desiredScreenMode === "motion" ? "motion" : "detail";
      try {
        screenTrack.contentHint = contentMode;
      } catch {
        // no-op
      }

      const codec = this.resolveScreenCodec();
      const target = this.resolveScreenTarget(screenTrack);
      const plan = buildVideoPublishPlan({
        target,
        codec,
        contentMode,
        isScreenShare: true,
      });

      logLiveKitDebug("stream-manager", "publish-screen", {
        mode: this.ctx.desiredScreenMode,
        contentHint: screenTrack.contentHint,
        ...target,
        codec: plan.videoCodec,
        simulcast: plan.simulcast,
        layers: plan.screenShareSimulcastLayers?.length ?? 0,
        scalabilityMode: plan.scalabilityMode ?? null,
        codecFallback: this.screenCodecFallback ?? null,
      });

      const publication = await participant.publishTrack(screenTrack, {
        name: "screen",
        source: Track.Source.ScreenShare,
        ...plan,
      });
      this.screenLadderSize = { width: target.width, height: target.height };

      verifyPublishedEncodings(
        "screen",
        publication,
        resolveCodecTarget(target, codec),
      );

      // Also publish audio track if available (screen share audio)
      const audioTracks = usable.audio;
      const audioTrack = audioTracks[0];
      const deadAudio =
        (this.ctx.desiredScreenStream?.getAudioTracks().length ?? 0) - audioTracks.length;
      if (deadAudio > 0) {
        logLiveKitDebug("stream-manager", "screen-audio-dead", { count: deadAudio });
      }
      
      logLiveKitDebug("stream-manager", "screen-capture-status", {
        hasStream: !!this.ctx.desiredScreenStream,
        videoTrackId: screenTrack.id,
        audioTracksCount: audioTracks.length,
        firstAudioTrackId: audioTrack?.id,
        firstAudioTrackEnabled: audioTrack?.enabled,
        firstAudioTrackReadyState: audioTrack?.readyState,
      });

      if (audioTrack) {
        try {
          // Audio comes from the process-exclude loopback (already free of our
          // own output), so publish it directly — no mix-minus needed.
          //
          // Game and music audio is stereo and wideband: the old publish left
          // it on the mono 32 kbps voice default, which is where most of the
          // "screen share audio sounds bad" came from. dtx stays off so a quiet
          // passage is not mistaken for silence and cut.
          await participant.publishTrack(
            audioTrack,
            SCREEN_AUDIO_PUBLISH_OPTIONS,
          );
          logLiveKitDebug("stream-manager", "screen-audio-published-success", {
            trackId: audioTrack.id,
          });
        } catch (err) {
          console.error("[LiveKitMediaSession] Screen audio publish failed:", err);
          logLiveKitDebug("stream-manager", "screen-audio-published-error", {
            error: err instanceof Error ? err.message : String(err),
          });
        }
      } else {
        logLiveKitDebug("stream-manager", "screen-audio-not-found", {
          message: "No audio track in desiredScreenStream",
        });
      }
    } else {
      // Same as the camera branch above, and worse: setScreenShareEnabled(true)
      // calls getDisplayMedia, so this popped an OS source picker in the middle
      // of a call, and published at LiveKit's h1080fps15 default — the exact
      // profile video-profiles.ts documents as the bug it was written to fix.
      logLiveKitDebug("stream-manager", "screen-desired-without-stream", {});
      this.ctx.desiredScreenEnabled = false;
    }
  }
}
