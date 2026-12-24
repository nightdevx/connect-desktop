// Height and colour of the land at any point of the map.
import { Color } from "three";
import { LAKES, LAND, PEAKS, RANGES, type Lake, type Point, project } from "./geography";
import { clamp, lerp } from "./motion";

const step = (from: number, to: number, value: number): number => {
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
  const u = step(0, 1, x - i);
  const v = step(0, 1, y - j);
  return lerp(
    lerp(cell(i, j), cell(i + 1, j), u),
    lerp(cell(i, j + 1), cell(i + 1, j + 1), u),
    v,
  );
}

/** Sharp crests where plain noise has soft middles. */
const ridged = (x: number, y: number): number => 1 - Math.abs(2 * noise(x, y) - 1);

/** Distance to the nearest point of a line, and how far along it that point is. */
function nearest(x: number, z: number, line: Point[]): [number, number] {
  let best = Infinity;
  let along = 0;
  let walked = 0;
  for (let i = 1; i < line.length; i += 1) {
    const [ax, az] = line[i - 1];
    const dx = line[i][0] - ax;
    const dz = line[i][1] - az;
    const length = Math.hypot(dx, dz);
    const t = clamp(((x - ax) * dx + (z - az) * dz) / (length * length), 0, 1);
    const distance = Math.hypot(x - ax - dx * t, z - az - dz * t);
    if (distance < best) {
      best = distance;
      along = walked + t * length;
    }
    walked += length;
  }
  return [best, along];
}

/** Signed distance to the coast, positive on land. */
export function coast(x: number, z: number): number {
  let distance = Infinity;
  let inside = false;
  for (const line of LAND) {
    for (let i = 0; i < line.length; i += 1) {
      const [ax, az] = line[i];
      const [bx, bz] = line[(i + 1) % line.length];
      const dx = bx - ax;
      const dz = bz - az;
      const t = clamp(((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz), 0, 1);
      distance = Math.min(distance, (x - ax - dx * t) ** 2 + (z - az - dz * t) ** 2);
      if (az > z !== bz > z && x < (dx * (z - az)) / dz + ax) {
        inside = !inside;
      }
    }
  }
  return Math.sqrt(distance) * (inside ? 1 : -1);
}

export const lakeReach = (lake: Lake, x: number, z: number): number => {
  const dx = (x - lake.at[0]) / lake.rx;
  const dz = (z - lake.at[1]) / lake.rz;
  // Uneven shores, or the lakes look like coins.
  return Math.hypot(dx, dz) * (1 + 0.13 * Math.sin(3 * Math.atan2(dz, dx) + 0.8));
};

export function heightAt(x: number, z: number, shore = coast(x, z)): number {
  if (shore <= 0) {
    return Math.max(-0.25, shore * 1.6);
  }
  // Coast, coastal plain, then the plateau, which climbs towards the east.
  let height = Math.min(shore * 1.6, 0.075)
    + step(0.08, 0.75, shore) * (0.07 + 0.13 * step(-1.5, 3.2, x));
  let mountain = 0;
  RANGES.forEach((range, index) => {
    const [distance, along] = nearest(x, z, range.line);
    if (distance > range.width * 1.5) {
      return;
    }
    // Spurs reach out to both sides and the crest rises and falls along the chain.
    const spur = ridged(along * 3.6 + index * 7, distance * 1.6 + index);
    const reach = range.width * (0.72 + 0.62 * spur);
    const crest = 0.42 + 0.72 * ridged(along * 1.9 + index * 3.1, 0.5) ** 1.5;
    mountain = Math.max(mountain, range.height * crest * Math.max(0, 1 - distance / reach) ** 1.15);
  });
  height += mountain * step(0.02, 0.2, shore);
  for (const { at, height: top, radius } of PEAKS) {
    const dx = x - at[0];
    const dz = z - at[1];
    const angle = Math.atan2(dz, dx);
    const reach = radius * (1 + 0.1 * Math.sin(angle * 5 + top * 9) + 0.05 * Math.sin(angle * 9));
    height = Math.max(height, height * 0.8 + top * Math.max(0, 1 - Math.hypot(dx, dz) / reach) ** 1.45);
  }
  height += (noise(x * 5, z * 5) - 0.5) * 0.035 * step(0.05, 0.3, shore);
  for (const lake of [LAKES.van, LAKES.tuz]) {
    height = lerp(lake.level - 0.02, height, step(1.02, 1.6, lakeReach(lake, x, z)));
  }
  return height;
}

/** Land colours by place; each point is a mix of the nearest ones. */
const TONES: [Point, string][] = (
  [
    [[27.4, 41.4], "#a9c07a"], [[30.5, 40.8], "#8fb56c"], [[33.5, 41.5], "#7dab62"],
    [[37.5, 40.9], "#74a75f"], [[41.0, 41.0], "#6aa15c"], [[27.8, 39.4], "#a5bd72"],
    [[28.0, 38.0], "#b4c078"], [[29.5, 37.1], "#a3b86d"], [[31.8, 36.8], "#98b567"],
    [[35.3, 37.0], "#a9ba6c"], [[31.2, 39.2], "#d6cb85"], [[33.0, 39.2], "#ead191"],
    [[34.5, 38.6], "#ebcd8d"], [[36.6, 39.3], "#dec987"], [[39.0, 39.4], "#c3bd82"],
    [[42.0, 39.9], "#b1b87f"], [[43.6, 38.6], "#c0b684"], [[37.5, 37.2], "#d8c283"],
    [[39.6, 37.3], "#e6c78c"], [[42.0, 37.4], "#dcb884"],
  ] as [Point, string][]
).map(([at, color]) => [project(at), color]);
const tones = TONES.map(([at, color]) => ({ at, color: new Color(color) }));
const ROCK = new Color("#b7a591");
const SNOW = new Color("#ffffff");
const SAND = new Color("#f7e6b8");
const SALT = new Color("#fdf3ee");

/** `flatness` is the normal's y: 1 on level ground. */
export function landColor(out: Color, x: number, z: number, height: number, flatness: number, shore: number): Color {
  let total = 0;
  let r = 0;
  let g = 0;
  let b = 0;
  for (const { at, color } of tones) {
    const weight = Math.exp(-((x - at[0]) ** 2 + (z - at[1]) ** 2) / 0.34) + 1e-7;
    total += weight;
    r += color.r * weight;
    g += color.g * weight;
    b += color.b * weight;
  }
  out.setRGB(r / total, g / total, b / total);
  out.multiplyScalar(0.93 + 0.13 * noise(x * 2.4 + 5, z * 2.4));
  out.lerp(ROCK, 0.8 * Math.max(step(0.42, 0.58, height), step(0.3, 0.46, height) * step(0.84, 0.6, flatness)));
  const snowline = 0.59 - 0.06 * step(1, 4, x) + (noise(x * 9, z * 9) - 0.5) * 0.07;
  out.lerp(SNOW, step(snowline, snowline + 0.05, height));
  out.lerp(SALT, step(1.35, 1.0, lakeReach(LAKES.tuz, x, z)));
  return out.lerp(SAND, step(0.085, 0.015, shore));
}

/** How gladly trees grow here, 0 to 1: the wet north, the southern slopes. */
export function woodland(x: number, z: number, height: number, shore: number): number {
  if (shore < 0.09 || height > 0.46 || lakeReach(LAKES.van, x, z) < 1.5 || lakeReach(LAKES.tuz, x, z) < 1.8) {
    return 0;
  }
  const north = step(-1.15, -1.5, z) * step(-3.0, -1.6, x);
  const south = step(0.75, 1.0, z) * step(0.9, 0.3, x) * step(-3.0, -2.6, x);
  const west = 0.75 * step(-2.2, -2.8, x) * step(0.9, 0.5, z);
  // Whole groves with open ground between them, not a sprinkle everywhere.
  return Math.max(north, south, west) * step(0.47, 0.6, noise(x * 2.7 + 3, z * 2.7 + 8));
}
