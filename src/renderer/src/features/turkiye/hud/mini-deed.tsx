import type { CSSProperties } from "react";

import type { TurkiyeBoard } from "@shared/turkiye";

import { levelName, tileRule } from "./helpers";
import { Houses } from "./icons";
import { isLight, placeColor, PlaceIcon, Scene } from "./scenes";

/** What a press does beyond opening the card, or why it does nothing. */
const BADGES = {
  build: { says: "şimdi ev dikilebilir", path: "M6 2v8M2 6h8" },
  add: { says: "teklife koy", path: "M6 2v8M2 6h8" },
  in: { says: "teklifte", path: "M1.500 4h7.500M7 2l2 2-2 2M10.500 8.500H3M5 6.500l-2 2 2 2" },
  out: { says: "tekliften çıkar", path: "M3 3l6 6M9 3 3 9" },
  locked: { says: "evler satılmadan takas edilmez", path: "M3.800 5.500V4a2.200 2.200 0 0 1 4.400 0v1.500M3 5.500h6v4H3Z" },
} as const;

export type MiniBadge = keyof typeof BADGES;

export interface MiniDeedProps {
  board: TurkiyeBoard;
  tile: number;
  /** Its full card is open. */
  open?: boolean;
  badge?: MiniBadge;
  onOpen: (tile: number) => void;
  /** The pointer or the keyboard is on it; null once it has gone. */
  onLook?: (tile: number | null) => void;
}

/** One owned place as a small card: its region's colour, its name, its houses,
 *  and whether it is mortgaged. The head alone says all of it, since the cards
 *  lie over one another. */
export function MiniDeed({ board, tile, open, badge, onOpen, onLook }: MiniDeedProps) {
  const rule = tileRule(tile);
  const { level, mortgaged } = board.tiles[tile]!;
  const words = rule.name.split(" ");
  const longest = Math.max(...words.map((word) => word.length));
  const label = [
    rule.name,
    level > 0 && levelName(level),
    mortgaged && "ipotekli",
    badge && BADGES[badge].says,
  ].filter(Boolean);
  return (
    <button
      type="button"
      className="ttk-mini"
      data-kind={rule.kind}
      data-light={isLight(rule) || undefined}
      data-mortgaged={mortgaged || undefined}
      data-badge={badge}
      style={{ "--place": placeColor(rule) } as CSSProperties}
      aria-expanded={open ?? false}
      aria-label={label.join(", ")}
      onClick={() => onOpen(tile)}
      onPointerEnter={() => onLook?.(tile)}
      onPointerLeave={() => onLook?.(null)}
      onFocus={() => onLook?.(tile)}
      onBlur={() => onLook?.(null)}
    >
      <span className="ttk-mini-card">
        <span
          className="ttk-mini-name"
          data-long={longest > 7 || undefined}
          data-lines={words.length > 1 || undefined}
          style={{ "--chars": longest } as CSSProperties}
        >
          <b>{rule.name}</b>
        </span>
        <Scene rule={rule} />
        {level > 0 && <Houses level={level} />}
        <span className="ttk-mini-foot">
          {mortgaged ? "İpotekli" : rule.plate || <PlaceIcon of={rule.prop} />}
        </span>
      </span>
      {badge && (
        <span className="ttk-mini-badge">
          <svg viewBox="0 0 12 12" aria-hidden="true">
            <path
              d={BADGES[badge].path}
              fill="none"
              stroke="currentColor"
              strokeWidth={badge === "locked" || badge === "in" ? 1.5 : 2.4}
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          </svg>
        </span>
      )}
    </button>
  );
}
