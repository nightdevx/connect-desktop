const RATE = 48_000;
/** Zero crossings of the filter on each side. */
const CROSSINGS = 16;

const gcd = (a: number, b: number): number => (b === 0 ? a : gcd(b, a % b));

/**
 * Turns one channel of `rate` into 48 kHz, piece by piece. Windowed sinc, with
 * a filter for each of the exact positions an output sample can have between
 * two input samples.
 */
export const createResampler = (rate: number): ((samples: Float32Array) => Float32Array) => {
  const divisor = gcd(rate, RATE);
  const step = rate / divisor;
  const phases = RATE / divisor;
  const cutoff = Math.min(1, RATE / rate);
  const half = Math.ceil(CROSSINGS / cutoff);
  const filters = Array.from({ length: phases }, (_, phase) => {
    const filter = Float32Array.from({ length: half * 2 }, (_unused, tap) => {
      const x = tap - half + 1 - phase / phases;
      const sinc = x === 0 ? 1 : Math.sin(Math.PI * x * cutoff) / (Math.PI * x * cutoff);
      return sinc * Math.cos((Math.PI * x) / (2 * half)) ** 2;
    });
    const sum = filter.reduce((total, value) => total + value, 0);
    return filter.map((value) => value / sum);
  });
  let kept = new Float32Array(half * 2 - 1);
  // Of the next output sample, in 1/phases of an input sample from the start of `kept`.
  let position = 0;

  return (samples) => {
    const input = new Float32Array(kept.length + samples.length);
    input.set(kept);
    input.set(samples, kept.length);
    // Every output sample whose filter fits into the input.
    const starts = input.length - half * 2 + 1;
    const output = new Float32Array(Math.max(0, Math.ceil((starts * phases - position) / step)));
    for (let i = 0; i < output.length; i += 1) {
      const from = Math.floor(position / phases);
      const filter = filters[position % phases];
      let value = 0;
      for (let tap = 0; tap < filter.length; tap += 1) {
        value += input[from + tap] * filter[tap];
      }
      output[i] = value;
      position += step;
    }
    const used = Math.min(Math.floor(position / phases), input.length);
    kept = input.slice(used);
    position -= used * phases;
    return output;
  };
};
