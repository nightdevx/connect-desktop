// What the trade table can work out from the board alone. The server has the
// last word; this only keeps the screen from offering what it would refuse.

import type { MinigameTable } from "@shared/minigames";
import type { TurkiyeBoard, TurkiyeOffer, TurkiyeRegionId } from "@shared/turkiye";
import { TURKIYE_RULES } from "@shared/turkiye-rules";

export interface Draft {
  /** -1 until somebody can be traded with. */
  partner: number;
  give: number[];
  giveMoney: number;
  want: number[];
  wantMoney: number;
}

export const EMPTY_DRAFT: Draft = { partner: -1, give: [], giveMoney: 0, want: [], wantMoney: 0 };

export interface Group {
  /** "diger" holds transport and utilities, which belong to no region. */
  id: TurkiyeRegionId | "diger";
  name: string;
  tiles: number[];
  /** How many places the region has altogether. */
  total: number;
}

export interface OfferRow {
  offer: TurkiyeOffer;
  /** Gone from the board, kept so nothing moves under the pointer. */
  gone: boolean;
}

export const money = (amount: number): string => `₺${amount.toLocaleString("tr-TR")}`;

const regionTiles = (region: string): number[] =>
  TURKIYE_RULES.tiles.filter((tile) => tile.region === region).map((tile) => tile.id);

export const regionName = (region: string): string =>
  TURKIYE_RULES.regions.find((entry) => entry.id === region)?.name ?? "";

export function regionCount(board: TurkiyeBoard, seat: number, region: string) {
  const ids = regionTiles(region);
  return { have: ids.filter((id) => board.tiles[id]?.owner === seat).length, total: ids.length };
}

/** A seat's places, grouped by region in board order. */
export function holdings(board: TurkiyeBoard, seat: number): Group[] {
  const owned = (ids: number[]) => ids.filter((id) => board.tiles[id]?.owner === seat);
  const groups: Group[] = TURKIYE_RULES.regions.map((region) => {
    const ids = regionTiles(region.id);
    return { id: region.id, name: region.name, tiles: owned(ids), total: ids.length };
  });
  const others = TURKIYE_RULES.tiles
    .filter((tile) => tile.kind === "transport" || tile.kind === "utility")
    .map((tile) => tile.id);
  groups.push({ id: "diger", name: "Ulaşım ve enerji", tiles: owned(others), total: others.length });
  return groups.filter((group) => group.tiles.length > 0);
}

/** Houses anywhere in a region lock all of its cities. */
export function houseLocked(board: TurkiyeBoard, tile: number): boolean {
  const region = TURKIYE_RULES.tiles[tile]?.region;
  return !!region && regionTiles(region).some((id) => (board.tiles[id]?.level ?? 0) > 0);
}

/** Houses come down evenly, so only the fullest city of a region may sell. */
export function canSellHouse(board: TurkiyeBoard, tile: number): boolean {
  const region = TURKIYE_RULES.tiles[tile]?.region;
  const level = board.tiles[tile]?.level ?? 0;
  return !!region && level > 0 && regionTiles(region).every((id) => (board.tiles[id]?.level ?? 0) <= level);
}

export function houseRefund(tile: number): number {
  const region = TURKIYE_RULES.tiles[tile]?.region;
  const cost = TURKIYE_RULES.regions.find((entry) => entry.id === region)?.houseCost ?? 0;
  return Math.floor((cost * TURKIYE_RULES.houseSellPercent) / 100);
}

/** Still playing: neither bankrupt nor walked away. */
export function inGame(table: MinigameTable, board: TurkiyeBoard, seat: number): boolean {
  return !!board.seats[seat] && !board.seats[seat].bankrupt && !table.players[seat]?.left;
}

export const clampMoney = (value: number, cash: number): number =>
  Math.max(0, Math.min(Math.floor(value) || 0, cash));

const tradable = (board: TurkiyeBoard, seat: number, tile: number): boolean =>
  board.tiles[tile]?.owner === seat && !houseLocked(board, tile);

/** Drops whatever stopped being true since it was picked. */
export function sanitizeDraft(table: MinigameTable, board: TurkiyeBoard, me: number, draft: Draft): Draft {
  const open = (seat: number) => seat !== me && inGame(table, board, seat) && board.seats[seat].online;
  const partner = open(draft.partner) ? draft.partner : board.seats.findIndex((_, seat) => open(seat));
  const same = partner === draft.partner;
  return {
    partner,
    give: draft.give.filter((tile) => tradable(board, me, tile)),
    giveMoney: clampMoney(draft.giveMoney, board.seats[me]?.money ?? 0),
    want: same ? draft.want.filter((tile) => tradable(board, partner, tile)) : [],
    wantMoney: same ? clampMoney(draft.wantMoney, board.seats[partner]?.money ?? 0) : 0,
  };
}

export function offerStillPossible(board: TurkiyeBoard, offer: TurkiyeOffer): boolean {
  return (
    offer.give.every((tile) => tradable(board, offer.from, tile)) &&
    offer.want.every((tile) => tradable(board, offer.to, tile)) &&
    offer.giveMoney <= (board.seats[offer.from]?.money ?? 0) &&
    offer.wantMoney <= (board.seats[offer.to]?.money ?? 0)
  );
}

/** Regions that would become whole, and for whom, if this swap went through. */
export function completions(
  board: TurkiyeBoard,
  swap: { from: number; to: number; give: number[]; want: number[] },
): { seat: number; region: TurkiyeRegionId }[] {
  const after = (id: number) =>
    swap.give.includes(id) ? swap.to : swap.want.includes(id) ? swap.from : board.tiles[id]?.owner;
  return [swap.from, swap.to].flatMap((seat) =>
    TURKIYE_RULES.regions
      .filter(({ id }) => {
        const ids = regionTiles(id);
        return (
          ids.every((tile) => after(tile) === seat) &&
          !ids.every((tile) => board.tiles[tile]?.owner === seat)
        );
      })
      .map(({ id }) => ({ seat, region: id })),
  );
}

/** Why this draft cannot be sent, or null. Money alone for money is no trade. */
export function draftProblem(draft: Draft, offers: TurkiyeOffer[], me: number): string | null {
  if (draft.partner < 0) return "Takas yapılabilecek oyuncu yok";
  if (draft.give.length === 0 && draft.want.length === 0) return "En az bir yer seç";
  const sorted = (tiles: number[]) => [...tiles].sort((a, b) => a - b).join();
  const waiting = offers.some(
    (offer) =>
      offer.from === me &&
      offer.to === draft.partner &&
      offer.giveMoney === draft.giveMoney &&
      offer.wantMoney === draft.wantMoney &&
      sorted(offer.give) === sorted(draft.give) &&
      sorted(offer.want) === sorted(draft.want),
  );
  return waiting ? "Bu teklif yanıt bekliyor" : null;
}

/** The same swap seen from the other chair. */
export const counterDraft = (offer: TurkiyeOffer): Draft => ({
  partner: offer.from,
  give: offer.want,
  giveMoney: offer.wantMoney,
  want: offer.give,
  wantMoney: offer.giveMoney,
});

/** To me first, then mine, then the rest. While `hold` (pointer or keyboard is
 *  in the list) nothing moves: closed offers stay put, new ones join the end. */
export function arrangeOffers(
  previous: OfferRow[],
  offers: TurkiyeOffer[],
  me: number,
  hold: boolean,
): OfferRow[] {
  if (!hold) {
    const rank = (offer: TurkiyeOffer) => (offer.to === me ? 0 : offer.from === me ? 1 : 2);
    return [...offers]
      .sort((a, b) => rank(a) - rank(b) || a.id - b.id)
      .map((offer) => ({ offer, gone: false }));
  }
  const now = new Map(offers.map((offer) => [offer.id, offer]));
  const kept = previous.map((row) => {
    const offer = now.get(row.offer.id);
    now.delete(row.offer.id);
    return offer ? { offer, gone: false } : { offer: row.offer, gone: true };
  });
  return [...kept, ...[...now.values()].map((offer) => ({ offer, gone: false }))];
}
