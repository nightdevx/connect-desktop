// Which figure plays at which seat.
import { createContext, useContext } from "react";
import ejderha from "@/assets/turkiye/ejderha.webp";
import emlakci from "@/assets/turkiye/emlakci.webp";
import esnaf from "@/assets/turkiye/esnaf.webp";
import girisimci from "@/assets/turkiye/girisimci.webp";
import kurye from "@/assets/turkiye/kurye.webp";
import mudur from "@/assets/turkiye/mudur.webp";
import muteahhit from "@/assets/turkiye/muteahhit.webp";
import patron from "@/assets/turkiye/patron.webp";
import { TURKIYE_PAWNS } from "@shared/turkiye";

/** Head and shoulders of the figures on the board, on a transparent ground. */
const PORTRAITS: Record<(typeof TURKIYE_PAWNS)[number]["id"], string> = {
  patron, muteahhit, esnaf, girisimci, emlakci, mudur, kurye, ejderha,
};

export interface PawnLook {
  /** For screen readers on the character screen; written nowhere. */
  name: string;
  color: string;
  portrait: string;
}

export function pawnLook(pawn: number): PawnLook {
  const { id, name, color } = TURKIYE_PAWNS[pawn]!;
  return { name, color, portrait: PORTRAITS[id] };
}

/** The seat colours white letters fail on: the orange and the light green. */
const PALE = new Set(["#e08a00", "#4caf2f"]);

/** Black letters on a seat's colour where white ones would not be read. */
export const inkOn = (color: string): string => (PALE.has(color) ? "var(--tt-print)" : "#fff");

/** The pawn of every seat. */
export const SeatPawns = createContext<{ pawns: readonly number[] }>({
  pawns: [...TURKIYE_PAWNS.keys()],
});

export function usePawnOf(): (seat: number) => PawnLook {
  const { pawns } = useContext(SeatPawns);
  return (seat) => pawnLook(pawns[seat] ?? 0);
}
