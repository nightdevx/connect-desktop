// A made-up table for the headless previews and for nothing else.
import type { MinigameTable } from "@shared/minigames";
import type { TurkiyeBoard, TurkiyePhase, TurkiyeSeat } from "@shared/turkiye";
import { TURKIYE_RULES } from "@shared/turkiye-rules";

const NAMES = ["Sen", "Ece", "Mert", "Deniz", "Asya", "Kerem"];

const seat = (pawn: number, pos: number, money: number, more: Partial<TurkiyeSeat> = {}): TurkiyeSeat => ({
  pawn,
  team: 0,
  pos,
  money,
  stuck: false,
  freeCards: 0,
  bankrupt: false,
  left: false,
  away: false,
  online: true,
  vote: false,
  ready: false,
  worth: money,
  ...more,
});

/** Owner and level by tile id. */
const HELD: Record<number, [number, number, boolean?]> = {
  1: [0, 2], 3: [0, 2], 4: [0, 3], 5: [1, 0], 6: [1, 0], 7: [2, 0], 9: [1, 0, true],
  10: [0, 0], 12: [2, 1], 13: [2, 1], 15: [2, 5], 16: [1, 0], 19: [3, 0], 20: [3, 0],
  23: [0, 0], 27: [1, 0], 33: [3, 0], 35: [2, 0],
};

/** Sides for the seats of a sample with teams, in the order of their turns. */
export const seatTeams = (board: TurkiyeBoard): void =>
  board.seats.forEach((player, index) => {
    player.team = 1 + (index % 2);
  });

/** Gives a seat the first `count` places of the board. */
export function deal(board: TurkiyeBoard, owner: number, count: number): void {
  const places = TURKIYE_RULES.tiles.filter((tile) => tile.price > 0).map((tile) => tile.id);
  board.tiles.forEach((tile) => tile.owner === owner && Object.assign(tile, { owner: -1, level: 0, mortgaged: false }));
  places.slice(0, count).forEach((id, index) => {
    board.tiles[id] = { owner, level: 0, mortgaged: index % 7 === 6 };
  });
}

/** Fifteen places for one seat, two regions locked by houses among them. */
export function enrich(board: TurkiyeBoard, owner: number): void {
  for (const id of [1, 3, 4, 5, 6, 7, 9, 10, 12, 13, 17, 19, 20, 24, 28]) {
    board.tiles[id] = { ...board.tiles[id]!, owner };
  }
}

let lastOffer = 10;

/** The board after a move of the trade round, as the server would send it. */
export function tradeMove(old: TurkiyeBoard, seat: number, move: string): TurkiyeBoard {
  const board = structuredClone(old);
  const [kind, ...rest] = move.split(":");
  const list = (text: string) => (text ? text.split(",").map(Number) : []);
  const offers = board.trade!.offers;
  const drop = (gone: (offer: (typeof offers)[number]) => boolean) => {
    board.trade!.offers = offers.filter((offer) => !gone(offer));
  };
  const at = offers.find(({ id }) => id === Number(rest[0]));
  switch (kind) {
    case "offer": {
      const [to, give, giveMoney, want, wantMoney] = rest as [string, string, string, string, string];
      drop((offer) => offer.from === seat && offer.to === Number(to));
      board.trade!.offers.push({
        id: (lastOffer += 1),
        from: seat, to: Number(to), give: list(give), giveMoney: Number(giveMoney), want: list(want), wantMoney: Number(wantMoney),
      });
      board.seats[seat]!.ready = false;
      break;
    }
    case "accept": {
      if (!at) break;
      for (const id of at.give) board.tiles[id]!.owner = at.to;
      for (const id of at.want) board.tiles[id]!.owner = at.from;
      board.seats[at.from]!.money += at.wantMoney - at.giveMoney;
      board.seats[at.to]!.money += at.giveMoney - at.wantMoney;
      drop(({ give, want }) => [...give, ...want].some((id) => [...at.give, ...at.want].includes(id)));
      board.events.push({
        id: (board.events.at(-1)?.id ?? 0) + 1, kind: "trade", seat: at.to, other: at.from, tile: -1, from: -1, amount: 0, offer: at,
      });
      break;
    }
    case "reject":
    case "cancel":
      drop(({ id }) => id === at?.id);
      break;
    case "ready":
      board.seats[seat]!.ready = rest[0] === "1";
      break;
    case "sell":
      board.tiles[Number(rest[0])]!.level -= 1;
      break;
    default:
      break;
  }
  return board;
}

export function sampleBoard(phase: TurkiyePhase = "roll", seats = 4): TurkiyeBoard {
  const all = [
    seat(0, 14, 1240, { freeCards: 1, vote: true, worth: 2410 }),
    seat(1, 6, 860, { worth: 1740 }),
    seat(2, 25, 1510, { worth: 3120 }),
    seat(3, 31, 320, { online: false, worth: 1550 }),
    seat(4, 0, 90, { away: true, worth: 90 }),
    seat(5, 18, 0, { bankrupt: true, worth: 0 }),
  ].slice(0, seats);
  const voters = all.filter((player) => player.online && !player.bankrupt).length;
  return {
    phase,
    seats: all,
    tiles: TURKIYE_RULES.tiles.map((_, id) => ({
      owner: (HELD[id]?.[0] ?? -1) < seats ? (HELD[id]?.[0] ?? -1) : -1,
      level: HELD[id]?.[1] ?? 0,
      mortgaged: HELD[id]?.[2] ?? false,
    })),
    dice: [4, 3],
    doubles: 0,
    round: 7,
    roundLimit: 25,
    pot: 210,
    remainingMs: 42_000,
    paused: false,
    auction: phase === "auction" ? { tile: 24, bid: 140, bidder: 2, folded: [1, 3] } : null,
    debt: phase === "debt" ? { seat: 0, amount: 1480, creditor: 2 } : null,
    trade:
      phase === "trade"
        ? {
            offers: [
              { id: 1, from: 1, to: 0, give: [5, 6], giveMoney: 120, want: [10], wantMoney: 0 },
              { id: 2, from: 0, to: 3, give: [23], giveMoney: 0, want: [19, 20], wantMoney: 50 },
            ].filter(({ from, to }) => Math.max(from, to) < seats),
          }
        : null,
    tradeVote: { needed: Math.floor(voters / 2) + 1, open: true, pending: false },
    events: [],
  };
}

export function sampleTable(phase: TurkiyePhase = "roll", seats = 4): MinigameTable {
  return {
    id: "ornek",
    game: "turkiye",
    hostUserId: "u0",
    players: NAMES.slice(0, seats).map((username, index) => ({ userId: `u${index}`, username })),
    spectators: [],
    options: { handSize: 0, maxSeats: 6, mode: "hizli" },
    turn: 0,
    started: true,
    winner: phase === "over" ? 2 : null,
    draw: false,
    turkiye: sampleBoard(phase, seats),
    createdAt: "2026-12-24T18:00:00Z",
    updatedAt: "2026-12-24T18:30:00Z",
    rev: 1,
  };
}
