import type { CSSProperties } from "react";

import type { TurkiyeBoard } from "@shared/turkiye";

import { levelName, tileRule } from "./helpers";
import { Houses } from "./icons";
import { isLight, placeColor, PlaceIcon, Scene } from "./scenes";

export interface MiniDeedProps {
  board: TurkiyeBoard;
  tile: number;
  /** Its full card is open. */
  open?: boolean;
  /** Something can be done with it right now: a house to build, say. */
  ready?: boolean;
  onOpen: (tile: number) => void;
}

/** One owned place as a small card: its region's colour, its name, its houses,
 *  and whether it is mortgaged. The head alone says all of it, since the cards
 *  lie over one another. */
export function MiniDeed({ board, tile, open, ready, onOpen }: MiniDeedProps) {
  const rule = tileRule(tile);
  const { level, mortgaged } = board.tiles[tile]!;
  const words = rule.name.split(" ");
  const longest = Math.max(...words.map((word) => word.length));
  const label = [
    rule.name,
    level > 0 && levelName(level),
    mortgaged && "ipotekli",
    ready && "şimdi ev dikilebilir",
  ].filter(Boolean);
  return (
    <button
      type="button"
      className="ttk-mini"
      data-kind={rule.kind}
      data-light={isLight(rule) || undefined}
      data-mortgaged={mortgaged || undefined}
      style={{ "--place": placeColor(rule) } as CSSProperties}
      aria-expanded={open ?? false}
      aria-label={label.join(", ")}
      onClick={() => onOpen(tile)}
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
      {ready && (
        <span className="ttk-mini-ready">
          <svg viewBox="0 0 12 12" aria-hidden="true">
            <path d="M6 2v8M2 6h8" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" />
          </svg>
        </span>
      )}
    </button>
  );
}
