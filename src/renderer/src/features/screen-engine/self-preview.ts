import { useSyncExternalStore } from "react";
import { screenEngineService } from "@/features/screen-share";
import type { EngineFrame } from "./frame-source";
import { subscribe } from "./frame-source";
import { onWindowShownChange, windowShown } from "./window-shown";

// The sharer's own picture of an engine share (F7.5b), as a LiveKit sharer
// sees theirs in the own screen tile. The engine scales the captured picture on
// the GPU and sends it raw (NV12) over the frame channel, never over the
// network; this page draws it on a canvas. It runs only while something shows
// it (the own tile, its fullscreen, or PiP) and the window is on screen, at the
// shown size: selfPreview on/off and the box go to the engine, coalesced.
//
// Like a watch's video (ekran-watch.ts), the canvas belongs to this module, is
// lent to whichever tile shows the share and parked off-screen between tiles,
// where it keeps drawing for a PiP window. No cursor is drawn in: the sharer
// sees their real one.

/** The largest box asked for; the engine never sends more. */
export const SELF_PREVIEW_MAX_WIDTH = 1280;
export const SELF_PREVIEW_MAX_HEIGHT = 720;
/** A size or on/off change goes out this long after the first of a burst. */
export const SELF_PREVIEW_COALESCE_MS = 150;

export interface SelfPreview {
  readonly shareId: string;
  /** Puts the picture into `host`; returns the function that takes it back out. */
  mount: (host: HTMLElement, videoClassName: string) => () => void;
  /** Whether a picture has been drawn. */
  hasPicture: () => boolean;
  onChange: (listener: () => void) => () => void;
  /** The picture for a PiP window; release() lets it go. */
  pipStream: () => { stream: MediaStream; release: () => void };
  /**
   * The tile's rule for an own preview nobody looks at (the window shown but
   * not focused, lobby-participant-tile.tsx previewSuspended): no pictures,
   * the last one stays. A PiP window keeps it on.
   */
  setSuspended: (suspended: boolean) => void;
  stop: () => void;
}

export interface SelfPreviewDeps {
  /** Resolves whether the engine took it; a refused one is sent again on the next change. */
  send?: (payload: { shareId: string; on: boolean; maxWidth: number; maxHeight: number }) => Promise<boolean>;
  subscribe?: (shareId: string, onFrame: (frame: EngineFrame) => void) => () => void;
  /** Tests pass a fake clock. */
  setTimer?: (fn: () => void, ms: number) => unknown;
  clearTimer?: (handle: unknown) => void;
  createFrame?: (data: Uint8Array, init: VideoFrameBufferInit) => VideoFrame;
}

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

/** The NV12 picture of a preview frame, or null for one this page cannot trust. */
const readPicture = (data: ArrayBuffer): { width: number; height: number; pixels: Uint8Array } | null => {
  if (data.byteLength < 4) {
    return null;
  }
  const view = new DataView(data);
  const width = view.getUint16(0, true);
  const height = view.getUint16(2, true);
  const valid =
    width > 0 &&
    height > 0 &&
    width % 2 === 0 &&
    height % 2 === 0 &&
    width <= SELF_PREVIEW_MAX_WIDTH &&
    height <= SELF_PREVIEW_MAX_HEIGHT &&
    data.byteLength === 4 + (width * height * 3) / 2;
  return valid ? { width, height, pixels: new Uint8Array(data, 4) } : null;
};

// The engine clamps the box to 16 at least; asking under that only wastes a round trip.
const side = (v: number): number => Math.max(16, Math.round(v));

export function startSelfPreview(shareId: string, deps: SelfPreviewDeps = {}): SelfPreview {
  const send =
    deps.send ?? ((payload) => screenEngineService.selfPreview(payload).then((result) => result.ok));
  const subscribeFrames = deps.subscribe ?? subscribe;
  const setTimer = deps.setTimer ?? ((fn, ms) => setTimeout(fn, ms));
  const clearTimer = deps.clearTimer ?? ((handle) => clearTimeout(handle as ReturnType<typeof setTimeout>));
  const createFrame = deps.createFrame ?? ((data, init) => new VideoFrame(data, init));

  const canvas = document.createElement("canvas");
  const ctx = canvas.getContext("2d");
  park().appendChild(canvas);

  let stopped = false;
  let drawn = false;
  let suspended = false;
  let host: HTMLElement | null = null;
  const listeners = new Set<() => void>();
  const changed = (): void => {
    for (const listener of [...listeners]) {
      listener();
    }
  };

  const draw = (frame: EngineFrame): void => {
    if (stopped || frame.codec !== "nv12" || !ctx) {
      return;
    }
    const picture = readPicture(frame.data);
    if (!picture) {
      return;
    }
    const { width, height, pixels } = picture;
    let vf: VideoFrame | null = null;
    try {
      vf = createFrame(pixels, { format: "NV12", codedWidth: width, codedHeight: height, timestamp: frame.ptsUs });
      if (canvas.width !== width || canvas.height !== height) {
        canvas.width = width;
        canvas.height = height;
      }
      ctx.drawImage(vf, 0, 0, width, height);
    } catch {
      // A picture the platform refuses is skipped; the next one replaces it.
      return;
    } finally {
      vf?.close();
    }
    if (!drawn) {
      drawn = true;
      changed();
    }
  };

  // The PiP window, found by its stream like a watch's (ekran-watch.ts).
  let pip: MediaStream | null = null;
  let pipWindow: (EventTarget & { width: number; height: number }) | null = null;

  // What the engine was told last, and the pending coalesced update.
  // null: the last command failed, so the next change sends whatever is wanted then.
  let sent: { on: boolean; maxWidth: number; maxHeight: number } | null = { on: false, maxWidth: 0, maxHeight: 0 };
  let pending: unknown = null;
  let unsubscribe: (() => void) | null = null;

  const wanted = (): { on: boolean; maxWidth: number; maxHeight: number } => {
    const dpr = window.devicePixelRatio || 1;
    const size = pipWindow
      ? { w: pipWindow.width, h: pipWindow.height }
      : host
        ? { w: host.clientWidth, h: host.clientHeight }
        : null;
    // A PiP window stays on screen while the app window is minimised or in the tray.
    if (stopped || !size || (!pipWindow && (!windowShown() || suspended))) {
      return { on: false, maxWidth: 0, maxHeight: 0 };
    }
    return {
      on: true,
      maxWidth: Math.min(SELF_PREVIEW_MAX_WIDTH, side(size.w * dpr)),
      maxHeight: Math.min(SELF_PREVIEW_MAX_HEIGHT, side(size.h * dpr)),
    };
  };

  const flush = (): void => {
    pending = null;
    if (stopped) {
      return;
    }
    const next = wanted();
    if (next.on) {
      unsubscribe ??= subscribeFrames(shareId, draw);
    }
    const same =
      sent !== null &&
      next.on === sent.on &&
      (!next.on || (next.maxWidth === sent.maxWidth && next.maxHeight === sent.maxHeight));
    if (!same) {
      sent = next;
      void send({ shareId, ...next }).then(
        (ok) => !ok && sent === next && (sent = null),
        () => sent === next && (sent = null),
      );
    }
    if (!next.on && unsubscribe) {
      unsubscribe();
      unsubscribe = null;
    }
  };
  const sync = (): void => {
    if (!stopped && pending === null) {
      pending = setTimer(flush, SELF_PREVIEW_COALESCE_MS);
    }
  };

  const resize = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(sync);
  // Another monitor's scale without a resize: the box in device pixels changes.
  let dprQuery: MediaQueryList | null = null;
  const onDpr = (): void => {
    watchDpr();
    sync();
  };
  const watchDpr = (): void => {
    dprQuery?.removeEventListener("change", onDpr);
    dprQuery = typeof matchMedia === "function" ? matchMedia(`(resolution: ${window.devicePixelRatio}dppx)`) : null;
    dprQuery?.addEventListener("change", onDpr);
  };
  watchDpr();
  const offShown = onWindowShownChange(sync);
  const onPipResize = (): void => sync();
  const onEnterPip = (event: Event): void => {
    const target = event.target as HTMLVideoElement | null;
    if (!pip || target?.srcObject !== pip) {
      return;
    }
    pipWindow?.removeEventListener("resize", onPipResize);
    pipWindow = (event as Event & { pictureInPictureWindow: EventTarget & { width: number; height: number } })
      .pictureInPictureWindow;
    pipWindow.addEventListener("resize", onPipResize);
    sync();
  };
  document.addEventListener("enterpictureinpicture", onEnterPip, true);
  document.addEventListener("fullscreenchange", sync);

  const releasePip = (closeWindow = false): void => {
    const tracks = pip?.getTracks() ?? [];
    pip = null;
    if (pipWindow) {
      pipWindow.removeEventListener("resize", onPipResize);
      pipWindow = null;
      sync();
    }
    for (const track of tracks) {
      track.stop();
      if (closeWindow) {
        // pip-stream.ts closes the window on the track's "ended"; stop() fires none.
        track.dispatchEvent(new Event("ended"));
      }
    }
  };

  const stop = (): void => {
    if (stopped) {
      return;
    }
    stopped = true;
    // No "off": the share is over or going, and its end stops the preview in the engine.
    if (pending !== null) {
      clearTimer(pending);
      pending = null;
    }
    unsubscribe?.();
    unsubscribe = null;
    resize?.disconnect();
    dprQuery?.removeEventListener("change", onDpr);
    offShown();
    document.removeEventListener("enterpictureinpicture", onEnterPip, true);
    document.removeEventListener("fullscreenchange", sync);
    releasePip(true);
    canvas.remove();
    listeners.clear();
  };

  return {
    shareId,
    mount: (next, videoClassName) => {
      canvas.className = videoClassName;
      next.appendChild(canvas);
      host = next;
      resize?.observe(next);
      sync();
      return () => {
        resize?.unobserve(next);
        // Another tile may have taken it meanwhile.
        if (host === next && !stopped) {
          host = null;
          park().appendChild(canvas);
          sync();
        }
      };
    },
    hasPicture: () => drawn,
    setSuspended: (next) => {
      if (next !== suspended) {
        suspended = next;
        sync();
      }
    },
    onChange: (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    pipStream: () => {
      releasePip();
      pip = canvas.captureStream();
      // The stream gives no frame until the next draw, and a still screen
      // sends none: the last picture drawn again gives the PiP window its first.
      if (ctx && drawn) {
        ctx.drawImage(canvas, 0, 0);
      }
      const stream = pip;
      return { stream, release: () => (pip === stream ? releasePip() : undefined) };
    },
    stop,
  };
}

// The one own engine share of this window, set by the share controls.
let current: SelfPreview | null = null;
const storeListeners = new Set<() => void>();
const subscribeStore = (listener: () => void): (() => void) => {
  storeListeners.add(listener);
  return () => storeListeners.delete(listener);
};
const noChange = (): (() => void) => () => undefined;

/** The own engine share started (its id) or ended (null). */
export const setOwnEkranShare = (shareId: string | null): void => {
  if ((current?.shareId ?? null) === shareId) {
    return;
  }
  current?.stop();
  current = shareId ? startSelfPreview(shareId) : null;
  for (const listener of [...storeListeners]) {
    listener();
  }
};

/** The own engine share's preview while `wanted`, else null. */
export const useSelfPreview = (wanted: boolean): SelfPreview | null =>
  useSyncExternalStore(subscribeStore, () => (wanted ? current : null));

/** Whether the preview has drawn its first picture. */
export const useSelfPreviewPicture = (preview: SelfPreview | null): boolean =>
  useSyncExternalStore(preview?.onChange ?? noChange, () => preview?.hasPicture() ?? false);
