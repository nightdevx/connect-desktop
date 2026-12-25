// The nine cities from the Black Sea eastwards.
import {
  Arches, At, Block, Box, Cloud, Dome, Dot, F, INK, Line, Minaret, Peak, Pine, Sea, Sky, Wall, type Paint,
} from "./kit";

/** A castle of black stone over the snow. */
export function Kars(p: Paint) {
  const dark = "#4a4088";
  return (
    <>
      <Sky p={p} />
      <Peak x={26} y={46} l={62} f={p.far} dark={p.mid} snow={0.4} />
      <Peak x={278} y={40} l={74} f={p.far} dark={p.mid} snow={0.4} />
      <F d="M66 120L88 86L112 70H214L240 84L264 120Z" f={p.mid} />
      <F d="M170 70H214L240 84L264 120H196L204 96Z" f={dark} o={0.55} />
      <Wall x={104} b={74} w={116} h={18} f={p.near} dark={dark} />
      <Wall x={96} b={78} w={22} h={34} f={p.near} dark={dark} slit />
      <Wall x={206} b={76} w={20} h={30} f={p.near} dark={dark} slit />
      <Wall x={146} b={70} w={30} h={46} f={p.near} dark={dark} slit />
      <F d="M96 44h22v3h-22zM206 46h20v3h-20zM146 24h30v3h-30zM118 56h28v2.500h-28zM176 56h30v2.500h-30z" f="#fff" />
      <F d="M0 100Q60 84 124 100T236 98T320 92V120H0Z" f="#fff" />
      <F d="M150 104Q220 92 320 104V120H120Z" f={p.haze} />
      <Pine x={52} b={106} h={34} f={p.leaf} dark={INK} snow />
      <Pine x={74} b={110} h={24} f={p.leaf} dark={INK} snow />
      <Pine x={262} b={108} h={30} f={p.leaf} dark={INK} snow />
      {[[118, 30], [136, 14], [196, 22], [236, 30], [186, 40], [88, 24], [250, 62], [70, 66], [130, 92], [212, 100]].map(([x, y]) => (
        <Dot key={x} x={x!} y={y!} r={1.7} f="#fff" />
      ))}
    </>
  );
}

/** The island church on the lake, with an almond tree in flower. */
export function Van(p: Paint) {
  return (
    <>
      <Sky p={p} />
      <Peak x={236} y={22} l={110} b={76} f={p.far} dark={p.mid} snow={0.42} />
      <Peak x={96} y={46} l={80} b={76} f={p.far} dark={p.mid} snow={0.3} />
      <Sea y={74} f={p.sea} />
      <F d="M84 88Q96 74 130 74Q196 68 224 80Q236 84 240 90Q160 96 84 88Z" f={p.near} />
      <F d="M108 76Q150 68 214 76Q170 82 108 76Z" f={p.leaf} />
      <Block p={p} x={134} b={78} w={46} h={17} side={9} />
      <F d="M130 61l8-9h40l12 9Z" f={p.roof} />
      <Block p={p} x={150} b={60} w={20} h={17} side={5} />
      <F d="M147 43L162 18L178 43Z" f={p.roof} />
      <F d="M162 18L178 43H166Z" f="#43378a" />
      <Arches at={[138, 146, 166, 172]} b={74} w={4.500} h={9} f={p.near} />
      <Arches at={[154, 162]} b={57} w={4} h={9} f={p.near} />
      <Line d="M106 78Q104 62 112 50M108 64Q100 58 98 48M109 60Q118 54 122 46" c={p.wood} w={3} />
      {[[112, 46, 9], [98, 46, 8], [122, 44, 7], [105, 38, 8], [90, 52, 5], [117, 36, 6]].map(([x, y, r]) => (
        <Dot key={x} x={x!} y={y!} r={r!} f={r! > 7 ? "#ffd0df" : "#ffb3cb"} />
      ))}
      <Line d="M136 98h42M126 104h22" c={p.lit} w={2} o={0.5} />
    </>
  );
}

/** The medrese with its two fluted minarets under the snow of the mountain. */
export function Erzurum(p: Paint) {
  const [brick, dark] = ["#c98566", "#9c5d4c"];
  const minaret = (x: number) => (
    <>
      <Box x={x} y={24} w={15} h={62} f={brick} />
      <Box x={x + 9} y={24} w={6} h={62} f={dark} />
      <Line d={`M${x + 3.500} 28v54M${x + 7.500} 28v54M${x + 11.500} 28v54`} c="#7b4238" w={1} o={0.6} />
      <F d={`M${x - 1.500} 40h18v3.500h-18zM${x - 1.500} 56h18v3.500h-18zM${x - 1.500} 72h18v3.500h-18z`} f="#2f9fae" />
      <Box x={x - 2} y={20} w={19} h={5} f="#7b4238" r={1} />
      <F d={`M${x} 20l7.500-9 7.500 9Z`} f={p.near} />
    </>
  );
  return (
    <>
      <Sky p={p} x={54} />
      <Peak x={98} y={34} l={110} b={104} f={p.far} dark={p.mid} snow={0.55} />
      <Peak x={236} y={26} l={120} b={104} f={p.far} dark={p.mid} snow={0.55} />
      <Block p={p} x={84} b={106} w={44} h={28} />
      <Block p={p} x={192} b={106} w={36} h={28} side={12} lit={p.shade} shade="#ab929f" />
      <F d="M84 78h44v-3h-44zM192 78h48v-3h-48z" f="#fff" />
      {minaret(126)}
      {minaret(180)}
      <Block p={p} x={134} b={108} w={52} h={50} lit="#f2d6b8" />
      <Box x={172} y={58} w={14} h={50} f={p.shade} />
      <Line d="M140 106V66h40v40" c="#c99c85" w={2.500} />
      <F d="M146 108V86Q148 74 160 68Q172 74 174 86V108Z" f="#8d5a50" />
      <F d="M151 108V90Q153 82 160 78Q167 82 169 90V108Z" f={INK} o={0.75} />
      <Arches at={[92, 104, 116, 198, 210, 222]} b={98} w={6} h={13} f={p.near} />
      <F d="M0 108Q70 98 150 107T320 104V120H0Z" f="#fff" />
      <Pine x={60} b={112} h={30} f={p.leaf} dark={INK} snow />
      <Pine x={264} b={112} h={34} f={p.leaf} dark={INK} snow />
    </>
  );
}

/** Stone houses climbing the hill in steps, over the plain. */
export function Mardin(p: Paint) {
  const rows: [b: number, houses: [x: number, w: number, h: number][]][] = [
    [58, [[134, 30, 14], [168, 26, 18]]],
    [76, [[104, 34, 18], [142, 30, 22], [176, 40, 17]]],
    [94, [[78, 38, 18], [120, 34, 23], [158, 42, 19], [204, 34, 22]]],
    [112, [[50, 42, 19], [96, 36, 24], [136, 44, 20], [184, 38, 25], [226, 42, 19]]],
  ];
  return (
    <>
      <Sky p={p} />
      <F d="M0 82L60 78L110 82V120H0ZM220 82L320 76V120H220Z" f={p.far} />
      <F d="M22 120L96 70L134 42L200 42L236 68L300 120Z" f={p.mid} />
      <F d="M168 42H200L236 68L300 120H210Z" f={p.near} o={0.6} />
      <Wall x={140} b={46} w={50} h={13} f={p.far} dark={p.mid} />
      {rows.map(([b, houses]) =>
        houses.map(([x, w, h], index) => (
          <g key={`${b}:${x}`}>
            <Block p={p} x={x} b={b} w={w} h={h} side={7} lit={(index + b) % 3 ? p.lit : "#ffecc9"} />
            <Box x={x - 1} y={b - h - 2} w={w + 9} h={2.500} f="#c98a55" />
            <Arches at={w > 32 ? [x + 5, x + w / 2 - 3, x + w - 11] : [x + 6, x + w - 12]} b={b - 3} w={6} h={11} f={p.near} />
          </g>
        )),
      )}
      <Minaret p={p} x={212} b={78} h={54} w={6} cap="#c98a55" />
      <F d="M0 112H320V120H0Z" f={p.near} />
    </>
  );
}

/** The oldest stones: tall pillars shaped like a T, in their ring. */
export function Sanliurfa(p: Paint) {
  const pillar = (x: number, b: number, w: number, h: number) => (
    <>
      <F d={`M${x - w * 0.7} ${b - h}H${x + w * 0.7}V${b - h * 0.72}H${x + w * 0.34}V${b}H${x - w * 0.34}V${b - h * 0.72}H${x - w * 0.7}Z`} f={p.lit} />
      <F d={`M${x + w * 0.7} ${b - h}l${w * 0.22} ${h * 0.03}v${h * 0.25}H${x + w * 0.56}V${b}H${x + w * 0.34}V${b - h * 0.72}H${x + w * 0.7}Z`} f={p.shade} />
      <Box x={x - w * 0.34} y={b - h * 0.72} w={w * 0.68} h={h * 0.05} f={p.shade} o={0.7} />
    </>
  );
  return (
    <>
      <Sky p={p} x={262} y={36} r={18} />
      <F d="M0 80Q80 58 170 70T320 66V120H0Z" f={p.far} />
      <Line d="M52 68q-1-8 1-14" c={p.wood} w={2.500} />
      <F d="M40 56q2-12 14-13q14 1 13 13q-14 4-27 0Z" f={p.leaf} />
      <F d="M0 92Q90 74 190 84T320 82V120H0Z" f={p.mid} />
      {pillar(104, 94, 16, 42)}
      {pillar(160, 88, 15, 40)}
      {pillar(216, 94, 16, 42)}
      {pillar(76, 102, 15, 36)}
      {pillar(248, 102, 15, 36)}
      <F d="M44 106Q160 82 276 106V116Q160 94 44 116Z" f="#c98a55" />
      <F d="M44 106Q160 82 276 106L270 108Q160 86 50 108Z" f={p.lit} o={0.6} />
      <Line d="M72 104v8M104 99v9M214 99v9M246 104v8" c={p.near} w={1.500} o={0.6} />
      {pillar(134, 114, 26, 84)}
      {pillar(188, 114, 26, 84)}
      {/* a fox and a crane, cut into the stone */}
      <Line d="M128 66l3 4h7l3-3M131 70l-1 6M138 70l1 6M128 66l-1-3M141 67l4-5" c="#b9793f" w={2.200} />
      <Line d="M184 62q5-3 6 2q-1 5 3 7q4 1 5 5q-6 3-10 0M190 76v9M194 77v8" c="#b9793f" w={2.200} />
      <Line d="M128 92h12M182 96h12" c={p.shade} w={2} />
      <F d="M0 110Q80 100 160 112T320 106V120H0Z" f={p.near} />
    </>
  );
}

/** A tray of baklava before the castle on its mound. */
export function Gaziantep(p: Paint) {
  const slices = [];
  for (let row = 0; row < 9; row++) {
    for (let column = 0; column < 7; column++) {
      const [x, y] = [160 + (column - 3) * 27 + (row % 2) * 13.5, 72 + row * 5.3];
      if (((x - 160) / 80) ** 2 + ((y - 92.5) / 16) ** 2 < 1) slices.push([x, y] as const);
    }
  }
  return (
    <>
      <Sky p={p} />
      <F d="M0 74Q60 62 130 70T320 60V120H0Z" f={p.far} />
      <F d="M84 82L122 44H204L240 82Z" f={p.mid} />
      <F d="M176 44H204L240 82H196Z" f={p.near} o={0.55} />
      <Wall x={118} b={48} w={90} h={15} f={p.lit} dark={p.shade} />
      {[112, 138, 164, 194].map((x) => (
        <Wall key={x} x={x} b={51} w={17} h={27} f={p.lit} dark={p.shade} slit />
      ))}
      <F d="M0 84Q100 76 200 82T320 78V120H0Z" f={p.near} />
      <ellipse cx="160" cy="99" rx="98" ry="21" fill="#6f2c17" opacity=".5" />
      <ellipse cx="160" cy="95" rx="100" ry="23" fill="#d9854a" />
      <ellipse cx="160" cy="93" rx="97" ry="21.500" fill="#f3b276" />
      <ellipse cx="160" cy="94" rx="91" ry="19" fill="#a8562a" />
      {slices.map(([x, y]) => (
        <g key={`${x}:${y}`}>
          <F d={`M${x - 12.500} ${y}l12.500-4.600 12.500 4.600-12.500 4.600Z`} f="#f8c964" />
          <F d={`M${x - 12.500} ${y}l12.500 4.600 12.500-4.600v2l-12.500 4.600-12.500-4.600Z`} f="#cf8630" />
          <ellipse cx={x} cy={y} rx="4.600" ry="1.900" fill="#6fa03a" />
        </g>
      ))}
    </>
  );
}

const TEA = "#8fd06a";

/** Rows of tea over steep hills, a wooden house and the mist. */
export function Rize(p: Paint) {
  return (
    <>
      <Sky p={p} />
      <F d="M0 64L46 34L92 58L140 26L196 60L244 32L320 66V120H0Z" f={p.far} />
      <Cloud x={252} y={50} s={1.1} />
      <Cloud x={74} y={56} s={1} />
      <F d="M0 82Q70 40 150 70Q200 88 210 120H0Z" f={p.mid} />
      <Line d="M4 90Q70 52 142 78M2 100Q72 64 156 92M4 110Q76 76 170 106M20 116Q80 90 160 116" c={TEA} w={4.500} />
      <Block p={p} x={180} b={68} w={36} h={24} side={11} rise={13} win={[3, 1]} lit="#b07a4e" shade="#80532f" hole="#ffe7a8" />
      <Box x={180} y={64} w={36} h={26} f={p.shade} />
      <Box x={216} y={64} w={11} h={26} f="#b1a98f" />
      <F d="M110 120Q190 38 320 58V120Z" f={p.leaf} />
      <Line d="M150 100Q214 56 316 70M160 108Q226 68 318 82M176 114Q240 82 318 95M206 116Q260 96 318 108" c={TEA} w={5} />
      <F d="M0 120Q60 100 130 120Z" f={p.near} />
      <At x={106} y={110} s={1.05}>
        <Line d="M0 14Q-2-6 0-20" c="#4f8f3a" w={3} />
        <F d="M0-18Q-5-36 0-46Q6-36 0-18Z" f="#c4ea8c" />
        <F d="M0-10Q-26-14-34-36Q-8-34 0-10Z" f="#5fb14a" />
        <F d="M0-10Q24-16 32-38Q6-34 0-10Z" f="#46973d" />
        <Line d="M-3-13Q-18-22-28-32M3-13Q16-22 26-34" c="#c4ea8c" w={1.400} />
      </At>
    </>
  );
}

/** The monastery on the face of the cliff. */
export function Trabzon(p: Paint) {
  return (
    <>
      <Sky p={p} />
      <F d="M0 70L40 44L84 66L120 40V120H0Z" f={p.far} />
      <Cloud x={30} y={70} s={1.1} />
      <F d="M96 120L100 88L92 70L108 40L104 0H320V120Z" f="#8a9a8c" />
      <F d="M104 0H320V26L250 30L214 18L160 26L112 20Z" f="#73857a" />
      <F d="M236 36L320 30V120H222L242 84Z" f="#73857a" />
      <Line d="M130 32l-6 20M206 34l10 14M262 46l-8 24M288 40l6 30M150 96l-8 20M236 92l6 18" c="#5e7067" w={2.500} />
      <F d="M104 74Q170 66 250 74L246 84Q170 78 108 86Z" f="#5e7067" />
      <Block p={p} x={116} b={76} w={24} h={26} side={4} rise={8} win={[3, 2]} />
      <Block p={p} x={142} b={75} w={52} h={38} side={6} rise={9} win={[6, 3]} />
      <Block p={p} x={200} b={76} w={30} h={27} side={7} rise={8} win={[3, 2]} />
      <F d="M116 80l5 2-13 24h-6Z" f="#b9c2b2" />
      {[[14, 116, 40], [38, 118, 52], [66, 120, 44], [92, 118, 36], [116, 120, 30], [142, 122, 34], [170, 121, 28], [198, 122, 36], [226, 120, 30], [254, 122, 42], [284, 120, 36], [308, 122, 46]].map(([x, b, h]) => (
        <Pine key={x} x={x!} b={b!} h={h!} f={h! > 38 ? p.leaf : p.mid} dark={p.near} />
      ))}
    </>
  );
}

/** The old steamer at the quay. */
export function Samsun(p: Paint) {
  return (
    <>
      <Sky p={p} />
      <F d="M0 78Q50 50 120 66T240 58T320 70V96H0Z" f={p.far} />
      <F d="M0 86Q80 66 160 78T320 74V96H0Z" f={p.mid} />
      <Cloud x={186} y={24} s={1.1} f="#a9b7b6" o={0.7} />
      <Cloud x={164} y={34} s={0.7} f="#a9b7b6" o={0.8} />
      <Sea y={86} f={p.sea} />
      <Line d="M104 74V20M216 74V24M104 22L82 70M104 22L152 62M216 26L174 62M216 26L242 70" c="#33424b" w={1.600} />
      <Box x={122} y={58} w={76} h={16} f={p.lit} />
      <Box x={180} y={58} w={18} h={16} f={p.shade} />
      <Box x={134} y={48} w={34} h={11} f={p.lit} />
      <Box x={131} y={45} w={40} h={3.500} f="#33424b" />
      {[138, 146, 154, 162].map((x) => <Box key={x} x={x - 1.500} y={50.500} w={5} h={5} f={p.sea} />)}
      {[129, 141, 153, 165, 177, 189].map((x) => <Dot key={x} x={x} y={66} r={2.300} f={INK} />)}
      <F d="M154 45L156 24H170L172 45Z" f="#33424b" />
      <F d="M155.500 30h15l.5 6h-16Z" f={p.roof} />
      <F d="M66 72H254Q250 92 240 98H86Q74 90 66 72Z" f="#2c3a43" />
      <F d="M200 72H254Q250 92 240 98H206Z" f="#1e2a32" />
      <Box x={64} y={70} w={192} h={4} f={p.lit} />
      <F d="M80 93H245L240 98H86Z" f={p.roof} />
      <F d="M0 98H320V120H0Z" f={p.sea} />
      <Line d="M60 100h40M120 104h70M214 100h50M84 111h34M170 113h40M250 110h26" c="#fff" w={2} o={0.5} />
    </>
  );
}
