// Which picture belongs to which place and to which card.
import type { ReactElement } from "react";

import type { TurkiyeDeck, TurkiyeRules, TurkiyeTileRule } from "@shared/turkiye";
import { TURKIYE_REGION_COLORS } from "@shared/turkiye";
import { TURKIYE_RULES } from "@shared/turkiye-rules";

import { Birthday, Deck, MoneyIn, MoneyOut, OpenRoad, Repairs } from "./cards";
import {
  Coat, Fountain, Pastry, PhoneOverboard, Quiz, Radar, TeaShare, VillageFair, WaterBill,
} from "./card-stories";
import { Erzurum, Gaziantep, Kars, Mardin, Rize, Samsun, Sanliurfa, Trabzon, Van } from "./cities-east";
import {
  Adana, Ankara, Antalya, Bursa, Canakkale, Denizli, Istanbul, Izmir, Kayseri, Konya, Mersin, Mugla,
} from "./cities-west";
import { Line, PAINTS, type Paint } from "./kit";
import { Airport, Dam, Festival, Ferry, Harbour, Start, Tea, Traffic, Train, Wind } from "./places";

type Drawing = (paint: Paint) => ReactElement;
export type TurkiyeCard = TurkiyeRules["cards"][number];

/** By licence plate, by what stands on the board, or by corner. */
const DRAWINGS: Record<string, Drawing> = {
  "36": Kars, "65": Van, "25": Erzurum, "47": Mardin, "63": Sanliurfa, "27": Gaziantep,
  "53": Rize, "61": Trabzon, "55": Samsun, "38": Kayseri, "42": Konya, "06": Ankara,
  "01": Adana, "33": Mersin, "07": Antalya, "20": Denizli, "48": Mugla, "35": Izmir,
  "17": Canakkale, "16": Bursa, "34": Istanbul,
  train: Train, ship: Harbour, plane: Airport, ferry: Ferry, dam: Dam, wind: Wind,
  start: Start, tea: Tea, festival: Festival, traffic: Traffic,
  sans: (p) => <Deck p={p}>{GLYPHS.sans}</Deck>,
  fon: (p) => <Deck p={p}>{GLYPHS.fon}</Deck>,
};

/** The colours the board paints a place without a region in. */
const PLAIN_COLORS = {
  transport: "#31506b", utility: "#4c6d75",
  start: "#2f8a5b", tea: "#b4513a", festival: "#7d5299", traffic: "#cf9420", sans: "#e0533a", fon: "#2c7f7a",
} as const;

const colorKey = ({ region, kind, corner, deck }: TurkiyeTileRule) =>
  region || (kind === "transport" || kind === "utility" ? kind : corner || deck || "start");

export function placeColor(rule: TurkiyeTileRule): string {
  return rule.region ? TURKIYE_REGION_COLORS[rule.region] : PLAIN_COLORS[colorKey(rule) as keyof typeof PLAIN_COLORS];
}

/** Colours too light for white letters. */
const LIGHT = new Set<string>(["ic", "guneydogu", "traffic"]);
export const isLight = (rule: TurkiyeTileRule): boolean => LIGHT.has(colorKey(rule));

const Picture = ({ draw, paint, className = "" }: { draw: Drawing; paint: Paint; className?: string }) => (
  <svg className={`ttk-scene ${className}`} viewBox="0 0 320 120" preserveAspectRatio="xMidYMid slice" aria-hidden="true">
    {draw(paint)}
  </svg>
);

/** The picture of a place, cut to whatever box it is given. */
export function Scene({ rule, className }: { rule: TurkiyeTileRule; className?: string }) {
  const draw = DRAWINGS[rule.plate || rule.prop || rule.corner || rule.deck];
  return draw ? <Picture draw={draw} paint={PAINTS[colorKey(rule)]} className={className} /> : null;
}

const ACTIONS: Partial<Record<TurkiyeCard["action"], Drawing>> = {
  gain: MoneyIn, pay: MoneyOut, collectEach: Birthday, repairs: Repairs, freeCard: OpenRoad,
};

const STORIES: Record<string, Drawing> = {
  s4: Coat, s5: Radar, s11: Quiz, s12: PhoneOverboard,
  f2: Fountain, f5: VillageFair, f6: WaterBill, f9: TeaShare, f10: Pastry,
};

/** The picture of a card: its own story, where it sends you, or what it does. */
export function CardScene({ card, className }: { card: TurkiyeCard; className?: string }) {
  const draw = STORIES[card.id] ?? ACTIONS[card.action];
  if (draw) return <Picture draw={draw} paint={PAINTS[card.deck]} className={className} />;
  const target = TURKIYE_RULES.tiles.find(({ id, corner, prop }) =>
    card.action === "go" ? id === card.tile : card.action === "traffic" ? corner === "traffic" : prop === "train",
  );
  return target ? <Scene rule={target} className={className} /> : null;
}

/** The signs of the places without a region, as the board shows them; 24 by 24. */
const GLYPHS: Record<string, ReactElement> = {
  train: (
    <path fillRule="evenodd" d="M7.500 2h9A3.500 3.500 0 0 1 20 5.500v9a3.500 3.500 0 0 1-2.800 3.430L19.500 22h-2.700l-1.700-3H8.900l-1.700 3H4.500l2.300-4.070A3.500 3.500 0 0 1 4 14.500v-9A3.500 3.500 0 0 1 7.500 2ZM7 5.500V11h10V5.500H7Zm1.300 7.700a1.500 1.500 0 1 0 0 3 1.500 1.500 0 0 0 0-3Zm7.400 0a1.500 1.500 0 1 0 0 3 1.500 1.500 0 0 0 0-3Z" />
  ),
  ship: (
    <path fillRule="evenodd" d="M12 1.500a3.200 3.200 0 0 1 1.500 6.030V10H17v2.500h-3.500v6.800c2.300-.5 4-2 4.700-4l-2-.6L20 11l2 5.400-1.500-.5C19.300 19.800 16 22.300 12 22.300S4.700 19.800 3.500 15.900l-1.500.5L4 11l3.800 3.700-2 .6c.7 2 2.400 3.500 4.700 4v-6.800H7V10h3.500V7.530A3.200 3.200 0 0 1 12 1.500Zm0 2.200a1 1 0 1 0 0 2 1 1 0 0 0 0-2Z" />
  ),
  plane: <path d="M12 1.800c1 0 1.700 1.400 1.700 3.200v4l8 5v2.300l-8-2.500v4.300l2.500 1.900v1.800L12 20.700l-4.200 1.100V20l2.500-1.900v-4.300l-8 2.500V14l8-5V5c0-1.800.7-3.200 1.700-3.200Z" />,
  ferry: (
    <path fillRule="evenodd" d="M10 2h4.500v3H17v3.500h2.500v4H22l-2.600 6.200a5 5 0 0 1-2.400-.7 5 5 0 0 1-5 0 5 5 0 0 1-5 0 5 5 0 0 1-2.400.7L2 12.500h2.500v-4H7V5h3V2Zm-3 8.300v2.200h2.300v-2.200H7Zm3.900 0v2.200h2.300v-2.200h-2.300Zm3.900 0v2.200H17v-2.200h-2.200ZM2.500 20.300a6 6 0 0 0 4.500-.5 6 6 0 0 0 5 0 6 6 0 0 0 5 0 6 6 0 0 0 4.500.5v2a7 7 0 0 1-4.500-.4 7 7 0 0 1-5 0 7 7 0 0 1-5 0 7 7 0 0 1-4.500.4v-2Z" />
  ),
  dam: (
    <path fillRule="evenodd" d="M2 3h20v3h-1.500l-2 11.500a5 5 0 0 1-1.500-.5 5 5 0 0 1-5 0 5 5 0 0 1-5 0 5 5 0 0 1-1.500.5L3.500 6H2V3Zm5 5 1 7h1.600L9 8H7Zm4 0v7h2V8h-2Zm4 0-.6 7H16l1-7h-2ZM2.500 19a6 6 0 0 0 4.500-.5 6 6 0 0 0 5 0 6 6 0 0 0 5 0 6 6 0 0 0 4.500.5v2.300a7 7 0 0 1-4.500-.4 7 7 0 0 1-5 0 7 7 0 0 1-5 0 7 7 0 0 1-4.500.4V19Z" />
  ),
  wind: (
    <>
      <path d="M11.200 11.500h1.600l1 11h-3.600l1-11Z" />
      {[0, 120, 240].map((turn) => (
        <path key={turn} transform={`rotate(${turn} 12 9)`} d="M11.500 7.700C10.300 5.500 10.800 2.500 12.200.2c.9 2.500 1 5.300.3 7.500Z" />
      ))}
      <circle cx="12" cy="9" r="1.500" />
    </>
  ),
  sans: (
    <>
      <Line d="M7.500 7.800C7.500 4.900 9.400 3.200 12 3.200s4.600 1.700 4.600 4.200c0 3.800-4.600 3.700-4.600 7.600" c="currentColor" w={3.600} />
      <circle cx="12" cy="20.300" r="2.200" />
    </>
  ),
  fon: <path d="M12 1.800 22 7v2.200H2V7l10-5.200ZM4 10.800h3v7H4v-7Zm4.300 0h3v7h-3v-7Zm4.400 0h3v7h-3v-7Zm4.300 0h3v7h-3v-7ZM2.500 19.200h19V22h-19v-2.800Z" />,
};

export function PlaceIcon({ of: name, size = 24 }: { of: string; size?: number }) {
  return (
    <svg className="ttk-icon" viewBox="0 0 24 24" width={size} height={size} fill="currentColor" aria-hidden="true">
      {GLYPHS[name]}
    </svg>
  );
}

export const deckName = (deck: TurkiyeDeck): string => (deck === "sans" ? "Şans" : "Kamu Fonu");
