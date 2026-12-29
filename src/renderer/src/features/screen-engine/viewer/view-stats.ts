// What a watch measures about the pictures it showed, for the media diagnostics.

/** Pictures further apart than this by their own timestamps are a still screen (the engine samples one every 200 ms), not a frame interval. */
export const STILL_GAP_US = 100_000;

/** Everything is over the period since the last take(). */
export interface ViewStatsRow {
  /** Means. */
  decodeMs?: number;
  frameIntervalMs?: number;
  /** Decoder freezes only: a stop after packet loss looks like a still screen here. */
  freezes?: number;
  freezeMs?: number;
  /** The engine's requests for a key or recovery frame, packet loss included. */
  recoveryRequests?: number;
}

export interface ViewStats {
  decodeTime: (ms: number) => void;
  /** Pictures stopped; `lostPtsUs` is the first one that will not be shown, when known. */
  freeze: (lostPtsUs?: number) => void;
  /** A picture is on its way to the screen. */
  picture: (ptsUs: number) => void;
  /** `recoveryRequests` is the engine's count since the watch began. A figure nothing was measured for is left out. */
  take: (recoveryRequests?: unknown) => ViewStatsRow;
}

export function createViewStats(now: () => number = () => performance.now()): ViewStats {
  let last: { ptsUs: number; atMs: number } | null = null;
  let frozen: { lostPtsUs: number | undefined; atMs: number } | null = null;
  let freezes = 0;
  let freezeMs = 0;
  // What take() already gave out of the freeze time and the engine's count.
  let takenMs = 0;
  let takenRequests = 0;
  let decodes: number[] = [];
  let intervals: number[] = [];
  const mean = (samples: number[]): number =>
    Math.round((samples.reduce((sum, ms) => sum + ms, 0) / samples.length) * 10) / 10;
  // How long the picture on screen has stood since the lost one was due (unknown: since the freeze).
  const standingMs = (atMs: number): number => {
    if (!last || !frozen) {
      return 0;
    }
    const dueMs =
      frozen.lostPtsUs === undefined
        ? frozen.atMs
        : last.atMs + Math.max(0, frozen.lostPtsUs - last.ptsUs) / 1000;
    return Math.max(0, atMs - dueMs);
  };

  return {
    decodeTime: (ms) => void decodes.push(ms),
    freeze: (lostPtsUs) => {
      // Before the first picture the viewer sees loading, not a freeze.
      if (last && !frozen) {
        frozen = { lostPtsUs, atMs: now() };
        freezes += 1;
      }
    },
    picture: (ptsUs) => {
      const atMs = now();
      if (last) {
        const gapUs = ptsUs - last.ptsUs;
        if (frozen && (ptsUs >= (frozen.lostPtsUs ?? ptsUs) || gapUs < 0)) {
          freezeMs += standingMs(atMs);
          frozen = null;
        } else if (frozen) {
          // Decoded before the lost one, still shown; a decoder that hung hands it over late.
          freezeMs += Math.max(0, atMs - last.atMs - gapUs / 1000);
        } else if (gapUs > 0 && gapUs <= STILL_GAP_US) {
          intervals.push(atMs - last.atMs);
        }
      }
      last = { ptsUs, atMs };
    },
    take: (recoveryRequests) => {
      const totalMs = Math.round(freezeMs + standingMs(now()));
      const row: ViewStatsRow = {
        ...(decodes.length > 0 && { decodeMs: mean(decodes) }),
        ...(intervals.length > 0 && { frameIntervalMs: mean(intervals) }),
        ...(last && { freezes, freezeMs: totalMs - takenMs }),
      };
      if (typeof recoveryRequests === "number") {
        // Lower than before: the engine restarted and counts from 0 again.
        row.recoveryRequests = recoveryRequests - (recoveryRequests < takenRequests ? 0 : takenRequests);
        takenRequests = recoveryRequests;
      }
      decodes = [];
      intervals = [];
      freezes = 0;
      takenMs = totalMs;
      return row;
    },
  };
}
