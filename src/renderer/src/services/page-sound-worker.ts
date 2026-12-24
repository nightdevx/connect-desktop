// Worker that sends the page's captured sound on to main as interleaved 48 kHz
// stereo f32 (page-sound.ts). A worker, so a busy page does not delay it; not
// an AudioWorklet, because the queue in front of an AudioContext grows with
// every late wake-up and never shrinks (68 to 137 ms within 20 s).
import { createResampler } from "./page-sound-resampler";

const RATE = 48_000;

const plane = (data: AudioData, planeIndex: number): Float32Array => {
  const samples = new Float32Array(data.numberOfFrames);
  data.copyTo(samples, { planeIndex, format: "f32-planar" });
  return samples;
};

/** Until the capture ends or main closes the port. */
const send = async (readable: ReadableStream<AudioData>, port: MessagePort): Promise<void> => {
  const reader = readable.getReader();
  let rate = RATE;
  let resamplers: Array<ReturnType<typeof createResampler>> | null = null;
  // Ends the read under way too.
  port.addEventListener("close", () => void reader.cancel());
  port.start();
  for (;;) {
    const { value: data, done } = await reader.read();
    if (done) {
      return;
    }
    // The capture comes at the output device's rate.
    if (data.sampleRate !== rate) {
      rate = data.sampleRate;
      resamplers = rate === RATE ? null : [createResampler(rate), createResampler(rate)];
    }
    let left = plane(data, 0);
    let right = data.numberOfChannels > 1 ? plane(data, 1) : left;
    data.close();
    if (resamplers) {
      left = resamplers[0](left);
      right = resamplers[1](right);
    }
    const samples = new Float32Array(left.length * 2);
    for (let i = 0; i < left.length; i += 1) {
      samples[i * 2] = left[i];
      samples[i * 2 + 1] = right[i];
    }
    port.postMessage(samples);
  }
};

self.onmessage = (event: MessageEvent<{ readable: ReadableStream<AudioData>; port: MessagePort }>) => {
  const { readable, port } = event.data;
  void send(readable, port)
    .catch((error: unknown) => console.warn("[page-sound] stopped:", error))
    .finally(() => {
      port.close();
      self.postMessage("ended");
    });
};
