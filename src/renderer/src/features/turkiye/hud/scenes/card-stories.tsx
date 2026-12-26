// The cards whose sentence tells a story of its own.
import { Coin, Ground } from "./cards";
import { At, Block, Box, Cloud, Dot, F, GOLD, GOLD_DARK, Gulls, INK, Line, Pine, Sea, Sky, type Paint } from "./kit";
import { Car, TeaGlass } from "./places";

const Note = ({ x, y, turn }: { x: number; y: number; turn: number }) => (
  <g transform={`translate(${x} ${y}) rotate(${turn})`}>
    <Box x={-17} y={-10} w={34} h={20} r={2} f="#7fc49a" />
    <Box x={-14} y={-7} w={28} h={14} r={1} f="#a9dcbd" />
    <Dot x={0} y={0} r={5} f="#4f9a6c" />
  </g>
);

/** Money in the pocket of the old coat. */
export function Coat(p: Paint) {
  const [cloth, dark] = ["#4c6fa8", "#34507f"];
  return (
    <>
      <Ground p={p} />
      <Line d="M160 18V12Q160 5 166 6T168 14L160 19L128 32M160 19L192 32" c="#8a4a30" w={3} />
      <F d="M128 30Q160 20 192 30L214 78L200 84L192 64V114H128V64L120 84L106 78Z" f={cloth} />
      <F d="M168 25Q182 26 192 30L214 78L200 84L192 64V114H164V40Z" f={dark} o={0.6} />
      <F d="M146 25L160 48L174 25Q160 20 146 25Z" f="#fffaf0" />
      <F d="M142 26L132 44L146 42L158 56L160 48L146 25ZM178 26L188 44L174 42L162 56L160 48L174 25Z" f={dark} />
      <Line d="M160 56V113" c={dark} w={2} />
      {[66, 82, 98].map((y) => <Dot key={y} x={154} y={y} r={2.600} f={GOLD} />)}
      <Note x={184} y={74} turn={-24} />
      <Note x={176} y={71} turn={8} />
      <F d="M168 80H190V101Q179 105 168 101Z" f={dark} />
      <Line d="M170 84h18" c={cloth} w={2} />
      <Coin x={214} y={98} r={12} turn={14} />
      <Coin x={232} y={76} r={8} turn={26} />
      <Coin x={96} y={102} r={10} turn={-14} />
      <Line d="M202 56l8-8M212 66l11-4M196 46l3-10" c="#fff" w={2.800} />
    </>
  );
}

const Cup = () => (
  <>
    <Line d="M134 34Q114 32 118 48Q122 62 142 64M186 34Q206 32 202 48Q198 62 178 64" c={GOLD_DARK} w={6} />
    <F d="M130 24H190Q190 66 160 74Q130 66 130 24Z" f={GOLD} />
    <F d="M174 24H190Q190 66 160 74Q176 58 174 24Z" f={GOLD_DARK} />
    <F d="M155 72h10l3 18h-16Z" f={GOLD_DARK} />
    <Box x={138} y={88} w={44} h={16} r={3} f="#8a4a30" />
    <Box x={168} y={88} w={14} h={16} r={3} f="#6b3722" />
    <Box x={126} y={21} w={68} h={6} r={3} f="#ffdc7a" />
    <F d="M160 33l4.200 8.500 9.400 1.400-6.800 6.600 1.600 9.300-8.400-4.400-8.400 4.400 1.600-9.300-6.800-6.600 9.400-1.400Z" f="#fff4cc" />
  </>
);

/** The last question was the right one. */
export function Quiz(p: Paint) {
  return (
    <>
      <rect width="320" height="120" fill={p.near} />
      <F d="M40 0H88L196 108H92ZM280 0H232L124 108H228Z" f="#ffe9a8" o={0.22} />
      <F d="M0 100Q160 90 320 100V120H0Z" f="#6e1f12" />
      <ellipse cx="160" cy="105" rx="70" ry="9" fill={p.mid} />
      <Cup />
      <F d="M54 34Q54 22 66 22H94Q106 22 106 34V48Q106 60 94 60H84L74 72V60H66Q54 60 54 48Z" f="#fff" />
      <Line d="M73 36Q73 30 80 30T87 36Q87 41 80 43V46" c={p.mid} w={4} />
      <Dot x={80} y={53} r={2.600} f={p.mid} />
      <F d="M214 34Q214 22 226 22H254Q266 22 266 34V48Q266 60 254 60H246V72L236 60H226Q214 60 214 48Z" f="#4fae7d" />
      <Line d="M229 41l8 8 15-16" c="#fff" w={5} />
      {[[30, 84, "#3f9fbb"], [114, 14, GOLD], [204, 12, "#4fae7d"], [290, 78, GOLD], [276, 96, "#fff"], [44, 102, "#fff"]].map(([x, y, f]) => (
        <Box key={x} x={x as number} y={y as number} w={6} h={4} r={1} f={f as string} />
      ))}
    </>
  );
}

/** The wrestler's prize at the village fair. */
export function VillageFair(p: Paint) {
  const flags = ["#e0533a", GOLD, "#fffaf0", "#3f9fbb"];
  return (
    <>
      <Sky p={p} />
      <F d="M0 78Q70 54 150 70T320 60V120H0Z" f={p.far} />
      <F d="M0 98Q90 80 180 92T320 86V120H0Z" f="#6fb077" />
      <Block p={p} x={30} b={92} w={30} h={18} side={9} rise={10} win={[2, 1]} roof="#c9553a" />
      <Block p={p} x={248} b={90} w={28} h={18} side={9} rise={10} win={[2, 1]} roof="#c9553a" />
      <Pine x={82} b={96} h={30} f="#3f8f6a" dark={INK} />
      <Pine x={300} b={94} h={32} f="#3f8f6a" dark={INK} />
      <Line d="M0 12Q80 40 160 14T320 12" c="#fffaf0" w={1.400} />
      {[14, 40, 66, 92, 118, 206, 232, 258, 284].map((x, i) => (
        <F key={x} d={`M${x} ${[17, 23, 26, 25, 22, 20, 23, 22, 18][i]}h13l-6.500 12Z`} f={flags[i % 4]!} />
      ))}
      <ellipse cx="160" cy="107" rx="58" ry="7" fill="#4f9159" />
      <Cup />
      <Line d="M112 100Q96 78 108 52M208 100Q224 78 212 52" c="#2f7a4c" w={2.500} />
      <F d="M110 92q-14 0-16-11q13 0 16 11ZM103 76q-13-3-13-14q12 3 13 14ZM105 60q-9-8-5-18q9 7 5 18ZM210 92q14 0 16-11q-13 0-16 11ZM217 76q13-3 13-14q-12 3-13 14ZM215 60q9-8 5-18q-9 7-5 18Z" f="#2f7a4c" />
    </>
  );
}

/** Caught by the radar. */
export function Radar(p: Paint) {
  return (
    <>
      <Sky p={p} />
      <F d="M0 76Q80 56 160 68T320 60V96H0Z" f={p.far} />
      <F d="M0 88Q90 76 180 84T320 78V100H0Z" f={p.mid} />
      <F d="M0 92H320V120H0Z" f="#4a5560" />
      <Line d="M10 112h26M62 112h26M114 112h26M166 112h26M218 112h26M270 112h26" c="#fff" w={3} />
      <F d="M206 38L96 66V94H150Z" f="#fff6c9" o={0.75} />
      <Box x={222} y={40} w={6} h={58} f="#33424b" />
      <F d="M200 20H246V46H200Z" f="#e8eef2" />
      <F d="M232 20H246V46H232Z" f="#aebcc6" />
      <Box x={196} y={17} w={54} h={5} r={2} f="#33424b" />
      <Dot x={212} y={34} r={8.500} f={INK} />
      <Dot x={212} y={34} r={5} f="#3f9fbb" />
      <Dot x={210} y={32} r={1.800} f="#fff" />
      <Box x={226} y={28} w={8} h={5} r={1} f="#ff5a45" />
      <Line d="M192 24l-9-7M190 34h-12M193 45l-8 6" c="#fff" w={3} />
      <Car x={112} y={108} s={1.250} f="#d3392f" dark="#96291b" />
      <Line d="M64 82H40M60 92H28M66 102H46" c="#fff" w={3} o={0.8} />
    </>
  );
}

/** The phone goes over the rail. */
export function PhoneOverboard(p: Paint) {
  return (
    <>
      <Sky p={p} />
      <F d="M0 66Q60 50 130 60T320 54V76H0Z" f={p.far} />
      <Sea y={72} f="#3f9fbb" />
      <Gulls at={[[196, 24], [222, 36], [272, 22]]} />
      <F d="M0 40H112L132 84Q128 112 122 120H0Z" f="#fffaf0" />
      <F d="M0 86H132Q128 112 122 120H0Z" f="#235078" />
      <Line d="M0 84H132" c={p.mid} w={4} />
      <Line d="M0 18H104M0 29H107M14 18V40M40 18V40M66 18V40M92 18V40" c="#8a9aa5" w={3} />
      {[22, 56, 90].map((x) => (
        <g key={x}>
          <Dot x={x} y={62} r={9} f="#8a9aa5" />
          <Dot x={x} y={62} r={6.500} f="#235078" />
        </g>
      ))}
      <Line d="M120 22Q148 18 160 38" c="#fff" w={2.600} o={0.9} />
      <g transform="translate(174 62) rotate(24)">
        <Box x={-13} y={-24} w={26} h={48} r={5} f={INK} />
        <Box x={-10} y={-19} w={20} h={36} r={1.500} f="#8fd6de" />
        <F d="M-10-19H4L-10 6Z" f="#c9f1f8" />
        <Dot x={0} y={20.500} r={1.600} f="#8a9aa5" />
      </g>
      <ellipse cx="184" cy="98" rx="40" ry="8" fill="#7cc7d8" />
      <ellipse cx="184" cy="97" rx="26" ry="5" fill="#2d7f98" />
      <F d="M156 97Q150 78 140 72Q156 74 164 94ZM212 97Q216 78 228 70Q214 74 204 94ZM198 94Q202 76 210 66Q200 74 192 92Z" f="#eafafc" />
      <F d="M136 62q4 6 0 8q-4-2 0-8ZM232 58q4 6 0 8q-4-2 0-8ZM214 52q3 5 0 7q-3-2 0-7Z" f="#eafafc" />
    </>
  );
}

/** The fountain of the quarter. */
export function Fountain(p: Paint) {
  const [stone, shade, line] = ["#f2e4cb", "#cfba98", "#b39c78"];
  return (
    <>
      <Sky p={p} />
      <F d="M0 92Q80 82 160 88T320 84V120H0Z" f={p.far} />
      <Block p={p} x={20} b={98} w={42} h={46} side={8} rise={12} win={[2, 2]} roof="#c9553a" />
      <Block p={p} x={256} b={98} w={42} h={52} side={8} rise={12} win={[2, 2]} roof="#c9553a" />
      <Box x={106} y={26} w={96} h={80} f={stone} />
      <Box x={202} y={26} w={14} h={80} f={shade} />
      <F d="M98 26L108 14H214L224 26Z" f="#7d8f96" />
      <Box x={98} y={25} w={126} h={5} f={line} />
      <F d="M118 92V56Q122 40 154 34Q186 40 190 56V92Z" f={shade} />
      <F d="M124 92V58Q128 46 154 40Q180 46 184 58V92Z" f="#3f9d95" />
      <F d="M154 44l7 9-7 9-7-9ZM137 55l5 7-5 7-5-7ZM171 55l5 7-5 7-5-7Z" f="#c5e8e2" />
      <Box x={148} y={70} w={12} h={5} r={2} f={GOLD_DARK} />
      <F d="M151 75Q152 86 149 97H159Q156 86 157 75Z" f="#c9f1f8" />
      <F d="M110 94H212L206 112H116Z" f={stone} />
      <F d="M194 94H212L206 112H190Z" f={shade} />
      <Box x={106} y={91} w={110} h={5} r={2} f={line} />
      <ellipse cx="154" cy="93.500" rx="40" ry="2.400" fill="#5bb8d0" />
      <Line d="M110 44h6M108 60h8M110 76h6M192 38l8 10-6 8" c={line} w={2} />
      <Line d="M212 118L232 60M238 118L222 60M216 104h18M220 90h11" c="#9b6a3a" w={3.400} />
      <Box x={84} y={98} w={18} h={14} r={2} f="#8a9aa5" />
      <F d="M83 98q10-9 20 0Z" f="#fffaf0" />
    </>
  );
}

/** A tap that ran, and the bill for it. */
export function WaterBill(p: Paint) {
  return (
    <>
      <Ground p={p} />
      <F d="M60 24H128Q150 24 150 46V54H128V48Q128 44 122 44H60Z" f="#aebcc6" />
      <F d="M128 24Q150 24 150 46V54H140V46Q140 30 118 24Z" f="#7e909c" />
      <Box x={52} y={18} w={12} h={32} r={3} f="#7e909c" />
      <Box x={92} y={12} w={8} h={13} f="#7e909c" />
      <Box x={78} y={6} w={36} h={8} r={4} f="#e0533a" />
      <Box x={124} y={53} w={30} h={5} r={2} f="#7e909c" />
      <F d="M139 62Q152 80 139 86Q126 80 139 62ZM139 90Q148 102 139 107Q130 102 139 90Z" f="#3f9fbb" />
      <F d="M135 76q0 5 3 7" f="#c9f1f8" />
      <ellipse cx="139" cy="111" rx="34" ry="5" fill="#3f9fbb" opacity=".6" />
      <g transform="rotate(6 212 60)">
        <F d="M180 12H248V108l-5.700-5-5.700 5-5.700-5-5.700 5-5.700-5-5.700 5-5.700-5-5.700 5-5.700-5-5.700 5-5.700-5-5.300 5Z" f={p.near} o={0.25} />
        <F d="M176 8H244V104l-5.700-5-5.700 5-5.700-5-5.700 5-5.700-5-5.700 5-5.700-5-5.700 5-5.700-5-5.700 5-5.700-5-5.300 5Z" f="#fffaf0" />
        <Box x={176} y={8} w={68} h={13} f="#3f9fbb" />
        <F d="M190 28q9 12 0 16q-9-4 0-16Z" f="#3f9fbb" />
        <Line d="M206 34h26M206 42h18" c="#c9bda6" w={3.500} />
        <F d="M186 80V70h9v10ZM199 80V62h9v18ZM212 80V54h9v26ZM225 80V48h9v32Z" f="#8fcbc2" />
        <F d="M225 80V48h9v32Z" f="#d3392f" />
        <Line d="M184 90h22M222 90h12" c="#b3261e" w={5} />
      </g>
    </>
  );
}

/** The tea growers share what they earned. */
export function TeaShare(p: Paint) {
  return (
    <>
      <Sky p={p} />
      <F d="M0 74Q70 40 150 62T320 52V120H0Z" f={p.mid} />
      <Line d="M0 84Q70 50 150 72T320 62M0 96Q70 62 150 84T320 74" c="#8fd06a" w={4.500} />
      <F d="M0 100Q160 90 320 100V120H0Z" f="#8a5a3a" />
      <F d="M0 100Q160 90 320 100V104Q160 94 0 104Z" f="#a9744c" />
      <TeaGlass x={-22} />
      <Coin x={218} y={100} r={12} turn={10} />
      <Coin x={240} y={104} r={9} turn={-8} />
      <Coin x={228} y={80} r={10} turn={24} />
      <Coin x={250} y={62} r={7} turn={32} />
      <At x={92} y={98} s={1.050}>
        <F d="M0 8Q-30 6-40-18Q-10-18 0 8Z" f="#5fb14a" />
        <F d="M0 8Q8-22-8-40Q-20-16 0 8Z" f="#46973d" />
        <Line d="M-3 5Q-18-4-32-14M-1 3Q-3-18-8-32" c="#c4ea8c" w={1.400} />
      </At>
    </>
  );
}

/** Every last pastry of the school fair. */
export function Pastry(p: Paint) {
  const roll = (x: number, y: number, s = 1) => (
    <At x={x} y={y} s={s}>
      <ellipse cx="0" cy="3" rx="20" ry="13" fill="#a9661f" />
      <ellipse rx="20" ry="13" fill="#eab04e" />
      <Line d="M14-1Q12-9 0-9Q-14-8-14 1Q-12 9 1 8.500Q9 7 8 0Q5-4.500-1-4Q-7-2-5 2Q-2 4 2 2" c="#b87425" w={2.400} />
      <Line d="M-15-4Q-11-9-4-11" c="#ffe0a0" w={2.400} />
    </At>
  );
  return (
    <>
      <Ground p={p} />
      <F d="M36 0H284L276 22H44Z" f="#fffaf0" />
      <F d="M36 0H71L74 22H44ZM107 0H142L143 22H109ZM178 0H213L210 22H177ZM249 0H284L276 22H244Z" f={p.mid} />
      <F d="M44 22a14.500 9 0 0 0 30 0ZM109 22a17 9 0 0 0 34 0ZM177 22a17 9 0 0 0 33 0ZM244 22a16 9 0 0 0 32 0Z" f={p.mid} />
      <F d="M74 22a17.500 9 0 0 0 35 0ZM143 22a17 9 0 0 0 34 0ZM210 22a17 9 0 0 0 34 0Z" f="#fffaf0" />
      <Box x={48} y={22} w={4} h={90} f="#8a5a3a" />
      <Box x={268} y={22} w={4} h={90} f="#8a5a3a" />
      <Box x={34} y={102} w={252} h={18} f="#a9744c" />
      <Box x={34} y={102} w={252} h={4} f="#c99a70" />
      <ellipse cx="160" cy="102" rx="82" ry="9" fill="#8a9aa5" />
      <ellipse cx="160" cy="99" rx="82" ry="9" fill="#e8eef2" />
      {roll(108, 90)}
      {roll(212, 90)}
      {roll(142, 93)}
      {roll(178, 93)}
      {roll(126, 72)}
      {roll(194, 72)}
      {roll(160, 73)}
      {roll(143, 54)}
      {roll(177, 54)}
      <Cloud x={138} y={42} s={0.500} o={0.6} />
    </>
  );
}
