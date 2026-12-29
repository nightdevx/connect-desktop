import type { CodecName } from "@shared/screen-engine-protocol";
import type { EngineFrame } from "../frame-source";
import { decoderConfig, isVideoCodec, sniffCodec } from "./codecs";

/** The part of VideoDecoder this uses; tests pass a fake. */
export interface DecoderLike {
  readonly state: CodecState;
  readonly decodeQueueSize: number;
  configure(config: VideoDecoderConfig): void;
  decode(chunk: EncodedVideoChunk): void;
  close(): void;
}

export interface FrameDecoderDeps {
  createDecoder: (init: VideoDecoderInit) => DecoderLike;
  createChunk?: (init: EncodedVideoChunkInit) => EncodedVideoChunk;
  /** A decoded picture; the receiver owns it and must close it. */
  onFrame: (frame: VideoFrame) => void;
  /**
   * Tells the engine a frame was not decoded, which asks for recovery. `reset`:
   * the decoder was rebuilt and holds no reference (LTR) frame any more.
   */
  decodeFailed: (stream: number, frameNo: number, reset: boolean) => void;
  /** A codec failed this many times in a row without one picture: this machine cannot decode it. */
  codecFailed: (codec: CodecName) => void;
  /** The preference the caps found for a codec; unknown means prefer-hardware. */
  preference?: (codec: CodecName) => HardwareAcceleration | undefined;
  /** Viewer report figures (F5.6): milliseconds from handing a chunk over to its picture. */
  onDecodeTime?: (ms: number) => void;
  /** A frame was dropped instead of shown. */
  onDrop?: () => void;
  /** Pictures stopped until a key or recovery frame; `lostPtsUs` is the first one not decoded, when known. */
  onFreeze?: (lostPtsUs?: number) => void;
  now?: () => number;
}

export const CODEC_FAILURE_LIMIT = 3;
/** Chunks the decoder may hold; beyond, deltas are dropped instead of building lag. */
export const MAX_DECODE_QUEUE = 3;
// Chunks the decoder swallowed without a picture must not grow the timing map.
const MAX_TIMED = 64;

/**
 * The engine's video frames of one share into pictures. A new decoder, and a
 * new stream id (a codec epoch, F2.5), waits for a key frame and skips deltas
 * until then: a late page can be handed old queued frames first. A decoder
 * error asks for recovery, and the next key frame builds a new decoder. A
 * decoder that falls behind drops deltas until a key or recovery frame.
 */
export class FrameDecoder {
  private decoder: DecoderLike | null = null;
  private hardware: HardwareAcceleration = "prefer-hardware";
  // The current decoder showed a picture: its config works on this machine.
  private pictured = false;
  private codec: CodecName | null = null;
  private stream = -1;
  // "key": no usable decoder state; "keyOrRecovery": deltas dropped, references intact.
  private wait: "none" | "key" | "keyOrRecovery" = "key";
  // A delta of this wait was already reported.
  private asked = false;
  private lastFrameNo = 0;
  private failures = 0;
  // Codecs whose preferred config failed before one picture: built with no-preference.
  private readonly noPreference = new Set<CodecName>();
  private closed = false;
  // Hand-over time per chunk timestamp, for the decode time of the picture.
  private readonly submitted = new Map<number, number>();

  constructor(private readonly deps: FrameDecoderDeps) {}

  push(frame: EngineFrame): void {
    if (this.closed || !isVideoCodec(frame.codec)) {
      return;
    }
    if (frame.stream !== this.stream) {
      this.stream = frame.stream;
      this.wait = "key";
      this.asked = false;
      this.lastFrameNo = frame.frameNo;
    }
    if (frame.kind === "key") {
      this.lastFrameNo = frame.frameNo;
      // The label can trail a codec change; the bitstream cannot.
      const codec = sniffCodec(frame.data) ?? frame.codec;
      if (codec !== this.codec || !this.decoder || this.decoder.state === "closed") {
        this.rebuild(codec);
        if (!this.decoder) {
          return; // the failure is reported
        }
      }
      this.wait = "none";
      this.asked = false;
      this.decode(frame, "key");
      if (codec !== frame.codec && this.decoder) {
        this.report(frame.frameNo, true);
      }
      return;
    }
    if (this.wait === "key") {
      // A recovery frame leans on a reference a fresh decoder lacks: each is a miss.
      if (frame.kind === "recovery" || !this.asked) {
        this.asked = true;
        this.report(frame.frameNo, true);
      }
      this.deps.onDrop?.();
      return;
    }
    if (this.wait === "keyOrRecovery") {
      if (frame.kind === "recovery") {
        this.wait = "none";
        this.asked = false;
        this.decode(frame, "delta");
      } else {
        this.deps.onDrop?.();
      }
      return;
    }
    if (frame.kind === "delta" && (this.decoder?.decodeQueueSize ?? 0) > MAX_DECODE_QUEUE) {
      this.wait = "keyOrRecovery";
      this.asked = true;
      this.report(frame.frameNo, false);
      this.deps.onDrop?.();
      this.deps.onFreeze?.(frame.ptsUs);
      return;
    }
    this.decode(frame, "delta");
  }

  close(): void {
    this.closed = true;
    this.closeDecoder();
  }

  private report(frameNo: number, reset: boolean): void {
    if (!this.closed) {
      this.deps.decodeFailed(this.stream, frameNo, reset);
    }
  }

  private rebuild(codec: CodecName): void {
    this.closeDecoder();
    if (codec !== this.codec) {
      this.failures = 0;
    }
    this.codec = codec;
    const hardware = this.noPreference.has(codec)
      ? "no-preference"
      : (this.deps.preference?.(codec) ?? "prefer-hardware");
    const decoder = this.deps.createDecoder({
      output: (picture) => {
        if (this.decoder !== decoder || this.closed) {
          picture.close();
          return;
        }
        this.pictured = true;
        this.failures = 0;
        const start = this.submitted.get(picture.timestamp);
        if (start !== undefined) {
          this.deps.onDecodeTime?.(this.clock() - start);
        }
        // Pictures come out in order: an older chunk still listed never gives one.
        for (const pts of this.submitted.keys()) {
          if (pts > picture.timestamp) {
            break;
          }
          this.submitted.delete(pts);
        }
        this.deps.onFrame(picture);
      },
      // Errors of a decoder already replaced are old news.
      error: () => {
        if (this.decoder === decoder) {
          this.fail();
        }
      },
    });
    this.decoder = decoder;
    this.hardware = hardware;
    this.pictured = false;
    try {
      decoder.configure(decoderConfig(codec, hardware));
    } catch {
      if (hardware !== "no-preference") {
        this.noPreference.add(codec);
        this.rebuild(codec);
      } else {
        this.fail();
      }
    }
  }

  private decode(frame: EngineFrame, type: EncodedVideoChunkType): void {
    const decoder = this.decoder;
    if (!decoder || decoder.state !== "configured") {
      return;
    }
    this.lastFrameNo = frame.frameNo;
    this.submitted.set(frame.ptsUs, this.clock());
    if (this.submitted.size > MAX_TIMED) {
      this.submitted.delete(this.submitted.keys().next().value as number);
    }
    const init: EncodedVideoChunkInit = { type, timestamp: frame.ptsUs, data: frame.data };
    try {
      decoder.decode(this.deps.createChunk ? this.deps.createChunk(init) : new EncodedVideoChunk(init));
    } catch {
      this.fail();
    }
  }

  // The decoder is broken: drop it and wait for a key frame, which builds a new
  // one. Not at once: a config the machine refuses would fail in a loop.
  private fail(): void {
    if (this.closed || !this.codec) {
      return;
    }
    // A preferred config that never showed a picture gets one try with no-preference first.
    const retry = this.hardware !== "no-preference" && !this.pictured;
    // The oldest chunk still inside has no picture and never will.
    const lost = this.submitted.keys().next().value;
    this.closeDecoder();
    this.wait = "key";
    this.asked = true;
    this.report(this.lastFrameNo, true);
    this.deps.onFreeze?.(lost);
    if (retry) {
      this.noPreference.add(this.codec);
      return;
    }
    this.failures += 1;
    if (this.failures === CODEC_FAILURE_LIMIT) {
      this.deps.codecFailed(this.codec);
    }
  }

  private clock(): number {
    return (this.deps.now ?? performance.now.bind(performance))();
  }

  private closeDecoder(): void {
    const decoder = this.decoder;
    this.decoder = null;
    this.submitted.clear();
    if (decoder && decoder.state !== "closed") {
      decoder.close();
    }
  }
}
