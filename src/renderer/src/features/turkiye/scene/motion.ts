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

/** Milliseconds a frame may take while something moves, and while nothing does. */
const DUE = { moving: 17, idle: 34 };
/** A gap this long is a stall of the whole app, not the cost of a frame. */
const STALL = 400;
/** Shaders, textures and figures arrive in the first moments: nobody's fault. */
const GRACE = 2000;
const WINDOW = 2000;
const FIRST_WAIT = 10_000;
/** Often enough to be sharp again soon after a long load has gone. */
const LAST_WAIT = 640_000;

/** How much an "auto" picture gives up when frames come late, and when it takes
 *  it back: at once down, up only after a good while on time. */
export class Pace {
  /** 0 full, 1 plain pixels, 2 no shadows either. */
  public step: number;
  private grace = GRACE;
  private spell = { ms: 0, spent: 0, due: 0, moved: 0 };
  /** On time without a break, at this step, and how much of it something moved. */
  private good = { ms: 0, moved: 0 };
  /** How long that has to last before the next try one step up. */
  private wait = FIRST_WAIT;
  /** This step was reached by trying, not by giving up. */
  private trying = false;

  public constructor(private readonly quality: "auto" | "high" | "low") {
    this.step = quality === "low" ? 2 : 0;
  }

  /** One more frame, `gap` after the last one; true when `step` has changed. */
  public frame(gap: number, moving: boolean): boolean {
    if (this.quality !== "auto" || gap > STALL) {
      return false;
    }
    if (this.grace > 0) {
      this.grace -= gap;
      return false;
    }
    const { spell } = this;
    spell.ms += gap;
    spell.moved += moving ? gap : 0;
    // A single hiccup counts, but does not make two seconds late on its own.
    spell.spent += Math.min(gap, 100);
    spell.due += moving ? DUE.moving : DUE.idle;
    if (spell.ms < WINDOW) {
      return false;
    }
    this.spell = { ms: 0, spent: 0, due: 0, moved: 0 };
    return spell.spent > spell.due * 1.5 ? this.down() : this.up(spell);
  }

  private down(): boolean {
    if (this.trying) {
      // An idle table is easy to draw: only a long good time in motion says the try was right.
      this.wait = this.good.moved < this.wait * 4 ? Math.min(LAST_WAIT, this.wait * 4) : FIRST_WAIT;
      this.trying = false;
    }
    this.good = { ms: 0, moved: 0 };
    if (this.step === 2) {
      return false;
    }
    this.step += 1;
    return true;
  }

  private up({ ms, moved }: { ms: number; moved: number }): boolean {
    this.good = { ms: this.good.ms + ms, moved: this.good.moved + moved };
    if (this.step === 0 || this.good.ms < this.wait) {
      return false;
    }
    this.good = { ms: 0, moved: 0 };
    this.step -= 1;
    this.trying = true;
    return true;
  }
}
