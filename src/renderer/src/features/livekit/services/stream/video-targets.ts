import type { LocalTrackPublication } from "livekit-client";
import { logLiveKitDebug } from "@/services/debug-log";
import {
  describeEncodingMismatch,
  scaleBitrateToResolution,
} from "@shared/video-layers";
import type { VideoPublishQuality } from "./types";
import type { VideoPublishTarget } from "./video-profiles";

// The captured track is the ground truth: a source that could not honour the
// requested resolution still has to get a layer ladder matching what it is
// actually producing, not what was asked for.
export function resolveVideoTarget(
  track: MediaStreamTrack,
  quality: VideoPublishQuality | null,
  fallback: VideoPublishTarget,
): VideoPublishTarget {
  const settings = track.getSettings();

  const width = settings.width ?? quality?.width ?? fallback.width;
  const height = settings.height ?? quality?.height ?? fallback.height;

  const presetWidth = quality?.width ?? fallback.width;
  const presetHeight = quality?.height ?? fallback.height;
  const presetBitrateBps = quality?.maxBitrateBps ?? fallback.maxBitrateBps;

  // The dimensions already came from the track; the bitrate has to follow it
  // down or a 1080p monitor shared under the 2160p preset publishes 1080p at
  // a 2160p ceiling.
  const maxBitrateBps = scaleBitrateToResolution({
    presetBitrateBps,
    presetWidth,
    presetHeight,
    actualWidth: width,
    actualHeight: height,
  });

  return {
    width,
    height,
    maxFramerate:
      quality?.maxFramerate ??
      Math.round(settings.frameRate ?? fallback.maxFramerate),
    maxBitrateBps,
  };
}

/**
 * Reads back what the browser is really encoding and complains if it does not
 * match what we asked for.
 *
 * The app computed a correct encoding target for a long time while LiveKit
 * quietly discarded it — a screen share published with `videoEncoding` had it
 * replaced by the library's `screenShareEncoding` default (1080p **15fps** at
 * 2.5 Mbps), and nothing anywhere noticed. `getParameters()` is the only place
 * where the option merge, the SDP and the browser have all had their say, so
 * it is the only honest check that publish options survived the trip.
 */
export function verifyPublishedEncodings(
  label: string,
  publication: LocalTrackPublication,
  target: VideoPublishTarget,
): void {
  const sender = publication.track?.sender;
  if (!sender) {
    return;
  }

  let encodings: RTCRtpEncodingParameters[];
  let negotiatedCodec: { mimeType: string; sdpFmtpLine?: string } | null;
  try {
    const parameters = sender.getParameters();
    encodings = parameters.encodings ?? [];
    const codec = parameters.codecs?.[0];
    negotiatedCodec = codec
      ? { mimeType: codec.mimeType, sdpFmtpLine: codec.sdpFmtpLine }
      : null;
  } catch {
    // Sender can be torn down between publish and readback.
    return;
  }

  const mismatch = describeEncodingMismatch(target, encodings);

  logLiveKitDebug("stream-manager", `publish-${label}-encodings`, {
    requested: {
      maxFramerate: target.maxFramerate,
      maxBitrate: target.maxBitrateBps,
    },
    negotiatedCodec,
    actual: encodings.map((encoding) => ({
      rid: encoding.rid ?? null,
      maxBitrate: encoding.maxBitrate ?? null,
      maxFramerate: encoding.maxFramerate ?? null,
      scaleResolutionDownBy: encoding.scaleResolutionDownBy ?? null,
    })),
    mismatch,
  });

  if (mismatch) {
    console.warn(
      `[LiveKitMediaSession] ${label} publish did not honour the requested encoding: ${mismatch}`,
    );
  }
}
