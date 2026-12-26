import { TURKIYE_RULES } from "@shared/turkiye-rules";

import { money } from "./helpers";
import { Icon } from "./icons";

const LINES = [
  "Zar at, ilerle. Boş bir yere gelince satın alabilirsin.",
  "Almazsan yer yarı fiyattan açık artırmaya çıkar, senden başka herkes teklif verir.",
  "Başkasının yerine gelince kira ödersin.",
  "Bir bölgenin üç şehri de seninse evsiz kira iki katı olur, ev dikebilirsin.",
  "Baraj ve Rüzgâr Santrali'nde kirayı tek zar belirler.",
  "Oyuncuların çoğu \"Takas iste\" derse sıradaki oyuncu bitirince takas açılır.",
  `Trafik'te sıkışırsan ${money(TURKIYE_RULES.trafficFee)} öde ya da bir sıranı geç.`,
  "Paran yetmezse ev sat ya da ipotek et. Yine yetmezse iflas edersin.",
  "Son kalan kazanır. Hızlı ve klasik oyunda turlar dolunca en zengin kazanır, sınırsızda tur bitmez.",
  "Takımlı oyunda takım arkadaşına kira ödemezsin, bölgeleri birlikte tamamlarsınız. Borcunu da ödeyebilirsin.",
  "En zengin takım ya da son kalan takım kazanır.",
];

/** Takes the keyboard, and gives it back to the button that opened it. */
const hold = (box: HTMLElement): (() => void) => {
  const page = box.ownerDocument;
  const opener = page.activeElement as HTMLElement | null;
  box.focus({ preventScroll: true });
  return () => {
    if (box.contains(page.activeElement)) opener?.focus();
  };
};

/** The rules, beside the lobby and in the side panel's place during a game. */
export function HowTo({ className, onClose }: { className: string; onClose: () => void }) {
  return (
    <section
      ref={hold}
      className={`tth-rules tth-paper ${className}`}
      tabIndex={-1}
      aria-labelledby="tth-rules-title"
    >
      <div className="tth-panel-head">
        <h2 id="tth-rules-title">Nasıl oynanır</h2>
        <button type="button" className="tth-icon-button" aria-label="Kapat" onClick={onClose}>
          <Icon name="close" />
        </button>
      </div>
      <ul className="tth-scroll">
        {LINES.map((line) => (
          <li key={line}>{line}</li>
        ))}
      </ul>
    </section>
  );
}
