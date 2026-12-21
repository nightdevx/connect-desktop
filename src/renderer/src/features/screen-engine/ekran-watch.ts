import { screenEngineService } from "@/features/screen-share";
import type { EngineEndReason, Viewport } from "@shared/screen-engine-protocol";
import { subscribe } from "./frame-source";
import { openAudioLoop } from "./viewer/audio-loop";
import { decodeCaps } from "./viewer/codecs";
import { placeCursor } from "./viewer/cursor-map";
import { startCursorOverlay } from "./viewer/cursor-overlay";
import { ScreenAudio } from "./viewer/screen-audio";
import { startViewerSession } from "./viewer/viewer-session";

// One watched engine share (F7.5): the watch on the engine, the picture, the
// cursor and the sound. It lives as long as the viewer watches, not as long as
// a tile: the stage rebuilds its tiles on every layout switch, and a picture
// owned by a tile would go back to waiting for a key frame each time. So the
// video and the cursor canvas are elements of this module, lent to whichever
// tile shows the share (mount) and parked off-screen between tiles, where they
// keep playing for a PiP window.

export interface EkranWatchRoom {
  kind: "lobby" | "call";
  id: string;
}

export interface EkranWatchAudio {
  /** The per-share control, 0–200. */
  volumePercent: number;
  /** Per-share mute or the user is deafened. */
  muted: boolean;
  /** The app's output volume, 0–200. */
  masterPercent: number;
  /** The voices' output device, "" for the system default. */
  sinkId: string;
}

export interface EkranWatch {
  readonly shareId: string;
  /** Puts the picture into `host`; returns the function that takes it back out. */
  mount: (host: HTMLElement, videoClassName: string) => () => void;
  /** Whether a picture has arrived (until then tiles show today's loading look). */
  hasPicture: () => boolean;
  onChange: (listener: () => void) => () => void;
  setAudio: (audio: EkranWatchAudio) => void;
  /**
   * The picture with the cursor drawn in, for a PiP window: native PiP shows a
   * video only, never the cursor canvas over it. release() stops the copy.
   */
  pipStream: () => { stream: MediaStream; release: () => void };
  /** Silent frames written into gaps of the sound so far (F5.4). */
  silenceFilled: () => number;
  stop: () => void;
}

export interface EkranWatchOptions {
  shareId: string;
  room: EkranWatchRoom;
  /** A call's frame key, base64; null in a room. */
  e2eeKey: string | null;
  /** The watch ended without stop(): the engine's reason, or "refused" for a ticket or watch refused. */
  onEnded: (reason: EngineEndReason | "refused") => void;
}

// Laid out but off-screen, like the PiP element (pip-stream.ts): the video keeps
// a box and keeps playing while no tile shows it.
let parking: HTMLDivElement | null = null;
const park = (): HTMLDivElement => {
  if (!parking) {
    parking = document.createElement("div");
    parking.style.cssText =
      "position:fixed;left:-10000px;top:0;width:1280px;height:720px;opacity:0;pointer-events:none;";
    document.body.appendChild(parking);
  }
  return parking;
};

/** Before any tile measures it; the first viewer report replaces it. */
const startViewport = (): Viewport => ({
  w: 1280,
  h: 720,
  dpr: window.devicePixelRatio || 1,
  fullscreen: false,
  pip: false,
  refreshHz: 60,
});

export function startEkranWatch(options: EkranWatchOptions): EkranWatch {
  const { shareId } = options;
  const wrapper = document.createElement("div");
  wrapper.style.cssText = "position:absolute;inset:0;";
  const video = document.createElement("video");
  video.muted = true;
  video.autoplay = true;
  video.playsInline = true;
  const cursorCanvas = document.createElement("canvas");
  cursorCanvas.setAttribute("aria-hidden", "true");
  cursorCanvas.style.cssText = "position:absolute;pointer-events:none;";
  wrapper.append(video, cursorCanvas);
  park().appendChild(wrapper);

  let stopped = false;
  let watching = false;
  let host: HTMLElement | null = null;
  const listeners = new Set<() => void>();
  const changed = (): void => {
    for (const listener of [...listeners]) {
      listener();
    }
  };
  video.addEventListener("loadedmetadata", changed);
  video.addEventListener("resize", changed);
  video.addEventListener("emptied", changed);

  // The PiP copy, only while a PiP window shows it.
  let pip: { canvas: HTMLCanvasElement; ctx: CanvasRenderingContext2D; stream: MediaStream } | null = null;
  const drawPip = (source: CanvasImageSource, width: number, height: number): void => {
    if (!pip || width === 0 || height === 0) {
      return;
    }
    const { canvas, ctx } = pip;
    if (canvas.width !== width || canvas.height !== height) {
      canvas.width = width;
      canvas.height = height;
    }
    ctx.drawImage(source, 0, 0, width, height);
    const cursor = overlay.current();
    const at =
      cursor &&
      placeCursor(cursor.position, cursor.shape, { width, height }, { x: 0, y: 0, width, height }, 1);
    if (cursor && at) {
      ctx.drawImage(cursor.image, at.x, at.y, at.width, at.height);
    }
  };

  const loop = openAudioLoop();
  const audio = new ScreenAudio({ play: loop.write, loopLatencyMs: loop.latencyMs });
  const stopSession = startViewerSession(shareId, video, {
    subscribe,
    decodeCaps,
    sendDecodeFailed: screenEngineService.decodeFailed,
    sendDecodeCaps: screenEngineService.decodeCaps,
    sendViewerReport: screenEngineService.viewerReport,
    audio,
    onPicture: (picture) => drawPip(picture, picture.displayWidth, picture.displayHeight),
  });
  // A cursor move without a new picture redraws the picture the video shows.
  const overlay = startCursorOverlay(shareId, video, cursorCanvas, subscribe, () =>
    drawPip(video, video.videoWidth, video.videoHeight),
  );

  const end = (reason: EngineEndReason | "refused"): void => {
    if (!stopped) {
      stop();
      options.onEnded(reason);
    }
  };
  const offEvents = screenEngineService.onEvent((event) => {
    if (event.type === "watchState" && event.shareId === shareId && event.state === "ended") {
      watching = false;
      end(event.reason ?? "internal");
    }
  });

  // The frame subscriber above is already there when the first key frame comes.
  void (async () => {
    const answer = await screenEngineService.ticket({ kind: "watch", room: options.room, shareId });
    if (stopped) {
      return;
    }
    const ticket = answer.ok ? answer.data : undefined;
    if (!ticket) {
      end("refused");
      return;
    }
    const decode = await decodeCaps();
    if (stopped) {
      return;
    }
    watching = true;
    const sent = await screenEngineService.watch({
      shareId,
      ticket: ticket.ticket,
      controlUrl: ticket.controlUrl,
      e2eeKey: options.e2eeKey,
      decode,
      viewport: startViewport(),
    });
    if (!sent.ok) {
      watching = false;
      end("refused");
    }
  })();

  // closeWindow: the watch ends under an open PiP window, which closes on the
  // track's "ended" (pip-stream.ts); stop() alone fires none.
  const releasePip = (closeWindow = false): void => {
    const tracks = pip?.stream.getTracks() ?? [];
    pip = null;
    for (const track of tracks) {
      track.stop();
      if (closeWindow) {
        track.dispatchEvent(new Event("ended"));
      }
    }
  };

  const stop = (): void => {
    if (stopped) {
      return;
    }
    stopped = true;
    offEvents();
    if (watching) {
      void screenEngineService.unwatch({ shareId });
    }
    releasePip(true);
    overlay.stop();
    stopSession();
    audio.close();
    loop.close();
    wrapper.remove();
    listeners.clear();
  };

  return {
    shareId,
    mount: (next, videoClassName) => {
      video.className = videoClassName;
      next.appendChild(wrapper);
      host = next;
      void video.play().catch(() => undefined);
      return () => {
        // Another tile may have taken it meanwhile.
        if (host === next && !stopped) {
          host = null;
          park().appendChild(wrapper);
          void video.play().catch(() => undefined);
        }
      };
    },
    hasPicture: () => video.videoWidth > 0,
    onChange: (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    setAudio: (next) => {
      audio.setVolume(next.volumePercent, next.muted, next.masterPercent);
      loop.setSinkId(next.sinkId);
    },
    pipStream: () => {
      releasePip();
      const canvas = document.createElement("canvas");
      const ctx = canvas.getContext("2d");
      const stream = canvas.captureStream();
      if (ctx) {
        pip = { canvas, ctx, stream };
        drawPip(video, video.videoWidth, video.videoHeight);
      }
      return { stream, release: () => releasePip() };
    },
    silenceFilled: () => audio.stats.silenceFilled,
    stop,
  };
}
