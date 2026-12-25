// The viewer's own figure on the screens: its portrait and name instead of
// those of the seat's businessman.
import { createContext, useContext, useEffect, useState } from "react";
import { OWN_FIGURE } from "@shared/picture-urls";
import { pawnOf } from "./helpers";

/** The viewer's seat if they have a figure of their own, else -1. */
export const OwnSeat = createContext(-1);

export function useOwnSeat(mySeat: number): number {
  const [has, setHas] = useState(false);
  useEffect(() => {
    let gone = false;
    fetch(OWN_FIGURE.portrait).then(
      ({ status }) => !gone && setHas(status === 200),
      () => undefined,
    );
    return () => {
      gone = true;
    };
  }, []);
  return has ? mySeat : -1;
}

export function usePawnName(): (seat: number) => string {
  const own = useContext(OwnSeat);
  return (seat) => (seat === own ? "Ejderha" : pawnOf(seat).name);
}
