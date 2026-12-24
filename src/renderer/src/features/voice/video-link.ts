// When a room whose voice is not LiveKit's needs LiveKit all the same: while
// somebody's camera or an old-style screen share is on. Only the timing is
// here; voice-switch.ts knows what is wanted and does the connecting.

/** How long the connection waits for the next camera after the last one. */
export const VIDEO_LINK_IDLE_MS = 60_000;
const RETRY_DELAYS_MS = [1_000, 2_000, 5_000, 15_000];

export interface VideoLinkDeps {
  open: (roomId: string) => Promise<void>;
  close: (roomId: string) => Promise<void>;
  /** Connected, or being restored by LiveKit itself. */
  isOpen: (roomId: string) => boolean;
}

export interface VideoLink {
  /** This room may need video from now on. */
  enter: (roomId: string) => void;
  /** Stops deciding for the room; whatever is open is the caller's to close. */
  leave: () => void;
  setWanted: (wanted: boolean) => void;
  /** Connects now if need be. Rejects when that failed, not when the room was left meanwhile. */
  ensure: () => Promise<void>;
  /** The connection was lost for good. */
  dropped: () => void;
}

export const createVideoLink = ({ open, close, isOpen }: VideoLinkDeps): VideoLink => {
  let room: string | null = null;
  let wanted = false;
  let failures = 0;
  let opening: Promise<void> | null = null;
  // One timer: closing after the last camera, or trying again while wanted.
  let timer: ReturnType<typeof setTimeout> | undefined;

  const ensure = (): Promise<void> => {
    clearTimeout(timer);
    if (opening) {
      return opening;
    }
    const target = room;
    if (target === null || isOpen(target)) {
      return Promise.resolve();
    }
    const attempt: Promise<void> = open(target)
      .then(
        () => {
          failures = 0;
        },
        (error: unknown) => {
          if (opening === attempt) {
            throw error;
          }
        },
      )
      .finally(() => {
        if (opening === attempt) {
          opening = null;
        }
      });
    opening = attempt;
    return attempt;
  };

  const keepOpen = (): void => {
    void ensure().catch(retry);
  };

  const retry = (): void => {
    clearTimeout(timer);
    if (!wanted || room === null) {
      return;
    }
    const delay = RETRY_DELAYS_MS[Math.min(failures, RETRY_DELAYS_MS.length - 1)];
    failures += 1;
    timer = setTimeout(keepOpen, delay);
  };

  const leave = (): void => {
    clearTimeout(timer);
    room = null;
    wanted = false;
    failures = 0;
    opening = null;
  };

  return {
    enter: (roomId) => {
      if (room !== roomId) {
        leave();
        room = roomId;
      }
    },
    leave,
    setWanted: (next) => {
      if (next === wanted || room === null) {
        return;
      }
      wanted = next;
      if (wanted) {
        keepOpen();
        return;
      }
      const target = room;
      clearTimeout(timer);
      timer = setTimeout(() => void close(target), VIDEO_LINK_IDLE_MS);
    },
    ensure,
    dropped: () => {
      // An attempt that fails says so itself.
      if (!opening) {
        retry();
      }
    },
  };
};
