// Page half of scripts/e2e-screen-engine-viewer.cjs: encodes a moving 1080p60
// H.264 picture with WebCodecs, hands it to the real viewer session as engine
// frames at 60 fps, and times the pictures the <video> presents.
import type { EngineFrame } from "../src/renderer/src/features/screen-engine/frame-source";
import { startViewerSession } from "../src/renderer/src/features/screen-engine/viewer/viewer-session";

const FPS = 60;
const FRAMES = 660;
// The first second settles the decoder and the element; it is not counted.
const WARMUP = 60;
const W = 1920;
const H = 1080;

async function encodeAll(): Promise<EngineFrame[]> {
  const frames: EngineFrame[] = [];
  const encoder = new VideoEncoder({
    output: (chunk) => {
      const data = new ArrayBuffer(chunk.byteLength);
      chunk.copyTo(data);
      frames.push({
        shareId: "e2e",
        stream: 1,
        frameNo: frames.length,
        kind: chunk.type === "key" ? "key" : "delta",
        codec: "h264",
        ptsUs: chunk.timestamp,
        data,
      });
    },
    error: (error) => {
      throw error;
    },
  });
  encoder.configure({
    codec: "avc1.640034",
    width: W,
    height: H,
    framerate: FPS,
    bitrate: 8_000_000,
    latencyMode: "realtime",
    avc: { format: "annexb" },
  });
  const canvas = new OffscreenCanvas(W, H);
  const ctx = canvas.getContext("2d")!;
  for (let i = 0; i < FRAMES; i++) {
    ctx.fillStyle = `hsl(${(i * 3) % 360} 60% 40%)`;
    ctx.fillRect(0, 0, W, H);
    ctx.fillStyle = "#fff";
    ctx.fillRect((i * 13) % (W - 200), (i * 7) % (H - 200), 200, 200);
    const picture = new VideoFrame(canvas, { timestamp: Math.round((i * 1e6) / FPS) });
    encoder.encode(picture, { keyFrame: i === 0 });
    picture.close();
    if (encoder.encodeQueueSize > 8) {
      await encoder.flush();
    }
  }
  await encoder.flush();
  encoder.close();
  return frames;
}

async function run(): Promise<{ presented: number; p99Ms: number; maxMs: number }> {
  const frames = await encodeAll();
  const video = document.createElement("video");
  video.muted = true;
  video.autoplay = true;
  video.style.width = `${W}px`;
  video.style.height = `${H}px`;
  document.body.appendChild(video);

  let deliver: (frame: EngineFrame) => void = () => undefined;
  const stop = startViewerSession("e2e", video, {
    subscribe: (_shareId, onFrame) => ((deliver = onFrame), () => (deliver = () => undefined)),
    decodeCaps: async () => [],
    sendDecodeFailed: (payload) => {
      throw new Error(`decode failed ${JSON.stringify(payload)}`);
    },
    sendDecodeCaps: () => undefined,
  });

  const presentedAt: number[] = [];
  const onPresented = (now: number): void => {
    presentedAt.push(now);
    video.requestVideoFrameCallback(onPresented);
  };
  video.requestVideoFrameCallback(onPresented);

  // Paced on the clock, not on setTimeout drift.
  const start = performance.now();
  for (let i = 0; i < frames.length; i++) {
    const due = start + (i * 1000) / FPS;
    const wait = due - performance.now();
    if (wait > 1) {
      await new Promise((resolve) => setTimeout(resolve, wait - 1));
    }
    while (performance.now() < due) {
      /* the last millisecond */
    }
    deliver(frames[i]);
  }
  await new Promise((resolve) => setTimeout(resolve, 300));
  stop();

  const counted = presentedAt.slice(WARMUP);
  const intervals = counted.slice(1).map((t, i) => t - counted[i]).sort((a, b) => a - b);
  const p99Ms = intervals[Math.min(intervals.length - 1, Math.ceil(intervals.length * 0.99) - 1)] ?? Infinity;
  return { presented: presentedAt.length, p99Ms, maxMs: intervals.at(-1) ?? Infinity };
}

(window as unknown as { __e2e: Promise<unknown> }).__e2e = run().catch((error) => ({ error: String(error) }));
