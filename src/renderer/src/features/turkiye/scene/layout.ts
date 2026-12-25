// Where the 36 tiles lie: a frame of tiles around the map, in board units.
import { TURKIYE_RULES } from "@shared/turkiye-rules";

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

/** Bigger than drawn; five and six on one square stand three abreast. */
const SIZE = 1.06;
const PACKED = 0.95;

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

/** Which way is out: -1 or 1 along an outer edge, 0 across it; a corner has two. */
const outward = ({ x, z }: TileRect): [number, number] => [
  Math.abs(x) > INNER_W / 2 ? Math.sign(x) : 0,
  Math.abs(z) > INNER_D / 2 ? Math.sign(z) : 0,
];

/** Where somebody walks past a tile: along the outer edge, so around those who
 *  stand on it, its buildings and its landmark. */
export function passing(tile: number): { x: number; z: number } {
  const rect = tileRect(tile);
  const [outX, outZ] = outward(rect);
  return { x: rect.x + (outX * CELL) / 2, z: rect.z + (outZ * CELL) / 2 };
}

/** Where on a square they stand, by how many there are: to the side, and how
 *  many rows back. A row behind another is shifted, so that nobody is hidden. */
const SPOTS: [number, number][][] = [
  [[0.36, 0]],
  [[-0.36, 0], [0.36, 0]],
  [[-0.36, 0], [0.36, 0], [0, 1]],
  [[-0.36, 0], [0.12, 0], [-0.12, 1], [0.36, 1]],
  [[-0.41, 0], [0, 0], [0.41, 0], [-0.205, 1], [0.205, 1]],
  [[-0.41, 0], [0, 0], [0.41, 0], [-0.41, 1], [0, 1], [0.41, 1]],
];

/** One or two leave the way around the board free, and the middle of the name;
 *  from three on they need the whole square. */
export function pawnSlot(tile: number, count: number, index: number): PawnSlot {
  const rect = tileRect(tile);
  const [outX, outZ] = outward(rect);
  const [side, row] = SPOTS[Math.min(SPOTS.length, count) - 1][index];
  const few = count < 3;
  return {
    x: rect.x + (few && outX !== 0 ? (index === 0 ? -0.36 : 0.12) * outX : side),
    z: rect.z + (few && outZ > 0 ? 0.13 : 0.36) - row * 0.43,
    scale: count > 4 ? PACKED : SIZE,
  };
}
