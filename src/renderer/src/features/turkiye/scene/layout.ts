// Where the 36 tiles lie: a frame of tiles around the map, in board units.
import { TURKIYE_RULES } from "@shared/turkiye-rules";

export const INNER_W = 10;
export const INNER_D = 6.3;
export const TILE_DEPTH = 1.6;
export const TILE_TOP = 0.12;
export const TILE_COUNT = TURKIYE_RULES.tiles.length;
const SIDE = INNER_D / 6;

export type TileSide = "front" | "right" | "back" | "left" | "corner";

export interface TileRect {
  x: number;
  z: number;
  w: number;
  d: number;
  side: TileSide;
}

export function tileRect(tile: number): TileRect {
  const ex = (INNER_W + TILE_DEPTH) / 2;
  const ez = (INNER_D + TILE_DEPTH) / 2;
  const corner = (x: number, z: number): TileRect =>
    ({ x, z, w: TILE_DEPTH, d: TILE_DEPTH, side: "corner" });
  if (tile === 0) {
    return corner(-ex, ez);
  }
  if (tile <= 10) {
    return { x: -INNER_W / 2 + tile - 0.5, z: ez, w: 1, d: TILE_DEPTH, side: "front" };
  }
  if (tile === 11) {
    return corner(ex, ez);
  }
  if (tile <= 17) {
    return { x: ex, z: INNER_D / 2 - (tile - 11.5) * SIDE, w: TILE_DEPTH, d: SIDE, side: "right" };
  }
  if (tile === 18) {
    return corner(ex, -ez);
  }
  if (tile <= 28) {
    return { x: INNER_W / 2 - (tile - 18.5), z: -ez, w: 1, d: TILE_DEPTH, side: "back" };
  }
  if (tile === 29) {
    return corner(-ex, -ez);
  }
  return { x: -ex, z: -INNER_D / 2 + (tile - 29.5) * SIDE, w: TILE_DEPTH, d: SIDE, side: "left" };
}

/** Unit vector from a tile towards the map; [0, 0] for corners. */
export function inward(side: TileSide): [number, number] {
  switch (side) {
    case "front": return [0, -1];
    case "back": return [0, 1];
    case "left": return [1, 0];
    case "right": return [-1, 0];
    case "corner": return [0, 0];
  }
}

export interface PawnSlot {
  x: number;
  z: number;
  scale: number;
}

/** By how many share a tile: how big they are and how far apart they stand. */
const CROWD = [
  { scale: 1.06, along: 0, step: 0 },
  { scale: 1.06, along: 0.46, step: 0.46 },
  { scale: 1.06, along: 0.46, step: 0.46 },
  { scale: 1.06, along: 0.46, step: 0.46 },
  { scale: 0.97, along: 0.44, step: 0.42 },
  { scale: 0.97, along: 0.44, step: 0.42 },
];

/** Before the start: one staggered line across the first corner, square to a
 *  camera turned by `turn`, so that nobody hides anybody's face. */
export function lineSlot(count: number, index: number, turn: number): PawnSlot {
  const { x, z } = tileRect(0);
  const along = (index - (count - 1) / 2) * 0.44;
  const near = index % 2 === 0 ? 0.13 : -0.13;
  return {
    // A step inwards: the line is longer than the corner.
    x: x + 0.22 + Math.cos(turn) * along + Math.sin(turn) * near,
    z: z - Math.sin(turn) * along + Math.cos(turn) * near,
    scale: CROWD[Math.min(CROWD.length, count) - 1].scale,
  };
}

/** Where somebody walks over a tile: beside those who stand at its edge, and
 *  around the outside of whoever stands in a corner. */
export function passing(tile: number): { x: number; z: number } {
  const { x, z, side } = tileRect(tile);
  if (side === "corner") {
    return { x: x + Math.sign(x) * 0.5, z: z + Math.sign(z) * 0.5 };
  }
  const [inX, inZ] = inward(side);
  return { x: x - inX * 0.04, z: z - inZ * 0.04 };
}

/** Pawns gather at the outer edge, so the name of the tile stays readable. */
export function pawnSlot(tile: number, count: number, index: number): PawnSlot {
  const rect = tileRect(tile);
  const { scale, along, step } = CROWD[Math.min(CROWD.length, count) - 1];
  if (rect.side === "corner") {
    const row = Math.floor(index / 3);
    const inRow = row === 0 ? Math.min(3, count) : count - 3;
    // Two rows stand staggered, so that nobody hides right behind another.
    const shift = count > 3 ? (row === 0 ? -0.1 : 0.1) : 0;
    return {
      x: rect.x + ((index % 3) - (inRow - 1) / 2) * 0.48 + shift,
      z: rect.z + (count > 3 ? -0.18 + row * 0.6 : 0.1),
      scale,
    };
  }
  const [inX, inZ] = inward(rect.side);
  // The odd one out stands in the middle of its row.
  const alone = index === count - 1 && index % 2 === 0;
  const side = alone ? 0 : ((index % 2) - 0.5) * along;
  const out = TILE_DEPTH / 2 - 0.19 - Math.floor(index / 2) * step;
  return {
    x: rect.x - inX * out + (inX === 0 ? side : 0),
    z: rect.z - inZ * out + (inX === 0 ? 0 : side),
    scale,
  };
}
