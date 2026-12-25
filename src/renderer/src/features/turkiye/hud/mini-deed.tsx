import type { TurkiyeBoard } from "@shared/turkiye";

import { tileRule } from "./helpers";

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
 *  and whether it is mortgaged. */
export function MiniDeed({ tile, open, onOpen }: MiniDeedProps) {
  return (
    <button type="button" className="ttk-mini" aria-expanded={open ?? false} onClick={() => onOpen(tile)}>
      {tileRule(tile).name}
    </button>
  );
}
