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
    auction: phase === "auction" ? { tile: 24, bid: 140, bidder: 2, folded: [1] } : null,
    debt: phase === "debt" ? { seat: 0, amount: 1480, creditor: 2 } : null,
    trade:
      phase === "trade"
        ? {
            offers: [
              { id: 1, from: 1, to: 0, give: [5, 6], giveMoney: 120, want: [10], wantMoney: 0 },
              { id: 2, from: 0, to: 3, give: [23], giveMoney: 0, want: [19, 20], wantMoney: 50 },
            ],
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
