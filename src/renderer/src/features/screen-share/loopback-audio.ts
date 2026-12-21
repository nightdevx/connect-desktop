import loopbackWorkletUrl from "./loopback-worklet.js?url";
import { logLiveKitDebug } from "@/services/debug-log";
import { LOOPBACK_PORT_MESSAGE_TYPE } from "@shared/streaming-contracts";

// Builds a MediaStreamTrack from the main-process process-exclude loopback PCM
// stream. Because the native capture excludes Connect's own process tree, this
// track carries system/app audio WITHOUT the remote participants' voices — so
// publishing it as screen-share audio never echoes anyone back to themselves.

interface ActiveLoopback {
  ctx: AudioContext;
  node: AudioWorkletNode;
  destination: MediaStreamAudioDestinationNode;
  track: MediaStreamTrack;
}

// How long the PCM port may lag the start answer. Main posts it before it
// answers, so it is normally already here.
const PORT_WAIT_MS = 2_000;

// The next PCM port main hands over (system-audio-loopback.ts), forwarded by
// the preload. Listening starts before the start request, so it cannot be
// missed.
const nextLoopbackPort = (): { port: Promise<MessagePort | null>; cancel: () => void } => {
  let cancel = (): void => undefined;
  const port = new Promise<MessagePort | null>((resolve) => {
    const onMessage = (event: MessageEvent): void => {
      const data = event.data as { type?: unknown } | null;
      if (event.source !== window || data?.type !== LOOPBACK_PORT_MESSAGE_TYPE || !event.ports[0]) {
        return;
      }
      done(event.ports[0]);
    };
    const timer = window.setTimeout(() => done(null), PORT_WAIT_MS);
    const done = (value: MessagePort | null): void => {
      window.clearTimeout(timer);
      window.removeEventListener("message", onMessage);
      resolve(value);
    };
    cancel = () => done(null);
    window.addEventListener("message", onMessage);
  });
  return { port, cancel };
};

let active: ActiveLoopback | null = null;

const hasStreamingApi = (): boolean =>
  typeof window !== "undefined" && !!window.streaming?.startSystemAudioLoopback;

export const startSystemLoopbackAudioTrack =
  async (): Promise<MediaStreamTrack | null> => {
    if (!hasStreamingApi()) {
      return null;
    }

    await stopActiveSystemLoopback();

    const pending = nextLoopbackPort();
    const result = await window.streaming.startSystemAudioLoopback();
    logLiveKitDebug("loopback-audio", "start-result", { ...result });
    if (!result.ok || !result.sampleRate) {
      pending.cancel();
      // Not an error path the user needs in the console: the caller already
      // surfaces "system audio unavailable" as a warning in the UI.
      logLiveKitDebug("loopback-audio", "unavailable", {
        reason: result.error ?? "no sampleRate",
      });
      return null;
    }

    try {
      // Match the AudioContext rate to the native capture rate so PCM plays back
      // 1:1 without resampling/pitch shift.
      const ctx = new AudioContext({ sampleRate: result.sampleRate });
      await ctx.audioWorklet.addModule(loopbackWorkletUrl);

      const node = new AudioWorkletNode(ctx, "loopback-source", {
        numberOfInputs: 0,
        numberOfOutputs: 1,
        outputChannelCount: [2],
      });
      const destination = ctx.createMediaStreamDestination();
      node.connect(destination);

      // The PCM goes from main straight to the worklet; this thread only
      // passes the port on.
      const pcmPort = await pending.port;
      if (!pcmPort) {
        await ctx.close();
        throw new Error("loopback PCM port never arrived");
      }
      node.port.postMessage({ pcmPort }, [pcmPort]);

      if (ctx.state === "suspended") {
        await ctx.resume();
      }

      const track = destination.stream.getAudioTracks()[0] ?? null;
      if (!track) {
        await ctx.close();
        await window.streaming.stopSystemAudioLoopback();
        return null;
      }

      // Tie the native capture's lifetime to the track it produces. Every
      // caller already stops the track; before this, only three paths inside
      // use-screen-share-controls also called stopActiveSystemLoopback, so
      // leaving the lobby or ending the settings stream test left WASAPI
      // capturing and the IPC PCM feed running indefinitely.
      //
      // addEventListener rather than onended: stopMediaStreamTracks nulls the
      // onended property, which does not remove a listener added this way.
      track.addEventListener(
        "ended",
        () => {
          void stopActiveSystemLoopback();
        },
        { once: true },
      );

      active = { ctx, node, destination, track };
      logLiveKitDebug("loopback-audio", "track-ready", {
        sampleRate: result.sampleRate,
      });
      return track;
    } catch (error) {
      pending.cancel();
      logLiveKitDebug("loopback-audio", "track-build-failed", { error });
      await window.streaming.stopSystemAudioLoopback();
      return null;
    }
  };

export const stopActiveSystemLoopback = async (): Promise<void> => {
  const current = active;
  active = null;
  if (!current) {
    if (hasStreamingApi()) {
      await window.streaming.stopSystemAudioLoopback().catch(() => undefined);
    }
    return;
  }

  try {
    current.track.stop();
    current.node.disconnect();
    await current.ctx.close();
  } catch {
    // no-op
  }
  if (hasStreamingApi()) {
    await window.streaming.stopSystemAudioLoopback().catch(() => undefined);
  }
};
