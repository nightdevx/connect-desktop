// The twelve cities from the middle of Anatolia westwards.
import {
  Arches, At, Block, Box, Cloud, Cypress, Dome, Dot, F, GOLD, Gulls, INK, Line, Minaret, Palm, Peak, Pine, Sail,
  Sea, Sky, Wall, type Paint,
} from "./kit";

export const Balloon = ({ x, y, s = 1, f = "#d3392f", dark = "#a82a24" }: { x: number; y: number; s?: number; f?: string; dark?: string }) => (
  <At x={x} y={y} s={s}>
    <Line d="M-5 11L-3 19M5 11L3 19" c={INK} w={1} />
    <F d="M0-16A15 15 0 0 1 15-1Q14 7 4 13H-4Q-14 7-15-1A15 15 0 0 1 0-16Z" f={f} />
    <F d="M0-16Q7-10 7-1Q6 7 2 13H4Q14 7 15-1A15 15 0 0 0 0-16Z" f={dark} />
    <F d="M0-16Q-7-10-7-1Q-6 7-2 13H1Q5 7 5-1Q5-10 0-16Z" f="#fff4dc" />
    <Box x={-3.500} y={18} w={7} h={5} f="#84571f" r={1} />
  </At>
);

/** The one great mountain, the round tomb and a balloon. */
export function Kayseri(p: Paint) {
  return (
    <>
      <Sky p={p} x={44} y={32} />
      <Peak x={156} y={12} l={150} b={98} f={p.far} dark="#c29a35" snow={0.5} />
      <F d="M0 90Q90 74 180 86T320 82V120H0Z" f={p.mid} />
      <F d="M0 104Q110 90 210 100T320 98V120H0Z" f={p.near} o={0.7} />
      <Balloon x={98} y={40} s={1.15} />
      <Balloon x={252} y={34} s={0.6} f={p.sea} dark="#157a75" />
      <Block p={p} x={180} b={108} w={40} h={44} />
      <Box x={206} y={64} w={14} h={44} f={p.shade} />
      <F d="M176 65L200 32L224 65Z" f={p.roof} />
      <F d="M200 32L224 65H206Z" f="#8c3f1c" />
      <Box x={177} y={63} w={46} h={4} f="#c9a062" />
      <Arches at={[183.500, 195, 209]} b={98} w={8} h={24} f="#c9a062" />
      <Arches at={[196.500]} b={98} w={5} h={16} f={INK} />
      <Box x={176} y={104} w={48} h={6} f="#c9a062" />
      <Pine x={244} b={108} h={26} f={p.leaf} dark="#5b6b28" />
      <Pine x={130} b={104} h={20} f={p.leaf} dark="#5b6b28" />
    </>
  );
}

/** The turquoise ribbed dome over the plain. */
export function Konya(p: Paint) {
  const dark = "#157a75";
  return (
    <>
      <Sky p={p} x={56} />
      <F d="M0 88Q80 78 160 84T320 78V120H0Z" f={p.far} />
      <Minaret p={p} x={226} b={98} h={72} w={7} cap={dark} />
      <Block p={p} x={92} b={104} w={104} h={30} side={26} />
      <Box x={90} y={73} w={134} h={3} f="#c9a062" />
      <Arches at={[98, 112, 176, 200, 210]} b={96} w={8} h={16} f="#a67a35" />
      <Dome x={108} b={73} r={13} f="#c3ccc9" dark="#94a3a3" />
      <Dome x={206} b={73} r={13} f="#c3ccc9" dark="#94a3a3" />
      <Box x={138} y={42} w={44} h={34} f={p.sea} />
      <Box x={168} y={42} w={14} h={34} f={dark} />
      <Line d="M143 44v30M149 44v30M155 44v30M161 44v30M167 44v30M173 44v30M178 44v30" c="#0f625f" w={1.500} o={0.7} />
      <F d="M136 43L160 8L184 43Z" f={p.sea} />
      <F d="M160 8L184 43H166Z" f={dark} />
      <Line d="M160 10L143 42M160 10L152 42M160 10L161 42M160 10L170 42M160 10L178 42" c="#0f625f" w={1.300} o={0.7} />
      <Line d="M160 9v-6" c={p.roof} w={2} />
      <Box x={135} y={41} w={50} h={3.500} f="#fff4dc" />
      <F d="M150 104V88Q152 80 160 78Q168 80 170 88V104Z" f="#a67a35" />
      <F d="M0 104Q90 96 180 104T320 100V120H0Z" f={p.mid} />
      <Line d={Array.from({ length: 22 }, (_, i) => `M${6 + i * 15} 120q1-8 3-${10 + (i % 3) * 2}`).join("")} c="#fff0b8" w={2.200} />
    </>
  );
}

/** The tower with the turning top, the town below it and the old castle. */
export function Ankara(p: Paint) {
  return (
    <>
      <Sky p={p} x={60} y={30} />
      <F d="M196 120L214 70L232 54H292L320 70V120Z" f={p.far} />
      <Wall x={230} b={58} w={58} h={13} f="#d9b85a" dark="#c29a35" />
      <Wall x={250} b={58} w={16} h={22} f="#d9b85a" dark="#c29a35" />
      <F d="M0 86Q70 70 150 80T320 80V120H0Z" f="#e3bf58" />
      {([[30, 34, 26], [62, 46, 24], [92, 38, 28], [188, 44, 26], [220, 34, 28], [254, 40, 24]] as const).map(([x, h, w], i) => (
        <Block key={x} p={p} x={x} b={112} w={w} h={h} side={8} win={[3, h > 40 ? 4 : 3]} lit={i % 2 ? "#ffe3b4" : p.lit} rise={i % 3 ? 0 : 7} />
      ))}
      <F d="M152 112L156 46H168L172 112Z" f={p.lit} />
      <F d="M163 46H168L172 112H164Z" f={p.shade} />
      <F d="M138 34H186L174 48H150Z" f="#c9a062" />
      <F d="M166 34H186L174 48H164Z" f="#a67a35" />
      <rect x="134" y="26" width="56" height="9" rx="4.500" fill={p.lit} />
      <Line d="M139 30.500h46" c={p.sea} w={3.500} />
      <F d="M144 26Q147 14 162 13Q177 14 180 26Z" f={p.sea} />
      <F d="M166 13.500Q177 15 180 26H170Z" f="#157a75" />
      <Line d="M162 13V3" c={p.roof} w={2} />
      <F d="M0 112Q160 102 320 112V120H0Z" f={p.near} />
      {[18, 60, 132, 180, 216, 288].map((x, i) => <Dot key={x} x={x} y={110} r={6 + (i % 3)} f={p.leaf} />)}
    </>
  );
}

/** The stone bridge over the river, the great mosque behind it. */
export function Adana(p: Paint) {
  const arch = (x: number, r: number) => `M${x - r} 92v-6a${r} ${r} 0 0 1 ${r * 2} 0v6Z`;
  const holes = arch(52, 9) + arch(80, 10) + arch(110, 11) + arch(144, 13) + arch(180, 13) + arch(214, 11) + arch(244, 10) + arch(272, 9);
  return (
    <>
      <Sky p={p} x={54} />
      <F d="M0 72Q60 58 130 66T320 60V96H0Z" f={p.far} />
      {[112, 208].map((x) => <Minaret key={x} p={p} x={x} b={74} h={46} w={5} cap="#8f7c86" />)}
      {[128, 192].map((x) => <Minaret key={x} p={p} x={x} b={74} h={60} w={5.500} cap="#8f7c86" />)}
      <Block p={p} x={122} b={74} w={56} h={18} side={20} />
      <Dome x={134} b={58} r={11} f="#b8a7b0" dark="#8f7c86" />
      <Dome x={186} b={58} r={11} f="#b8a7b0" dark="#8f7c86" />
      <Box x={140} y={46} w={40} h={12} f={p.lit} />
      <Box x={168} y={46} w={12} h={12} f={p.shade} />
      <Dome x={160} b={47} r={21} f="#b8a7b0" dark="#8f7c86" />
      <Sea y={90} f={p.sea} />
      <F d="M18 76Q160 58 306 76V94H18Z" f={p.lit} />
      <F d={holes} f="#1b7f8a" />
      <Line d="M18 76Q160 58 306 76" c="#c98f74" w={4} />
      <Box x={18} y={92} w={288} h={4} f={p.shade} />
      <F d="M0 76H20V120H0ZM304 76H320V120H304Z" f={p.leaf} />
      <Palm x={24} b={92} h={48} f={p.leaf} dark="#2b744c" trunk={p.wood} />
      <Palm x={298} b={94} h={54} f={p.leaf} dark="#2b744c" trunk={p.wood} />
    </>
  );
}

/** The castle that stands in the sea. */
export function Mersin(p: Paint) {
  const slice = (x: number, y: number, r: number) => (
    <>
      <Dot x={x} y={y} r={r} f="#ff9d2e" />
      <F d={`M${x + r * 0.1} ${y - r}A${r} ${r} 0 0 1 ${x + r * 0.1} ${y + r}Q${x + r * 0.8} ${y} ${x + r * 0.1} ${y - r}Z`} f="#e87c12" />
      <Dot x={x - r * 0.35} y={y - r * 0.35} r={r * 0.16} f="#ffd08a" />
    </>
  );
  return (
    <>
      <Sky p={p} />
      <F d="M0 62Q30 52 66 56T140 62ZM210 62Q260 46 320 52V62Z" f={p.far} />
      <Sea y={62} f={p.sea} />
      <F d="M82 86Q100 74 160 74T244 86Q160 94 82 86Z" f="#e8c9a0" />
      <Wall x={102} b={82} w={118} h={26} f={p.lit} dark={p.shade} />
      <Wall x={94} b={84} w={22} h={40} f={p.lit} dark={p.shade} slit />
      <Wall x={148} b={80} w={26} h={48} f={p.lit} dark={p.shade} slit />
      <Wall x={208} b={84} w={24} h={36} f={p.lit} dark={p.shade} slit />
      <Arches at={[186]} b={82} w={9} h={15} f={p.near} />
      <Line d="M160 32V20" c={p.wood} w={1.600} />
      <F d="M160 20l12 3.500-12 3.500Z" f={p.mid} />
      <Line d="M98 92h34M150 95h46M208 91h22" c={p.lit} w={2.400} o={0.65} />
      <Sail x={66} y={84} s={0.75} hull="#8a5236" sail="#fff" dark="#f3dcd2" />
      <F d="M0 112Q90 100 190 112T320 108V120H0Z" f="#f3d9ae" />
      <Line d="M244 124Q262 98 300 88" c={p.wood} w={3} />
      <F d="M262 100Q244 96 238 80Q258 80 264 98ZM276 96Q278 78 294 72Q296 88 280 96ZM256 110Q240 112 230 104Q246 96 258 106Z" f={p.leaf} />
      {slice(258, 98, 9)}
      {slice(278, 106, 10.500)}
    </>
  );
}

/** Cliffs with the waterfall, red roofs above and the little harbour. */
export function Antalya(p: Paint) {
  return (
    <>
      <Sky p={p} />
      <Peak x={52} y={36} l={70} b={86} f={p.far} dark={p.mid} />
      <Peak x={118} y={26} l={80} b={86} f="#eb959c" dark={p.mid} />
      <Sea y={82} f={p.sea} />
      <F d="M134 86L144 62L158 52L320 46V102H152Z" f="#e2bf95" />
      <F d="M134 86L144 62L158 52L172 52L166 78L176 98H150Z" f="#f3d9ae" />
      <F d="M236 50L320 46V102H238L230 78Z" f="#c79b70" />
      <F d="M204 50h18l2 26-2 26h-16l-1-28Z" f="#eafafc" />
      <Line d="M209 54v42M214 58v40M218 54v44" c="#8fd6de" w={2} />
      <ellipse cx="213" cy="101" rx="18" ry="5" fill="#eafafc" />
      <F d="M154 53Q220 42 320 45V50Q230 48 158 58Z" f={p.leaf} />
      <Block p={p} x={160} b={52} w={18} h={13} side={6} rise={7} win={[2, 1]} />
      <Block p={p} x={184} b={50} w={14} h={18} side={5} rise={6} win={[2, 2]} />
      <Block p={p} x={230} b={48} w={20} h={13} side={6} rise={7} win={[2, 1]} />
      <Block p={p} x={260} b={48} w={18} h={17} side={6} rise={7} win={[2, 2]} />
      <Minaret p={p} x={225} b={50} h={34} w={4.500} />
      <Palm x={150} b={56} h={34} f={p.leaf} dark="#2b744c" trunk={p.wood} />
      <Sail x={104} y={100} s={1.200} hull="#8a5236" sail="#fff" dark="#f3dcd2" />
      <Sail x={64} y={92} s={0.7} hull={p.mid} sail="#fff" dark="#f3dcd2" />
      <F d="M128 112H320V120H120Z" f="#c79b70" />
      <Box x={126} y={108} w={194} h={4.500} f="#f3d9ae" />
    </>
  );
}

/** White terraces, each with its own pool, and the old columns above. */
export function Denizli(p: Paint) {
  // From the back to the front: how deep a step is, and its pools.
  const steps: [y: number, h: number, pools: [x: number, w: number][]][] = [
    [50, 9, [[118, 44], [160, 46], [204, 46]]],
    [62, 11, [[84, 54], [136, 56], [190, 58], [246, 58]]],
    [77, 13, [[46, 66], [110, 70], [178, 74], [250, 76]]],
    [96, 16, [[10, 80], [84, 84], [168, 92], [258, 96]]],
    [117, 16, [[36, 100], [130, 100], [226, 104], [320, 90]]],
  ];
  return (
    <>
      <Sky p={p} />
      <F d="M0 62Q70 38 150 50T320 40V80H0Z" f={p.far} />
      <F d="M0 92L30 72L70 56L106 46L160 40L214 42L262 56L320 80V120H0Z" f="#f4f8fb" />
      {[150, 168, 186].map((x, i) => (
        <g key={x}>
          <Box x={x} y={15 + (i % 2) * 2} w={8} h={28 - (i % 2) * 2} f="#f6e6ca" />
          <Box x={x + 5} y={15 + (i % 2) * 2} w={3} h={28 - (i % 2) * 2} f="#cfb48c" />
          <Box x={x - 2} y={13} w={12} h={3} f="#e3cba4" />
        </g>
      ))}
      <F d="M147 8h33v5h-33Z" f="#f6e6ca" />
      {steps.map(([y, h, pools]) =>
        pools.map(([x, w]) => (
          <g key={`${x}:${y}`}>
            <F d={`M${x - w / 2} ${y}C${x - w / 2} ${y + h * 1.3} ${x + w / 2} ${y + h * 1.3} ${x + w / 2} ${y}Z`} f="#fff" />
            <F d={`M${x - w * 0.1} ${y + h * 0.96}C${x + w * 0.3} ${y + h} ${x + w / 2} ${y + h * 0.8} ${x + w / 2} ${y}H${x + w * 0.38}Z`} f={p.shade} />
            <Line d={`M${x - w * 0.3} ${y + h * 0.35}v${h * 0.3}M${x - w * 0.12} ${y + h * 0.45}v${h * 0.35}M${x + w * 0.08} ${y + h * 0.45}v${h * 0.35}`} c={p.shade} w={1.500} />
            <ellipse cx={x} cy={y} rx={w / 2} ry={h * 0.42} fill="#fff" />
            <ellipse cx={x} cy={y + h * 0.04} rx={w * 0.44} ry={h * 0.29} fill="#4fbfd9" />
            <ellipse cx={x - w * 0.1} cy={y - h * 0.05} rx={w * 0.22} ry={h * 0.11} fill="#bfeef6" />
          </g>
        )),
      )}
    </>
  );
}

/** White houses over a still bay, and the boat of the tour. */
export function Mugla(p: Paint) {
  const dark = "#8a5236";
  return (
    <>
      <Sky p={p} />
      <F d="M0 70Q40 36 90 52T170 66L230 40Q280 26 320 40V74H0Z" f={p.far} />
      <F d="M176 74Q236 44 320 58V74Z" f={p.leaf} />
      <Sea y={72} f={p.sea} />
      <F d="M96 92Q160 78 250 88Q200 98 130 98Z" f="#5cc3dc" o={0.7} />
      <F d="M0 58Q60 50 104 70Q120 82 118 120H0Z" f="#8bb46a" />
      <Block p={p} x={10} b={92} w={34} h={26} side={8} />
      <Block p={p} x={50} b={90} w={30} h={34} side={8} />
      <Block p={p} x={26} b={116} w={38} h={26} side={9} />
      <Block p={p} x={76} b={116} w={28} h={24} side={8} />
      <F d="M16 76h7v8h-7zM30 76h7v16h-7zM56 62h7v8h-7zM68 62h7v8h-7zM62 76h8v14h-8zM33 97h7v8h-7zM47 98h9v18h-9zM83 98h7v7h-7zM93 101h7v15h-7z" f={p.mid} />
      {[[78, 88, 8], [70, 94, 7], [84, 95, 6], [12, 98, 8], [20, 104, 7]].map(([x, y, r]) => <Dot key={x} x={x!} y={y!} r={r!} f="#d6418f" />)}
      <Line d="M178 88V26M218 88V34M178 28L142 84M178 28L218 82M218 36L246 82" c={dark} w={1.800} />
      <F d="M175 32V80H146Z" f="#fff" />
      <F d="M182 34Q206 58 208 80H182Z" f="#eaf1f7" />
      <F d="M222 42Q238 60 240 80H222Z" f="#fff" />
      <F d="M132 82Q180 92 256 78Q254 96 240 102H156Q140 96 132 82Z" f="#a8683f" />
      <F d="M214 85Q240 82 256 78Q254 96 240 102H214Z" f={dark} />
      <Line d="M136 85Q182 94 254 81" c="#fff" w={2.200} />
      <Line d="M126 106h50M190 109h60M150 115h40" c="#fff" w={2} o={0.55} />
      <F d="M236 24q12-12 26 0q-13-5-26 0Z" f="#d3392f" />
      <Line d="M238 24l11 13M260 24l-11 13" c={INK} w={0.900} />
    </>
  );
}

/** The clock tower on the square by the sea. */
export function Izmir(p: Paint) {
  return (
    <>
      <Sky p={p} />
      <F d="M0 76Q50 52 120 64T240 56T320 66V84H0Z" f={p.far} />
      <Sea y={78} f={p.sea} />
      <F d="M0 98H320V120H0Z" f="#f0dcc0" />
      <Line d="M0 104H320M40 98l-14 22M100 98l-8 22M220 98l8 22M280 98l14 22" c="#d9bd96" w={1.500} />
      <Palm x={92} b={104} h={58} f={p.leaf} dark="#417a44" trunk={p.wood} />
      <Palm x={230} b={104} h={62} f={p.leaf} dark="#417a44" trunk={p.wood} />
      <F d="M126 106H194V111H126Z" f="#c2ab8c" />
      <Block p={p} x={132} b={106} w={42} h={26} side={14} lit="#fff6e6" shade="#d8c6aa" />
      <Dome x={136} b={80} r={7} f={p.mid} dark={p.near} />
      <Dome x={184} b={80} r={7} f={p.mid} dark={p.near} />
      <Arches at={[136, 164, 176]} b={106} w={8} h={18} f="#a98a63" />
      <Arches at={[147.500]} b={106} w={13} h={22} f={INK} />
      <Block p={p} x={144} b={81} w={22} h={22} side={10} lit="#fff6e6" shade="#d8c6aa" />
      <Arches at={[147, 157, 168]} b={80} w={6} h={16} f="#a98a63" />
      <Box x={141} y={57} w={38} h={3.500} f="#c2ab8c" />
      <Block p={p} x={147} b={57} w={18} h={22} side={8} lit="#fff6e6" shade="#d8c6aa" />
      <Dot x={156} y={46} r={7.200} f={INK} />
      <Dot x={156} y={46} r={5.800} f="#fff" />
      <Line d="M156 46V42M156 46l3 1.500" c={INK} w={1.300} />
      <Box x={144} y={33} w={32} h={3} f="#c2ab8c" />
      <Box x={151} y={24} w={18} h={9} f="#fff6e6" />
      <Box x={163} y={24} w={6} h={9} f="#d8c6aa" />
      <Dome x={160} b={25} r={10} f={p.mid} dark={p.near} />
      <Gulls at={[[196, 38], [212, 28], [112, 30]]} />
      <F d="M108 112q4-5 8-1l4-2-3 5h-7ZM206 114q-4-5-8-1l-4-2 3 5h7Z" f="#7d93a8" />
    </>
  );
}

/** The wooden horse by the strait. */
export function Canakkale(p: Paint) {
  const [wood, dark, line] = ["#d79a5e", "#a8683f", "#7b4a2c"];
  return (
    <>
      <Sky p={p} />
      <F d="M0 72Q40 60 90 66L320 58V84H0Z" f={p.far} />
      <Sea y={78} f={p.sea} />
      <Line d="M22 82V34M30 82V34M284 82V32M292 82V32M22 48h8M284 48h8" c={p.roof} w={3} />
      <Line d="M0 46Q12 42 26 34Q155 104 288 33Q306 44 320 48" c="#fff" w={1.800} />
      <Line d="M0 74H320" c="#fff" w={2.600} />
      <F d="M0 96Q90 84 180 92T320 90V120H0Z" f="#e7c39a" />
      <F d="M0 108Q100 98 200 106T320 104V120H0Z" f="#c99a70" />
      <F d="M116 104l5-34h11l3 34ZM176 104l3-34h12l5 34Z" f={dark} />
      <F d="M128 106l4-36h12l4 36ZM162 106l3-36h12l4 36Z" f={wood} />
      <F d="M110 50Q98 58 101 82L106 80Q105 64 116 60Z" f={line} />
      <F d="M110 48H176L198 14L206 8L209 16Q222 22 228 34L222 42L208 37L198 56Q196 78 186 80H118Q106 72 110 48Z" f={wood} />
      <F d="M112 68H194Q191 79 186 80H118Q113 77 112 68Z" f={dark} />
      <F d="M168 50L194 14L200 12L184 44L180 58Z" f={line} />
      <Line d="M112 58H192M116 48V79M132 48V80M148 48V80M164 48V80M180 46V80M202 22l10 10M190 34l10 8" c={line} w={1.300} o={0.7} />
      <Dot x={210} y={25} r={1.900} f={INK} />
      <Block p={p} x={128} b={48} w={30} h={13} side={6} rise={7} win={[3, 1]} lit={wood} shade={dark} roof={line} hole={INK} />
      <Box x={106} y={104} w={98} h={5} f={dark} />
      {[118, 192].map((x) => (
        <g key={x}>
          <Dot x={x} y={110} r={7} f={line} />
          <Dot x={x} y={110} r={2.500} f={wood} />
        </g>
      ))}
    </>
  );
}

/** The green tomb below the great mountain, and the cable car up to it. */
export function Bursa(p: Paint) {
  const [tile, dark] = ["#2fa793", "#1d7d72"];
  return (
    <>
      <Sky p={p} />
      <Peak x={232} y={20} l={150} r={120} b={100} f={p.far} dark={p.mid} snow={0.36} />
      <Peak x={96} y={44} l={90} b={100} f="#d07db1" dark={p.mid} snow={0.22} />
      <F d="M0 92Q70 72 150 84T320 74V120H0Z" f={p.leaf} />
      <Line d="M196 78L320 20" c={INK} w={1.300} />
      <At x={262} y={47}>
        <Line d="M0 0v6" c={INK} w={1.500} />
        <Box x={-9} y={6} w={18} h={13} r={3} f={p.roof} />
        <Box x={-6.500} y={8.500} w={5.500} h={5} r={1} f="#fff" />
        <Box x={1} y={8.500} w={5.500} h={5} r={1} f="#fff" />
      </At>
      {[[206, 92, 26], [228, 96, 34], [250, 96, 26], [274, 98, 36], [300, 98, 28]].map(([x, b, h]) => (
        <Pine key={x} x={x!} b={b!} h={h!} f="#3f7a66" dark="#264f45" />
      ))}
      <F d="M112 58H188V104H112Z" f={tile} />
      <F d="M112 58H128V104H112Z" f="#52c0ab" />
      <F d="M170 58H188V104H170Z" f={dark} />
      <Box x={109} y={53} w={82} h={6} f={p.lit} />
      <Box x={170} y={53} w={21} h={6} f={p.shade} />
      <Dome x={150} b={54} r={32} f="#7fb3a4" dark="#55897e" />
      <F d="M132 104V78Q134 68 149 62Q164 68 166 78V104Z" f={p.lit} />
      <F d="M139 104V83Q141 75 149 71Q157 75 159 83V104Z" f={INK} o={0.85} />
      <Arches at={[116.500, 175]} b={84} w={8} h={18} f={p.lit} />
      <Arches at={[118, 176.500]} b={83} w={5} h={14} f={INK} />
      <Box x={106} y={102} w={88} h={5} f={p.shade} />
      <Cypress x={92} b={110} h={56} f="#3f7a66" dark="#264f45" />
      <Cypress x={74} b={112} h={42} f="#3f7a66" dark="#264f45" />
      <F d="M0 108Q100 100 200 108T320 106V120H0Z" f={p.near} o={0.85} />
    </>
  );
}

/** The old tower over the roofs, the strait and its bridge. */
export function Istanbul(p: Paint) {
  return (
    <>
      <Sky p={p} />
      <F d="M0 72Q40 56 90 64T200 62T320 54V80H0Z" f={p.far} />
      <Sea y={74} f={p.sea} />
      <Line d="M196 78V26M202 78V26M306 78V24M312 78V24" c="#8d9bb8" w={3} />
      <Line d="M150 60Q176 48 199 27Q254 92 309 25L320 34" c="#fff" w={1.800} />
      <Line d="M150 66H320" c="#fff" w={3} />
      <Line d="M216 44v22M230 55v11M244 60v6M262 60v6M278 53v13M292 42v24" c="#fff" w={1} o={0.8} />
      <F d="M218 94q18-8 38 0l-3 5h-32Z" f="#b98a72" />
      <Block p={p} x={224} b={93} w={18} h={8} side={7} rise={3} />
      <Block p={p} x={231} b={85} w={8} h={16} side={3} />
      <F d="M229 69L236.500 56L244 69Z" f="#77839c" />
      <F d="M0 88Q60 78 130 84Q176 88 190 120H0Z" f={p.near} />
      {([[8, 104, 26, 24], [40, 100, 24, 30], [70, 104, 26, 26], [152, 108, 22, 22]] as const).map(([x, b, w, h], i) => (
        <Block key={x} p={p} x={x} b={b} w={w} h={h} side={7} rise={8} win={[3, 2]} lit={["#ffe0c4", "#fbd3d8", "#fff0e2", "#ffe0c4"][i]} />
      ))}
      <Box x={110} y={50} w={34} h={60} f="#f2dcc0" />
      <Box x={132} y={50} w={12} h={60} f="#cdaa92" />
      <Box x={106} y={46} w={42} h={6} r={1} f="#b98a72" />
      <Box x={112} y={36} w={30} h={11} f="#f2dcc0" />
      <Box x={132} y={36} w={10} h={11} f="#cdaa92" />
      <F d="M108 37L127 7L146 37Z" f="#6f7fa6" />
      <F d="M127 7L146 37H133Z" f="#525f86" />
      <Line d="M127 8V2" c={GOLD} w={2} />
      <Arches at={[114, 121, 128, 135]} b={45} w={4} h={7} f={INK} />
      <Arches at={[115, 125, 135]} b={70} w={5} h={11} f={p.near} />
      <Arches at={[115, 125, 135]} b={90} w={5} h={11} f={p.near} />
      {([[24, 118, 28, 20], [58, 120, 26, 24], [90, 120, 24, 18], [120, 120, 28, 22]] as const).map(([x, b, w, h], i) => (
        <Block key={x} p={p} x={x} b={b} w={w} h={h} side={7} rise={8} win={[3, 2]} lit={["#fbd3d8", "#fff0e2", "#ffe0c4", "#fbd3d8"][i]} />
      ))}
      <Gulls at={[[164, 34], [182, 46], [76, 30]]} />
      <Cloud x={248} y={26} s={0.800} o={0.7} />
    </>
  );
}
