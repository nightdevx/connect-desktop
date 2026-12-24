import type { MinigameTable } from "@shared/minigames";
import type {
  TurkiyeBoard,
  TurkiyeRegionId,
  TurkiyeTileRule,
} from "@shared/turkiye";
import { TURKIYE_PAWNS } from "@shared/turkiye";
import { TURKIYE_RULES } from "@shared/turkiye-rules";

const RULES = TURKIYE_RULES;

export const money = (amount: number): string => `₺${amount.toLocaleString("tr-TR")}`;

export const tileRule = (tile: number): TurkiyeTileRule => RULES.tiles[tile]!;

export const pawnOf = (seat: number) => TURKIYE_PAWNS[seat % TURKIYE_PAWNS.length]!;

/** White on the orange seat is 2.7:1, so that one seat gets dark marks. */
export const seatInk = (seat: number): string =>
  pawnOf(seat).id === "tramvay" ? "var(--tt-ink)" : "#fff";

export const nameOf = (table: MinigameTable, mySeat: number, seat: number): string =>
  seat === mySeat ? "Sen" : (table.players[seat]?.username ?? "Oyuncu");

export const regionOf = (id: TurkiyeRegionId | "") =>
  RULES.regions.find((region) => region.id === id);

export const regionTiles = (id: TurkiyeRegionId | ""): number[] =>
  id === "" ? [] : RULES.tiles.filter((tile) => tile.region === id).map((tile) => tile.id);

export const levelName = (level: number): string =>
  level === 0 ? "Evsiz" : level === 5 ? "Otel" : `${level} ev`;

export const ownsRegion = (board: TurkiyeBoard, tile: number): boolean => {
  const { owner } = board.tiles[tile]!;
  const region = regionTiles(tileRule(tile).region);
  return owner >= 0 && region.length > 0 && region.every((id) => board.tiles[id]!.owner === owner);
};

/** Rent of a complete region doubles only while none of it is mortgaged. */
export const doublesRent = (board: TurkiyeBoard, tile: number): boolean =>
  ownsRegion(board, tile) &&
  regionTiles(tileRule(tile).region).every((id) => !board.tiles[id]!.mortgaged);

/** How many tiles of one kind (transport, utility) earn rent for a seat. */
export const heldOfKind = (board: TurkiyeBoard, kind: string, seat: number): number =>
  RULES.tiles.filter((tile) => {
    const { owner, mortgaged } = board.tiles[tile.id]!;
    return tile.kind === kind && owner === seat && !mortgaged;
  }).length;

export const houseCost = (tile: number): number => regionOf(tileRule(tile).region)?.houseCost ?? 0;

export const houseRefund = (tile: number): number =>
  Math.floor((houseCost(tile) * RULES.houseSellPercent) / 100);

export const mortgageValue = (tile: number): number =>
  Math.floor((tileRule(tile).price * RULES.mortgagePercent) / 100);

export const redeemCost = (tile: number): number =>
  Math.ceil((mortgageValue(tile) * (100 + RULES.redeemExtraPercent)) / 100);

/** Why a button is off, or "" when the move is fine. The server still decides;
 *  this only spares the player a refused press. */
export type Verdict = string;

export function canBuild(board: TurkiyeBoard, tile: number): Verdict {
  const own = board.tiles[tile]!;
  const region = regionTiles(tileRule(tile).region);
  if (!ownsRegion(board, tile)) return "Önce bölgeyi tamamla";
  if (region.some((id) => board.tiles[id]!.mortgaged)) return "Bölgede ipotekli şehir var";
  if (own.level >= 5) return "Otel zaten var";
  if (region.some((id) => board.tiles[id]!.level < own.level)) return "Önce diğer şehirlere dik";
  if (board.seats[own.owner]!.money < houseCost(tile)) return "Paran yetmiyor";
  return "";
}

export function canSell(board: TurkiyeBoard, tile: number): Verdict {
  const own = board.tiles[tile]!;
  const region = regionTiles(tileRule(tile).region);
  if (own.level === 0) return "Burada ev yok";
  if (region.some((id) => board.tiles[id]!.level > own.level)) return "Önce evi çok olandan sat";
  return "";
}

export function canMortgage(board: TurkiyeBoard, tile: number): Verdict {
  if (board.tiles[tile]!.mortgaged) return "Zaten ipotekli";
  const region = regionTiles(tileRule(tile).region);
  if (region.some((id) => board.tiles[id]!.level > 0)) return "Önce bölgedeki evleri sat";
  return "";
}

export function canRedeem(board: TurkiyeBoard, tile: number): Verdict {
  const own = board.tiles[tile]!;
  return board.seats[own.owner]!.money < redeemCost(tile) ? "Paran yetmiyor" : "";
}

/** Which property moves the phase leaves open to this seat. */
export function propertyMoves(
  table: MinigameTable,
  board: TurkiyeBoard,
  mySeat: number,
): { build: boolean; redeem: boolean; raise: boolean } {
  const seat = board.seats[mySeat];
  if (!seat || seat.bankrupt) return { build: false, redeem: false, raise: false };
  const { phase } = board;
  const turn = table.turn === mySeat;
  const free = turn && (phase === "roll" || phase === "end");
  return {
    build: free,
    redeem: free || phase === "trade",
    raise:
      free ||
      phase === "trade" ||
      (turn && phase === "buy") ||
      (phase === "debt" && board.debt?.seat === mySeat),
  };
}

/** Everything this seat could still turn into cash: houses, then mortgages. */
export const raisable = (board: TurkiyeBoard, seat: number): number =>
  board.tiles.reduce(
    (sum, tile, id) =>
      tile.owner === seat
        ? sum + tile.level * houseRefund(id) + (tile.mortgaged ? 0 : mortgageValue(id))
        : sum,
    0,
  );

/** The full length of the running clock, for the time bar. */
export function clockSeconds(board: TurkiyeBoard, actor: number): number {
  const { seconds } = RULES;
  if (board.phase === "auction") {
    return board.auction && board.auction.bidder >= 0 ? seconds.auctionBid : seconds.auctionFirst;
  }
  const seat = board.seats[actor];
  return seat && (seat.away || !seat.online) ? seconds.auto : seconds.decision;
}
