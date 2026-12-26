// What the trade table can work out from the board alone. The server has the
// last word; this only keeps the screen from offering what it would refuse.

import type { MinigameTable } from "@shared/minigames";
import type { TurkiyeBoard, TurkiyeOffer, TurkiyeRegionId } from "@shared/turkiye";
import { sameSide } from "@shared/turkiye";
import { TURKIYE_RULES } from "@shared/turkiye-rules";

/** A swap as one player sees it: what they give and what they get. */
export interface Draft {
  give: number[];
  giveMoney: number;
  want: number[];
  wantMoney: number;
}

export const EMPTY_DRAFT: Draft = { give: [], giveMoney: 0, want: [], wantMoney: 0 };

export const isEmpty = ({ give, giveMoney, want, wantMoney }: Draft): boolean =>
  give.length + want.length + giveMoney + wantMoney === 0;

const regionTiles = (region: string): number[] =>
  TURKIYE_RULES.tiles.filter((tile) => tile.region === region).map((tile) => tile.id);

export const regionName = (region: string): string =>
  TURKIYE_RULES.regions.find((entry) => entry.id === region)?.name ?? "";

/** Houses in a region lock the cities of the side they belong to; the other side
 *  can hold a city there too once one was sold or given over. */
export function houseLocked(board: TurkiyeBoard, tile: number): boolean {
  const region = TURKIYE_RULES.tiles[tile]?.region;
  const owner = board.tiles[tile]?.owner ?? -1;
  return (
    !!region &&
    regionTiles(region).some((id) => {
      const city = board.tiles[id];
      return !!city && city.level > 0 && sameSide(board.seats, city.owner, owner);
    })
  );
}

/** The last thing between the two in this round is a trade that went through. */
export const haveTraded = (board: TurkiyeBoard, one: number, other: number): boolean =>
  board.events
    .filter(
      (event) =>
        event.kind === "tradeOpen" ||
        (event.kind === "trade" && [one, other].includes(event.seat) && [one, other].includes(event.other)),
    )
    .at(-1)?.kind === "trade";

/** Still playing: neither bankrupt nor walked away. */
export function inGame(table: MinigameTable, board: TurkiyeBoard, seat: number): boolean {
  return !!board.seats[seat] && !board.seats[seat].bankrupt && !table.players[seat]?.left;
}

export const clampMoney = (value: number, cash: number): number =>
  Math.max(0, Math.min(Math.floor(value) || 0, cash));

const tradable = (board: TurkiyeBoard, seat: number, tile: number): boolean =>
  board.tiles[tile]?.owner === seat && !houseLocked(board, tile);

/** Drops whatever stopped being true since it was picked. */
export const cleanDraft = (board: TurkiyeBoard, me: number, partner: number, draft: Draft): Draft => ({
  give: draft.give.filter((tile) => tradable(board, me, tile)),
  giveMoney: clampMoney(draft.giveMoney, board.seats[me]?.money ?? 0),
  want: draft.want.filter((tile) => tradable(board, partner, tile)),
  wantMoney: clampMoney(draft.wantMoney, board.seats[partner]?.money ?? 0),
});

export function offerStillPossible(board: TurkiyeBoard, offer: TurkiyeOffer): boolean {
  return (
    offer.give.every((tile) => tradable(board, offer.from, tile)) &&
    offer.want.every((tile) => tradable(board, offer.to, tile)) &&
    offer.giveMoney <= (board.seats[offer.from]?.money ?? 0) &&
    offer.wantMoney <= (board.seats[offer.to]?.money ?? 0)
  );
}

/** Regions that would become whole, and for whom, if this swap went through.
 *  Team-mates hold a region together. */
export function completions(
  board: TurkiyeBoard,
  swap: { from: number; to: number; give: number[]; want: number[] },
): { seat: number; region: TurkiyeRegionId }[] {
  const before = (id: number) => board.tiles[id]?.owner ?? -1;
  const after = (id: number) =>
    swap.give.includes(id) ? swap.to : swap.want.includes(id) ? swap.from : before(id);
  return [swap.from, swap.to].flatMap((seat) =>
    TURKIYE_RULES.regions
      .filter(({ id }) => {
        const ids = regionTiles(id);
        return (
          ids.every((tile) => sameSide(board.seats, after(tile), seat)) &&
          !ids.every((tile) => sameSide(board.seats, before(tile), seat))
        );
      })
      .map(({ id }) => ({ seat, region: id })),
  );
}

/** An open offer from the chair of either of its two players. */
export const seenFrom = (offer: TurkiyeOffer, seat: number): Draft =>
  offer.from === seat
    ? { give: offer.give, giveMoney: offer.giveMoney, want: offer.want, wantMoney: offer.wantMoney }
    : { give: offer.want, giveMoney: offer.wantMoney, want: offer.give, wantMoney: offer.giveMoney };

/** What lies on the table between two players: the newest offer either of them
 *  has made to the other. An older one the other way round waits under it. */
export const dealBetween = (offers: readonly TurkiyeOffer[], one: number, other: number): TurkiyeOffer | null =>
  offers.reduce<TurkiyeOffer | null>((last, offer) => {
    const theirs = (offer.from === one && offer.to === other) || (offer.from === other && offer.to === one);
    return theirs && (!last || offer.id > last.id) ? offer : last;
  }, null);

/** What one side of a swap comes to by the prices on the board, a mortgaged
 *  place at half. */
export const sumOf = (board: TurkiyeBoard, tiles: readonly number[], cash: number): number =>
  tiles.reduce((sum, tile) => {
    const { price } = TURKIYE_RULES.tiles[tile]!;
    return sum + (board.tiles[tile]?.mortgaged ? Math.floor(price / 2) : price);
  }, cash);
