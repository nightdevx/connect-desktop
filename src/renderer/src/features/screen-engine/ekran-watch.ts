import { screenEngineService } from "@/features/screen-share";
import type { EngineEndReason, Viewport } from "@shared/screen-engine-protocol";
import { onFrameChannelFailed, subscribe } from "./frame-source";
import { openAudioLoop } from "./viewer/audio-loop";
import { decodeCaps } from "./viewer/codecs";
import { placeCursor } from "./viewer/cursor-map";
import { startCursorOverlay } from "./viewer/cursor-overlay";
import { ScreenAudio } from "./viewer/screen-audio";
import { createViewStats, type ViewStatsRow } from "./viewer/view-stats";
import { startViewerSession } from "./viewer/viewer-session";
import { watchViewport } from "./viewer/viewer-viewport";
import { onWindowShownChange, windowShown } from "./window-shown";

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
  /** Figures of the shown pictures since the last call; `recoveryRequests` as the engine's row gives it. */
  takeViewStats: (recoveryRequests?: unknown) => ViewStatsRow;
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

/**
 * Nothing shows the picture (no tile, fullscreen or PiP, or the window is
 * hidden): the smallest viewport the bridge takes, so the server sends its
 * smallest and slowest layer. The sound is not layered and plays on.
 */
const UNSEEN_VIEWPORT = { w: 0, h: 0, fullscreen: false, pip: false, refreshHz: 1 } as const;

/** How long a new watch of a share waits for the end of its previous watch (the engine's close grace is 500 ms). */
export const PREVIOUS_WATCH_WAIT_MS = 2_000;

// Shares whose watch was just unwatched, until the engine says it ended. A
// watch of the same share sent before that would be refused as "already
// watching", and that ended would end it (here and in main's live watches).
const closing = new Map<string, Promise<void>>();
const awaitEnd = (shareId: string): void => {
  const done = new Promise<void>((resolve) => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const off = screenEngineService.onEvent((event) => {
      if (event.type === "watchState" && event.shareId === shareId && event.state === "ended") {
        finish();
      }
    });
    const finish = (): void => {
      clearTimeout(timer);
      off();
      resolve();
    };
    timer = setTimeout(finish, PREVIOUS_WATCH_WAIT_MS);
  });
  closing.set(shareId, done);
  void done.then(() => {
    if (closing.get(shareId) === done) {
      closing.delete(shareId);
    }
  });
};

// Each watch command's id: the engine puts it on that watch's events and
// errors, so a late end of an earlier watch of the same share is told apart.
let watchCount = 0;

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

  // What the viewer reports say about where the picture is shown. The PiP
  // window shows a canvas copy (pipStream), never this video, so the window
  // is found by its source and its size is reported instead.
  let pipWindow: (EventTarget & { width: number; height: number }) | null = null;
  let viewportChanged = (): void => undefined;
  const onPipResize = (): void => viewportChanged();
  const onEnterPip = (event: Event): void => {
    const target = event.target as HTMLVideoElement | null;
    if (!pip || target?.srcObject !== pip.stream) {
      return;
    }
    pipWindow?.removeEventListener("resize", onPipResize);
    pipWindow = (event as Event & { pictureInPictureWindow: EventTarget & { width: number; height: number } })
      .pictureInPictureWindow;
    pipWindow.addEventListener("resize", onPipResize);
    viewportChanged();
  };
  const leavePipWindow = (): void => {
    if (pipWindow) {
      pipWindow.removeEventListener("resize", onPipResize);
      pipWindow = null;
      viewportChanged();
    }
  };
  // Minimised or in the tray too, which the page's own visibility misses.
  const offShown = onWindowShownChange(() => viewportChanged());
  document.addEventListener("enterpictureinpicture", onEnterPip, true);
  const shownViewport = (viewport: Viewport): Viewport => {
    if (pipWindow) {
      return { ...viewport, w: Math.round(pipWindow.width), h: Math.round(pipWindow.height), fullscreen: false, pip: true };
    }
    // Parked with a picture: no tile shows it (a waiting tile mounts it on the first picture).
    if (!windowShown() || (host === null && video.videoWidth > 0)) {
      return { ...viewport, ...UNSEEN_VIEWPORT };
    }
    return viewport;
  };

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
  const viewStats = createViewStats();
  const stopSession = startViewerSession(shareId, video, {
    subscribe,
    decodeCaps,
    sendDecodeFailed: screenEngineService.decodeFailed,
    sendDecodeCaps: screenEngineService.decodeCaps,
    sendViewerReport: screenEngineService.viewerReport,
    audio,
    viewStats,
    onPicture: (picture) => drawPip(picture, picture.displayWidth, picture.displayHeight),
    watchViewport: (target, onChange) => {
      const inner = watchViewport(target, onChange);
      viewportChanged = onChange;
      return { read: () => shownViewport(inner.read()), stop: inner.stop };
    },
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
  // An engine crash ends every watch (main says "restarting", then ends it with
  // reason internal): the watch is sent again once, with a fresh ticket, on the
  // restarted engine, and the picture comes back on the same tile (F7.1).
  let crashed = false;
  const offHealth = screenEngineService.onHealth((health) => {
    crashed = health === "restarting";
  });
  // A frame channel the page cannot open (a refused handshake, no channel)
  // would leave the tile loading for ever.
  const offChannel = onFrameChannelFailed(() => end("internal"));
  // Only once this watch was sent, and only its own: an end before that, or
  // one with another watch's id, is an earlier watch's. Main's crash end has no id.
  let commandId: string | null = null;
  const offEvents = screenEngineService.onEvent((event) => {
    if (!watching) {
      return;
    }
    if (event.type === "error") {
      if (event.id === commandId) {
        watching = false;
        end("refused");
      }
      return;
    }
    if (
      event.type !== "watchState" ||
      event.shareId !== shareId ||
      event.state !== "ended" ||
      (event.id !== undefined && event.id !== commandId)
    ) {
      return;
    }
    watching = false;
    if (event.reason === "internal" && crashed) {
      crashed = false;
      void begin();
      return;
    }
    end(event.reason ?? "internal");
  });

  // The frame subscriber above is already there when the first key frame comes.
  const begin = async (): Promise<void> => {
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
    await closing.get(shareId);
    if (stopped) {
      return;
    }
    watching = true;
    commandId = `watch-${++watchCount}`;
    const sent = await screenEngineService.watch({
      id: commandId,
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
  };
  void begin();

  // closeWindow: the watch ends under an open PiP window, which closes on the
  // track's "ended" (pip-stream.ts); stop() alone fires none.
  const releasePip = (closeWindow = false): void => {
    const tracks = pip?.stream.getTracks() ?? [];
    pip = null;
    leavePipWindow();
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
    offHealth();
    offChannel();
    document.removeEventListener("enterpictureinpicture", onEnterPip, true);
    offShown();
    if (watching) {
      awaitEnd(shareId);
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
      viewportChanged();
      return () => {
        // Another tile may have taken it meanwhile.
        if (host === next && !stopped) {
          host = null;
          park().appendChild(wrapper);
          void video.play().catch(() => undefined);
          viewportChanged();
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
    takeViewStats: viewStats.take,
    stop,
  };
}
