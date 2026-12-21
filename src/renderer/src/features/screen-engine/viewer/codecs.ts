import type { CodecCap, CodecName } from "@shared/screen-engine-protocol";

// The WebCodecs strings of the engine's video codecs, at the levels a 2160p60
// share needs (H.264 High 5.2, HEVC Main 5.1, AV1 Main 5.1 8-bit). The only
// place they are written. The engine sends Annex B (H.264, HEVC) and
// low-overhead OBUs (AV1), so no config carries a `description`.
export const CODEC_STRINGS: Readonly<Record<CodecName, string>> = {
  h264: "avc1.640034",
  hevc: "hvc1.1.6.L153.B0",
  av1: "av01.0.13M.08",
};

const VIDEO_CODECS = Object.keys(CODEC_STRINGS) as CodecName[];

export const isVideoCodec = (codec: string): codec is CodecName => Object.hasOwn(CODEC_STRINGS, codec);

/** The decoder config for one of the engine's codecs; the preference is the one its cap was found with. */
export const decoderConfig = (
  codec: CodecName,
  hardwareAcceleration: HardwareAcceleration = "prefer-hardware",
): VideoDecoderConfig => ({
  codec: CODEC_STRINGS[codec],
  hardwareAcceleration,
  optimizeForLatency: true,
});

// Largest first: the cap names the biggest picture this machine decodes.
const SIZES = [
  [3840, 2160],
  [1920, 1080],
] as const;
const MAX_FPS = 60;

type IsConfigSupported = (config: VideoDecoderConfig) => Promise<VideoDecoderSupport>;

/**
 * What this machine decodes, one entry per codec. Chromium answers
 * `prefer-hardware` only for a hardware decoder, so that answer is `hw`; a
 * codec only software decodes is asked again with `prefer-software`.
 */
export async function queryDecodeCaps(
  isConfigSupported: IsConfigSupported = (config) => VideoDecoder.isConfigSupported(config),
): Promise<CodecCap[]> {
  const caps: CodecCap[] = [];
  for (const codec of VIDEO_CODECS) {
    search: for (const hw of [true, false]) {
      for (const [maxW, maxH] of SIZES) {
        const config: VideoDecoderConfig = {
          ...decoderConfig(codec, hw ? "prefer-hardware" : "prefer-software"),
          codedWidth: maxW,
          codedHeight: maxH,
        };
        const answer = await isConfigSupported(config).catch(() => null);
        if (answer?.supported) {
          caps.push({ codec, hw, maxW, maxH, maxFps: MAX_FPS });
          break search;
        }
      }
    }
  }
  return caps;
}

let startupCaps: Promise<CodecCap[]> | null = null;

/** Asked once per app start; a watch's `decode` and the viewer's report use it. */
export const decodeCaps = (): Promise<CodecCap[]> => (startupCaps ??= queryDecodeCaps());

/**
 * The codec a key frame's bitstream is in, or null when it cannot tell. An AV1
 * temporal unit opens with a temporal delimiter (0x12) or sequence header
 * (0x0a) OBU; Annex B opens with a start code, and an HEVC key frame carries
 * a VPS or SPS (two-byte header, layer 0, tid 1) where H.264 has its SPS.
 */
export function sniffCodec(data: ArrayBuffer): CodecName | null {
  const b = new Uint8Array(data);
  if (b[0] === 0x12 || b[0] === 0x0a) {
    return "av1";
  }
  if (b.length < 5 || b[0] !== 0 || b[1] !== 0) {
    return null;
  }
  let h264 = false;
  for (let i = 0; i + 4 < b.length; i++) {
    if (b[i] !== 0 || b[i + 1] !== 0 || b[i + 2] !== 1) {
      continue;
    }
    const h0 = b[i + 3];
    const hevcType = (h0 >> 1) & 0x3f;
    if ((h0 & 0x81) === 0 && (hevcType === 32 || hevcType === 33) && b[i + 4] === 1) {
      return "hevc";
    }
    h264 ||= (h0 & 0x9f) === 7;
    i += 2;
  }
  return h264 ? "h264" : null;
}
