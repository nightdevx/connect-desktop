import type { CodecCap } from "@shared/screen-engine-protocol";
import type { EngineFrame } from "../frame-source";
import { FrameDecoder, type DecoderLike } from "./frame-decoder";

// Chromium's track generator (F0.10: decoded pictures go to a <video> through
// it, not WebGL); not in TypeScript's DOM library.
declare class MediaStreamTrackGenerator extends MediaStreamTrack {
  constructor(init: { kind: "video" });
  readonly writable: WritableStream<VideoFrame>;
}

export interface ViewerSessionDeps {
  subscribe: (shareId: string, onFrame: (frame: EngineFrame) => void) => () => void;
  decodeCaps: () => Promise<CodecCap[]>;
  sendDecodeFailed: (payload: { shareId: string; stream: number; frameNo: number; reset: boolean }) => unknown;
  sendDecodeCaps: (payload: { shareId: string; decode: CodecCap[] }) => unknown;
  createDecoder?: (init: VideoDecoderInit) => DecoderLike;
}

/** Decodes one share's frames into `video` until stopped. */
export function startViewerSession(shareId: string, video: HTMLVideoElement, deps: ViewerSessionDeps): () => void {
  const generator = new MediaStreamTrackGenerator({ kind: "video" });
  const writer = generator.writable.getWriter();
  video.srcObject = new MediaStream([generator]);

  let stopped = false;
  let caps: CodecCap[] | null = null;
  // One picture on its way to the track, the newest one waiting: a late picture is dropped, never queued.
  let writing = false;
  let waiting: VideoFrame | null = null;
  const show = (picture: VideoFrame): void => {
    if (stopped) {
      picture.close();
      return;
    }
    if (writing) {
      waiting?.close();
      waiting = picture;
      return;
    }
    writing = true;
    writer
      .write(picture)
      .catch(() => picture.close())
      .finally(() => {
        writing = false;
        const next = waiting;
        waiting = null;
        if (next) {
          show(next);
        }
      });
  };

  void deps.decodeCaps().then((startCaps) => {
    if (!stopped) {
      caps ??= startCaps;
      void deps.sendDecodeCaps({ shareId, decode: caps });
    }
  });

  const decoder = new FrameDecoder({
    createDecoder: deps.createDecoder ?? ((init) => new VideoDecoder(init)),
    onFrame: show,
    // Every report here follows a decoder reset or rebuild: its LTRs are gone.
    decodeFailed: (stream, frameNo) => void deps.sendDecodeFailed({ shareId, stream, frameNo, reset: true }),
    // The server then sends a stream in a codec still listed.
    codecFailed: (codec) => {
      void deps.decodeCaps().then((startCaps) => {
        if (!stopped) {
          caps = (caps ?? startCaps).filter((cap) => cap.codec !== codec);
          void deps.sendDecodeCaps({ shareId, decode: caps });
        }
      });
    },
  });
  const unsubscribe = deps.subscribe(shareId, (frame) => decoder.push(frame));

  return () => {
    stopped = true;
    unsubscribe();
    decoder.close();
    waiting?.close();
    waiting = null;
    void writer.close().catch(() => undefined);
    generator.stop();
    video.srcObject = null;
  };
}
