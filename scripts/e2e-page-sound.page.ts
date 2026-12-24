// The page of scripts/e2e-page-sound.cjs: the real page-sound.ts and the screen
// engine's real audio loop, with tones instead of the app.
import { openAudioLoop } from "../src/renderer/src/features/screen-engine/viewer/audio-loop";
import { startPageSound, stopPageSound } from "../src/renderer/src/services/page-sound";

const context = new AudioContext({ sampleRate: 48_000 });
const pulse = new GainNode(context, { gain: 0 });
const merger = new ChannelMergerNode(context, { numberOfInputs: 2 });
// Left: 440 Hz without a break. Right: 6 kHz for 10 ms, once a second.
const tone = new OscillatorNode(context, { frequency: 440 });
tone.connect(new GainNode(context, { gain: 0.25 })).connect(merger, 0, 0);
const beep = new OscillatorNode(context, { frequency: 6_000 });
beep.connect(pulse).connect(merger, 0, 1);
merger.connect(context.destination);

const pulses: number[] = [];
let next = 0;
const schedule = (): void => {
  next ||= Math.ceil(context.currentTime) + 0.5;
  while (next < context.currentTime + 1.5) {
    pulse.gain.setValueAtTime(0.5, next);
    pulse.gain.setValueAtTime(0, next + 0.01);
    pulses.push(performance.timeOrigin + performance.now() + (next - context.currentTime) * 1000);
    next += 1;
  }
};

let loop: ReturnType<typeof openAudioLoop> | null = null;
let timer: ReturnType<typeof setInterval> | undefined;

Object.assign(window, {
  __e2e: {
    start: startPageSound,
    stop: stopPageSound,
    pulses: () => pulses,
    /** A share's sound as the viewer hands it over: 20 ms frames, 1 on the left, -0.5 on the right. */
    share: () => {
      loop = openAudioLoop();
      let timestamp = 0;
      timer = setInterval(() => {
        const data = new Float32Array(1920).fill(-0.5);
        data.fill(1, 0, 960);
        loop?.write(
          new AudioData({ format: "f32-planar", sampleRate: 48_000, numberOfFrames: 960, numberOfChannels: 2, timestamp, data }),
        );
        timestamp += 20_000;
      }, 20);
    },
    shareLatency: () => loop?.latencyMs(),
    endShare: () => {
      clearInterval(timer);
      loop?.close();
    },
    oldShare: () =>
      navigator.mediaDevices.getDisplayMedia({ video: true, audio: true }).then(
        () => "granted",
        (error: Error) => error.name,
      ),
  },
});
tone.start();
beep.start();
setInterval(schedule, 250);
