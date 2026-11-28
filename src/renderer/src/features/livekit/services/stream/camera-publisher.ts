import { Track } from "livekit-client";
import { logLiveKitDebug } from "@/services/debug-log";
import type { SessionContext } from "./session-context";
import type { VideoPublishQuality } from "./types";
import {
  buildVideoPublishPlan,
  resolveCodecTarget,
  type VideoPublishTarget,
} from "./video-profiles";
import { resolveVideoTarget, verifyPublishedEncodings } from "./video-targets";

/** Publishes the camera the controls captured, with the ladder buildVideoPublishPlan gives it. */
export class CameraPublisher {
  public constructor(private readonly ctx: SessionContext) {}

  public async setCameraEnabled(
    enabled: boolean,
    stream: MediaStream | null = null,
    quality: VideoPublishQuality | null = null,
  ): Promise<void> {
    this.ctx.desiredCameraEnabled = enabled;
    this.ctx.desiredCameraStream = stream;
    if (quality) this.ctx.desiredCameraQuality = quality;
    try {
      await this.applyCameraState();
    } catch (error) {
      // Same trap as replaceScreenStreamInternal, one level up: these fields
      // have to be written before applyCameraState because they are its input,
      // so a publish that rejects leaves them describing a capture the caller
      // is about to stop. restorePublishingState would then republish an ended
      // track. Only roll back if nothing newer has claimed the slot.
      if (enabled && this.ctx.desiredCameraStream === stream) {
        this.ctx.desiredCameraEnabled = false;
        this.ctx.desiredCameraStream = null;
      }
      throw error;
    }
  }

  private resolveCameraTarget(track: MediaStreamTrack): VideoPublishTarget {
    return resolveVideoTarget(track, this.ctx.desiredCameraQuality, {
      width: 1280,
      height: 720,
      maxFramerate: 30,
      maxBitrateBps: 1_700_000,
    });
  }

  public applyCameraState(): Promise<void> {
    return this.ctx.enqueueVideo(() => this.applyCameraStateInternal());
  }

  private async applyCameraStateInternal(): Promise<void> {
    if (!this.ctx.room) return;
    const participant = this.ctx.room.localParticipant;
    
    if (!this.ctx.desiredCameraEnabled) {
      if (participant.isCameraEnabled) {
        await participant.setCameraEnabled(false);
      }
      return;
    }

    const videoTrack = this.ctx.desiredCameraStream?.getVideoTracks()[0];
    if (videoTrack) {
      // Check if this specific track is already published
      const isAlreadyPublished = Array.from(participant.trackPublications.values()).some(
        (pub) => pub.track?.mediaStreamTrack === videoTrack
      );
      
      if (isAlreadyPublished) return;

      // Unpublish existing camera tracks first to avoid conflicts
      const existingPubs = Array.from(participant.trackPublications.values()).filter(
        (pub) => pub.source === Track.Source.Camera
      );
      for (const pub of existingPubs) {
        if (pub.track) {
          await participant.unpublishTrack(pub.track);
        }
      }

      // Camera is motion content; keep framerate over resolution on congestion.
      try {
        videoTrack.contentHint = "motion";
      } catch {
        // no-op
      }

      const target = this.resolveCameraTarget(videoTrack);
      const plan = buildVideoPublishPlan({
        target,
        codec: this.ctx.resolvedVideoCodec,
        contentMode: "motion",
        isScreenShare: false,
        // One layer fewer while a share is live: six concurrent encoder sessions
        // is where a consumer GPU gives up and both streams go soft.
        isSharingScreen: this.ctx.desiredScreenEnabled,
      });

      logLiveKitDebug("stream-manager", "publish-camera", {
        contentHint: videoTrack.contentHint,
        ...target,
        codec: plan.videoCodec,
        simulcast: plan.simulcast,
        layers: plan.videoSimulcastLayers?.length ?? 0,
        scalabilityMode: plan.scalabilityMode ?? null,
      });

      const publication = await participant.publishTrack(videoTrack, {
        name: "camera",
        source: Track.Source.Camera,
        ...plan,
      });

      verifyPublishedEncodings(
        "camera",
        publication,
        resolveCodecTarget(target, this.ctx.resolvedVideoCodec),
      );
    } else {
      // No stream to publish. This used to fall through to
      // setCameraEnabled(true), which captures with publishDefaults only —
      // ignoring the ladder buildVideoPublishPlan exists to supply — so a
      // reconnect silently downgraded the publish. Capture belongs to
      // use-camera-controls; drop the intent instead of inventing one.
      logLiveKitDebug("stream-manager", "camera-desired-without-stream", {});
      this.ctx.desiredCameraEnabled = false;
    }
  }
}
