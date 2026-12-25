// What grows and lies on the land: its colours as one picture, and where trees stand.
import { Color } from "three";
import { LAKES, RIVERS, type Point, project } from "./geography";
import { INNER_D, INNER_W } from "./layout";
import { lerp, steady } from "./motion";
import { canvas2d } from "./palette";
import { COLUMNS, ROWS, blend, noise, smooth, type Terrain } from "./terrain";

const WIDE = COLUMNS + 1;
/** Pixels of the picture per board unit. */
const PX = 204.8;

/** Land colours by place; each point is a mix of the nearest ones. */
const TONES = (
  [
    [[27.2, 41.4], "#a5bd58"], [[29.8, 40.9], "#6fa548"], [[33.5, 41.6], "#4f9443"],
    [[37.5, 40.9], "#4a9345"], [[41.0, 41.0], "#3f8b43"], [[27.6, 39.6], "#83ac4c"],
    [[28.0, 38.3], "#9cb553"], [[29.0, 37.3], "#83a94c"], [[31.6, 36.9], "#77a647"],
    [[35.3, 37.0], "#9dbb52"], [[30.6, 39.0], "#c4b860"], [[32.6, 39.6], "#e0bd68"],
    [[33.0, 38.2], "#ecc671"], [[34.8, 38.9], "#e6b968"], [[36.4, 39.6], "#cdb863"],
    [[38.8, 39.2], "#b3ae5f"], [[41.0, 39.9], "#97a957"], [[42.6, 40.5], "#8bab55"],
    [[43.4, 38.9], "#a5ab5c"], [[37.6, 37.3], "#d9b562"], [[39.4, 37.2], "#ecc070"],
    [[41.6, 37.5], "#e3b566"], [[44.0, 37.6], "#a8a85c"], [[33.8, 40.4], "#b2b45a"],
  ] as [Point, string][]
).map(([at, color]) => ({ at: project(at), color: new Color(color) }));

/** How gladly trees grow, by place. */
const WOODS = (
  [
    [[27.6, 41.8], 0.8], [[27.0, 41.1], 0.16], [[29.8, 41.0], 0.72], [[31.6, 40.9], 0.95], [[33.6, 41.6], 0.95],
    [[35.6, 41.2], 0.45], [[37.4, 40.9], 0.8], [[39.6, 40.8], 0.9], [[41.3, 41.1], 0.95], [[43.0, 41.0], 0.3],
    [[27.0, 39.7], 0.6], [[28.4, 39.4], 0.55], [[29.6, 39.9], 0.5], [[27.8, 38.4], 0.3], [[28.4, 37.3], 0.72],
    [[29.6, 36.8], 0.7], [[31.4, 37.2], 0.75], [[33.2, 36.6], 0.7], [[34.8, 37.3], 0.55], [[36.3, 37.0], 0.6],
    [[31.0, 39.0], 0.08], [[33.0, 39.2], 0.02], [[34.8, 38.6], 0.03], [[36.6, 39.6], 0.1], [[38.8, 39.4], 0.16],
    [[41.2, 39.8], 0.16], [[43.4, 38.6], 0.05], [[38.8, 37.4], 0.03], [[41.4, 37.5], 0.03], [[37.2, 38.2], 0.2],
  ] as [Point, number][]
).map(([at, value]) => ({ at: project(at), value }));

const ROCK = new Color("#94795f");
const CLIFF = new Color("#b59a78");
const SNOW = new Color("#ffffff");
const SAND = new Color("#f4dda2");
const SALT = new Color("#fbeee9");
const MEADOW = new Color("#7fae4a");
const FIELDS = ["#f0d07a", "#d6a74e", "#c9c065", "#e6b45a", "#a9b457"];

/** Average height around every point: what lies above it catches the light. */
function blurred(field: Float32Array, reach: number): Float32Array {
  let from = field;
  for (const [stride, length, lines, step] of [[1, WIDE, ROWS + 1, WIDE], [WIDE, ROWS + 1, WIDE, 1]]) {
    const to = new Float32Array(field.length);
    for (let line = 0; line < lines; line += 1) {
      const start = line * step;
      let sum = 0;
      for (let i = -reach; i < length + reach; i += 1) {
        sum += i + reach < length ? from[start + (i + reach) * stride] : 0;
        sum -= i - reach - 1 >= 0 ? from[start + (i - reach - 1) * stride] : 0;
        if (i >= 0 && i < length) {
          to[start + i * stride] = sum / (reach * 2 + 1);
        }
      }
    }
    from = to;
  }
  return from;
}

/** One pixel per grid point of the terrain. */
function colors(terrain: Terrain): HTMLCanvasElement {
  const { height, shore, lakes } = terrain;
  const [canvas, g] = canvas2d(WIDE, ROWS + 1);
  const image = g.createImageData(WIDE, ROWS + 1);
  const mean = blurred(height, 4);
  const color = new Color();
  const salt = lakes.find(({ lake }) => lake.salt === true);
  terrain.each((i, x, z) => {
    if (shore[i] < -0.1) {
      return;
    }
    const h = height[i];
    let total = 1e-9;
    let r = 0;
    let gr = 0;
    let b = 0;
    for (const { at, color: tone } of TONES) {
      const weight = Math.exp(-((x - at[0]) ** 2 + (z - at[1]) ** 2) / 0.26) + 1e-7;
      total += weight;
      r += tone.r * weight;
      gr += tone.g * weight;
      b += tone.b * weight;
    }
    color.setRGB(r / total, gr / total, b / total);
    const east = Math.min(i + 1, height.length - 1);
    const south = Math.min(i + WIDE, height.length - 1);
    const steep = Math.hypot(height[east] - h, height[south] - h) / 0.0297;
    const above = h - mean[i];
    const patchy = noise(x * 6, z * 6) - 0.5;
    // Valley floors are greener than the slopes around them.
    color.lerp(MEADOW, smooth(0.004, 0.035, -above) * 0.4);
    color.lerp(CLIFF, smooth(0.45, 0.9, steep + patchy * 0.3) * 0.6);
    color.lerp(ROCK, smooth(0.34, 0.56, h + above * 1.6 + patchy * 0.1) * 0.85);
    const snowline = 0.66 - 0.07 * smooth(1.2, 4, x);
    color.lerp(SNOW, smooth(snowline, snowline + 0.07, h + above * 1.2 + patchy * 0.08));
    color.multiplyScalar(1 + Math.max(-0.3, Math.min(0.22, above * 3.4)) + (noise(x * 13, z * 13) - 0.5) * 0.1);
    if (salt !== undefined) {
      color.lerp(SALT, smooth(-0.03, 0.02, salt.depth[i]));
    }
    color.lerp(SAND, 1 - smooth(0.02, 0.06, shore[i]));
    const { r: red, g: green, b: blue } = color.convertLinearToSRGB();
    image.data.set([red * 255, green * 255, blue * 255, 255], i * 4);
  });
  g.putImageData(image, 0, 0);
  return canvas;
}

/** Patchwork of fields on the plains people farm. */
function fields(g: CanvasRenderingContext2D, terrain: Terrain): void {
  const plains: [Point, number][] = [
    [[27.2, 41.35], 0.36], [[32.6, 38.0], 0.5], [[32.2, 39.3], 0.42], [[35.35, 37.0], 0.26], [[39.1, 37.1], 0.42], [[34.6, 39.6], 0.34],
    [[36.4, 40.9], 0.16], [[30.4, 39.7], 0.26],
  ];
  plains.forEach(([place, reach], plain) => {
    const [cx, cz] = project(place);
    const turn = steady(plain + 0.5) * 0.9 - 0.45;
    for (let row = -5; row <= 5; row += 1) {
      for (let column = -5; column <= 5; column += 1) {
        const seed = plain * 211 + row * 17 + column;
        const u = (column + (steady(seed) - 0.5) * 0.5) * reach * 0.19;
        const v = (row + (steady(seed + 0.4) - 0.5) * 0.3) * reach * 0.16;
        const x = cx + u * Math.cos(turn) - v * Math.sin(turn);
        const z = cz + u * Math.sin(turn) + v * Math.cos(turn);
        if (Math.hypot(u, v) > reach * (0.7 + 0.3 * steady(seed + 0.8)) || terrain.sample(terrain.shore, x, z) < 0.1) {
          continue;
        }
        g.save();
        g.translate(x, z);
        g.rotate(turn);
        g.globalAlpha = 0.42;
        g.fillStyle = FIELDS[Math.floor(steady(seed + 0.6) * FIELDS.length)];
        g.fillRect(-reach * 0.085, -reach * 0.07, reach * 0.17, reach * 0.14);
        g.restore();
      }
    }
  });
}

export function paintLand(terrain: Terrain): HTMLCanvasElement {
  const [canvas, g] = canvas2d(INNER_W * PX, INNER_D * PX);
  const base = colors(terrain);
  g.imageSmoothingQuality = "high";
  // The grid points are pixel centres, so the picture sits half a cell over.
  const sx = canvas.width / COLUMNS;
  const sz = canvas.height / ROWS;
  g.drawImage(base, -sx / 2, -sz / 2, base.width * sx, base.height * sz);
  const [grain, dots] = canvas2d(256, 256);
  const speckles = dots.createImageData(256, 256);
  for (let i = 0; i < 256 * 256; i += 1) {
    const v = steady(i * 0.731) * 255;
    speckles.data.set([v, v, v, 34], i * 4);
  }
  dots.putImageData(speckles, 0, 0);
  g.globalCompositeOperation = "overlay";
  g.fillStyle = g.createPattern(grain, "repeat") ?? "transparent";
  g.fillRect(0, 0, canvas.width, canvas.height);
  g.globalCompositeOperation = "source-over";

  g.translate(canvas.width / 2, canvas.height / 2);
  g.scale(PX, PX);
  fields(g, terrain);
  g.lineCap = "round";
  g.lineJoin = "round";
  for (const river of RIVERS) {
    for (const [width, color, alpha] of [[0.05, "#7fae4a", 0.5], [0.019, "#4fb3cf", 1]] as const) {
      g.strokeStyle = color;
      g.globalAlpha = alpha;
      // Grows on its way to the sea.
      river.slice(1).forEach(([x, z], i) => {
        const before = river[Math.max(0, i - 1)];
        const [ax, az] = river[i];
        g.lineWidth = width * lerp(0.45, 1.1, i / river.length);
        g.beginPath();
        if (i === 0) {
          g.moveTo(ax, az);
        } else {
          g.moveTo((before[0] + ax) / 2, (before[1] + az) / 2);
        }
        g.quadraticCurveTo(ax, az, i === river.length - 2 ? x : (ax + x) / 2, i === river.length - 2 ? z : (az + z) / 2);
        g.stroke();
      });
    }
  }
  g.globalAlpha = 1;
  g.strokeStyle = "#ecd9a4";
  g.lineWidth = 0.03;
  for (const { shore, salt } of LAKES) {
    if (salt !== true) {
      g.beginPath();
      shore.forEach(([x, z]) => g.lineTo(x, z));
      g.closePath();
      g.stroke();
    }
  }
  return canvas;
}

/** 0 to 1: whole groves with open ground between them, not a sprinkle everywhere. */
export function woodland(terrain: Terrain, x: number, z: number): number {
  const shore = terrain.sample(terrain.shore, x, z);
  if (shore < 0.075) {
    return 0;
  }
  const height = terrain.sample(terrain.height, x, z);
  if (height > 0.5 || terrain.lakes.some(({ depth }) => terrain.sample(depth, x, z) > -0.05)) {
    return 0;
  }
  return blend(WOODS, x, z, 0.16) * smooth(0.22, 0.62, noise(x * 3.1 + 3, z * 3.1 + 8)) * smooth(0.52, 0.4, height);
}
