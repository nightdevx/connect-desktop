import { decodeEngineFrame, FRAME_SUBPROTOCOL, type EngineFrame } from "@shared/screen-engine-frames";

export type { EngineFrame };

// The page's end of the screen engine's frame channel (F5.2): one WebSocket to
// the engine on 127.0.0.1, opened by this page itself, so frames never pass
// through main. Main only hands over the port and the token
// (screenEngineFrameChannel). Every share's frames come over the one
// connection; subscribers get those of their shareId.

const RETRY_MS = 1_000;
/** Failed opens in a row (about this many seconds) after which watchers are told to give up. */
const FAILS_BEFORE_GIVING_UP = 5;

const listeners = new Map<string, Set<(f: EngineFrame) => void>>();
let socket: WebSocket | null = null;
let opening = false;
let retry: ReturnType<typeof setTimeout> | null = null;
let failures = 0;
const failListeners = new Set<() => void>();

// No channel, or a socket that closed before it opened (a refused handshake).
const failed = (): void => {
  failures += 1;
  if (failures >= FAILS_BEFORE_GIVING_UP) {
    failures = 0;
    for (const listener of [...failListeners]) {
      listener();
    }
  }
  scheduleRetry();
};

const wanted = (): boolean => listeners.size > 0;

const scheduleRetry = (): void => {
  if (wanted() && !retry) {
    retry = setTimeout(() => {
      retry = null;
      void open();
    }, RETRY_MS);
  }
};

const deliver = (event: MessageEvent<ArrayBuffer>): void => {
  const frame = decodeEngineFrame(event.data);
  if (!frame) {
    return;
  }
  for (const onFrame of listeners.get(frame.shareId) ?? []) {
    onFrame(frame);
  }
};

// Asked fresh on every connect: an engine restart has a new port and token.
const open = async (): Promise<void> => {
  if (socket || opening || !wanted()) {
    return;
  }
  opening = true;
  try {
    const answer = await window.desktopApi.screenEngineFrameChannel?.().catch(() => null);
    const channel = answer?.ok ? answer.data : undefined;
    if (!channel) {
      failed();
      return;
    }
    if (!wanted()) {
      return;
    }
    const ws = new WebSocket(`ws://127.0.0.1:${channel.port}/`, [FRAME_SUBPROTOCOL, `t.${channel.token}`]);
    ws.binaryType = "arraybuffer";
    ws.onmessage = deliver;
    let opened = false;
    ws.onopen = () => {
      opened = true;
      failures = 0;
    };
    ws.onclose = () => {
      if (socket === ws) {
        socket = null;
      }
      if (opened) {
        scheduleRetry();
      } else {
        failed();
      }
    };
    socket = ws;
  } finally {
    opening = false;
  }
};

const closeIfUnused = (): void => {
  if (wanted()) {
    return;
  }
  if (retry) {
    clearTimeout(retry);
    retry = null;
  }
  socket?.close();
  socket = null;
};

/** Runs `listener` when the channel has failed to open several times in a row. */
export const onFrameChannelFailed = (listener: () => void): (() => void) => {
  failListeners.add(listener);
  return () => failListeners.delete(listener);
};

/** Frames of `shareId` until the returned function is called. */
export const subscribe = (shareId: string, onFrame: (f: EngineFrame) => void): (() => void) => {
  const set = listeners.get(shareId) ?? new Set();
  set.add(onFrame);
  listeners.set(shareId, set);
  void open();
  return () => {
    set.delete(onFrame);
    if (set.size === 0 && listeners.get(shareId) === set) {
      listeners.delete(shareId);
    }
    closeIfUnused();
  };
};
