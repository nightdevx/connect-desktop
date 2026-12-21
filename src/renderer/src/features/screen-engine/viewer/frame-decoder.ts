import type { CodecName } from "@shared/screen-engine-protocol";
import type { EngineFrame } from "../frame-source";
import { decoderConfig, isVideoCodec, sniffCodec } from "./codecs";

/** The part of VideoDecoder this uses; tests pass a fake. */
export interface DecoderLike {
  readonly state: CodecState;
  configure(config: VideoDecoderConfig): void;
  decode(chunk: EncodedVideoChunk): void;
  close(): void;
}

export interface FrameDecoderDeps {
  createDecoder: (init: VideoDecoderInit) => DecoderLike;
  createChunk?: (init: EncodedVideoChunkInit) => EncodedVideoChunk;
  /** A decoded picture; the receiver owns it and must close it. */
  onFrame: (frame: VideoFrame) => void;
  /** Tells the engine a frame was not decoded, which asks for recovery. */
  decodeFailed: (stream: number, frameNo: number) => void;
  /** A codec failed this many times in a row without one picture: this machine cannot decode it. */
  codecFailed: (codec: CodecName) => void;
}

export const CODEC_FAILURE_LIMIT = 3;

/**
 * The engine's video frames of one share into pictures. A new stream id is a
 * new codec epoch (F2.5) and waits for its key frame; a decoder error asks
 * for recovery, and the next key frame builds a new decoder. The engine hands over only decodable
 * frames, so a delta before the key frame means the key never came.
 */
export class FrameDecoder {
  private decoder: DecoderLike | null = null;
  private codec: CodecName | null = null;
  private stream = -1;
  private needKey = true;
  // A delta while waiting for the key was already reported.
  private asked = false;
  private lastFrameNo = 0;
  private failures = 0;
  private closed = false;

  constructor(private readonly deps: FrameDecoderDeps) {}

  push(frame: EngineFrame): void {
    if (this.closed || !isVideoCodec(frame.codec)) {
      return;
    }
    if (frame.stream !== this.stream) {
      this.stream = frame.stream;
      this.needKey = true;
      this.asked = false;
    }
    if (frame.kind === "key") {
      // The label can trail a codec change; the bitstream cannot.
      const codec = sniffCodec(frame.data) ?? frame.codec;
      if (codec !== this.codec || !this.decoder || this.decoder.state === "closed") {
        this.rebuild(codec);
      }
      this.needKey = false;
      this.asked = false;
      this.decode(frame, "key");
      if (codec !== frame.codec && !this.closed) {
        this.deps.decodeFailed(frame.stream, frame.frameNo);
      }
      return;
    }
    if (this.needKey) {
      // A recovery frame leans on a reference a fresh decoder lacks: each is a miss.
      if (frame.kind === "recovery" || !this.asked) {
        this.asked = true;
        this.deps.decodeFailed(frame.stream, frame.frameNo);
      }
      return;
    }
    this.decode(frame, "delta");
  }

  close(): void {
    this.closed = true;
    this.closeDecoder();
  }

  private rebuild(codec: CodecName): void {
    this.closeDecoder();
    if (codec !== this.codec) {
      this.failures = 0;
    }
    this.codec = codec;
    const decoder = this.deps.createDecoder({
      output: (picture) => {
        if (this.decoder !== decoder || this.closed) {
          picture.close();
          return;
        }
        this.failures = 0;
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
    try {
      decoder.configure(decoderConfig(codec));
    } catch {
      this.fail();
    }
  }

  private decode(frame: EngineFrame, type: EncodedVideoChunkType): void {
    const decoder = this.decoder;
    if (!decoder || decoder.state !== "configured") {
      return;
    }
    this.lastFrameNo = frame.frameNo;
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
    this.closeDecoder();
    this.failures += 1;
    this.needKey = true;
    this.asked = true;
    this.deps.decodeFailed(this.stream, this.lastFrameNo);
    if (this.failures === CODEC_FAILURE_LIMIT) {
      this.deps.codecFailed(this.codec);
    }
  }

  private closeDecoder(): void {
    const decoder = this.decoder;
    this.decoder = null;
    if (decoder && decoder.state !== "closed") {
      decoder.close();
    }
  }
}
