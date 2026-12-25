// Where the 36 tiles lie: a frame of tiles around the map, in board units.
import { TURKIYE_RULES } from "@shared/turkiye-rules";
import { PAWN_BASE } from "./characters";

/** Every place is the same square: 12 of them along the front and the back row,
 *  8 down each side, the corners counted in both. */
export const CELL = 1.2;
export const INNER_W = 10 * CELL;
export const INNER_D = 6 * CELL;
/** The enamel lip around the outermost squares, and the whole board with it. */
export const LIP = 0.23;
export const BASE_W = INNER_W + 2 * (CELL + LIP);
export const BASE_D = INNER_D + 2 * (CELL + LIP);
export const TILE_TOP = 0.12;
export const TILE_COUNT = TURKIYE_RULES.tiles.length;
/** The map is modelled in its own units and scaled up to fill the frame. */
export const MAP_W = 10.5;
export const MAP_D = 6.3;
export const MAP_SCALE = INNER_W / MAP_W;

export interface TileRect {
  x: number;
  z: number;
  w: number;
  d: number;
}

export function tileRect(tile: number): TileRect {
  const ex = (INNER_W + CELL) / 2;
  const ez = (INNER_D + CELL) / 2;
  const at = (x: number, z: number): TileRect => ({ x, z, w: CELL, d: CELL });
  if (tile <= 11) {
    return at(-ex + tile * CELL, ez);
  }
  if (tile <= 18) {
    return at(ex, ez - (tile - 11) * CELL);
  }
  if (tile <= 29) {
    return at(ex - (tile - 18) * CELL, -ez);
  }
  return at(-ex, -ez + (tile - 29) * CELL);
}

export interface PawnSlot {
  x: number;
  z: number;
  scale: number;
}

/** Bigger than drawn; a longer line at the start is packed closer, and whoever
 *  walks is a little smaller, to fit between the squares' buildings and the rim. */
const SIZE = 1.06;
const PACKED = 0.95;
export const WALKING = 0.95;

/** Before the start: one staggered line across the first corner, square to a
 *  camera turned by `turn`, so that nobody hides anybody's face. */
export function lineSlot(count: number, index: number, turn: number): PawnSlot {
  const { x, z } = tileRect(0);
  const along = (index - (count - 1) / 2) * 0.44;
  const near = index % 2 === 0 ? 0.13 : -0.13;
  return {
    // A step inwards: the line is longer than the corner.
    x: x + 0.4 + Math.cos(turn) * along + Math.sin(turn) * near,
    z: z - 0.06 - Math.sin(turn) * along + Math.cos(turn) * near,
    scale: count > 4 ? PACKED : SIZE,
  };
}

type Point = Pick<PawnSlot, "x" | "z">;

const [SIDE, NEAR] = [(INNER_W + CELL) / 2, (INNER_D + CELL) / 2];
const STEP = PAWN_BASE * WALKING;
/** Along the front and the sides one walks on the rim. At the back the landmarks
 *  and the houses stand there, so the way runs along the shore. */
const RIM = CELL / 2 + LIP - STEP;
const SHORE = 0.55;

/** Moves a point onto the straight way that leads on from `tile`. */
function along(tile: number, { x, z }: Point): Point {
  if (tile < 11) {
    return { x, z: NEAR + RIM };
  }
  if (tile < 18) {
    return { x: SIDE + RIM, z };
  }
  return tile < 29 ? { x, z: -NEAR + SHORE } : { x: -SIDE - RIM, z };
}

const before = (tile: number): number => (tile + TILE_COUNT - 1) % TILE_COUNT;

/** Where somebody walks past a tile; on a corner the two ways meet. */
export const passing = (tile: number): Point => along(tile, along(before(tile), tileRect(tile)));

/** On foot from one place to another: straight out to the way and along it, so
 *  around everybody who stands there, the buildings and the landmarks. */
export function route(from: number, tile: number, start: Point, end: Point): Point[] {
  const between = Array.from({ length: (tile - from + TILE_COUNT) % TILE_COUNT - 1 }, (_, i) => passing((from + 1 + i) % TILE_COUNT));
  return [start, along(from, start), ...between, along(before(tile), end), end];
}

/** Where a square's model ends, from its middle: the car on Trafik, the landmarks,
 *  and the buildings of a city, for which there is always room. */
const SOLID = { corner: -0.08, transport: -0.08, utility: -0.08, city: -0.22, card: -0.59 };

/** The part of a square one may stand on, from its middle. Whoever could still
 *  walk past needs the way; with all six there, nobody can. */
function room(tile: number, count: number): { left: number; right: number; far: number; near: number } {
  const { x, z } = tileRect(tile);
  const edge = CELL / 2 - 0.01;
  const free = count < 6;
  const rim = RIM - STEP;
  return {
    left: free && x < -INNER_W / 2 && tile !== 29 ? -rim : -edge,
    right: free && x > INNER_W / 2 && tile !== 18 ? rim : edge,
    far: SOLID[TURKIYE_RULES.tiles[tile].kind],
    near: !free ? edge : z > INNER_D / 2 ? rim : z < -INNER_D / 2 ? SHORE - STEP : edge,
  };
}

/** One line from side to side; when it gets too tight, every second one stands
 *  further back, and only then they are drawn smaller. */
export function pawnSlot(tile: number, count: number, index: number): PawnSlot {
  const rect = tileRect(tile);
  const { left, right, far, near } = room(tile, count);
  // The first one stands away from the way, and alone not on the start of a name.
  const eastward = rect.x > INNER_W / 2 || (count > 1 && rect.x > -INNER_W / 2);
  for (let scale = SIZE; ; scale -= 0.01) {
    const base = PAWN_BASE * scale;
    const apart = 2 * base * 1.02;
    const next = count > 1 ? (right - left - 2 * base) / (count - 1) : apart;
    const back = Math.sqrt(Math.max(0, apart ** 2 - next ** 2));
    if (scale < 0.6 || (2 * base + back <= near - far && next * 2 >= apart)) {
      return {
        x: rect.x + (eastward ? left + base + next * index : right - base - next * index),
        z: rect.z + near - base - (index % 2) * back,
        scale,
      };
    }
  }
}
