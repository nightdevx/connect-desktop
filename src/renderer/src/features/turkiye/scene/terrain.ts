// Lifts the country out of the sea: coast, mountains, valleys and the marks that
// running water leaves on them. Everything lies on one grid over the map.
import { GROUND, LAKES, LAND, PEAKS, RANGES, RIVERS, type Lake, type Point } from "./geography";
import { INNER_D, INNER_W } from "./layout";
import { clamp, lerp, steady } from "./motion";

export const COLUMNS = 336;
export const ROWS = 212;
const WIDE = COLUMNS + 1;
const COUNT = WIDE * (ROWS + 1);
const CELL_X = INNER_W / COLUMNS;
const CELL_Z = INNER_D / ROWS;
/** How far out to sea the distance to the coast is known. */
export const REACH = 1.2;

export const smooth = (from: number, to: number, value: number): number => {
  const t = clamp((value - from) / (to - from), 0, 1);
  return t * t * (3 - 2 * t);
};

const cell = (i: number, j: number): number => {
  const n = Math.sin(i * 127.1 + j * 311.7) * 43758.5453;
  return n - Math.floor(n);
};

/** Smooth value noise, 0 to 1, the same on every machine and every start. */
export function noise(x: number, y: number): number {
  const i = Math.floor(x);
  const j = Math.floor(y);
  const u = x - i;
  const v = y - j;
  const su = u * u * (3 - 2 * u);
  const sv = v * v * (3 - 2 * v);
  const a = cell(i, j);
  const b = cell(i, j + 1);
  return lerp(a + (cell(i + 1, j) - a) * su, b + (cell(i + 1, j + 1) - b) * su, sv);
}

/** Sharp crests where plain noise has soft middles. */
function ridges(x: number, y: number): number {
  let sum = 0;
  let weight = 1;
  for (let octave = 0, size = 1, share = 0.55; octave < 4; octave += 1, size *= 2.1, share *= 0.5) {
    const crest = (1 - Math.abs(2 * noise(x * size + octave * 17, y * size + octave * 9) - 1)) ** 2;
    sum += crest * share * weight;
    // Small ridges grow on the big ones, not in the valleys.
    weight = clamp(crest * 1.6, 0, 1);
  }
  return sum;
}

function toLine(x: number, z: number, line: Point[]): number {
  let best = Infinity;
  for (let i = 1; i < line.length; i += 1) {
    const [ax, az] = line[i - 1];
    const dx = line[i][0] - ax;
    const dz = line[i][1] - az;
    const t = clamp(((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz), 0, 1);
    best = Math.min(best, (x - ax - dx * t) ** 2 + (z - az - dz * t) ** 2);
  }
  return Math.sqrt(best);
}

/** Calls `visit` for every grid point within `reach` of a box. */
function around(
  x0: number, z0: number, x1: number, z1: number, reach: number,
  visit: (index: number, x: number, z: number) => void,
): void {
  const left = Math.max(0, Math.ceil((Math.min(x0, x1) - reach + INNER_W / 2) / CELL_X));
  const right = Math.min(COLUMNS, Math.floor((Math.max(x0, x1) + reach + INNER_W / 2) / CELL_X));
  const top = Math.max(0, Math.ceil((Math.min(z0, z1) - reach + INNER_D / 2) / CELL_Z));
  const bottom = Math.min(ROWS, Math.floor((Math.max(z0, z1) + reach + INNER_D / 2) / CELL_Z));
  for (let row = top; row <= bottom; row += 1) {
    for (let column = left; column <= right; column += 1) {
      visit(row * WIDE + column, column * CELL_X - INNER_W / 2, row * CELL_Z - INNER_D / 2);
    }
  }
}

/** Distance to the nearest outline, positive inside, never more than `reach`. */
function signed(outlines: Point[][], reach: number): Float32Array {
  const field = new Float32Array(COUNT).fill(reach * reach);
  const inside = new Uint8Array(COUNT);
  for (const outline of outlines) {
    outline.forEach(([ax, az], i) => {
      const [bx, bz] = outline[(i + 1) % outline.length];
      const dx = bx - ax;
      const dz = bz - az;
      const length = dx * dx + dz * dz;
      around(ax, az, bx, bz, reach, (index, x, z) => {
        const t = clamp(((x - ax) * dx + (z - az) * dz) / length, 0, 1);
        field[index] = Math.min(field[index], (x - ax - dx * t) ** 2 + (z - az - dz * t) ** 2);
      });
      const from = Math.floor((Math.min(az, bz) + INNER_D / 2) / CELL_Z) + 1;
      const to = Math.floor((Math.max(az, bz) + INNER_D / 2) / CELL_Z);
      for (let row = from; row <= to; row += 1) {
        const crossing = ax + (dx * (row * CELL_Z - INNER_D / 2 - az)) / dz;
        const last = Math.floor((crossing + INNER_W / 2) / CELL_X);
        for (let column = 0; column <= last; column += 1) {
          inside[row * WIDE + column] ^= 1;
        }
      }
    });
  }
  return field.map((square, i) => Math.sqrt(square) * (inside[i] === 1 ? 1 : -1));
}

const LEVELS = GROUND.map(([at, height]) => ({ at, value: height }));

/** Mix of the values given at places, the nearest counting most. */
export function blend(points: { at: Point; value: number }[], x: number, z: number, spread: number): number {
  let total = 1e-9;
  let sum = 0;
  for (const { at, value } of points) {
    const weight = Math.exp(-((x - at[0]) ** 2 + (z - at[1]) ** 2) / spread) + 1e-7;
    total += weight;
    sum += value * weight;
  }
  return sum / total;
}

export interface Water {
  lake: Lake;
  /** Distance to its shore, positive in the water. */
  depth: Float32Array;
}

export class Terrain {
  /** Distance to the coast, positive on land. */
  public readonly shore = signed(LAND, REACH);
  public readonly height = new Float32Array(COUNT);
  public readonly lakes: Water[] = LAKES.map((lake) => ({ lake, depth: signed([lake.shore], 0.3) }));

  public constructor() {
    const { shore } = this;
    this.each((i, x, z) => {
      // Small coves, or the coast looks cut out with scissors.
      shore[i] += (noise(x * 7, z * 7) - 0.5) * 0.034 + (noise(x * 17, z * 17) - 0.5) * 0.018;
      if (shore[i] > 0) {
        this.height[i] = this.rise(x, z, shore[i]);
      }
    });
    this.valleys();
    this.rain();
    this.each((i) => this.finish(i));
  }

  public each(visit: (index: number, x: number, z: number) => void): void {
    around(0, 0, 0, 0, INNER_W, visit);
  }

  /** The value of a field between its grid points. */
  public sample(field: Float32Array, x: number, z: number): number {
    const u = clamp((x + INNER_W / 2) / CELL_X, 0, COLUMNS - 0.001);
    const v = clamp((z + INNER_D / 2) / CELL_Z, 0, ROWS - 0.001);
    const at = Math.floor(v) * WIDE + Math.floor(u);
    const part = u % 1;
    return lerp(
      lerp(field[at], field[at + 1], part),
      lerp(field[at + WIDE], field[at + WIDE + 1], part),
      v % 1,
    );
  }

  private rise(x: number, z: number, shore: number): number {
    const bend = (noise(x * 2.3, z * 2.3) - 0.5) * 0.14;
    const twist = (noise(x * 2.3 + 40, z * 2.3) - 0.5) * 0.14;
    const crest = ridges(x * 2.5 + 3, z * 2.5);
    let mountain = 0;
    for (const { line, height, width } of RANGES) {
      const away = toLine(x + bend, z + twist, line) / width;
      if (away < 2.2) {
        mountain = Math.max(mountain, height * Math.exp(-away * away * 1.05));
      }
    }
    const inland = smooth(0.02, 0.42, shore);
    let height = blend(LEVELS, x, z, 0.3) * inland;
    height += mountain * (0.42 + 0.95 * crest) * smooth(0, 0.16, shore);
    height += (ridges(x * 3.4 + 11, z * 3.4 + 5) - 0.25) * 0.1 * inland * smooth(0.05, 0.2, height);
    for (const { at, height: top, radius } of PEAKS) {
      const reach = Math.hypot(x - at[0], z - at[1]) / (radius * (0.9 + 0.25 * noise(x * 6, z * 6)));
      height = Math.max(height, height * 0.7 + top * Math.max(0, 1 - reach) ** 1.2);
    }
    return Math.max(0.01, height);
  }

  /** Rivers were there before the mountains: each one keeps its way through. */
  private valleys(): void {
    for (const river of RIVERS) {
      let bed = Infinity;
      for (let i = 1; i < river.length; i += 1) {
        const [ax, az] = river[i - 1];
        const [bx, bz] = river[i];
        const steps = Math.ceil(Math.hypot(bx - ax, bz - az) / 0.03);
        for (let step = 0; step < steps; step += 1) {
          const x = lerp(ax, bx, step / steps);
          const z = lerp(az, bz, step / steps);
          bed = Math.max(0.012, Math.min(bed, this.sample(this.height, x, z)) - 0.0006);
          around(x, z, x, z, 0.3, (index, px, pz) => {
            const away = Math.hypot(px - x, pz - z);
            this.height[index] = Math.min(this.height[index], bed + away * 0.25 + away * away * 4.5);
          });
        }
      }
    }
  }

  /** Drops of rain run downhill, take soil along and leave it in the plains. */
  private rain(): void {
    const { height, shore } = this;
    const DROPS = 50000;
    for (let drop = 0; drop < DROPS; drop += 1) {
      let u = steady(drop) * (COLUMNS - 3) + 1;
      let v = steady(drop + 0.37) * (ROWS - 3) + 1;
      let du = 0;
      let dv = 0;
      let speed = 1;
      let water = 1;
      let soil = 0;
      for (let life = 0; life < 34; life += 1) {
        const column = Math.floor(u);
        const row = Math.floor(v);
        const at = row * WIDE + column;
        if (shore[at] <= 0) {
          break;
        }
        const x = u - column;
        const y = v - row;
        const a = height[at];
        const b = height[at + 1];
        const c = height[at + WIDE];
        const d = height[at + WIDE + 1];
        const slopeU = (b - a) * (1 - y) + (d - c) * y;
        const slopeV = (c - a) * (1 - x) + (d - b) * x;
        du = du * 0.12 - slopeU * 0.88;
        dv = dv * 0.12 - slopeV * 0.88;
        const pace = Math.hypot(du, dv);
        if (pace < 1e-7) {
          break;
        }
        du /= pace;
        dv /= pace;
        u += du;
        v += dv;
        if (u < 1 || v < 1 || u >= COLUMNS - 2 || v >= ROWS - 2) {
          break;
        }
        const old = a * (1 - x) * (1 - y) + b * x * (1 - y) + c * (1 - x) * y + d * x * y;
        const change = this.cellHeight(u, v) - old;
        const room = Math.max(-change, 0.0008) * speed * water * 1.5;
        if (soil > room || change > 0) {
          const left = change > 0 ? Math.min(change, soil) : (soil - room) * 0.3;
          soil -= left;
          height[at] += left * (1 - x) * (1 - y);
          height[at + 1] += left * x * (1 - y);
          height[at + WIDE] += left * (1 - x) * y;
          height[at + WIDE + 1] += left * x * y;
        } else {
          const taken = Math.min((room - soil) * 0.3, -change);
          soil += taken;
          // From a small patch, or the drops dig needle holes.
          height[at] -= taken * 0.22;
          height[at + 1] -= taken * 0.18;
          height[at + WIDE] -= taken * 0.18;
          height[at + WIDE + 1] -= taken * 0.14;
          height[at - 1] -= taken * 0.14;
          height[at - WIDE] -= taken * 0.14;
        }
        speed = Math.sqrt(Math.max(0, speed * speed - change * 60));
        water *= 0.97;
      }
    }
  }

  private cellHeight(u: number, v: number): number {
    const at = Math.floor(v) * WIDE + Math.floor(u);
    const { height } = this;
    const x = u % 1;
    const y = v % 1;
    return (height[at] * (1 - x) + height[at + 1] * x) * (1 - y)
      + (height[at + WIDE] * (1 - x) + height[at + WIDE + 1] * x) * y;
  }

  /** Beaches, the floor of the sea and the hollows of the lakes. */
  private finish(i: number): void {
    const shore = this.shore[i];
    if (shore <= 0) {
      this.height[i] = Math.max(-0.2, shore * 2.2);
      return;
    }
    let height = Math.min(shore * 1.7, 0.042) + Math.max(0, this.height[i]) * smooth(0.005, 0.1, shore);
    for (const { lake, depth } of this.lakes) {
      const bank = smooth(-0.16, 0, depth[i]);
      height = lerp(height, lake.level + (depth[i] > 0 && lake.salt !== true ? -0.03 : 0.004), bank);
    }
    this.height[i] = height;
  }
}
