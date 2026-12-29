import type { MinigameTable } from "@shared/minigames";
import type {
  TurkiyeBoard,
  TurkiyeRegionId,
  TurkiyeTileRule,
} from "@shared/turkiye";
import { sameSide, turkiyeMove } from "@shared/turkiye";
import { TURKIYE_RULES } from "@shared/turkiye-rules";

const RULES = TURKIYE_RULES;

/** Shares of a card's height that show when another lies over it, and pixels between piles. */
const PILE = { loose: 0.42, tight: 0.36, gap: 14, gapTight: 10, smallest: 0.75, shared: 3, rackGap: 16, rackSmallest: 0.6 };
/** Where the piles have a place of their own no card has to cover another, and one
 *  stays this many pixels wide: it is there to be read and pressed. */
const SPREAD = { most: 1.08, least: 44 };

export const money = (amount: number): string => `₺${amount.toLocaleString("tr-TR")}`;

export const tileRule = (tile: number): TurkiyeTileRule => RULES.tiles[tile]!;

export const nameOf = (table: MinigameTable, mySeat: number, seat: number): string =>
  seat === mySeat ? "Sen" : (table.players[seat]?.username ?? "Oyuncu");

export const regionOf = (id: TurkiyeRegionId | "") =>
  RULES.regions.find((region) => region.id === id);

export const regionTiles = (id: TurkiyeRegionId | ""): number[] =>
  id === "" ? [] : RULES.tiles.filter((tile) => tile.region === id).map((tile) => tile.id);

export const levelName = (level: number): string =>
  level === 0 ? "Evsiz" : level === 5 ? "Otel" : `${level} ev`;

/** The owner's side holds the whole region of this city. */
export const ownsRegion = (board: TurkiyeBoard, tile: number): boolean => {
  const { owner } = board.tiles[tile]!;
  const region = regionTiles(tileRule(tile).region);
  return region.length > 0 && region.every((id) => sameSide(board.seats, board.tiles[id]!.owner, owner));
};

/** How many tiles of one kind (transport, utility) a seat's side owns. A
 *  mortgaged one collects nothing but still counts. */
export const heldOfKind = (board: TurkiyeBoard, kind: string, seat: number): number =>
  RULES.tiles.filter((tile) => {
    return tile.kind === kind && sameSide(board.seats, board.tiles[tile.id]!.owner, seat);
  }).length;

/** What a team has altogether. */
export const sideWorth = (board: TurkiyeBoard, team: number): number =>
  board.seats.reduce((sum, seat) => sum + (seat.team === team ? seat.worth : 0), 0);

/** What a player holds, by region in board order, then transport, then energy.
 *  `full`: their side has all of it. */
export function placesOf(board: TurkiyeBoard, seat: number) {
  const groups = [
    ...RULES.regions.map(({ id, name }) => ({ id, name, all: regionTiles(id) })),
    ...(["transport", "utility"] as const).map((kind) => ({
      id: kind,
      name: kind === "transport" ? "Ulaşım" : "Enerji",
      all: RULES.tiles.filter((tile) => tile.kind === kind).map((tile) => tile.id),
    })),
  ];
  return groups
    .map(({ all, ...group }) => ({
      ...group,
      size: all.length,
      tiles: all.filter((id) => board.tiles[id]!.owner === seat),
      full: all.every((id) => sameSide(board.seats, board.tiles[id]!.owner, seat)),
    }))
    .filter(({ tiles }) => tiles.length > 0);
}

/** A pile for every region. As long as they do not fit side by side, the smallest
 *  two neighbours that are not complete become one. */
function pilesOf(groups: ReturnType<typeof placesOf>, card: number, room: number) {
  let piles = groups;
  while (piles.length * (card + PILE.gapTight) > room + PILE.gapTight) {
    const sums = piles.slice(1).map((group, i) =>
      group.full || piles[i].full ? Infinity : piles[i].tiles.length + group.tiles.length,
    );
    const least = Math.min(...sums);
    if (least > PILE.shared) break;
    const at = sums.indexOf(least);
    const [one, other] = piles.slice(at, at + 2);
    const both = { ...one, name: `${one.name}, ${other.name}`, tiles: [...one.tiles, ...other.tiles] };
    piles = [...piles.slice(0, at), both, ...piles.slice(at + 2)];
  }
  return piles;
}

/** How the piles fit into their corner: first the cards overlap more, then
 *  everything gets smaller. `step` is how much of a covered card shows. */
function fitPlaces(
  piles: readonly number[],
  card: { w: number; h: number },
  room: { w: number; h: number },
  most: number,
): { step: number; gap: number; scale: number } {
  // Nothing measured yet.
  if (card.w === 0 || room.w === 0) return { step: 0, gap: PILE.gap, scale: 1 };
  const covered = Math.max(...piles) - 1;
  const [loose, tight] = [card.h * most, card.h * PILE.tight];
  const across = (gap: number): number => piles.length * card.w + (piles.length - 1) * gap;
  const scale = Math.max(
    PILE.smallest,
    Math.min(1, room.h / (card.h + covered * tight), room.w / across(PILE.gapTight)),
  );
  return {
    scale,
    step: covered === 0 ? card.h : Math.min(loose, Math.max(tight, (room.h / scale - card.h) / covered)),
    gap: Math.min(
      PILE.gap,
      Math.max(PILE.gapTight, (room.w / scale - piles.length * card.w) / Math.max(1, piles.length - 1)),
    ),
  };
}

/** My own places in their corner: piles side by side as long as they fit, and
 *  after that a rack, the heads alone with one region under the other. Only what
 *  the smallest rack has no room for scrolls sideways. `spread`: they have a
 *  place of their own. */
export function layPlaces(
  groups: ReturnType<typeof placesOf>,
  card: { w: number; h: number },
  room: { w: number; h: number },
  spread = false,
): { piles: typeof groups; rack: boolean; step: number; gap: number; scale: number } {
  const piles = pilesOf(groups, card.w, room.w);
  const fit = fitPlaces(piles.map(({ tiles }) => tiles.length), card, room, spread ? SPREAD.most : PILE.loose);
  const across = (columns: number, gap: number): number => columns * card.w + (columns - 1) * gap;
  const covered = Math.max(0, ...piles.map(({ tiles }) => tiles.length - 1));
  const fits =
    across(piles.length, fit.gap) * fit.scale <= room.w + 0.5 &&
    (card.h + covered * fit.step) * fit.scale <= room.h + 0.5;
  if (card.w === 0 || fits) return { piles, rack: false, ...fit };

  const head = card.h * PILE.tight;
  const columns = (tall: number): number => {
    let [count, used] = [0, Infinity];
    for (const { tiles } of groups) {
      const more = tiles.length * head;
      if (used + PILE.rackGap + more > tall) [count, used] = [count + 1, more];
      else used += PILE.rackGap + more;
    }
    return count;
  };
  const smallest = spread ? Math.max(PILE.rackSmallest, SPREAD.least / card.w) : PILE.rackSmallest;
  let scale = 1;
  while (scale > smallest && across(columns(room.h / scale), PILE.gap) > room.w / scale) scale -= 0.02;
  // The tallest one is never cut.
  const tallest = Math.max(...groups.map(({ tiles }) => tiles.length)) * head;
  scale = Math.min(Math.max(scale, smallest), room.h / tallest);
  return { piles: groups, rack: true, step: head, gap: PILE.gap, scale };
}

/** Where a piece has come to last, as far as the board is shown. A board that
 *  came without its events says it by whose turn it is. */
export function arrivalOf(board: TurkiyeBoard, turn: number): { seat: number; tile: number } | null {
  const last = board.events.filter(({ kind }) => kind === "move" || kind === "jump").at(-1);
  if (last) return { seat: last.seat, tile: last.tile };
  const seat = board.seats[turn];
  // Before the first roll everybody stands on Yola Çık, and nobody has come there.
  if (!seat || (seat.pos === 0 && board.round <= 1)) return null;
  return { seat: turn, tile: seat.pos };
}

/** The team-mate `seat` can pay for right now, and what is missing. */
export function helpNeeded(board: TurkiyeBoard, seat: number): { seat: number; amount: number } | null {
  const { debt } = board;
  const me = board.seats[seat];
  if (board.phase !== "debt" || !debt || !me || me.bankrupt || debt.seat === seat) return null;
  if (!sameSide(board.seats, seat, debt.seat)) return null;
  return { seat: debt.seat, amount: Math.max(0, debt.amount - board.seats[debt.seat]!.money) };
}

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

/** `seat` pays: in a team that need not be the owner. */
export function canBuild(board: TurkiyeBoard, tile: number, seat = board.tiles[tile]!.owner): Verdict {
  const own = board.tiles[tile]!;
  const region = regionTiles(tileRule(tile).region);
  if (!ownsRegion(board, tile) || !sameSide(board.seats, own.owner, seat)) return "Önce bölgeyi tamamla";
  if (region.some((id) => board.tiles[id]!.mortgaged)) return "Bölgede ipotekli şehir var";
  if (own.level >= 5) return "Otel zaten var";
  if (region.some((id) => board.tiles[id]!.level < own.level)) return "Önce diğer şehirlere dik";
  if (board.seats[seat]!.money < houseCost(tile)) return "Paran yetmiyor";
  return "";
}

/** The most houses this seat can put up in the tile's region now; 0 when it may
 *  not build there at all. */
export function mostHouses(board: TurkiyeBoard, tile: number, seat: number): number {
  const region = regionTiles(tileRule(tile).region);
  if (!ownsRegion(board, tile) || !sameSide(board.seats, board.tiles[tile]!.owner, seat)) return 0;
  if (region.some((id) => board.tiles[id]!.mortgaged)) return 0;
  const room = region.reduce((sum, id) => sum + 5 - board.tiles[id]!.level, 0);
  return Math.min(room, Math.floor(Math.max(0, board.seats[seat]!.money) / houseCost(tile)));
}

/** The levels of the region's cities after `count` more houses, as the server
 *  spreads them (buildMany): always to the city with the fewest; among equals the
 *  tile itself comes first and then the region's last one. */
export function spreadHouses(board: TurkiyeBoard, tile: number, count: number): { tile: number; from: number; to: number }[] {
  const cities = regionTiles(tileRule(tile).region).map((id) => {
    const { level } = board.tiles[id]!;
    return { tile: id, from: level, to: level };
  });
  for (let i = 0; i < count; i += 1) {
    const fewest = Math.min(...cities.map(({ to }) => to));
    const lowest = cities.filter(({ to }) => to === fewest);
    (lowest.find((city) => city.tile === tile) ?? lowest.at(-1)!).to += 1;
  }
  return cities;
}

/** Selling and mortgaging look at the owner's own cities of the region only. */
const ownInRegion = (board: TurkiyeBoard, tile: number): number[] =>
  regionTiles(tileRule(tile).region).filter((id) => board.tiles[id]!.owner === board.tiles[tile]!.owner);

export function canSell(board: TurkiyeBoard, tile: number): Verdict {
  const own = board.tiles[tile]!;
  const region = ownInRegion(board, tile);
  if (own.level === 0) return "Burada ev yok";
  if (region.some((id) => board.tiles[id]!.level > own.level)) return "Önce evi çok olandan sat";
  return "";
}

export function canMortgage(board: TurkiyeBoard, tile: number): Verdict {
  if (board.tiles[tile]!.mortgaged) return "Zaten ipotekli";
  const region = ownInRegion(board, tile);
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

/** The one button a place offers for cash: sell a house, mortgage, or buy the
 *  mortgage back. Null when the phase leaves it closed. */
export function cashAction(
  board: TurkiyeBoard,
  tile: number,
  moves: { redeem: boolean; raise: boolean },
): { label: string; amount: string; verdict: Verdict; move: string } | null {
  const { level, mortgaged } = board.tiles[tile]!;
  if (mortgaged) {
    return moves.redeem
      ? {
          label: "İpoteği kaldır",
          amount: money(redeemCost(tile)),
          verdict: canRedeem(board, tile),
          move: turkiyeMove.redeem(tile),
        }
      : null;
  }
  if (!moves.raise) return null;
  return level > 0
    ? {
        label: level === 5 ? "Otel sat" : "Ev sat",
        amount: `+${money(houseRefund(tile))}`,
        verdict: canSell(board, tile),
        move: turkiyeMove.sell(tile),
      }
    : {
        label: "İpotek et",
        amount: `+${money(mortgageValue(tile))}`,
        verdict: canMortgage(board, tile),
        move: turkiyeMove.mortgage(tile),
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
