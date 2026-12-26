// What is printed on a square. All of them share one layout and are drawn upright
// for the default camera: nobody has to turn the board to read it.
import type { TurkiyeDeck, TurkiyeTile, TurkiyeTileRule } from "@shared/turkiye";
import { TURKIYE_REGION_COLORS } from "@shared/turkiye";
import { TURKIYE_RULES } from "@shared/turkiye-rules";
import { CELL } from "./layout";
import { CORNER_COLORS, INK, PALETTE, canvas2d, mix, setFont, writeLine } from "./palette";

/** Texture pixels per board unit. */
const PX = 256;
/** The printed part of a square; its middle is the middle of the square. */
export const FACE = CELL - 0.06;
/** From the far edge of a city down to the end of its region's colour. */
export const STRIP = 0.38;
/** Where the middle of a city's houses is: in the middle of that colour. */
export const BUILT = (STRIP - (CELL + FACE) / 2) / 2;
/** The owner's plate over the foot of a square: its middle, depth and height. */
export const PLATE = { z: 0.4, d: 0.34, h: 0.02 };
/** The coin at its left end, from the middle of the plate. */
export const COIN = { x: -0.4, r: 0.155 };
/** The camera looks down at a slant, which squashes what lies flat; taller
 *  letters come out right again. */
const STRETCH = 1.16;

export function tileColor(tile: TurkiyeTileRule): string {
  switch (tile.kind) {
    case "city": return tile.region === "" ? PALETTE.card : TURKIYE_REGION_COLORS[tile.region];
    case "transport": return PALETTE.transport;
    case "utility": return PALETTE.utility;
    case "card": return deckColor(tile.deck === "fon" ? "fon" : "sans");
    case "corner": return tile.corner === "" ? PALETTE.frame : CORNER_COLORS[tile.corner];
  }
}

/** The lowest line on a free square: its middle, how big it is, and what share of
 *  that lies below the middle: half a figure, or down to the hook of a "Ş". The
 *  price is where it also seems to be on the owner's plate, which is higher. */
const PRICE = { y: 0.385, size: 0.3, below: 0.36 };
const CARD = { y: 0.34, size: 0.34, below: 0.56 };

/** Where that line ends on the viewer's side; on cities and card squares only. */
export function printEnd(id: number): number {
  const { y, size, below } = TURKIYE_RULES.tiles[id].kind === "card" ? CARD : PRICE;
  return y + size * STRETCH * below;
}

export const deckColor = (deck: TurkiyeDeck): string => PALETTE[deck];

const bar = (
  g: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number | number[] = 0,
): void => {
  g.beginPath();
  g.roundRect(x, y, w, h, r);
  g.fill();
};
const shape = (g: CanvasRenderingContext2D, points: number[]): void => {
  g.beginPath();
  for (let i = 0; i < points.length; i += 2) {
    g.lineTo(points[i], points[i + 1]);
  }
  g.closePath();
  g.fill();
};

/** The sign of each deck in a -50..50 box, in the current fill colour. */
const SIGNS: Record<TurkiyeDeck, (g: CanvasRenderingContext2D) => void> = {
  sans(g) {
    setFont(g, 112);
    g.textAlign = "center";
    g.textBaseline = "alphabetic";
    g.fillText("?", 0, 40);
  },
  fon(g) {
    shape(g, [0, -44, 44, -18, -44, -18]);
    for (const x of [-34, -13, 8, 27]) {
      bar(g, x, -12, 9, 36);
    }
    bar(g, -44, 29, 88, 10, 2);
  },
};

function drawSign(g: CanvasRenderingContext2D, deck: TurkiyeDeck, x: number, y: number, size: number): void {
  g.save();
  g.translate(x, y);
  g.scale(size / 100, (size / 100) * STRETCH);
  g.fillStyle = "#ffffff";
  SIGNS[deck](g);
  g.restore();
}

/** A licence plate with its blue end. */
function plateTag(g: CanvasRenderingContext2D, y: number, h: number, code: string): void {
  const w = h * 1.95;
  g.fillStyle = "#ffffff";
  bar(g, -w / 2, y - h / 2, w, h, h * 0.16);
  g.fillStyle = "#1c4fa0";
  bar(g, -w / 2, y - h / 2, w * 0.17, h, [h * 0.16, 0, 0, h * 0.16]);
  g.fillStyle = INK;
  writeLine(g, code, w * 0.085, y, w * 0.8, h * 1.04);
}

/** Transport and energy: light on dark, below the model that stands there. */
function drawPlace(g: CanvasRenderingContext2D, tile: TurkiyeTileRule, { owner, mortgaged }: TurkiyeTile): void {
  const accent = tile.kind === "transport" ? "#9fd6f7" : "#c6e26a";
  if (mortgaged) {
    g.fillStyle = "#5b646a";
    g.fillRect(-0.6, -0.6, 1.2, 1.2);
  }
  g.strokeStyle = accent;
  g.lineWidth = 0.02;
  g.beginPath();
  g.roundRect(-0.555, -0.555, 1.11, 1.11, 0.05);
  g.stroke();
  // A long name on one line would be much smaller than a city's. On two lines the
  // letters are not drawn taller: "g" and "p" would reach the line below.
  const lines = tile.name.length > 12 ? tile.name.split(" ") : [tile.name];
  const two = lines.length > 1;
  g.fillStyle = "#ffffff";
  lines.forEach((line, i) =>
    writeLine(g, line, 0, two ? -0.135 + i * 0.232 : 0.01, 1.02, two ? 0.25 : 0.33, two ? 1.02 : STRETCH),
  );
  if (owner < 0) {
    drawPrice(g, tile, accent);
  }
}

function drawPrice(g: CanvasRenderingContext2D, { price }: TurkiyeTileRule, color: string): void {
  g.fillStyle = color;
  writeLine(g, `₺${price}`, 0, PRICE.y, 1, PRICE.size, STRETCH);
}

function drawCity(g: CanvasRenderingContext2D, tile: TurkiyeTileRule, { owner, level, mortgaged }: TurkiyeTile): void {
  const color = tileColor(tile);
  g.fillStyle = mortgaged ? "#c9c5bc" : PALETTE.card;
  g.fillRect(-0.6, -0.6, 1.2, 1.2);
  g.fillStyle = mortgaged ? mix(color, "#8f9294", 0.72) : color;
  g.fillRect(-0.6, -0.6, 1.2, STRIP);
  if (level === 0) {
    g.globalAlpha = mortgaged ? 0.55 : 1;
    plateTag(g, (STRIP - CELL) / 2, 0.21, tile.plate);
    g.globalAlpha = 1;
  }
  g.fillStyle = mortgaged ? "#434c52" : INK;
  writeLine(g, tile.name, 0, -0.01, 1.06, 0.33, STRETCH);
  if (owner < 0) {
    drawPrice(g, tile, mix(color, INK, 0.62));
  }
}

/** What is printed on a square; on a sold one the price is on the owner's plate. */
export function drawTile(tile: TurkiyeTileRule, state: TurkiyeTile): HTMLCanvasElement {
  const [canvas, g] = canvas2d(FACE * PX, FACE * PX);
  // From here on in board units, with the middle of the square at 0, 0.
  g.translate(canvas.width / 2, canvas.height / 2);
  g.scale(PX, PX);
  const color = tileColor(tile);
  g.fillStyle = color;
  g.fillRect(-0.6, -0.6, 1.2, 1.2);
  switch (tile.kind) {
    case "city":
      drawCity(g, tile, state);
      break;
    case "transport":
    case "utility":
      drawPlace(g, tile, state);
      break;
    case "card":
      drawSign(g, tile.deck === "fon" ? "fon" : "sans", 0, -0.2, 0.62);
      g.fillStyle = "#ffffff";
      writeLine(g, tile.name, 0, CARD.y, 1.04, CARD.size, STRETCH);
      break;
    case "corner":
      g.fillStyle = "#ffffff";
      writeLine(g, tile.name, 0, 0.37, 1.04, 0.36, STRETCH);
  }
  return canvas;
}

/** White on these two is hard to read from afar. */
const DEEPER: Record<string, string> = { "#e08a00": "#c96a00", "#0d8f83": "#08786e" };

/** The plate of an owner: their coin, and what the place costs or that it is pledged. */
export function drawPlate(color: string, picture: ImageBitmap | null, text: string): HTMLCanvasElement {
  const px = 400;
  const [canvas, g] = canvas2d(FACE * px, PLATE.d * px);
  g.translate(canvas.width / 2, canvas.height / 2);
  g.scale(px, px);
  const [w, d] = [FACE / 2, PLATE.d / 2];
  const deep = DEEPER[color] ?? color;
  g.fillStyle = deep;
  g.fillRect(-w, -d, w * 2, d * 2);
  // The lit edge of the enamel: a dark plate also shows on a dark face.
  g.fillStyle = mix(deep, "#ffffff", 0.5);
  g.fillRect(-w, -d, w * 2, 0.014);
  g.fillStyle = "#ffffff";
  const left = COIN.x + COIN.r;
  writeLine(g, text, (left + w) / 2, 0, w - left - 0.09, PRICE.size, STRETCH);
  g.beginPath();
  g.arc(COIN.x, 0, COIN.r + 0.004, 0, Math.PI * 2);
  g.fill();
  g.beginPath();
  g.arc(COIN.x, 0, COIN.r - 0.018, 0, Math.PI * 2);
  g.clip();
  g.fillStyle = mix(color, "#ffffff", 0.62);
  g.fillRect(-w, -d, w * 2, d * 2);
  if (picture !== null) {
    const size = COIN.r * 2.08;
    g.drawImage(picture, COIN.x - size / 2, 0.01 - size / 2, size, size);
  }
  return canvas;
}

/** The face of a deck, printed like the tiles that send you to it. */
export function drawDeck(deck: TurkiyeDeck): HTMLCanvasElement {
  const [canvas, g] = canvas2d(256, 340);
  const color = deckColor(deck);
  g.fillStyle = "#ffffff";
  bar(g, 0, 0, 256, 340, 26);
  g.fillStyle = color;
  bar(g, 13, 13, 230, 314, 18);
  drawSign(g, deck, 128, 128, 160);
  g.fillStyle = "#ffffff";
  const name = TURKIYE_RULES.tiles.find((tile) => tile.deck === deck)?.name ?? "";
  writeLine(g, name, 128, 268, 210, 72, STRETCH);
  return canvas;
}
