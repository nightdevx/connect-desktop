// The transport and energy places, always in the evening, and the corners.
import {
  Arches, At, Block, Box, Cloud, Dot, F, GOLD, GOLD_DARK, Gulls, INK, Line, Peak, Pine, Sea, Sky, Stars, type Paint,
} from "./kit";

const LAMP = "#ffdf8a";

/** The station clock and the fast train below it. */
export function Train(p: Paint) {
  return (
    <>
      <Sky p={p} x={270} y={32} r={12} />
      <Stars />
      <F d="M0 80Q80 62 170 74T320 68V120H0Z" f={p.far} />
      <Block p={p} x={56} b={92} w={150} h={36} side={12} rise={11} lit={p.shade} shade="#6d8499" roof={p.near} />
      <Block p={p} x={108} b={92} w={46} h={52} side={10} rise={15} lit={p.lit} shade={p.shade} roof={p.roof} />
      <Arches at={[64, 78, 92, 162, 176, 190]} b={86} w={8} h={18} f={LAMP} />
      <Arches at={[114, 126, 138]} b={88} w={9} h={20} f={LAMP} />
      <Dot x={131} y={52} r={9} f={INK} />
      <Dot x={131} y={52} r={7.200} f="#fff" />
      <Line d="M131 52V47M131 52l3.500 2" c={INK} w={1.500} />
      <F d="M0 92H320V120H0Z" f={p.near} />
      <Line d="M0 111H320" c="#6d8499" w={2.400} />
      <Line d={Array.from({ length: 21 }, (_, i) => `M${4 + i * 16} 114v3`).join("")} c="#40586e" w={4} />
      <F d="M66 108Q70 92 100 85Q118 81 140 81H320V108Z" f="#f4f8fb" />
      <F d="M66 108Q67 103 72 99H320V108Z" f={p.roof} />
      <F d="M92 92Q104 85 122 84.500L118 94H88Z" f={INK} />
      <F d="M132 86H320V94H130Z" f={INK} />
      {[136, 156, 176, 206, 226, 246, 276, 296].map((x) => <Box key={x} x={x} y={87} w={14} h={6} r={1.500} f={LAMP} />)}
      <Line d="M198 82V107M268 82V107" c="#b8c6d2" w={1.500} />
      <F d="M69 101l8-1-1 4h-8Z" f={LAMP} />
    </>
  );
}

const crates = ["#e0533a", "#ffc933", "#3f9fbb", "#e8eef2", "#2f8a5b"];

/** A crane over the freighter. */
export function Harbour(p: Paint) {
  return (
    <>
      <Sky p={p} x={54} y={30} r={12} />
      <Stars />
      <F d="M0 84Q60 70 130 80T320 74V96H0Z" f={p.far} />
      <Sea y={90} f={p.sea} />
      <Line d="M46 96h18M50 102h10M42 108h24" c={p.sun} w={2} o={0.6} />
      {/* the freighter */}
      <Box x={98} y={52} w={22} h={28} f={p.lit} />
      <Box x={113} y={52} w={7} h={28} f={p.shade} />
      <Box x={95} y={49} w={28} h={4} f="#fff" />
      {[101, 107.500].map((x) => [56, 63, 70].map((y) => <Box key={`${x}:${y}`} x={x} y={y} w={4} h={4} f={LAMP} />))}
      <F d="M103 49V40h9v9Z" f={p.roof} />
      {[0, 1, 2].map((row) =>
        Array.from({ length: 5 - row }, (_, column) => {
          const [x, y] = [128 + column * 21, 70 - row * 10];
          return (
            <g key={`${row}:${column}`}>
              <Box x={x} y={y} w={20} h={9.500} f={crates[(row * 2 + column) % crates.length]!} />
              <Line d={`M${x + 5} ${y + 2}v5.500M${x + 10} ${y + 2}v5.500M${x + 15} ${y + 2}v5.500`} c={INK} w={1} o={0.35} />
            </g>
          );
        }),
      )}
      <F d="M84 78H252L240 104H98Z" f="#c9402c" />
      <F d="M84 78H252L249 85H87Z" f={INK} />
      <F d="M210 85H249L240 104H204Z" f="#96291b" />
      <Line d="M98 104H240" c="#fff" w={2} o={0.5} />
      {/* the crane */}
      <F d="M256 104H320V120H250Z" f={p.near} />
      <Line d="M264 104L270 24M300 104L294 24M266 78H298M268 52H296M266 78L296 52M298 78L268 52" c={GOLD} w={4} />
      <Line d="M150 26H314M282 8L160 26M282 8L312 26M282 8V26" c={GOLD} w={3.500} />
      <Box x={174} y={27} w={12} h={5} f={GOLD_DARK} />
      <Line d="M177 32V42M183 32V42" c="#fff" w={1.200} />
      <Box x={170} y={41} w={20} h={9.500} f="#3f9fbb" />
      <Line d="M130 112h36M186 110h30M206 116h26" c="#fff" w={2} o={0.35} />
    </>
  );
}

/** A plane leaving over the control tower. */
export function Airport(p: Paint) {
  return (
    <>
      <Sky p={p} x={266} y={30} r={12} />
      <Stars />
      <Cloud x={30} y={66} s={0.900} f="#7d9cba" o={0.5} />
      <Cloud x={238} y={58} s={0.8} f="#7d9cba" o={0.45} />
      <F d="M0 88Q90 76 180 84T320 80V120H0Z" f={p.far} />
      <Block p={p} x={188} b={98} w={112} h={16} side={14} lit={p.shade} shade="#6d8499" />
      <F d="M182 82Q242 66 316 82Z" f={p.near} />
      {[192, 206, 220, 234, 248, 262, 276, 288].map((x) => <Box key={x} x={x} y={86} w={10} h={8} f={LAMP} />)}
      <F d="M62 98L67 54H83L88 98Z" f={p.lit} />
      <F d="M77 54H83L88 98H78Z" f={p.shade} />
      <F d="M54 40H96L88 55H62Z" f={LAMP} />
      <F d="M80 40H96L88 55H78Z" f="#e5b04a" />
      <Line d="M62 41l4 13M75 41v13M88 41l-4 13" c={p.near} w={1.600} />
      <Box x={51} y={35} w={48} h={5.500} r={2} f={p.near} />
      <Line d="M75 35V22" c={p.roof} w={2.400} />
      <Dot x={75} y={21} r={2} f={p.roof} />
      <F d="M0 98H320V120H0Z" f={p.near} />
      <Line d="M10 109h24M54 109h24M98 109h24M142 109h24M186 109h24M230 109h24M274 109h24" c="#fff" w={2.400} o={0.8} />
      {[20, 60, 100, 140, 180, 220, 260, 300].map((x) => <Dot key={x} x={x} y={100} r={1.700} f={GOLD} />)}
      <g transform="translate(172 52) rotate(-17)">
        <F d="M-52-2L-62-24H-50L-34-4Z" f={p.roof} />
        <F d="M-56 0Q-54-9-40-9H34Q52-8 58 1Q50 8 34 8H-34Q-52 7-56 0Z" f="#fff" />
        <F d="M-55 2Q-20 4 58 1Q50 8 34 8H-34Q-50 7-55 2Z" f={p.shade} />
        <F d="M36-6Q46-5 50-1H37Z" f={INK} />
        {[-32, -23, -14, -5, 4, 13, 22].map((x) => <Dot key={x} x={x} y={-3} r={1.900} f={p.mid} />)}
        <F d="M-6 3H16L-14 30H-24Z" f={p.lit} />
        <F d="M6 3H16L-14 30H-19Z" f={p.shade} />
        <F d="M2-8L-14-24H-8L14-8Z" f={p.shade} />
        <Box x={-6} y={12} w={14} h={6} r={3} f={p.roof} />
        <F d="M-52 0L-64 8H-57L-40 2Z" f={p.lit} />
      </g>
      <Line d="M92 74L60 84M100 82L78 89" c="#fff" w={2} o={0.45} />
    </>
  );
}

/** The city ferry leaving its pier. */
export function Ferry(p: Paint) {
  return (
    <>
      <Sky p={p} x={262} y={30} r={12} />
      <Stars />
      <F d="M0 78Q60 60 130 72T230 66T320 72V90H0Z" f={p.far} />
      {[[14, 60], [30, 66], [48, 62], [200, 62], [216, 68], [236, 63], [288, 66], [304, 70]].map(([x, y]) => <Dot key={x} x={x!} y={y! + 6} r={1.300} f={LAMP} />)}
      <Sea y={86} f={p.sea} />
      <Line d="M254 92h18M258 99h10M250 107h24" c={p.sun} w={2} o={0.6} />
      <Cloud x={148} y={30} s={0.800} f="#7d9cba" o={0.6} />
      <F d="M146 40V24h16l1 16Z" f={GOLD} />
      <F d="M146 24h16v5h-16Z" f={INK} />
      <F d="M157 29h5.500l.5 11h-6Z" f={GOLD_DARK} />
      <Box x={108} y={40} w={92} h={13} f="#fff" />
      <Box x={184} y={40} w={16} h={13} f={p.shade} />
      <Box x={104} y={37} w={100} h={4} r={1} f={p.lit} />
      <Box x={92} y={54} w={132} h={16} f="#fff" />
      <Box x={204} y={54} w={20} h={16} f={p.shade} />
      <Box x={86} y={51} w={144} h={4} r={1} f={p.lit} />
      <F d="M196 40l12 0 6 13h-18Z" f={p.lit} />
      {[114, 126, 138, 150, 162, 174].map((x) => <Box key={x} x={x} y={43.500} w={8} h={6} r={1} f={LAMP} />)}
      {[98, 111, 124, 137, 150, 163, 176, 189].map((x) => <Box key={x} x={x} y={58} w={9} h={7.500} r={1} f={LAMP} />)}
      <F d="M72 70H248Q242 92 228 98H92Q78 88 72 70Z" f="#f4f8fb" />
      <F d="M76 79H246Q240 92 228 98H92Q81 90 76 79Z" f="#0d1c2d" />
      <F d="M208 70H248Q242 92 228 98H204Z" f={INK} o={0.22} />
      <Line d="M74 77H247" c={p.roof} w={3} />
      <Dot x={118} y={87} r={4} f={p.roof} />
      <Dot x={118} y={87} r={2} f="#f4f8fb" />
      <Line d="M64 99H262M84 105h52M170 106h64M110 113h40" c="#fff" w={2.400} o={0.6} />
      <F d="M0 90H44V96H0Z" f="#6b4a30" />
      <Line d="M8 96V116M24 96V118M38 90V118M38 90V80" c="#4b3322" w={4} />
      <Dot x={38} y={78} r={3} f={LAMP} />
      <Gulls at={[[60, 40], [78, 30], [222, 34], [240, 46]]} />
    </>
  );
}

/** The dam between its rocks, with the water shooting out. */
export function Dam(p: Paint) {
  return (
    <>
      <Sky p={p} x={62} y={28} r={12} />
      <Peak x={52} y={24} l={76} r={90} b={96} f={p.far} dark={p.near} snow={0.2} />
      <Peak x={270} y={18} l={92} r={76} b={96} f={p.far} dark={p.near} snow={0.2} />
      <F d="M60 44H262V60H60Z" f={p.sea} />
      <Line d="M112 50h22M156 49h30M204 51h16" c="#fff" w={1.600} o={0.6} />
      <F d="M74 52Q160 66 246 52L226 112H96Z" f={p.lit} />
      <F d="M160 59Q204 59 246 52L226 112H160Z" f={p.shade} o={0.75} />
      <F d="M70 48Q160 62 250 48V55Q160 69 70 55Z" f="#fff" />
      <F d="M176 60.500Q214 58 250 48V55Q214 66 176 67Z" f={p.shade} />
      <Line d="M100 62L112 108M124 65L132 110M196 65L188 110M220 62L208 108" c="#8ca8a8" w={2} o={0.8} />
      {[142, 160, 178].map((x) => (
        <g key={x}>
          <Box x={x - 5} y={72} w={10} h={9} r={2} f={p.near} />
          <F d={`M${x - 4} 77Q${x - 2} 92 ${x - 9} 114H${x + 9}Q${x + 2} 92 ${x + 4} 77Z`} f="#eafafc" />
          <Line d={`M${x} 82V110`} c="#9fdbe8" w={2} />
        </g>
      ))}
      <F d="M0 120V70L40 60L72 50L84 78L100 114V120ZM320 120V66L286 58L248 50L236 78L220 114V120Z" f={p.mid} />
      <F d="M248 50L286 58L320 66V120H262L250 84Z" f={p.near} o={0.75} />
      <F d="M84 110Q160 96 236 110V120H84Z" f={p.sea} />
      <F d="M112 113q10-9 22-4 8-8 18-2 8-7 17 0 10-6 18 2 14-4 20 4Z" f="#fff" o={0.92} />
      <Pine x={34} b={78} h={26} f={p.leaf} dark={INK} />
      <Pine x={52} b={74} h={20} f={p.leaf} dark={INK} />
      <Pine x={284} b={78} h={26} f={p.leaf} dark={INK} />
      <Pine x={302} b={84} h={30} f={p.leaf} dark={INK} />
    </>
  );
}

function Turbine({ x, b, h, turn, p }: { x: number; b: number; h: number; turn: number; p: Paint }) {
  const r = h * 0.62;
  return (
    <>
      <F d={`M${x - h * 0.03} ${b - h}h${h * 0.06}L${x + h * 0.055} ${b}h${-h * 0.11}Z`} f="#fff" />
      <F d={`M${x} ${b - h}h${h * 0.03}L${x + h * 0.055} ${b}H${x + h * 0.01}Z`} f={p.shade} />
      {[0, 120, 240].map((angle) => (
        <g key={angle} transform={`translate(${x} ${b - h}) rotate(${turn + angle})`}>
          <F d={`M${-r * 0.035} 0Q${-r * 0.13} ${-r * 0.24} ${-r * 0.02} ${-r}Q${r * 0.05} ${-r * 0.6} ${r * 0.04} 0Z`} f="#fff" />
          <F d={`M0 0L${-r * 0.02} ${-r}Q${r * 0.05} ${-r * 0.6} ${r * 0.04} 0Z`} f={p.shade} />
        </g>
      ))}
      <Dot x={x} y={b - h} r={h * 0.055} f={p.roof} />
    </>
  );
}

/** Turbines along the hills. */
export function Wind(p: Paint) {
  return (
    <>
      <Sky p={p} x={54} y={34} r={13} />
      <Cloud x={92} y={34} s={0.900} o={0.35} />
      <Cloud x={236} y={28} s={1.100} o={0.35} />
      <F d="M0 84Q60 58 140 72T320 60V120H0Z" f={p.far} />
      <Turbine p={p} x={84} b={82} h={44} turn={20} />
      <Turbine p={p} x={252} b={80} h={48} turn={64} />
      <F d="M0 98Q90 66 190 88T320 80V120H0Z" f={p.mid} />
      <Turbine p={p} x={162} b={98} h={62} turn={-14} />
      <F d="M0 112Q110 88 220 106T320 100V120H0Z" f={p.near} />
      <Line d="M16 46h34M8 54h22M196 44h30M208 52h18M282 40h26" c="#fff" w={2} o={0.55} />
      {[30, 44, 224, 300].map((x, i) => <Pine key={x} x={x} b={114 - (i % 2) * 3} h={18 + i * 2} f={p.leaf} dark={INK} />)}
    </>
  );
}

/** The road begins: a sign with an arrow, the mountains ahead. */
export function Start(p: Paint) {
  return (
    <>
      <Sky p={p} />
      <Peak x={226} y={28} l={96} b={82} f={p.far} dark={p.near} snow={0.35} />
      <Peak x={116} y={40} l={78} b={82} f={p.far} dark={p.near} snow={0.3} />
      <F d="M0 80Q80 64 170 74T320 70V120H0Z" f={p.mid} />
      <F d="M0 96Q90 82 180 92T320 86V120H0Z" f={p.near} />
      <F d="M190 73Q160 80 186 88Q216 96 150 120H284Q258 98 214 86Q190 79 200 73Z" f="#4a5762" />
      <Line d="M195 75Q180 80 198 87M206 92Q216 98 214 104M212 110l-1 8" c="#fff" w={2.400} />
      <Box x={118} y={44} w={5} h={68} f="#8a9aa5" />
      <Box x={121} y={44} w={2} h={68} f="#66757f" />
      <F d="M74 26Q74 21 79 21H150L172 41L150 61H79Q74 61 74 56Z" f="#fff" />
      <F d="M78 28Q78 25 81 25H148.500L166 41L148.500 57H81Q78 57 78 54Z" f="#0b4ea2" />
      <F d="M88 37H126V29L146 41L126 53V45H88Z" f="#fff" />
      <Pine x={36} b={106} h={36} f={p.leaf} dark="#14694a" />
      <Pine x={58} b={110} h={26} f={p.leaf} dark="#14694a" />
      <Pine x={296} b={102} h={30} f={p.leaf} dark="#14694a" />
    </>
  );
}

/** A glass of tea on its saucer, steaming; `x` moves it along the table. */
export const TeaGlass = ({ x }: { x: number }) => (
  <At x={x} y={0}>
      <ellipse cx="178" cy="106" rx="38" ry="8" fill="#8f3a28" opacity=".35" />
      <ellipse cx="178" cy="103" rx="36" ry="8" fill="#fff" />
      <ellipse cx="178" cy="102" rx="25" ry="5" fill="#ffd9c4" />
      <ellipse cx="178" cy="103" rx="36" ry="8" fill="none" stroke="#c9402c" strokeWidth="1.800" />
      <F d="M158 40Q157 58 168 68Q160 80 162 94Q170 102 178 102T194 94Q196 80 188 68Q199 58 198 40Z" f="#fff" o={0.75} />
      <F d="M159.500 48Q161 60 171 68Q163 80 165 93Q171 99 178 99T191 93Q193 80 185 68Q195 60 196.500 48Z" f="#c63f17" />
      <F d="M184 48H196.500Q195 60 185 68Q193 80 191 93Q188 97 182 98.500Q188 82 180 68Q186 60 184 48Z" f="#8f2608" />
      <ellipse cx="178" cy="48" rx="18.500" ry="3.200" fill="#e8743a" />
      <Line d="M165 54Q166 62 172 67M167 82v8" c="#ffc49a" w={2.200} />
      <Line d="M170 36q-6-6 0-12t0-12M184 36q-6-6 0-12t0-12" c="#fff" w={3} o={0.85} />
  </At>
);

/** Tea in its glass, the pot behind it. */
export function Tea(p: Paint) {
  return (
    <>
      <rect width="320" height="120" fill={p.sky} />
      <F d="M0 0H320V84H0Z" f={p.haze} />
      <F d="M196 0H300V74H196Z" f="#fff" />
      <F d="M201 0H245V69H201ZM251 0H295V69H251Z" f="#bfe2ea" />
      <F d="M201 52Q222 34 245 46V69H201ZM251 48Q276 38 295 54V69H251Z" f="#8fc6a4" />
      <F d="M0 84H320V120H0Z" f={p.mid} />
      <F d="M0 84H320V88H0Z" f={p.far} />
      <Line d="M0 100H320M40 88L20 120M120 88L112 120M208 88L216 120M284 88L304 120" c={p.near} w={1.200} o={0.35} />
      {/* the double pot */}
      <F d="M60 62H116Q122 84 108 98H68Q54 84 60 62Z" f="#aebcc6" />
      <F d="M98 62H116Q122 84 108 98H94Q106 82 98 62Z" f="#7e909c" />
      <F d="M116 70Q134 66 136 54L142 56Q140 78 118 84Z" f="#7e909c" />
      <Line d="M60 68Q42 68 44 82Q46 92 60 90" c={p.near} w={4.500} />
      <F d="M70 36H106Q112 50 104 61H72Q64 50 70 36Z" f="#c9402c" />
      <F d="M94 36H106Q112 50 104 61H92Q100 50 94 36Z" f="#962a1b" />
      <F d="M106 44Q118 42 120 34L124 36Q124 50 108 54Z" f="#962a1b" />
      <Line d="M70 42Q58 42 60 50Q62 56 70 55" c={p.near} w={4} />
      <F d="M68 36Q88 26 108 36Z" f="#aebcc6" />
      <Dot x={88} y={29} r={3.500} f={p.near} />
      <TeaGlass x={0} />
      <F d="M228 96l10-3 10 3v9l-10 4-10-4Z" f="#fff" />
      <F d="M238 100l10-4v9l-10 4Z" f={p.shade} />
      <F d="M248 104l8-2.500 8 2.500v7l-8 3-8-3Z" f="#fff" />
      <F d="M256 107l8-3v7l-8 3Z" f={p.shade} />
    </>
  );
}

/** The fair at night. */
export function Festival(p: Paint) {
  const flags = ["#ffc933", "#e0533a", "#3f9fbb", "#fff6e6", "#4fae7d"];
  const wheel = Array.from({ length: 8 }, (_, i) => [Math.cos((i * Math.PI) / 4), Math.sin((i * Math.PI) / 4)] as const);
  return (
    <>
      <rect width="320" height="120" fill={p.sky} />
      <F d="M0 62Q70 46 150 58T320 48V120H0Z" f={p.haze} o={0.75} />
      <Stars />
      {wheel.map(([cos, sin]) => (
        <g key={`${cos}${sin}`}>
          <Line d={`M252 60L${252 + cos * 34} ${60 + sin * 34}`} c={p.lit} w={1.600} />
          <Dot x={252 + cos * 34} y={60 + sin * 34} r={5} f={flags[Math.round((cos * 2 + sin + 3) * 2) % 5]!} />
        </g>
      ))}
      <circle cx="252" cy="60" r="34" fill="none" stroke={p.lit} strokeWidth="2.400" />
      <Line d="M252 60L236 108M252 60L268 108" c={p.lit} w={3.500} />
      <Dot x={252} y={60} r={4.500} f={GOLD} />
      {([[44, 34, "#ffc933"], [96, 22, "#ff8a6a"]] as const).map(([x, y, c]) => (
        <g key={x}>
          <Line
            d={[0, 45, 90, 135, 180, 225, 270, 315].map((a) => {
              const [cos, sin] = [Math.cos((a * Math.PI) / 180), Math.sin((a * Math.PI) / 180)];
              return `M${x + cos * 6} ${y + sin * 6}L${x + cos * 14} ${y + sin * 14}`;
            }).join("")}
            c={c}
            w={2.200}
          />
          <Dot x={x} y={y} r={2} f="#fff" />
        </g>
      ))}
      <F d="M0 104Q160 92 320 104V120H0Z" f={p.near} />
      <F d="M96 62H212V108H96Z" f="#fff6e6" />
      <F d="M96 62h14.500v46H96ZM125 62h14.500v46H125ZM154 62h14.500v46H154ZM183 62h14.500v46H183Z" f="#e0533a" />
      <F d="M196 62H212V108H190Z" f="#33204a" o={0.22} />
      <F d="M154 14Q130 46 84 60H224Q178 46 154 14Z" f="#fff6e6" />
      <F d="M154 14Q130 46 84 60H112Q144 42 154 14ZM154 14Q150 44 138 60H168Q158 44 154 14ZM154 14Q176 46 224 60H196Q164 44 154 14Z" f="#e0533a" />
      <F d="M154 14Q178 46 224 60H190Q166 44 154 14Z" f="#33204a" o={0.2} />
      <F d={Array.from({ length: 10 }, (_, i) => `M${84 + i * 14} 60a7 7 0 0 0 14 0Z`).join("")} f={GOLD} />
      <F d="M138 108V84Q140 74 154 70Q168 74 170 84V108Z" f="#33204a" />
      <Line d="M154 14V5" c={GOLD} w={2} />
      <F d="M154 4l12 3.500-12 3.500Z" f={GOLD} />
      <Line d="M0 58Q50 84 96 62" c={p.lit} w={1.200} />
      {[[10, 64], [26, 69.500], [43, 73], [60, 73], [76, 69.500]].map(([x, y], i) => <F key={x} d={`M${x} ${y}h11l-5.500 10Z`} f={flags[i]!} />)}
    </>
  );
}

export const Car = ({ x, y, s = 1, f, dark }: { x: number; y: number; s?: number; f: string; dark: string }) => (
  <At x={x} y={y} s={s}>
    <F d="M-30-6V-16Q-30-19-26-19L-16-20L-9-30Q-8-32-5-32H10Q13-32 15-30L23-20L28-18Q31-17 31-13V-6Z" f={f} />
    <F d="M-30-6V-11H31V-6Z" f={dark} />
    <F d="M-12-20L-6-28.500H1V-20ZM4-28.500H10L17-20H4Z" f="#d6ecf5" />
    <F d="M28-16h3v4h-3Z" f="#ffe9a8" />
    <F d="M-30-16h3v4h-3Z" f="#ff6a4a" />
    <Dot x={-17} y={-5} r={6} f={INK} />
    <Dot x={17} y={-5} r={6} f={INK} />
    <Dot x={-17} y={-5} r={2.500} f="#cfd8de" />
    <Dot x={17} y={-5} r={2.500} f="#cfd8de" />
  </At>
);

/** A queue before the red light. */
export function Traffic(p: Paint) {
  return (
    <>
      <Sky p={p} />
      {([[8, 40, 30], [44, 54, 26], [76, 44, 32], [116, 60, 26], [150, 46, 34], [262, 50, 28], [294, 38, 30]] as const).map(([x, h, w], i) => (
        <Block key={x} p={p} x={x} b={88} w={w} h={h} win={[3, 4]} lit={i % 2 ? "#ecd29a" : "#f3dcae"} shade="#dcbf80" hole="#cfae68" side={4} />
      ))}
      <F d="M0 84H320V120H0Z" f="#4a5560" />
      <Line d="M0 90H320" c="#dccfb8" w={5} />
      <Line d="M14 112h26M62 112h26M110 112h26M158 112h26M206 112h26M254 112h26M302 112h18" c="#fff" w={3} />
      <Car x={34} y={106} f="#2467d6" dark="#184a9e" />
      <Car x={106} y={106} f="#fffaf0" dark="#dccfb8" />
      <Car x={178} y={106} f="#ffc933" dark="#d9971a" />
      <Box x={234} y={40} w={5} h={62} f="#33424b" />
      <Box x={224} y={14} w={25} h={56} r={6} f="#22303a" />
      <Box x={241} y={16} w={8} h={52} r={4} f="#0f181f" />
      <Dot x={236.500} y={25} r={11} f="#ff5a45" o={0.3} />
      <Dot x={236.500} y={25} r={7} f="#ff5a45" />
      <Dot x={236.500} y={42} r={7} f="#6b5a2a" />
      <Dot x={236.500} y={59} r={7} f="#2c5a44" />
      <Car x={296} y={106} f="#d3392f" dark="#96291b" />
    </>
  );
}
