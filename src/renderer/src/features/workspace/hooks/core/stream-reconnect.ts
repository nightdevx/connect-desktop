import {
  SERVICE_RESTART_CLOSE_CODE,
  type RecoveryStream,
  type StreamStatus,
} from "./backend-recovery";

// The reconnect schedule of the one /ws socket the main process shares between
// the lobby, user-directory and direct-message streams (main/ipc/stream-hub.ts).
//
// Each stream hook used to run its own copy of this: three timers and three
// attempt counters for one socket, constants written three times (the jitter
// was 350 ms in two of them and 450 ms in the third), and a drop made all three
// call start separately. Here the streams only register how they start and say
// when they are connected or dropped; the backoff, the jitter, the 1012 restart
// and the online check live in this file alone.

export const RECONNECT_BASE_MS = 1_000;
export const RECONNECT_MAX_MS = 10_000;
export const RECONNECT_MAX_EXPONENT = 5;
export const RECONNECT_JITTER_MAX_MS = 450;

export const withReconnectJitter = (delayMs: number, random: () => number = Math.random): number =>
  delayMs + Math.floor(random() * RECONNECT_JITTER_MAX_MS);

/** Wait before reconnect attempt `attempt` (0-based); a server restart (1012) waits only the jitter. */
export const reconnectDelayMs = (attempt: number, random: () => number, restart = false): number =>
  withReconnectJitter(
    restart
      ? 0
      : Math.min(RECONNECT_MAX_MS, RECONNECT_BASE_MS * 2 ** Math.min(attempt, RECONNECT_MAX_EXPONENT)),
    random,
  );

export const isBrowserOnline = (): boolean => {
  if (typeof navigator === "undefined") {
    return true;
  }
  return navigator.onLine;
};

/** Starts one stream; false when it could not (the stream has already said so its own way). */
export type StreamStart = () => Promise<boolean>;

export interface StreamReconnectEnv {
  setTimeout: (callback: () => void, delayMs: number) => number;
  clearTimeout: (handle: number) => void;
  isOnline: () => boolean;
  random: () => number;
  /** Subscribes to "the network came back" and "the machine woke"; returns the unsubscribe. */
  watch: (handlers: { networkBack: () => void; resumed: () => void }) => () => void;
}

export interface StreamReconnect {
  /** The stream wants the socket: it is started at once and again after every drop until unregistered. */
  register: (stream: RecoveryStream, start: StreamStart) => () => void;
  /** A stream's socket is up (they share one, so any stream may say so). */
  connected: () => void;
  /** The socket closed under a stream; `code` 1012 is the server restarting. */
  dropped: (code?: number) => void;
  /** Something failed that a fresh start may cure (a stream's system error). */
  retry: () => void;
  /** The socket's state as the streams report it: "closed" after a drop, "connected" when back. */
  onStatus: (listener: (status: StreamStatus) => void) => () => void;
}

export function createStreamReconnect(env: StreamReconnectEnv): StreamReconnect {
  const starts = new Map<RecoveryStream, StreamStart>();
  const statusListeners = new Set<(status: StreamStatus) => void>();
  let timer: number | null = null;
  let attempt = 0;
  // A round of starts is out. A drop or error asks for another while it is;
  // the round that is out reschedules itself if it fails.
  let inFlight = false;
  let up = false;
  let unwatch: (() => void) | null = null;

  const setUp = (next: boolean): void => {
    if (up === next) {
      return;
    }
    up = next;
    for (const listener of statusListeners) {
      listener(next ? "connected" : "closed");
    }
  };

  const clearTimer = (): void => {
    if (timer !== null) {
      env.clearTimeout(timer);
      timer = null;
    }
  };

  const schedule = (immediate = false, restart = false): void => {
    if (starts.size === 0 || timer !== null || inFlight) {
      return;
    }

    const delay = immediate ? 0 : reconnectDelayMs(attempt, env.random, restart);
    timer = env.setTimeout(() => {
      timer = null;
      if (starts.size === 0) {
        return;
      }
      if (!env.isOnline()) {
        schedule();
        return;
      }

      // Every registered stream starts together; the main process joins them
      // on one dial (or on the socket that is already open).
      const round = [...starts.entries()];
      inFlight = true;
      void Promise.all(round.map(([, start]) => start()))
        .then((results) => {
          inFlight = false;
          if (starts.size === 0) {
            return;
          }
          if (results.every(Boolean)) {
            attempt = 0;
            // A stream registered while this round was out was not in it.
            if ([...starts.keys()].some((stream) => !round.some(([started]) => started === stream))) {
              schedule(true);
            }
            return;
          }
          attempt += 1;
          schedule();
        })
        .catch(() => {
          // A start that throws ends the round without a retry, as each hook's
          // own schedule did; the next drop or network change schedules again.
          inFlight = false;
        });
    }, delay);
  };

  const retryNow = (): void => {
    clearTimer();
    schedule(true);
  };

  const handlers = {
    networkBack: (): void => {
      attempt = 0;
      retryNow();
    },
    // The main process probes the socket itself on resume; a socket that is
    // not up is redialled from here at once.
    resumed: (): void => {
      if (!up) {
        retryNow();
      }
    },
  };

  return {
    register: (stream, start) => {
      starts.set(stream, start);
      unwatch ??= env.watch(handlers);
      // Deferred, not called here: the hooks register in the same commit, and
      // their first starts go out as one round.
      schedule(true);
      return () => {
        if (starts.get(stream) !== start) {
          return;
        }
        starts.delete(stream);
        if (starts.size > 0) {
          return;
        }
        clearTimer();
        attempt = 0;
        up = false;
        unwatch?.();
        unwatch = null;
      };
    },
    connected: () => {
      attempt = 0;
      clearTimer();
      setUp(true);
    },
    dropped: (code) => {
      setUp(false);
      schedule(false, code === SERVICE_RESTART_CLOSE_CODE);
    },
    retry: () => schedule(),
    onStatus: (listener) => {
      statusListeners.add(listener);
      return () => {
        statusListeners.delete(listener);
      };
    },
  };
}

export const streamReconnect = createStreamReconnect({
  setTimeout: (callback, delayMs) => window.setTimeout(callback, delayMs),
  clearTimeout: (handle) => window.clearTimeout(handle),
  isOnline: isBrowserOnline,
  random: Math.random,
  watch: ({ networkBack, resumed }) => {
    window.addEventListener("online", networkBack);
    const unsubscribeResume = window.desktopApi?.onSystemResumed?.(resumed);
    return () => {
      window.removeEventListener("online", networkBack);
      unsubscribeResume?.();
    };
  },
});
