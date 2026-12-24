export const easeOut = (t: number): number => 1 - (1 - t) ** 3;
export const easeInOut = (t: number): number => t * t * (3 - 2 * t);
/** Overshoots a little at the end: things that pop into place. */
export const pop = (t: number): number => 1 + 2.4 * (t - 1) ** 3 + 1.4 * (t - 1) ** 2;
export const lerp = (a: number, b: number, t: number): number => a + (b - a) * t;
export const clamp = (value: number, low: number, high: number): number =>
  Math.min(high, Math.max(low, value));

/** Always the same "random" number for the same input: nothing differs on reload. */
export function steady(seed: number): number {
  const n = Math.sin(seed * 127.1 + 311.7) * 43758.5453;
  return n - Math.floor(n);
}

interface Tween {
  elapsed: number;
  ms: number;
  step: (t: number) => void;
  done: () => void;
}

export class Timeline {
  private readonly tweens = new Set<Tween>();

  /** `started` must see to it that frames are drawn until nothing is busy. */
  public constructor(private readonly started: () => void) {}

  public get busy(): boolean {
    return this.tweens.size > 0;
  }

  public run(ms: number, step: (t: number) => void): Promise<void> {
    step(0);
    return new Promise((done) => {
      this.tweens.add({ elapsed: 0, ms, step, done });
      this.started();
    });
  }

  public update(dt: number): void {
    for (const tween of [...this.tweens]) {
      tween.elapsed += dt * 1000;
      const t = Math.min(1, tween.elapsed / tween.ms);
      tween.step(t);
      if (t === 1) {
        this.tweens.delete(tween);
        tween.done();
      }
    }
  }

  public finish(): void {
    this.update(Number.POSITIVE_INFINITY);
  }
}
