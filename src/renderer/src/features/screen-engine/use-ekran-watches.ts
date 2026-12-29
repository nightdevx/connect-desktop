import { useEffect, useRef, useSyncExternalStore } from "react";
import { screenEngineService } from "@/features/screen-share";
import { mediaDiagnostics } from "@/services/media-diagnostics";
import { startEkranWatch, type EkranWatch } from "./ekran-watch";
import { cursorStats } from "./viewer/cursor-overlay";

// Which engine shares this viewer watches (F7.5). The shell says what it wants
// (useEkranWatches); tiles find the share's picture by its id (useEkranWatch).

const watches = new Map<string, EkranWatch>();
const listeners = new Set<() => void>();
const publish = (): void => {
  for (const listener of [...listeners]) {
    listener();
  }
};
const subscribeWatches = (listener: () => void): (() => void) => {
  listeners.add(listener);
  return () => listeners.delete(listener);
};
const noChange = (): (() => void) => () => undefined;

/** The running watch of `shareId`, or null. */
export const useEkranWatch = (shareId: string | null | undefined): EkranWatch | null =>
  useSyncExternalStore(subscribeWatches, () => (shareId ? (watches.get(shareId) ?? null) : null));

/** Whether the watch's first picture has arrived. */
export const useEkranPicture = (watch: EkranWatch | null): boolean =>
  useSyncExternalStore(watch?.onChange ?? noChange, () => watch?.hasPicture() ?? false);

export interface EkranWatchTarget {
  userId: string;
  shareId: string;
  /** The per-share screen audio control, 0–200, and its mute. */
  volumePercent: number;
  muted: boolean;
}

export interface UseEkranWatchesParams {
  /** The room on stage: a lobby id, or `call_<id>` for a 1:1 call. */
  roomId: string | null;
  /** The engine shares this viewer has chosen to watch. */
  targets: EkranWatchTarget[];
  deafened: boolean;
  masterPercent: number;
  sinkId: string;
  /** The call's frame key, base64. */
  callFrameKey: () => string | null;
  /** The watch could not go on; the viewer is offered "watch" again. */
  onWatchFailed: (userId: string) => void;
}

const CALL_PREFIX = "call_";

export function useEkranWatches(params: UseEkranWatchesParams): void {
  const latest = useRef(params);
  // First of this hook's effects, so the ones below read this render's values.
  useEffect(() => {
    latest.current = params;
  });

  const applyAudio = (): void => {
    const { targets, deafened, masterPercent, sinkId } = latest.current;
    for (const target of targets) {
      watches.get(target.shareId)?.setAudio({
        volumePercent: target.volumePercent,
        muted: target.muted || deafened,
        masterPercent,
        sinkId,
      });
    }
  };

  const { roomId, targets } = params;
  const wanted = roomId ? targets.map((target) => `${target.userId}:${target.shareId}`).sort().join(",") : "";
  useEffect(() => {
    const room = latest.current.roomId;
    const byShare = new Map(
      room ? latest.current.targets.map((target) => [target.shareId, target.userId] as const) : [],
    );
    for (const [shareId, watch] of watches) {
      if (!byShare.has(shareId)) {
        watches.delete(shareId);
        watch.stop();
      }
    }
    for (const [shareId, userId] of byShare) {
      if (!room || watches.has(shareId)) {
        continue;
      }
      const isCall = room.startsWith(CALL_PREFIX);
      const e2eeKey = isCall ? latest.current.callFrameKey() : null;
      if (isCall && !e2eeKey) {
        latest.current.onWatchFailed(userId);
        continue;
      }
      const watch = startEkranWatch({
        shareId,
        room: isCall ? { kind: "call", id: room.slice(CALL_PREFIX.length) } : { kind: "lobby", id: room },
        e2eeKey,
        onEnded: (reason) => {
          if (watches.get(shareId) === watch) {
            watches.delete(shareId);
            publish();
          }
          // The share itself ended: the roster drops it, and a new share is watched as before.
          if (reason !== "serverEnded") {
            latest.current.onWatchFailed(userId);
          }
        },
      });
      watches.set(shareId, watch);
    }
    applyAudio();
    publish();
  }, [wanted]);

  useEffect(applyAudio, [params.targets, params.deafened, params.masterPercent, params.sinkId]);

  // The engine's stats go to the media diagnostics, each watch row with what
  // only this page counts.
  useEffect(
    () =>
      screenEngineService.onEvent((event) => {
        if (event.type !== "stats") {
          return;
        }
        const rows = event.watches.map((row) => ({
          ...row,
          cursorBadMessages: cursorStats.badMessages,
          cursorEvictedShapes: cursorStats.evictedShapes,
          silenceFilled: typeof row.shareId === "string" ? watches.get(row.shareId)?.silenceFilled() : undefined,
          // A total in the engine's row; the summary adds up the periods takeViewStats() makes of it.
          recoveryRequests: undefined,
          ...(typeof row.shareId === "string"
            ? watches.get(row.shareId)?.takeViewStats(row.recoveryRequests)
            : undefined),
        }));
        mediaDiagnostics.recordEkranStats(event.shares, rows);
      }),
    [],
  );

  useEffect(
    () => () => {
      for (const watch of watches.values()) {
        watch.stop();
      }
      watches.clear();
      publish();
    },
    [],
  );
}
