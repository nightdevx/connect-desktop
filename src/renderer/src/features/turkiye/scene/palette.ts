import { Color } from "three";

export const INK = "#22303a";
export const CREAM = "#fdf6e8";
export const PALETTE = {
  frame: "#17535d",
  rim: "#e2b657",
  card: "#fffaf0",
  transport: "#17355c",
  utility: "#2f3b40",
  sans: "#e0533a",
  fon: "#2c7f7a",
  roof: "#d3392f",
  gold: "#ffc933",
} as const;

export const CORNER_COLORS = {
  start: "#2f8a5b",
  tea: "#b4513a",
  festival: "#7d5299",
  traffic: "#cf9420",
} as const;

export function mix(a: string, b: string, t: number): string {
  return `#${new Color(a).lerpColors(new Color(a), new Color(b), t).getHexString()}`;
}

const FAMILY =
  '"Bahnschrift", "DIN Condensed", "DIN Alternate", "Arial Narrow", sans-serif';

export function setFont(g: CanvasRenderingContext2D, px: number, weight = 700): void {
  g.font = `${weight} condensed ${px}px ${FAMILY}`;
}

/** Every line is set this large and the canvas scaled to its size. Where Windows
 *  does not smooth text, a letter is a whole number of the font's pixels wide: on
 *  the squares, drawn in board units, that would be none at all. */
const EM = 100;

/** Writes one centred line that never gets wider than `width`. */
export function writeLine(
  g: CanvasRenderingContext2D,
  text: string,
  x: number,
  y: number,
  width: number,
  px: number,
  stretch = 1,
): void {
  setFont(g, EM);
  // A long name is first set narrower and only then smaller.
  const fit = (width * EM) / (px * g.measureText(text).width);
  const narrow = Math.min(1, Math.max(0.84, fit));
  const size = Math.min(px, (px * fit) / narrow) / EM;
  g.save();
  g.translate(x, y);
  g.scale(narrow * size, stretch * size);
  g.textAlign = "center";
  g.textBaseline = "alphabetic";
  // Capitals are about 0.7 em high, so this puts them, not the em box, on y.
  g.fillText(text, 0, EM * 0.35);
  g.restore();
}

export function canvas2d(
  width: number,
  height: number,
): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const canvas = document.createElement("canvas");
  canvas.width = Math.ceil(width);
  canvas.height = Math.ceil(height);
  const g = canvas.getContext("2d");
  if (g === null) {
    throw new Error("2D canvas is not available");
  }
  return [canvas, g];
}
