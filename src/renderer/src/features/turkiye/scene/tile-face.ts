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
export const BAR = 0.08;
export const FOOT = 0.19;
/** From the far edge of a city down to the end of its region's colour. */
export const STRIP = 0.38;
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

const water = (g: CanvasRenderingContext2D): void => {
  g.fillStyle = "#2b9db4";
  g.fillRect(-0.6, -0.6, 1.2, 0.66);
  g.strokeStyle = "rgba(255, 255, 255, 0.3)";
  g.lineWidth = 0.014;
  for (const [x, y] of [[-0.38, -0.42], [0.2, -0.46], [-0.1, -0.3], [0.36, -0.24], [-0.36, -0.16]]) {
    g.beginPath();
    g.moveTo(x - 0.07, y);
    g.quadraticCurveTo(x - 0.035, y - 0.03, x, y);
    g.quadraticCurveTo(x + 0.035, y - 0.03, x + 0.07, y);
    g.stroke();
  }
  g.fillStyle = "#b9b3a2";
  g.fillRect(-0.6, -0.05, 1.2, 0.1);
};

const plain = (g: CanvasRenderingContext2D, color: string): void => {
  g.fillStyle = color;
  g.fillRect(-0.6, -0.6, 1.2, 0.66);
};

/** What the model of a transport or energy place stands on. */
const GROUNDS: Record<string, (g: CanvasRenderingContext2D) => void> = {
  ship: water,
  ferry: water,
  train(g) {
    plain(g, "#a39a88");
    g.fillStyle = "#6d5b49";
    for (let x = -0.55; x < 0.56; x += 0.085) {
      g.fillRect(x, -0.13, 0.035, 0.13);
    }
    g.fillStyle = "#dfe5e8";
    g.fillRect(-0.6, -0.11, 1.2, 0.016);
    g.fillRect(-0.6, -0.036, 1.2, 0.016);
  },
  plane(g) {
    plain(g, "#8e9aa4");
    g.fillStyle = "#59646e";
    g.fillRect(-0.6, -0.2, 1.2, 0.17);
    g.fillStyle = "#ffffff";
    for (let x = -0.5; x < 0.5; x += 0.17) {
      g.fillRect(x, -0.123, 0.09, 0.016);
    }
  },
  wind(g) {
    plain(g, "#7fb05a");
    g.fillStyle = "#6ea04e";
    g.beginPath();
    g.ellipse(-0.2, 0.1, 0.62, 0.3, 0, 0, Math.PI * 2);
    g.fill();
    g.fillStyle = "#93bf67";
    g.beginPath();
    g.ellipse(0.4, 0.12, 0.44, 0.26, 0, 0, Math.PI * 2);
    g.fill();
  },
  dam(g) {
    plain(g, "#8f9f6d");
    g.fillStyle = "#2b9db4";
    g.fillRect(-0.4, -0.6, 0.8, 0.34);
    shape(g, [-0.13, -0.26, 0.13, -0.26, 0.2, 0.06, -0.2, 0.06]);
  },
};

/** Transport and energy: light on dark, under a picture their model stands in. */
function drawPlace(g: CanvasRenderingContext2D, tile: TurkiyeTileRule, state: TurkiyeTile): void {
  const accent = tile.kind === "transport" ? "#9fd6f7" : "#c6e26a";
  g.save();
  g.beginPath();
  g.roundRect(-0.505, -0.505, 1.01, 0.535, 0.05);
  g.clip();
  GROUNDS[tile.prop](g);
  if (state.mortgaged) {
    plain(g, "rgba(120, 126, 130, 0.72)");
  }
  g.restore();
  g.strokeStyle = state.mortgaged ? "#8d9498" : accent;
  g.lineWidth = 0.018;
  g.beginPath();
  g.roundRect(-0.505, -0.505, 1.01, 0.535, 0.05);
  g.stroke();
  const lines = tile.name.length > 10 ? tile.name.split(" ") : [tile.name];
  const two = lines.length > 1;
  const taken = state.owner >= 0;
  g.fillStyle = state.mortgaged ? "#d3d8da" : "#ffffff";
  lines.forEach((line, i) => {
    // The last line makes room for the owner's medal.
    const beside = taken && i === 1;
    writeLine(g, line, beside ? 0.13 : 0, (two ? 0.12 : taken ? 0.17 : 0.18) + i * 0.17, beside ? 0.72 : 1, two ? 0.215 : 0.27, STRETCH);
  });
  if (!taken) {
    g.fillStyle = accent;
    writeLine(g, `₺${tile.price}`, 0, two ? 0.47 : 0.425, 1, two ? 0.2 : 0.26, STRETCH);
  }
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
    // A light line keeps the frame apart from a region of nearly the same colour.
    g.strokeStyle = mortgaged ? "#c9c5bc" : "#ffffff";
    g.lineWidth = 0.03;
    const inside = CELL / 2 - 0.015 - BAR - 0.012;
    g.strokeRect(-inside, -inside, inside * 2, inside * 2);
  }
  if (state.level === 0) {
    const far = taken ? BAR + 0.02 : 0;
    g.globalAlpha = mortgaged ? 0.55 : 1;
    plateTag(g, (edge - CELL / 2 + far) / 2, taken ? 0.18 : 0.21, tile.plate);
    g.globalAlpha = 1;
  }
  g.fillStyle = mortgaged ? "#515a60" : INK;
  writeLine(g, tile.name, 0, taken ? 0 : -0.01, taken ? 0.98 : 1.08, 0.33, STRETCH);
  if (!taken) {
    g.fillStyle = mix(color, INK, 0.45);
    writeLine(g, `₺${tile.price}`, 0, 0.34, 1, 0.3, STRETCH);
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
      writeLine(g, tile.name, 0, 0.34, 1.04, 0.34, STRETCH);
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
    g.drawImage(picture, 10, 14, 172, 172);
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
