import type { TurkiyeMode } from "@shared/turkiye";
import { TURKIYE_RULES } from "@shared/turkiye-rules";

const { quickRounds, classicRoundCap } = TURKIYE_RULES;

export const TURKIYE_MODES: { id: TurkiyeMode; name: string; text: string }[] = [
  { id: "hizli", name: "Hızlı", text: `${quickRounds} tur sürer, en zengin kazanır.` },
  {
    id: "klasik",
    name: "Klasik",
    text: classicRoundCap > 0 ? `Son kalan kazanır, en çok ${classicRoundCap} tur.` : "Son kalan kazanır, uzun sürer.",
  },
  { id: "sinirsiz", name: "Sınırsız", text: "Tur sınırı yok, son kalan kazanır." },
];
