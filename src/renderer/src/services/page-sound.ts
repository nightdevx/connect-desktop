import PageSoundWorker from "./page-sound-worker?worker";
import { SOUND_PORT_MESSAGE_TYPE, SOUND_SAMPLE_RATE } from "@shared/page-sound-contracts";

// In a voice room everything the page plays (cues, emotes, games, watch
// together, LiveKit's screen sound) goes through the voice engine: its echo
// canceller knows only what it plays itself. The page captures its own sound as
// one stream, which also silences it on this machine, and main passes it on to
// the engine (main/ses-engine/page-sound.ts). When the capture ends, for
// whatever reason, Chromium plays the page as before.

// Chromium only; missing from TypeScript's DOM lib.
declare class MediaStreamTrackProcessor {
  constructor(init: { track: MediaStreamTrack });
  readonly readable: ReadableStream<AudioData>;
}

/** What the engine keeps of a sound before it plays it. */
const ENGINE_BUFFER_MS = 40;
/** Main gives up on the pipe after 1 s. */
const PORT_WAIT_MS = 3_000;

interface PageSound {
  /** The page's sound is on its way to the engine. */
  live: boolean;
  started: Promise<boolean>;
  stop: () => void;
}

let current: PageSound | null = null;
let nextId = 1;

// Main's answer comes through the preload as a message to this window.
const openPort = (capture: boolean): Promise<MessagePort | null> =>
  new Promise((resolve) => {
    const id = nextId++;
    const done = (port: MessagePort | null): void => {
      clearTimeout(timer);
      window.removeEventListener("message", onMessage);
      resolve(port);
    };
    const onMessage = (event: MessageEvent): void => {
      const data = event.data as { type?: unknown; id?: unknown } | null;
      if (event.source === window && data?.type === SOUND_PORT_MESSAGE_TYPE && data.id === id) {
        done(event.ports[0] ?? null);
      }
    };
    const timer = setTimeout(() => done(null), PORT_WAIT_MS);
    window.addEventListener("message", onMessage);
    window.desktopApi.openSoundPort(id, capture);
  });

const begin = async (sound: PageSound): Promise<void> => {
  let track: MediaStreamTrack | null = null;
  let port: MessagePort | null = null;
  let worker: Worker | null = null;

  sound.stop = () => {
    if (current === sound) {
      current = null;
    }
    sound.live = false;
    // The page is heard again from here on. The worker reads the end of the
    // track, closes the port and says so; only then is it let go.
    track?.stop();
    if (!worker) {
      port?.close();
    }
  };

  port = await openPort(true);
  if (!port) {
    throw new Error("the voice engine takes no sound");
  }
  if (current !== sound) {
    port.close();
    return;
  }

  const stream = await navigator.mediaDevices.getDisplayMedia({
    video: false,
    audio: {
      echoCancellation: false,
      noiseSuppression: false,
      autoGainControl: false,
      channelCount: 2,
      latency: 0.01,
    } as MediaTrackConstraints,
  });
  track = stream.getAudioTracks()[0];
  if (current !== sound) {
    track.stop();
    return;
  }
  const sender = new PageSoundWorker();
  const release = (): void => {
    sender.terminate();
    sound.stop();
  };
  sender.onmessage = release;
  sender.onerror = () => {
    console.warn("[page-sound] the page plays its sound itself: the worker failed");
    release();
  };
  worker = sender;
  const { readable } = new MediaStreamTrackProcessor({ track });
  sender.postMessage({ readable, port }, [readable, port]);
  sound.live = true;
};

/**
 * The engine is in a room and its speaker is open: from here on it plays the
 * page's sound. Does nothing while that already runs. False when it cannot: the
 * page then goes on playing by itself. It ends by itself when the engine goes,
 * and is started again with the next room.
 */
export const startPageSound = (): Promise<boolean> => {
  if (current) {
    return current.started;
  }
  const sound: PageSound = { live: false, started: Promise.resolve(false), stop: () => undefined };
  current = sound;
  sound.started = begin(sound).then(
    () => sound.live,
    (error: unknown) => {
      // Stopped meanwhile: nothing failed.
      if (current === sound) {
        sound.stop();
        current = null;
        console.warn("[page-sound] the page plays its sound itself:", error);
      }
      return false;
    },
  );
  return sound.started;
};

/** Out of the room, or the speaker closed: the page plays its sound itself again. */
export const stopPageSound = (): void => {
  current?.stop();
};

/** A sound whose samples the page has at hand, on a connection of its own to the engine. */
export interface DirectSound {
  /** False: the page has to play this frame itself. The frame is only read. */
  write: (data: AudioData) => boolean;
  /** What the way adds before the frame is heard; null while the page plays it. */
  latencyMs: () => number | null;
  close: () => void;
}

/** Runs only beside the page's own sound; a connection that was lost is tried again with the next one. */
export const openDirectSound = (): DirectSound => {
  let owner: PageSound | null = null;
  let port: MessagePort | null = null;

  const close = (): void => {
    port?.close();
    port = null;
    owner = null;
  };
  const open = async (sound: PageSound): Promise<void> => {
    const opened = await openPort(false);
    if (owner !== sound) {
      opened?.close();
      return;
    }
    port = opened;
    opened?.addEventListener("close", () => {
      if (port === opened) {
        port = null;
      }
    });
    opened?.start();
  };

  return {
    write: (data) => {
      const sound = current?.live ? current : null;
      if (sound !== owner) {
        close();
        owner = sound;
        if (sound) {
          void open(sound);
        }
      }
      if (!port || data.sampleRate !== SOUND_SAMPLE_RATE) {
        return false;
      }
      const frames = data.numberOfFrames;
      const left = new Float32Array(frames);
      data.copyTo(left, { planeIndex: 0, format: "f32-planar" });
      let right = left;
      if (data.numberOfChannels > 1) {
        right = new Float32Array(frames);
        data.copyTo(right, { planeIndex: 1, format: "f32-planar" });
      }
      const samples = new Float32Array(frames * 2);
      for (let i = 0; i < frames; i++) {
        samples[i * 2] = left[i];
        samples[i * 2 + 1] = right[i];
      }
      port.postMessage(samples);
      return true;
    },
    latencyMs: () => (port ? ENGINE_BUFFER_MS : null),
    close,
  };
};
