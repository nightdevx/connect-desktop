// What the pictures on the cards are drawn with. A picture is 320 by 120, its
// middle third is what the smallest card still shows, and the light always
// comes from the left: a right-hand face is the darker one.
import type { ReactNode } from "react";

export interface Paint {
  sky: string;
  haze: string;
  sun: string;
  far: string;
  mid: string;
  near: string;
  lit: string;
  shade: string;
  roof: string;
  sea: string;
  leaf: string;
  wood: string;
}

/** The colours of one region: every picture of it is painted with these. */
const paint = (...c: string[]): Paint => ({
  sky: c[0]!, haze: c[1]!, sun: c[2]!, far: c[3]!, mid: c[4]!, near: c[5]!,
  lit: c[6]!, shade: c[7]!, roof: c[8]!, sea: c[9]!, leaf: c[10]!, wood: c[11]!,
});

export const PAINTS = {
  dogu: paint("#d3ccf5", "#ebe6fe", "#fff8e2", "#b3a8ea", "#8b7fd6", "#5e52a8", "#fbead6", "#cdb6bd", "#5a4da2", "#6f93e2", "#4b6b92", "#7a5a6e"),
  guneydogu: paint("#ffddb0", "#fff0d6", "#fffaea", "#f2b684", "#e2703a", "#a8452a", "#fae0b4", "#d9a26c", "#b14e2c", "#5bb0b4", "#7f9140", "#7c4326"),
  karadeniz: paint("#c8ebe4", "#e6f8ef", "#fffce6", "#92cfbb", "#3fae80", "#17724f", "#fff6e4", "#d3cbb1", "#d3573a", "#3a9dbd", "#24895d", "#7a5438"),
  ic: paint("#ffe9b0", "#fff7de", "#fffef4", "#ebcd78", "#d9a514", "#9a6d0c", "#fff4dc", "#dcbf8e", "#b9592c", "#1fa39c", "#7d9140", "#84571f"),
  akdeniz: paint("#ffd8d0", "#ffeee2", "#fffae2", "#f2abae", "#e85d75", "#a93350", "#fff3e0", "#dfb9a2", "#cf4a3d", "#2fb0bd", "#3f9a66", "#8a5236"),
  ege: paint("#c8e5fb", "#e9f6ff", "#fff8d8", "#9ac7ee", "#2f8fdc", "#1b5c9c", "#ffffff", "#c2d5e8", "#dc6a3e", "#2b8bcd", "#5d9a56", "#8b6242"),
  marmara: paint("#f8d0e4", "#ffecf4", "#fff6dc", "#dd98c3", "#c23f8f", "#7f2660", "#fff0e2", "#dcb5bc", "#c0405f", "#5b7bcb", "#4f8f78", "#7b4a55"),
  /** The transport and energy places stand apart: it is always evening there. */
  transport: paint("#2e5070", "#4b7093", "#fff1cb", "#28465f", "#1f394f", "#12243a", "#d5e2ec", "#8fa8bd", "#e0533a", "#235078", "#2f6460", "#0c1b2c"),
  utility: paint("#5a8088", "#8fb0b1", "#fff1cb", "#4b6f77", "#3a5b64", "#223e47", "#eaf1ed", "#abc3c3", "#e2a43a", "#3f9fbb", "#3f7566", "#1b3038"),
  /** The corners and the two decks, on their colours of the board. */
  start: paint("#c5ecd5", "#e6f9ec", "#fffbe2", "#9ad4b2", "#4fae7d", "#2f8a5b", "#fffaf0", "#cfdccb", "#d3392f", "#3a9dbd", "#2f8a5b", "#6b4a30"),
  tea: paint("#f6d3bd", "#fdeadb", "#fff8e6", "#e3a283", "#c96a4c", "#8f3a28", "#ffffff", "#e6d6cd", "#d3392f", "#a9361d", "#5d9a56", "#7d4630"),
  festival: paint("#4a2f66", "#6d4a8c", "#ffe9a8", "#5b3c7a", "#7d5299", "#33204a", "#fff6e6", "#e2cfe2", "#e0533a", "#3f9fbb", "#3f8f6a", "#2a193d"),
  traffic: paint("#fde2a6", "#fff3d3", "#fffbe8", "#ecc36a", "#cf9420", "#7d5a18", "#fffaf0", "#dccfb8", "#d3392f", "#2467d6", "#7d9140", "#4a3a20"),
  sans: paint("#ffd9c4", "#ffeee2", "#fffaea", "#f5a98a", "#e0533a", "#a5331f", "#fffaf0", "#ecd6c4", "#ffc933", "#3f9fbb", "#5d9a56", "#8a4a30"),
  fon: paint("#c5e8e2", "#e6f7f3", "#fffbe6", "#8fcbc2", "#3f9d95", "#1f625e", "#fffaf0", "#d3dfd6", "#ffc933", "#3f9fbb", "#4f9a6c", "#6b5136"),
} as const;

export const INK = "#22303a";
export const GOLD = "#ffc933";
export const GOLD_DARK = "#d9971a";

export const F = ({ d, f, o }: { d: string; f: string; o?: number }) => <path d={d} fill={f} opacity={o} />;

export const Line = ({ d, c, w = 2, o }: { d: string; c: string; w?: number; o?: number }) => (
  <path d={d} fill="none" stroke={c} strokeWidth={w} strokeLinecap="round" strokeLinejoin="round" opacity={o} />
);

export const Box = ({ x, y, w, h, f, r, o }: { x: number; y: number; w: number; h: number; f: string; r?: number; o?: number }) => (
  <rect x={x} y={y} width={w} height={h} rx={r} fill={f} opacity={o} />
);

export const Dot = ({ x, y, r, f, o }: { x: number; y: number; r: number; f: string; o?: number }) => (
  <circle cx={x} cy={y} r={r} fill={f} opacity={o} />
);

/** The same drawing somewhere else, larger or smaller, or facing the other way. */
export const At = ({ x, y, s = 1, flip, children }: { x: number; y: number; s?: number; flip?: boolean; children: ReactNode }) => (
  <g transform={`translate(${x} ${y}) scale(${flip ? -s : s} ${s})`}>{children}</g>
);

export function Sky({ p, x = 66, y = 36, r = 15 }: { p: Paint; x?: number; y?: number; r?: number }) {
  return (
    <>
      <rect width="320" height="120" fill={p.sky} />
      <F d="M0 62Q70 46 150 58T320 48V120H0Z" f={p.haze} o={0.75} />
      <Dot x={x} y={y} r={r * 1.75} f={p.sun} o={0.4} />
      <Dot x={x} y={y} r={r} f={p.sun} />
    </>
  );
}

export function Stars({ f = "#fff" }: { f?: string }) {
  const at = [[22, 22], [52, 44], [104, 18], [138, 34], [196, 16], [226, 38], [262, 22], [300, 44], [286, 12]];
  return at.map(([x, y], index) => <Dot key={index} x={x!} y={y!} r={index % 3 ? 0.9 : 1.5} f={f} o={0.8} />);
}

export function Peak({ x, y, l, r = l, b = 120, f, dark, snow = 0 }: {
  x: number; y: number; l: number; r?: number; b?: number; f: string; dark: string; snow?: number;
}) {
  const h = b - y;
  const [left, right, line] = [x - l * snow, x + r * snow, y + h * snow];
  const across = (t: number, up: number) => `${left + (right - left) * t} ${line - h * snow * up}`;
  return (
    <>
      <F d={`M${x} ${y}L${x - l} ${b}H${x + r}Z`} f={f} />
      {snow > 0 && (
        <F
          d={`M${x} ${y}L${left} ${line}L${across(0.2, 0.22)}L${across(0.34, -0.12)}L${across(0.5, 0.3)}L${across(0.64, -0.06)}L${across(0.8, 0.24)}L${right} ${line}Z`}
          f="#fff"
        />
      )}
      <F
        d={`M${x} ${y}L${x + r} ${b}H${x + r * 0.2}L${x + r * 0.3} ${y + h * 0.7}L${x + r * 0.08} ${y + h * 0.42}Z`}
        f={dark}
        o={0.45}
      />
    </>
  );
}

export function Cloud({ x, y, s = 1, f = "#fff", o = 0.85 }: { x: number; y: number; s?: number; f?: string; o?: number }) {
  return (
    <At x={x} y={y} s={s}>
      <F d="M2 0a7 7 0 0 1 0-13 9 9 0 0 1 15-6 13 13 0 0 1 23 5 7.500 7.500 0 0 1 2 14Z" f={f} o={o} />
    </At>
  );
}

/** Water from `y` down, with the light of the sky on it. */
export function Sea({ y, f, light = "#fff" }: { y: number; f: string; light?: string }) {
  return (
    <>
      <rect y={y} width="320" height={120 - y} fill={f} />
      <Line
        d={`M20 ${y + 7}h26M92 ${y + 5}h16M206 ${y + 8}h22M276 ${y + 5}h24M58 ${y + 17}h30M150 ${y + 19}h34M246 ${y + 18}h28M10 ${y + 28}h22M118 ${y + 30}h26M204 ${y + 29}h32`}
        c={light}
        w={1.8}
        o={0.45}
      />
    </>
  );
}

/** A plain building: front, right-hand side, a hipped roof when it has a rise,
 *  and rows of windows. */
export function Block({ p, x, b, w, h, side = 0, rise = 0, win, lit = p.lit, shade = p.shade, roof = p.roof, hole = p.near }: {
  p: Paint; x: number; b: number; w: number; h: number; side?: number; rise?: number;
  win?: [columns: number, rows: number]; lit?: string; shade?: string; roof?: string; hole?: string;
}) {
  const [columns, rows] = win ?? [0, 0];
  const top = b - h;
  const [cw, ch] = [w / columns, h / rows];
  return (
    <>
      <Box x={x} y={top} w={w} h={h} f={lit} />
      {side > 0 && <Box x={x + w} y={top} w={side} h={h} f={shade} />}
      {Array.from({ length: columns * rows }, (_, index) => (
        <Box
          key={index}
          x={x + (index % columns) * cw + cw * 0.29}
          y={top + Math.floor(index / columns) * ch + ch * 0.24}
          w={cw * 0.42}
          h={ch * 0.52}
          r={0.8}
          f={hole}
        />
      ))}
      {rise > 0 && (
        <F d={`M${x - 2} ${top}l${rise} ${-rise}H${x + w + side - rise + 2}l${rise} ${rise}Z`} f={roof} />
      )}
    </>
  );
}

export function Dome({ x, b, r, f, dark, tip = GOLD }: { x: number; b: number; r: number; f: string; dark: string; tip?: string }) {
  return (
    <>
      <Line d={`M${x} ${b - r}v${-Math.max(4, r * 0.35)}`} c={tip} w={1.8} />
      <F d={`M${x - r} ${b}A${r} ${r} 0 0 1 ${x + r} ${b}Z`} f={f} />
      <F d={`M${x + r * 0.15} ${b - r * 0.99}A${r} ${r} 0 0 1 ${x + r} ${b}H${x + r * 0.5}Q${x + r * 0.62} ${b - r * 0.7} ${x + r * 0.15} ${b - r * 0.99}Z`} f={dark} />
    </>
  );
}

export function Minaret({ p, x, b, h, w = 5, f = p.lit, dark = p.shade, cap = p.roof }: {
  p: Paint; x: number; b: number; h: number; w?: number; f?: string; dark?: string; cap?: string;
}) {
  const top = b - h;
  return (
    <>
      <Box x={x - w / 2} y={top} w={w} h={h} f={f} />
      <Box x={x + w * 0.1} y={top} w={w * 0.4} h={h} f={dark} />
      <Box x={x - w * 0.9} y={top + h * 0.2} w={w * 1.8} h={2.6} r={1} f={dark} />
      <F d={`M${x - w * 0.65} ${top}L${x} ${top - w * 2.4}L${x + w * 0.65} ${top}Z`} f={cap} />
    </>
  );
}

/** A length of castle wall with its teeth, darker on its right-hand end. */
export function Wall({ x, b, w, h, f, dark, slit }: {
  x: number; b: number; w: number; h: number; f: string; dark: string; slit?: boolean;
}) {
  const teeth = Math.max(2, Math.round(w / 8));
  const u = w / (teeth * 2 - 1);
  const top = `h${u}v3.500h${u}v-3.500`.repeat(teeth - 1);
  return (
    <>
      <F d={`M${x} ${b}V${b - h}${top}h${u}V${b}Z`} f={f} />
      <Box x={x + w * 0.68} y={b - h + 3.5} w={w * 0.32} h={h - 3.5} f={dark} />
      {slit && <Box x={x + w * 0.34} y={b - h * 0.62} w={2.4} h={7} r={1.2} f={INK} o={0.65} />}
    </>
  );
}

/** Round-headed doors and windows. */
export const Arches = ({ at, b, w, h, f }: { at: number[]; b: number; w: number; h: number; f: string }) => (
  <F d={at.map((x) => `M${x} ${b}v${-(h - w / 2)}a${w / 2} ${w / 2} 0 0 1 ${w} 0V${b}Z`).join("")} f={f} />
);

export function Pine({ x, b, h, f, dark, snow }: { x: number; b: number; h: number; f: string; dark: string; snow?: boolean }) {
  const w = h * 0.27;
  return (
    <>
      <Box x={x - 1} y={b - h * 0.16} w={2} h={h * 0.16} f={dark} />
      <F d={`M${x} ${b - h}l${w * 0.62} ${h * 0.38}h${-w * 0.24}l${w * 0.62} ${h * 0.46}H${x - w}l${w * 0.62} ${-h * 0.46}h${-w * 0.24}Z`} f={f} />
      <F d={`M${x} ${b - h}l${w * 0.62} ${h * 0.38}h${-w * 0.24}l${w * 0.62} ${h * 0.46}H${x + w * 0.1}Z`} f={dark} o={0.6} />
      {snow && <F d={`M${x} ${b - h}l${w * 0.4} ${h * 0.25}l${-w * 0.3} ${-h * 0.05}l${-w * 0.25} ${h * 0.1}l${-w * 0.25} ${-h * 0.05}Z`} f="#fff" />}
    </>
  );
}

export function Cypress({ x, b, h, f, dark }: { x: number; b: number; h: number; f: string; dark: string }) {
  const w = h * 0.15;
  return (
    <>
      <F d={`M${x} ${b - h}C${x + w * 1.5} ${b - h * 0.5} ${x + w * 1.2} ${b - 3} ${x} ${b - 2}C${x - w * 1.2} ${b - 3} ${x - w * 1.5} ${b - h * 0.5} ${x} ${b - h}Z`} f={f} />
      <F d={`M${x} ${b - h}C${x + w * 1.5} ${b - h * 0.5} ${x + w * 1.2} ${b - 3} ${x} ${b - 2}Z`} f={dark} o={0.6} />
      <Box x={x - 0.8} y={b - 3} w={1.6} h={3} f={dark} />
    </>
  );
}

export function Palm({ x, b, h, f, dark, trunk }: { x: number; b: number; h: number; f: string; dark: string; trunk: string }) {
  const s = h / 50;
  return (
    <At x={x} y={b} s={s}>
      <Line d="M0 0Q-2-20 3-40" c={trunk} w={3.4} />
      <F d="M3-40Q-10-50-20-34Q-9-42 3-38ZM3-40Q-6-58-18-50Q-6-50 3-38Z" f={f} />
      <F d="M3-40Q16-52 26-35Q14-43 3-38ZM3-40Q10-59 23-53Q11-51 4-38ZM3-40Q-3-34-10-22Q1-30 4-38ZM3-40Q12-34 16-22Q6-30 3-38Z" f={dark} />
    </At>
  );
}

export const Gulls = ({ at, c = "#fff" }: { at: [number, number][]; c?: string }) => (
  <Line d={at.map(([x, y]) => `M${x} ${y}q4-5 7 0q3-5 7 0`).join("")} c={c} w={1.8} />
);

/** A small sailing boat; its keel lies on (0, 0). */
export function Sail({ x, y, s = 1, hull, sail, dark }: { x: number; y: number; s?: number; hull: string; sail: string; dark: string }) {
  return (
    <At x={x} y={y} s={s}>
      <Line d="M0-4v-26" c={hull} w={1.6} />
      <F d="M-1.500-28v20h-13Z" f={dark} />
      <F d="M1.500-30v22h15Z" f={sail} />
      <F d="M-15-5h32l-5 7h-22Z" f={hull} />
    </At>
  );
}
