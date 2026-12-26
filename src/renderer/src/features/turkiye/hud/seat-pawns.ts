// Which figure plays at which seat. A member may keep one of their own on this
// computer (OWN_FIGURE): only they see it, on the stand of the pawn they hold.
import { createContext, useContext, useEffect, useState } from "react";
import emlakci from "@/assets/turkiye/emlakci.webp";
import esnaf from "@/assets/turkiye/esnaf.webp";
import girisimci from "@/assets/turkiye/girisimci.webp";
import kurye from "@/assets/turkiye/kurye.webp";
import mudur from "@/assets/turkiye/mudur.webp";
import muteahhit from "@/assets/turkiye/muteahhit.webp";
import patron from "@/assets/turkiye/patron.webp";
import { OWN_FIGURE } from "@shared/picture-urls";
import { TURKIYE_PAWNS } from "@shared/turkiye";

/** Head and shoulders of the figures on the board, on a transparent ground. */
const PORTRAITS: Record<(typeof TURKIYE_PAWNS)[number]["id"], string> = {
  patron, muteahhit, esnaf, girisimci, emlakci, mudur, kurye,
};

/** The viewer's own figure among the choices: it comes after the others. */
export const OWN_PAWN = TURKIYE_PAWNS.length;

export interface PawnLook {
  /** For screen readers on the character screen; written nowhere. */
  name: string;
  color: string;
  portrait: string;
}

export function pawnLook(pawn: number, own = false): PawnLook {
  const { id, name, color } = TURKIYE_PAWNS[pawn]!;
  return own ? { name: "Ejderha", color, portrait: OWN_FIGURE.portrait } : { name, color, portrait: PORTRAITS[id] };
}

/** Black letters on a seat's colour where white ones would not be read. */
/** The seat colours white letters fail on: the orange and the light green. */
const PALE = new Set(["#e08a00", "#4caf2f"]);

export const inkOn = (color: string): string => (PALE.has(color) ? "var(--tt-ink)" : "#fff");

/** The pawn of every seat, and the seat of a viewer who plays with their own
 *  figure (-1: none). */
export const SeatPawns = createContext<{ pawns: readonly number[]; own: number }>({
  pawns: [...TURKIYE_PAWNS.keys()],
  own: -1,
});

export function usePawnOf(): (seat: number) => PawnLook {
  const { pawns, own } = useContext(SeatPawns);
  return (seat) => pawnLook(pawns[seat] ?? 0, seat === own);
}

const OWN_KEY = "ct.turkiye.own";

/** `here`: there is a figure of their own on this computer; `on`: they play with it. */
export function useOwnFigure(): { here: boolean; on: boolean; choose: (on: boolean) => void } {
  const [here, setHere] = useState(false);
  const [wanted, setWanted] = useState(() => localStorage.getItem(OWN_KEY) !== "off");
  useEffect(() => {
    let gone = false;
    fetch(OWN_FIGURE.portrait).then(
      ({ status }) => !gone && setHere(status === 200),
      () => undefined,
    );
    return () => {
      gone = true;
    };
  }, []);
  const choose = (on: boolean): void => {
    setWanted(on);
    localStorage.setItem(OWN_KEY, on ? "on" : "off");
  };
  return { here, on: here && wanted, choose };
}
