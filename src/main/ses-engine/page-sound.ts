import {
  ipcMain,
  MessageChannelMain,
  type WebContents,
} from "electron";
import { connect, type Socket } from "node:net";
import { SOUND_PORT_CHANNEL, SOUND_SAMPLE_RATE } from "../../shared/page-sound-contracts";
import { isTrustedSender } from "../ipc/handle";

// The app's own sound on its way to the voice engine (page-sound-contracts.ts):
// one connection to the engine's sound pipe for each port a page asks for, and
// the page's permission to capture itself.

/** Interleaved stereo f32. */
const BYTES_PER_MS = (SOUND_SAMPLE_RATE / 1000) * 2 * 4;
/** Sound waiting for the pipe, the write under way included; beyond, the oldest is dropped. */
export const MAX_QUEUED_BYTES = 100 * BYTES_PER_MS;
/** The engine takes this many sounds at a time. */
export const MAX_SOUNDS = 8;
const CONNECT_TIMEOUT_MS = 1_000;
/** How long a page may take from getting its port to asking for its own sound. */
const CAPTURE_WAIT_MS = 5_000;

/** The page is gone or another one: its worker does not close the port then. */
const PAGE_ENDS = ["did-navigate", "render-process-gone", "destroyed"] as const;

let pipePath: string | null = null;
const sockets = new Set<Socket>();

/**
 * The engine's sound pipe (`soundPipe` of its `ready`), or null once the engine
 * is gone. A change ends every sound; the pages then play by themselves again.
 */
export const setPageSoundPipe = (path: string | null): void => {
  if (path === pipePath) {
    return;
  }
  pipePath = path;
  for (const socket of sockets) {
    socket.destroy();
  }
  // Their end is reported later; they do not count against the next engine's.
  sockets.clear();
};

/** Returns what takes a chunk of sound for the pipe; one write is under way at a time. */
const createWriter = (socket: Socket): ((samples: unknown) => void) => {
  let queue: Buffer[] = [];
  let queued = 0;
  let writing = 0;

  const flush = (): void => {
    if (writing > 0 || queued === 0) {
      return;
    }
    const next = Buffer.concat(queue);
    queue = [];
    queued = 0;
    writing = next.length;
    socket.write(next, () => {
      writing = 0;
      if (!socket.destroyed) {
        flush();
      }
    });
  };

  return (samples) => {
    // Whole stereo frames only: half a frame would swap the channels for good.
    if (
      !(samples instanceof Float32Array) ||
      samples.length === 0 ||
      samples.length % 2 !== 0 ||
      samples.byteLength > MAX_QUEUED_BYTES
    ) {
      return;
    }
    queue.push(Buffer.from(samples.buffer, samples.byteOffset, samples.byteLength));
    queued += samples.byteLength;
    while (queued + writing > MAX_QUEUED_BYTES && queue.length > 0) {
      queued -= queue.shift()?.length ?? 0;
    }
    flush();
  };
};

let disarm: (() => void) | null = null;

/**
 * Lets the page capture its own sound, once and soon. The app has no
 * display-media handler otherwise, and without one Chromium refuses every
 * getDisplayMedia; the old screen share relies on that refusal.
 */
const allowOwnSoundCapture = (page: WebContents): void => {
  disarm?.();
  const target = page.session;
  const timer = setTimeout(() => disarm?.(), CAPTURE_WAIT_MS);
  disarm = () => {
    disarm = null;
    clearTimeout(timer);
    target.setDisplayMediaRequestHandler(null);
  };
  const mine = disarm;
  target.setDisplayMediaRequestHandler((request, callback) => {
    const own =
      request.frame !== null &&
      !page.isDestroyed() &&
      request.frame === page.mainFrame &&
      request.audioRequested &&
      !request.videoRequested;
    if (!own || !request.frame) {
      callback(null as never);
      return;
    }
    // Captured from the page's frame, everything in the page is in it, frames
    // of other origins too, and the page is silent on this machine meanwhile.
    callback({ audio: request.frame, enableLocalEcho: false });
    // Not from inside the handler that is being removed.
    setImmediate(() => {
      if (disarm === mine) {
        mine();
      }
    });
  });
};

const openSound = (page: WebContents, id: number, capture: boolean): void => {
  const refuse = (reason: string): void => {
    console.warn(`[page-sound] not sent to the voice engine: ${reason}`);
    if (!page.isDestroyed()) {
      page.postMessage(SOUND_PORT_CHANNEL, id);
    }
  };
  if (!pipePath) {
    refuse("no sound pipe");
    return;
  }
  if (sockets.size >= MAX_SOUNDS) {
    refuse("too many sounds");
    return;
  }

  if (capture) {
    // getDisplayMedia wants a user gesture. After a reload or a reconnect in a
    // room there was none, so main gives its own page one, well before the port.
    void page.mainFrame.executeJavaScript("void 0", true).catch(() => undefined);
  }
  const socket = connect(pipePath);
  sockets.add(socket);
  let connected = false;
  let failure = "the pipe closed";
  const timer = setTimeout(() => {
    failure = "the pipe did not answer";
    socket.destroy();
  }, CONNECT_TIMEOUT_MS);
  socket.on("error", (error) => {
    failure = error.message;
  });
  // Nothing comes back on this pipe, but only a stream that is read notices its end.
  socket.resume();
  socket.once("close", () => {
    clearTimeout(timer);
    sockets.delete(socket);
    if (!connected) {
      refuse(failure);
    }
  });
  socket.once("connect", () => {
    clearTimeout(timer);
    if (page.isDestroyed()) {
      socket.destroy();
      return;
    }
    connected = true;
    const { port1, port2 } = new MessageChannelMain();
    const write = createWriter(socket);
    port1.on("message", (event) => write(event.data));
    const end = (): void => void socket.destroy();
    port1.once("close", end);
    for (const event of PAGE_ENDS) {
      page.on(event as "destroyed", end);
    }
    socket.once("close", () => {
      port1.close();
      for (const event of PAGE_ENDS) {
        page.off(event as "destroyed", end);
      }
    });
    port1.start();
    if (capture) {
      allowOwnSoundCapture(page);
    }
    page.postMessage(SOUND_PORT_CHANNEL, id, [port2]);
  });
};

/** Once, at app start. */
export const installPageSound = (): void => {
  ipcMain.on(SOUND_PORT_CHANNEL, (event, id: unknown, capture: unknown) => {
    if (!isTrustedSender(event) || event.senderFrame !== event.sender.mainFrame) {
      console.warn(`[security] refused a sound port to ${event.senderFrame?.url || "a frame that is gone"}`);
      return;
    }
    if (typeof id === "number") {
      openSound(event.sender, id, capture === true);
    }
  });
};
