// Pure rules for stream previews, kept apart from React so a script can test them.

import type { EngineEvent } from "@shared/screen-engine-protocol";

// The server drops a preview after 2 minutes; an unchanged frame is re-sent
// well inside that so a still, live share keeps its preview.
const RESEND_UNCHANGED_AFTER_MS = 60_000;

/** Polls `load` every `intervalMs` while visible; fetches at once when shown again. */
export const startPreviewPoll = ({
  load,
  isHidden,
  onVisibilityChange,
  intervalMs,
}: {
  load: () => void;
  isHidden: () => boolean;
  onVisibilityChange: (callback: () => void) => () => void;
  intervalMs: number;
}): (() => void) => {
  if (!isHidden()) {
    load();
  }
  const timer = setInterval(() => {
    if (!isHidden()) {
      load();
    }
  }, intervalMs);
  const unsubscribe = onVisibilityChange(() => {
    if (!isHidden()) {
      load();
    }
  });
  return () => {
    clearInterval(timer);
    unsubscribe();
  };
};

export const shouldPostPreview = (
  image: string,
  last: { image: string; atMs: number } | null,
  nowMs: number,
): boolean => last === null || last.image !== image || nowMs - last.atMs >= RESEND_UNCHANGED_AFTER_MS;

/**
 * Posts the screen engine's preview JPEGs of the own share through the same
 * endpoint and the same unchanged-frame rule as a LiveKit share. The engine
 * sets the cadence (about every 20 s, room shares only). `target` names the
 * running engine share and its room, or null (none, or a call room). Returns
 * the unsubscribe.
 */
export const followEnginePreviews = (
  onEvent: (listener: (event: EngineEvent) => void) => () => void,
  target: () => { shareId: string; lobbyId: string } | null,
  post: (payload: { lobbyId: string; image: string }) => Promise<{ ok: boolean }>,
  now: () => number = Date.now,
): (() => void) => {
  let last: { shareId: string; image: string; atMs: number } | null = null;
  return onEvent((event) => {
    const share = target();
    if (event.type !== "preview" || !share || event.shareId !== share.shareId) {
      return;
    }
    const image = `data:image/jpeg;base64,${event.jpeg}`;
    if (!shouldPostPreview(image, last?.shareId === share.shareId ? last : null, now())) {
      return;
    }
    // A refusal only means no preview this time, as for a LiveKit share.
    void post({ lobbyId: share.lobbyId, image })
      .then((result) => {
        if (result.ok) {
          last = { shareId: share.shareId, image, atMs: now() };
        }
      })
      .catch(() => undefined);
  });
};
