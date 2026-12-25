import type { TurkiyeBoard, TurkiyeEvent } from "@shared/turkiye";
import { sameSide } from "@shared/turkiye";
import { TURKIYE_RULES } from "@shared/turkiye-rules";

import { heldOfKind, money, ownsRegion, tileRule } from "./helpers";

const R = TURKIYE_RULES;

/** The rent of an owned place, as the server works it out. Null for the energy
 *  places, where a die decides. */
export function rentOf(board: TurkiyeBoard, tile: number): number | null {
  const { kind, rent } = tileRule(tile);
  const { owner, level } = board.tiles[tile]!;
  if (kind === "transport") return R.transportRent[heldOfKind(board, kind, owner) - 1] ?? 0;
  if (kind !== "city") return null;
  return rent[level]! * (level === 0 && ownsRegion(board, tile) ? R.fullRegionFactor : 1);
}

/** What the die is multiplied by on an energy place of this seat. */
export const dieFactor = (board: TurkiyeBoard, owner: number): number =>
  R.utilityFactor[Math.max(0, heldOfKind(board, "utility", owner) - 1)] ?? 0;

/** What has happened since this seat came to where it stands. */
function since(board: TurkiyeBoard, seat: number): TurkiyeEvent[] {
  let past: TurkiyeEvent[] = [];
  for (const event of board.events) {
    if (event.seat === seat && (event.kind === "move" || event.kind === "jump")) past = [];
    else past.push(event);
  }
  return past;
}

/** What coming to a place costs or brings the seat that has just come there:
 *  the amount, and in small what it is. Spoken to the viewer when it is them. */
export function arrivalCost(
  board: TurkiyeBoard,
  mySeat: number,
  tile: number,
  seat: number,
): { big: string; small: string } {
  const rule = tileRule(tile);
  const { owner, mortgaged } = board.tiles[tile]!;
  const me = seat === mySeat;
  const past = since(board, seat);
  const own = (kind: TurkiyeEvent["kind"]) => past.find((event) => event.kind === kind && event.seat === seat);

  if (rule.kind === "card") {
    return { big: me ? "Kart çekersin" : "Kart çeker", small: rule.name };
  }
  if (rule.kind === "corner") {
    // Whoever comes takes it at once: what lies there a turn later came after them.
    const pot = own("pot")?.amount ?? (past.some(({ kind }) => kind === "turn") ? 0 : board.pot);
    switch (rule.corner) {
      case "start":
        return { big: `+${money(R.startBonus)}`, small: me ? "Alırsın" : "Alır" };
      case "festival":
        return pot > 0
          ? { big: `+${money(pot)}`, small: me ? "Kasa senin" : "Kasayı alır" }
          : { big: "Kasa boş", small: "Festival" };
      case "traffic":
        return { big: me ? "Sıkıştın" : "Sıkıştı", small: "Trafik" };
      default:
        return { big: "Ödeme yok", small: "Mola yeri" };
    }
  }

  const due = own("rent") ?? own("debt");
  const paid = due?.tile === tile ? due : null;
  const small = me ? "Kira ödersin" : (paid?.other ?? owner) === mySeat ? "Kira alırsın" : "Kira";
  if (paid) return { big: money(paid.amount), small };
  const bought = own("buy");
  if (bought?.tile === tile) return { big: money(bought.amount), small: me ? "Satın aldın" : "Satın aldı" };
  if (owner < 0) {
    return board.auction?.tile === tile
      ? { big: "Kira yok", small: "Açık artırmada" }
      : { big: money(rule.price), small: "Satılık" };
  }
  if (owner === seat) return { big: "Kira yok", small: me ? "Kendi yerin" : "Kendi yeri" };
  if (sameSide(board.seats, owner, seat)) return { big: "Kira yok", small: "Takım arkadaşının yeri" };
  if (mortgaged) return { big: "Kira yok", small: "Burası ipotekli" };
  const rent = rentOf(board, tile);
  // The rent falls due on arrival or not at all: the place found its owner later.
  const over = past.some(
    (event) => ["turn", "tradeOpen", "trade"].includes(event.kind) || (event.kind === "auctionEnd" && event.tile === tile),
  );
  if (over) return { big: "Kira yok", small: owner === mySeat ? "Senin yerin" : "Sahibi var" };
  if (rent !== null) return { big: money(rent), small };
  const factor = dieFactor(board, owner);
  const thrown = own("die")?.dice?.[0];
  return { big: thrown ? money(thrown * factor) : `Zar × ${factor}`, small };
}
