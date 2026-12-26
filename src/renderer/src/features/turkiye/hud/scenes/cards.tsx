// What the Şans and Kamu Fonu cards do, in pictures.
import type { ReactNode } from "react";

import { At, Block, Box, Dot, F, GOLD, GOLD_DARK, INK, Line, Pine, Sky, type Paint } from "./kit";

const PAPER = "#fffaf0";

/** The sign of the lira, drawn: a picture carries no letters. */
const Lira = ({ s = 1, c = "#9c6410" }: { s?: number; c?: string }) => (
  <g transform={`scale(${s})`}>
    <Line d="M-1.500-8V7.500Q6.500 6.500 6.500-0.500M-5.500 0L4-4.500M-5.500 4L4-0.500" c={c} w={1.900} />
  </g>
);

export const Coin = ({ x, y, r = 12, turn = 0 }: { x: number; y: number; r?: number; turn?: number }) => (
  <g transform={`translate(${x} ${y}) rotate(${turn})`}>
    <circle cx={r * 0.12} cy={r * 0.16} r={r} fill={GOLD_DARK} />
    <circle r={r} fill={GOLD} />
    <circle r={r * 0.78} fill="none" stroke={GOLD_DARK} strokeWidth={r * 0.1} />
    <Lira s={r / 14} />
  </g>
);

const Pile = ({ x, b, n }: { x: number; b: number; n: number }) =>
  Array.from({ length: n }, (_, i) => (
    <g key={i}>
      <F d={`M${x - 15} ${b - 4 - i * 6}v4a15 4.500 0 0 0 30 0v-4Z`} f={GOLD_DARK} />
      <ellipse cx={x} cy={b - 4 - i * 6} rx="15" ry="4.500" fill={GOLD} />
      <ellipse cx={x} cy={b - 4 - i * 6} rx="10" ry="2.600" fill="none" stroke={GOLD_DARK} strokeWidth="1.300" />
    </g>
  ));

export const Ground = ({ p }: { p: Paint }) => (
  <>
    <rect width="320" height="120" fill={p.sky} />
    <Dot x={160} y={60} r={92} f={p.haze} />
    <F d="M0 100Q160 88 320 100V120H0Z" f={p.far} />
  </>
);

/** Money in: a purse that fills. */
export function MoneyIn(p: Paint) {
  return (
    <>
      <Ground p={p} />
      <Pile x={86} b={108} n={3} />
      <Pile x={234} b={108} n={5} />
      <Pile x={262} b={112} n={2} />
      <F d="M118 62Q160 48 202 62Q218 96 200 110H120Q102 96 118 62Z" f={p.mid} />
      <F d="M182 57Q194 59 202 62Q218 96 200 110H172Q198 92 182 57Z" f={p.near} />
      <Line d="M116 80Q160 92 206 80" c={p.near} w={1.600} o={0.7} />
      <F d="M112 60Q160 40 208 60Q160 72 112 60Z" f={p.near} />
      <Coin x={142} y={52} r={12} turn={-14} />
      <Coin x={172} y={50} r={13} turn={12} />
      <F d="M112 60Q160 76 208 60V67Q160 83 112 67Z" f={GOLD} />
      <F d="M180 69Q196 66 208 60V67Q196 73 180 76Z" f={GOLD_DARK} />
      <Dot x={160} y={79} r={5} f={GOLD} />
      <Coin x={158} y={20} r={11} turn={-8} />
      <Coin x={124} y={30} r={8} turn={-24} />
      <Coin x={196} y={26} r={9} turn={20} />
      <Line d="M124 14v6M158 2v4M196 9v6" c="#fff" w={2.600} />
    </>
  );
}

/** Money out: the bill, and the coins that go. */
export function MoneyOut(p: Paint) {
  return (
    <>
      <Ground p={p} />
      <g transform="rotate(-5 140 60)">
        <F d="M106 8H178V108l-6-5-6 5-6-5-6 5-6-5-6 5-6-5-6 5-6-5-6 5-6-5-2 2Z" f={p.near} o={0.25} />
        <F d="M102 4H174V104l-6-5-6 5-6-5-6 5-6-5-6 5-6-5-6 5-6-5-6 5-6-5-6 5Z" f={PAPER} />
        <Box x={102} y={4} w={72} h={14} f={p.mid} />
        <Line d="M112 30h34M112 40h26M112 50h30M112 60h22" c="#c9bda6" w={3.500} />
        <Line d="M156 30h8M156 40h8M156 50h8M156 60h8" c="#8d8674" w={3.500} />
        <Line d="M112 70H164" c={INK} w={2} />
        <Line d="M112 82h20M150 82h14" c="#b3261e" w={5.500} />
      </g>
      <Coin x={214} y={84} r={15} turn={10} />
      <Coin x={196} y={98} r={13} turn={-12} />
      <Coin x={232} y={52} r={11} turn={22} />
      <Coin x={256} y={30} r={9} turn={34} />
      <Line d="M210 60l8-8M224 78l14-12M234 38l8-8" c="#fff" w={2.800} />
      <Pile x={80} b={108} n={1} />
    </>
  );
}

/** Everyone brings something: the birthday cake. */
export function Birthday(p: Paint) {
  return (
    <>
      <Ground p={p} />
      <ellipse cx="160" cy="106" rx="66" ry="9" fill={PAPER} />
      <ellipse cx="160" cy="104" rx="66" ry="8" fill="#e6d6cd" />
      <F d="M110 74H210V98Q160 112 110 98Z" f="#f7c6cf" />
      <F d="M184 74H210V98Q198 102 184 104Z" f="#e29aa8" />
      <F d="M110 74Q160 62 210 74V82q-8 9-14 0q-6 10-14 2q-8 11-16 1q-8 9-14 0q-8 9-14-1q-8 8-14 0q-8 7-14-2Z" f={PAPER} />
      <F d="M128 52H192V70Q160 78 128 70Z" f="#e0533a" />
      <F d="M174 52H192V70Q184 72 174 74Z" f="#a5331f" />
      <F d="M128 52Q160 44 192 52V58q-6 8-12 0q-6 9-13 1q-8 8-14 0q-6 7-12 0q-7 7-13-2Z" f={PAPER} />
      {[140, 154, 168, 181].map((x, i) => (
        <g key={x}>
          <Box x={x - 1.500} y={34 - (i % 2) * 2} w={4} h={17} f={["#3f9fbb", GOLD, "#4fae7d", "#7d5299"][i]!} />
          <F d={`M${x + 0.500} ${20 - (i % 2) * 2}q5 7 0 12q-5-5 0-12Z`} f="#ff9d2e" />
        </g>
      ))}
      <Coin x={70} y={78} r={13} turn={-12} />
      <Coin x={52} y={46} r={9} turn={-26} />
      <Coin x={252} y={78} r={13} turn={12} />
      <Coin x={272} y={46} r={9} turn={26} />
      <Line d="M64 54l10 6M86 84l10 2M256 54l-10 6M236 84l-10 2" c="#fff" w={2.800} />
    </>
  );
}

/** Repairs: the roof is open and the ladder stands. */
export function Repairs(p: Paint) {
  return (
    <>
      <Sky p={p} />
      <F d="M0 96Q80 84 160 92T320 88V120H0Z" f={p.far} />
      <Block p={p} x={112} b={108} w={74} h={44} side={20} />
      <Box x={122} y={74} w={16} h={16} f={p.near} />
      <Box x={160} y={74} w={16} h={16} f={p.near} />
      <Line d="M130 74v16M122 82h16M168 74v16M160 82h16" c={PAPER} w={1.600} />
      <Box x={142} y={82} w={14} h={26} f="#8a4a30" />
      <F d="M102 66L128 30H190L216 66Z" f="#d3573a" />
      <F d="M174 30H190L216 66H196Z" f="#a5331f" />
      <Line d="M112 54H208M120 42H199" c="#a5331f" w={1.600} o={0.7} />
      <F d="M136 40l12-3 14 4 4 11-12 5-14-2-6-8Z" f={INK} />
      <Line d="M138 48h26M146 38v18M156 40v16" c="#9b7046" w={2.600} />
      <Line d="M74 110L112 34M88 110L122 38M79 100h13M85 88h13M91 76h12M97 64h12M103 52h12M109 41h12" c="#9b6a3a" w={3.600} />
      <F d="M218 110V92h26v18Z" f="#d3573a" />
      <F d="M236 110V92h8v18Z" f="#a5331f" />
      <Line d="M218 98h26M218 104h26M231 92v6M225 98v6M238 98v6M231 104v6" c="#f0b8a0" w={1.300} />
      <g transform="translate(252 60) rotate(28)">
        <Box x={-3} y={-8} w={6} h={42} r={2} f="#9b6a3a" />
        <F d="M-16-20H10Q18-20 20-12V-8H-16Z" f="#6d7d88" />
        <F d="M4-20h6Q18-20 20-12V-8H4Z" f="#4c5a64" />
      </g>
      <Line d="M126 24l-6-8M144 18V8M162 24l6-8" c="#fff" w={2.800} />
    </>
  );
}

/** The free exit: the barrier is up and the light is green. */
export function OpenRoad(p: Paint) {
  return (
    <>
      <Sky p={p} />
      <F d="M0 76Q80 58 160 68T320 62V120H0Z" f={p.far} />
      <F d="M0 88Q80 78 160 82T320 80V120H0Z" f={p.mid} />
      <F d="M146 82H172L252 120H72Z" f="#4a5762" />
      <Line d="M159 85v5M159 95v8M159 109v11" c="#fff" w={3.400} />
      <Pine x={28} b={104} h={34} f={p.leaf} dark={INK} />
      <Pine x={52} b={98} h={24} f={p.leaf} dark={INK} />
      <Pine x={292} b={102} h={32} f={p.leaf} dark={INK} />
      <g transform="translate(92 84) rotate(-62)">
        <Box x={0} y={-4.500} w={96} h={9} r={4.500} f="#fff" />
        <F d="M10-4.500h13l-6 9h-13ZM36-4.500h13l-6 9h-13ZM62-4.500h13l-6 9h-13Z" f="#d3392f" />
      </g>
      <Box x={80} y={76} w={24} h={34} r={3} f={GOLD} />
      <Box x={96} y={76} w={8} h={34} r={3} f={GOLD_DARK} />
      <Dot x={92} y={86} r={4} f={INK} />
      <Box x={226} y={56} w={5} h={54} f="#33424b" />
      <Box x={215} y={16} w={27} h={56} r={6} f="#22303a" />
      <Dot x={228.500} y={27} r={7} f="#5e2f2a" />
      <Dot x={228.500} y={44} r={7} f="#6b5a2a" />
      <Dot x={228.500} y={61} r={12} f="#4be08e" o={0.35} />
      <Dot x={228.500} y={61} r={7} f="#4be08e" />
    </>
  );
}

/** A deck as it lies on the board, its first card lifted. */
export function Deck({ p, children }: { p: Paint; children: ReactNode }) {
  return (
    <>
      <Ground p={p} />
      {[-16, -7, 5].map((turn, i) => (
        <g key={turn} transform={`translate(${148 + i * 12} 64) rotate(${turn})`}>
          <Box x={-31} y={-43} w={66} h={90} r={7} f={p.near} o={0.25} />
          <Box x={-34} y={-46} w={66} h={90} r={7} f="#fff" />
          <Box x={-30} y={-42} w={58} h={82} r={5} f={i === 1 ? p.near : p.mid} />
          {i === 2 && (
            <>
              <Line d="M-1-34L20-1L-1 32L-22-1Z" c="#fff" w={2} o={0.55} />
              <g fill="#fff" color="#fff"><At x={-20} y={-20} s={1.600}>{children}</At></g>
            </>
          )}
        </g>
      ))}
    </>
  );
}
