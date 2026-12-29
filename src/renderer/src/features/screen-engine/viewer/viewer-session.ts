import type { CodecCap } from "@shared/screen-engine-protocol";
import type { EngineFrame } from "../frame-source";
import { FrameDecoder, type DecoderLike } from "./frame-decoder";
import type { ScreenAudio } from "./screen-audio";
import type { ViewStats } from "./view-stats";
import { createViewerReporter, type ViewerReportPayload } from "./viewer-report";
import { watchViewport } from "./viewer-viewport";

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
  /** Absent: no viewer reports (F5.6). */
  sendViewerReport?: (payload: ViewerReportPayload & { shareId: string }) => unknown;
  createDecoder?: (init: VideoDecoderInit) => DecoderLike;
  /** The share's sound (F5.4): takes its Opus frames and paces the pictures to it. */
  audio?: Pick<ScreenAudio, "push" | "showPicture">;
  /** Totals and samples for the media diagnostics; the reporter above is the engine's. */
  viewStats?: ViewStats;
  /** Sees each picture just before it goes to the track; must not keep or close it (F7.5: the PiP copy). */
  onPicture?: (picture: VideoFrame) => void;
  /** Replaces watchViewport, for an owner that knows more about where the picture is shown (F7.5: PiP copy, hidden). */
  watchViewport?: typeof watchViewport;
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
      if (waiting) {
        reporter?.drop();
      }
      waiting?.close();
      waiting = picture;
      return;
    }
    writing = true;
    deps.viewStats?.picture(picture.timestamp);
    deps.onPicture?.(picture);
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

  const { sendViewerReport } = deps;
  const viewport = sendViewerReport
    ? (deps.watchViewport ?? watchViewport)(video, () => reporter?.viewportChanged())
    : null;
  const reporter =
    sendViewerReport && viewport
      ? createViewerReporter({
          readViewport: viewport.read,
          send: (payload) => void sendViewerReport({ shareId, ...payload }),
        })
      : null;

  void deps.decodeCaps().then((startCaps) => {
    if (!stopped) {
      caps ??= startCaps;
      void deps.sendDecodeCaps({ shareId, decode: caps });
    }
  });

  const decoder = new FrameDecoder({
    createDecoder: deps.createDecoder ?? ((init) => new VideoDecoder(init)),
    onFrame: (picture) => (deps.audio ? deps.audio.showPicture(picture, show) : show(picture)),
    onDecodeTime: (ms) => {
      reporter?.decodeTime(ms);
      deps.viewStats?.decodeTime(ms);
    },
    onDrop: () => reporter?.drop(),
    onFreeze: (lostPtsUs) => {
      reporter?.freeze();
      deps.viewStats?.freeze(lostPtsUs);
    },
    decodeFailed: (stream, frameNo, reset) => void deps.sendDecodeFailed({ shareId, stream, frameNo, reset }),
    // The preference this codec's cap was found with; none known yet: prefer-hardware.
    preference: (codec) => {
      const cap = caps?.find((entry) => entry.codec === codec);
      return cap ? (cap.hw ? "prefer-hardware" : "prefer-software") : undefined;
    },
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
  const unsubscribe = deps.subscribe(shareId, (frame) =>
    frame.codec === "opus" ? deps.audio?.push(frame) : decoder.push(frame),
  );

  return () => {
    stopped = true;
    reporter?.stop();
    viewport?.stop();
    unsubscribe();
    decoder.close();
    waiting?.close();
    waiting = null;
    void writer.close().catch(() => undefined);
    generator.stop();
    video.srcObject = null;
  };
}
