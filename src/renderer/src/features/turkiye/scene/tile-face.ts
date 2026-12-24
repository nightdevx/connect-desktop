// What is printed on a tile. Everything is drawn upright for the default camera,
// on all four sides: nobody has to turn the board to read it.
import type { TurkiyeDeck, TurkiyeTileRule } from "@shared/turkiye";
import { TURKIYE_REGION_COLORS } from "@shared/turkiye";
import { TURKIYE_RULES } from "@shared/turkiye-rules";
import { inward, type TileRect } from "./layout";
import { CORNER_COLORS, CREAM, INK, PALETTE, canvas2d, mix, setFont, writeLine } from "./palette";

/** Texture pixels per board unit. */
const PX = 256;
/** Share of a tile kept free at the outer edge for the owner's band. */
export const BAND = 0.21;
export const STRIP = 0.42;
const PANEL = 0.56;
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

export const deckColor = (deck: TurkiyeDeck): string => PALETTE[deck];

type Draw = (g: CanvasRenderingContext2D, panel: string) => void;

const bar = (g: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r = 0): void => {
  g.beginPath();
  g.roundRect(x, y, w, h, r);
  g.fill();
};
const dot = (g: CanvasRenderingContext2D, x: number, y: number, r: number): void => {
  g.beginPath();
  g.arc(x, y, r, 0, Math.PI * 2);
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

/** Flat pictograms in a -50..50 box, in the current fill colour. */
const ICONS: Record<string, Draw> = {
  train(g, panel) {
    bar(g, -27, -42, 54, 66, 14);
    shape(g, [-20, 28, -10, 28, -24, 46, -36, 46]);
    shape(g, [20, 28, 10, 28, 24, 46, 36, 46]);
    g.fillStyle = panel;
    bar(g, -19, -30, 38, 24, 4);
    dot(g, -14, 9, 5.5);
    dot(g, 14, 9, 5.5);
  },
  ship(g) {
    g.lineWidth = 9;
    g.lineCap = "round";
    g.beginPath();
    g.arc(0, -34, 9, 0, Math.PI * 2);
    g.moveTo(0, -24);
    g.lineTo(0, 38);
    g.moveTo(-19, -10);
    g.lineTo(19, -10);
    g.moveTo(-36, 8);
    g.quadraticCurveTo(-32, 38, 0, 40);
    g.quadraticCurveTo(32, 38, 36, 8);
    g.stroke();
  },
  ferry(g, panel) {
    shape(g, [-48, 6, 48, 6, 36, 32, -36, 32]);
    bar(g, -32, -14, 62, 17, 3);
    bar(g, -20, -28, 34, 12, 3);
    bar(g, -6, -46, 12, 18, 2);
    bar(g, -44, 38, 88, 6, 3);
    g.fillStyle = panel;
    for (const x of [-22, -7, 8]) {
      bar(g, x, -9, 9, 8, 1);
    }
  },
  plane(g) {
    g.save();
    g.rotate(Math.PI / 4);
    bar(g, -6.5, -48, 13, 90, 6.5);
    shape(g, [-6, -16, 6, -16, 48, 14, 48, 24, 0, 10, -48, 24, -48, 14]);
    shape(g, [-5, 26, 5, 26, 20, 40, 20, 46, 0, 41, -20, 46, -20, 40]);
    g.restore();
  },
  dam(g, panel) {
    bar(g, -46, -34, 92, 11, 2);
    shape(g, [-40, -20, 40, -20, 30, 22, -30, 22]);
    g.lineWidth = 7;
    g.lineCap = "round";
    g.beginPath();
    g.moveTo(-44, 38);
    for (let i = 0; i < 4; i += 1) {
      g.quadraticCurveTo(-33 + i * 22, i % 2 === 0 ? 26 : 50, -22 + i * 22, 38);
    }
    g.stroke();
    g.fillStyle = panel;
    for (const x of [-20, -4, 12]) {
      bar(g, x, -11, 8, 33, 2);
    }
  },
  wind(g) {
    shape(g, [-3, -8, 3, -8, 6, 46, -6, 46]);
    for (let i = 0; i < 3; i += 1) {
      g.save();
      g.translate(0, -12);
      g.rotate((i * Math.PI * 2) / 3);
      shape(g, [-2, 0, 7, -10, 2, -38, -3, -36]);
      g.restore();
    }
    dot(g, 0, -12, 6);
  },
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

export function drawIcon(
  g: CanvasRenderingContext2D,
  id: string,
  x: number,
  y: number,
  size: number,
  ink: string,
  panel: string,
  stretch = STRETCH,
): void {
  g.save();
  g.translate(x, y);
  g.scale(size / 100, (size / 100) * stretch);
  g.fillStyle = ink;
  g.strokeStyle = ink;
  ICONS[id](g, panel);
  g.restore();
}

function plateTag(g: CanvasRenderingContext2D, x: number, y: number, h: number, code: string): void {
  const w = h * 1.75;
  g.fillStyle = "#e9e1cf";
  bar(g, x - w / 2, y - h / 2, w, h, h * 0.22);
  g.fillStyle = "#5a6670";
  writeLine(g, code, x, y, w, h * 0.86);
}

/** The free part of a tile, in pixels, between owner band and strip or panel. */
function textArea(rect: TileRect, inner: number): { x: number; y: number; w: number; h: number } {
  const w = rect.w * PX;
  const h = rect.d * PX;
  const cut = inner * PX;
  // A pawn on a side tile stands beside the text, so the text keeps clear of it.
  const gap = 0.04 * PX;
  const outer = (rect.side === "left" || rect.side === "right" ? 0.32 : BAND) * PX;
  switch (rect.side) {
    case "front": return { x: 0, y: cut, w, h: h - cut - outer };
    case "back": return { x: 0, y: outer, w, h: h - cut - outer };
    case "left": return { x: outer, y: 0, w: w - cut - gap - outer, h };
    case "right": return { x: cut + gap, y: 0, w: w - cut - gap - outer, h };
    case "corner": return { x: 0, y: 0, w, h };
  }
}

export function drawTile(tile: TurkiyeTileRule, rect: TileRect, mortgaged: boolean): HTMLCanvasElement {
  const [canvas, g] = canvas2d(rect.w * PX, rect.d * PX);
  const { width: W, height: H } = canvas;
  const color = tileColor(tile);
  const [inX, inZ] = inward(rect.side);

  if (tile.kind === "corner") {
    g.fillStyle = color;
    g.fillRect(0, 0, W, H);
    g.fillStyle = "#ffffff";
    writeLine(g, tile.name, W / 2, H - 0.25 * PX, W - 0.16 * PX, 0.36 * PX, STRETCH);
    return canvas;
  }

  if (tile.kind === "card") {
    g.fillStyle = color;
    g.fillRect(0, 0, W, H);
    const area = textArea(rect, 0.1);
    const x = area.x + area.w / 2;
    const y = area.y + area.h / 2;
    const id = tile.deck === "fon" ? "fon" : "sans";
    const tall = inX === 0;
    drawIcon(g, id, x, y - (tall ? 0.24 : 0.2) * PX, (tall ? 0.6 : 0.46) * PX, "#ffffff", color);
    g.fillStyle = "#ffffff";
    writeLine(g, tile.name, x, y + (tall ? 0.38 : 0.25) * PX, area.w - 0.08 * PX, 0.32 * PX, STRETCH);
    return canvas;
  }

  g.fillStyle = PALETTE.card;
  g.fillRect(0, 0, W, H);

  const city = tile.kind === "city";
  const inner = city ? STRIP : PANEL;
  const depth = inner * PX;
  g.fillStyle = color;
  if (inZ !== 0) {
    g.fillRect(0, inZ < 0 ? 0 : H - depth, W, depth);
  } else {
    g.fillRect(inX < 0 ? 0 : W - depth, 0, depth, H);
  }
  if (!city) {
    drawIcon(
      g,
      tile.prop,
      inZ !== 0 ? W / 2 : inX < 0 ? depth / 2 : W - depth / 2,
      inX !== 0 ? H / 2 : inZ < 0 ? depth / 2 : H - depth / 2,
      0.44 * PX,
      CREAM,
      color,
      inZ !== 0 ? 1.05 : STRETCH,
    );
  }

  if (mortgaged) {
    g.fillStyle = "rgba(214, 208, 197, 0.66)";
    g.fillRect(0, 0, W, H);
  }

  const area = textArea(rect, inner);
  const x = area.x + area.w / 2;
  const width = area.w - 0.07 * PX;
  const price = `₺${tile.price}`;
  const ink = mortgaged ? "#6d757a" : INK;
  const priceInk = mix(color, INK, 0.45);
  const lines = city ? [tile.name] : tile.name.split(" ");
  const name = (city ? 0.31 : 0.27) * PX;
  // On the far side the name is next to the map too, so it reads as one block
  // with its strip on every side of the board.
  const flip = rect.side === "back";
  const middle = area.y + area.h / 2;
  let priceAt: number;
  if (city) {
    const step = 0.28 * PX;
    // Buildings in the back row rise in front of the text; it stays above them.
    const top = middle + (flip ? -0.13 : -0.31) * PX;
    g.fillStyle = ink;
    writeLine(g, tile.name, x, top + (flip ? 0.26 * PX : 0.02 * PX), width, name, STRETCH);
    g.fillStyle = priceInk;
    priceAt = top + (flip ? -0.05 * PX : step + 0.05 * PX);
    writeLine(g, price, x, priceAt, width, 0.25 * PX, STRETCH);
    plateTag(g, x, top + (flip ? -0.31 * PX : 2 * step + 0.05 * PX), 0.18 * PX, tile.plate);
  } else {
    const step = 0.29 * PX;
    const rows = lines.length + 1;
    const start = middle - ((rows - 1) * step) / 2;
    g.fillStyle = ink;
    lines.forEach((line, i) => writeLine(g, line, x, start + i * step, width, name, STRETCH));
    g.fillStyle = priceInk;
    priceAt = start + lines.length * step;
    writeLine(g, price, x, priceAt, width, 0.23 * PX, STRETCH);
  }

  if (mortgaged) {
    g.save();
    g.translate(x, priceAt);
    g.rotate(-0.12);
    g.fillStyle = "#6b6f72";
    bar(g, -0.42 * PX, -0.17 * PX, 0.84 * PX, 0.34 * PX, 0.05 * PX);
    g.fillStyle = "#ffffff";
    writeLine(g, "İPOTEK", 0, 0, 0.76 * PX, 0.25 * PX, STRETCH);
    g.restore();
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
  drawIcon(g, deck, 128, 128, 160, "#ffffff", color);
  g.fillStyle = "#ffffff";
  const name = TURKIYE_RULES.tiles.find((tile) => tile.deck === deck)?.name ?? "";
  writeLine(g, name, 128, 268, 210, 72, STRETCH);
  return canvas;
}
