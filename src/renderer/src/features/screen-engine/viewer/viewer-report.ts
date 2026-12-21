import type { Viewport } from "@shared/screen-engine-protocol";

/** A viewport change goes out this soon after the first of a burst (a window resize is many). */
export const VIEWPORT_COALESCE_MS = 150;
/** Decode time, drops and freezes go out as one aggregate this often. */
export const REPORT_INTERVAL_MS = 1000;

const MAX_SAMPLES = 600;

export interface ViewerReportPayload {
  viewport: Viewport;
  decodeMsP95: number;
  droppedFrames: number;
  freezes: number;
}

export interface ViewerReporterDeps {
  readViewport: () => Viewport;
  send: (payload: ViewerReportPayload) => unknown;
  /** Tests pass a fake clock. */
  setTimer?: (fn: () => void, ms: number) => unknown;
  clearTimer?: (handle: unknown) => void;
}

export interface ViewerReporter {
  /** The video's size, fullscreen, PiP or refresh rate changed. */
  viewportChanged: () => void;
  decodeTime: (ms: number) => void;
  drop: () => void;
  freeze: () => void;
  stop: () => void;
}

/**
 * Collects what the viewer page knows for the engine (F5.6). A report carries the
 * figures since the previous one, not cumulative; a viewport change sends one early,
 * coalesced, so a resize does not flood the IPC.
 */
export function createViewerReporter(deps: ViewerReporterDeps): ViewerReporter {
  const setTimer = deps.setTimer ?? ((fn, ms) => setTimeout(fn, ms));
  const clearTimer = deps.clearTimer ?? ((handle) => clearTimeout(handle as ReturnType<typeof setTimeout>));
  let decodeMs: number[] = [];
  let dropped = 0;
  let freezes = 0;
  let periodic: unknown;
  let coalesce: unknown = null;
  let stopped = false;

  const flush = (): void => {
    clearTimer(periodic);
    if (coalesce !== null) {
      clearTimer(coalesce);
      coalesce = null;
    }
    const sorted = decodeMs.sort((a, b) => a - b);
    const p95 = sorted.length ? sorted[Math.ceil(sorted.length * 0.95) - 1] : 0;
    const payload = { viewport: deps.readViewport(), decodeMsP95: p95, droppedFrames: dropped, freezes };
    decodeMs = [];
    dropped = 0;
    freezes = 0;
    deps.send(payload);
    periodic = setTimer(flush, REPORT_INTERVAL_MS);
  };
  periodic = setTimer(flush, REPORT_INTERVAL_MS);

  return {
    viewportChanged: () => {
      if (!stopped && coalesce === null) {
        coalesce = setTimer(flush, VIEWPORT_COALESCE_MS);
      }
    },
    // Bounded: a second at 240 FPS fits; beyond that the newest are not sampled.
    decodeTime: (ms) => void (decodeMs.length < MAX_SAMPLES && decodeMs.push(ms)),
    drop: () => void (dropped += 1),
    freeze: () => void (freezes += 1),
    stop: () => {
      stopped = true;
      clearTimer(periodic);
      if (coalesce !== null) {
        clearTimer(coalesce);
      }
    },
  };
}
