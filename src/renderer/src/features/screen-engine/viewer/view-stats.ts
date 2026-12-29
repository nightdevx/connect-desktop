// What a watch measures about the pictures it showed, for the media diagnostics.

/** Pictures further apart than this by their own timestamps are a still screen (the engine samples one every 200 ms), not a frame interval. */
export const STILL_GAP_US = 100_000;

export interface ViewStatsRow {
  /** Means over the period since the last take(). */
  decodeMs?: number;
  frameIntervalMs?: number;
  /** Totals since the watch began. */
  freezes?: number;
  freezeMs?: number;
}

export interface ViewStats {
  decodeTime: (ms: number) => void;
  /** Pictures stopped; `lostPtsUs` is the first one that will not be shown, when known. */
  freeze: (lostPtsUs?: number) => void;
  /** A picture is on its way to the screen. */
  picture: (ptsUs: number) => void;
  /** A figure nothing was measured for is left out. */
  take: () => ViewStatsRow;
}

export function createViewStats(now: () => number = () => performance.now()): ViewStats {
  let last: { ptsUs: number; atMs: number } | null = null;
  let frozen: { lostPtsUs: number | undefined } | null = null;
  let freezes = 0;
  // Freeze time: how much later than its timestamp says the picture after a freeze came.
  let freezeMs = 0;
  let decodes: number[] = [];
  let intervals: number[] = [];
  const mean = (samples: number[]): number =>
    Math.round((samples.reduce((sum, ms) => sum + ms, 0) / samples.length) * 10) / 10;

  return {
    decodeTime: (ms) => void decodes.push(ms),
    freeze: (lostPtsUs) => {
      // Before the first picture the viewer sees loading, not a freeze.
      if (last && !frozen) {
        frozen = { lostPtsUs };
        freezes += 1;
      }
    },
    picture: (ptsUs) => {
      const atMs = now();
      if (last) {
        const gapUs = ptsUs - last.ptsUs;
        // Pictures decoded before the lost one are still shown after freeze().
        if (frozen && (ptsUs >= (frozen.lostPtsUs ?? ptsUs) || gapUs < 0)) {
          const dueGapMs = Math.max(0, (frozen.lostPtsUs ?? ptsUs) - last.ptsUs) / 1000;
          freezeMs += Math.max(0, atMs - last.atMs - dueGapMs);
          frozen = null;
        } else if (gapUs > 0 && gapUs <= STILL_GAP_US) {
          intervals.push(atMs - last.atMs);
        }
      }
      last = { ptsUs, atMs };
    },
    take: () => {
      const row: ViewStatsRow = {
        ...(decodes.length > 0 && { decodeMs: mean(decodes) }),
        ...(intervals.length > 0 && { frameIntervalMs: mean(intervals) }),
        ...(last && { freezes, freezeMs: Math.round(freezeMs) }),
      };
      decodes = [];
      intervals = [];
      return row;
    },
  };
}
