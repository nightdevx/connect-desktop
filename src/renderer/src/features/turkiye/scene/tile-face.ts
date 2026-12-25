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
/** The owner's frame: its bars, and the broad one on the viewer's side. */
export const BAR = 0.115;
export const FOOT = 0.19;
/** From the far edge of a city down to the end of its region's colour. */
export const STRIP = 0.38;
/** Where the middle of a city's houses is. */
export const BUILT = (BAR + STRIP - CELL) / 2;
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
 *  that lies below the middle: half a figure, or down to the hook of a "Ş". */
const LOW = { city: { y: 0.34, size: 0.3, below: 0.36 }, card: { y: 0.34, size: 0.34, below: 0.56 } };

/** Where that line ends on the viewer's side; on cities and card squares only. */
export function printEnd(id: number): number {
  const { y, size, below } = TURKIYE_RULES.tiles[id].kind === "card" ? LOW.card : LOW.city;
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

/** Just inside the owner's frame: keeps it apart from a face of nearly the same colour. */
function innerLine(g: CanvasRenderingContext2D, color: string): void {
  const inside = CELL / 2 - 0.015 - BAR - 0.012;
  g.strokeStyle = color;
  g.lineWidth = 0.03;
  g.strokeRect(-inside, -inside, inside * 2, inside * 2);
}

/** Transport and energy: light on dark, below the model that stands there. */
function drawPlace(g: CanvasRenderingContext2D, tile: TurkiyeTileRule, { owner, mortgaged }: TurkiyeTile): void {
  const accent = tile.kind === "transport" ? "#9fd6f7" : "#c6e26a";
  if (mortgaged) {
    g.fillStyle = "#5b646a";
    g.fillRect(-0.6, -0.6, 1.2, 1.2);
  }
  // A long name on one line would be much smaller than a city's.
  const lines = tile.name.length > 12 ? tile.name.split(" ") : [tile.name];
  const two = lines.length > 1;
  g.fillStyle = "#ffffff";
  if (owner >= 0) {
    innerLine(g, mortgaged ? "#c9c5bc" : "#ffffff");
    lines.forEach((line, i) => writeLine(g, line, 0, two ? -0.066 + i * 0.192 : 0.075, 0.88, two ? 0.2 : 0.33, STRETCH));
    return;
  }
  lines.forEach((line, i) => writeLine(g, line, 0, two ? -0.03 + i * 0.255 : 0.08, 1.02, two ? 0.25 : 0.33, STRETCH));
  g.fillStyle = accent;
  writeLine(g, `₺${tile.price}`, 0, two ? 0.455 : 0.39, 1, two ? 0.2 : 0.26, STRETCH);
  g.strokeStyle = accent;
  g.lineWidth = 0.02;
  g.beginPath();
  g.roundRect(-0.555, -0.555, 1.11, 1.11, 0.05);
  g.stroke();
}

function drawCity(g: CanvasRenderingContext2D, tile: TurkiyeTileRule, state: TurkiyeTile): void {
  const { mortgaged } = state;
  const color = tileColor(tile);
  const edge = STRIP - CELL / 2;
  g.fillStyle = mortgaged ? "#c9c5bc" : PALETTE.card;
  g.fillRect(-0.6, -0.6, 1.2, 1.2);
  g.fillStyle = mortgaged ? mix(color, "#8f9294", 0.72) : color;
  g.fillRect(-0.6, -0.6, 1.2, STRIP);
  const taken = state.owner >= 0;
  if (taken) {
    innerLine(g, mortgaged ? "#c9c5bc" : "#ffffff");
  }
  if (state.level === 0) {
    const far = taken ? BAR + 0.02 : 0;
    g.globalAlpha = mortgaged ? 0.55 : 1;
    plateTag(g, (edge - CELL / 2 + far) / 2, taken ? 0.18 : 0.21, tile.plate);
    g.globalAlpha = 1;
  }
  g.fillStyle = mortgaged ? "#434c52" : INK;
  writeLine(g, tile.name, 0, taken ? 0 : -0.01, taken ? 0.88 : 1.06, 0.33, STRETCH);
  if (!taken) {
    g.fillStyle = mix(color, INK, 0.62);
    writeLine(g, `₺${tile.price}`, 0, LOW.city.y, 1, LOW.city.size, STRETCH);
  }
}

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
      writeLine(g, tile.name, 0, LOW.card.y, 1.04, LOW.card.size, STRETCH);
      break;
    case "corner":
      g.fillStyle = "#ffffff";
      writeLine(g, tile.name, 0, 0.37, 1.04, 0.36, STRETCH);
  }
  return canvas;
}

/** The owner's portrait on a ground of their colour; without a picture, only that. */
export function drawMedal(color: string, picture: ImageBitmap | null): HTMLCanvasElement {
  const [canvas, g] = canvas2d(192, 192);
  g.fillStyle = "#ffffff";
  g.fillRect(0, 0, 192, 192);
  g.beginPath();
  g.arc(96, 96, 83, 0, Math.PI * 2);
  g.clip();
  g.fillStyle = mix(color, "#ffffff", 0.62);
  g.fillRect(0, 0, 192, 192);
  if (picture !== null) {
    g.drawImage(picture, -4, 6, 200, 200);
  }
  return canvas;
}

/** The word on the frame of a mortgaged place. */
export function drawPledge(): HTMLCanvasElement {
  const [canvas, g] = canvas2d(248, 60);
  g.fillStyle = "#ffffff";
  g.fillRect(0, 0, 248, 60);
  g.fillStyle = "#414b52";
  writeLine(g, "İPOTEK", 124, 32, 230, 62);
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
