// Türkiye Turu: the wire shape of the board and the static shape of its rules.
//
// The server owns every rule, die, card and clock. The client draws `board` and
// animates `board.events`; it never works out an outcome of its own. Mirrors
// internal/minigame/turkiye_board.go.

/** How long a game lasts: `quickRounds`, `classicRoundCap`, or until one side is left. */
export type TurkiyeMode = "hizli" | "klasik" | "sinirsiz";
export type TurkiyeDeck = "sans" | "fon";
export type TurkiyeTileKind = "city" | "card" | "transport" | "utility" | "corner";
export type TurkiyeRegionId =
  | "dogu"
  | "guneydogu"
  | "karadeniz"
  | "ic"
  | "akdeniz"
  | "ege"
  | "marmara";

/** Static facts about one tile. Fields that do not apply are "" , 0 or []. */
export interface TurkiyeTileRule {
  id: number;
  kind: TurkiyeTileKind;
  name: string;
  region: TurkiyeRegionId | "";
  /** Licence-plate code, cities only. */
  plate: string;
  deck: TurkiyeDeck | "";
  prop: string;
  corner: "start" | "tea" | "festival" | "traffic" | "";
  price: number;
  /** Rent by level: bare, 1-4 houses, hotel. Cities only. */
  rent: number[];
}

export interface TurkiyeRules {
  tiles: TurkiyeTileRule[];
  regions: { id: TurkiyeRegionId; name: string; houseCost: number }[];
  cards: {
    id: string;
    deck: TurkiyeDeck;
    text: string;
    action:
      | "go"
      | "nearestTransport"
      | "gain"
      | "pay"
      | "collectEach"
      | "repairs"
      | "traffic"
      | "freeCard";
    amount: number;
    tile: number;
    hotelAmount: number;
  }[];
  startMoney: number;
  startBonus: number;
  trafficFee: number;
  fullRegionFactor: number;
  transportRent: number[];
  utilityFactor: number[];
  mortgagePercent: number;
  redeemExtraPercent: number;
  houseSellPercent: number;
  quickRounds: number;
  /** 0 means Klasik has no round limit. */
  classicRoundCap: number;
  auctionOpenPercent: number;
  auctionStep: number;
  seconds: {
    decision: number;
    auto: number;
    auctionFirst: number;
    auctionBid: number;
    tradeIdle: number;
    tradeLast: number;
    bootGrace: number;
  };
  timeoutsBeforeAway: number;
}

/**
 * What the table is waiting for.
 *
 *   roll     the turn's player: roll, or payout / freecard when stuck in Trafik
 *   buy      the turn's player: buy:<tile> or pass:<tile>
 *   auction  everyone: bid:<tile>:<amount> or fold:<tile>
 *   draw     the turn's player: draw (they click the deck)
 *   die      the turn's player: die (one die, for Baraj / Rüzgâr Santrali)
 *   debt     board.debt.seat: sell / mortgage, or bankrupt
 *   end      the turn's player: build / sell / mortgage / redeem, then end
 *   trade    everyone: offer, accept, reject, cancel, ready
 *   over     nobody
 */
export type TurkiyePhase =
  | "roll"
  | "buy"
  | "auction"
  | "draw"
  | "die"
  | "debt"
  | "end"
  | "trade"
  | "over";

/** Indexed like table.players. */
export interface TurkiyeSeat {
  /** The figure this player moves: index into TURKIYE_PAWNS. */
  pawn: number;
  /** The side they play for: an id of TURKIYE_TEAMS, 0 when everybody plays alone. */
  team: number;
  pos: number;
  money: number;
  /** Stuck in Trafik. */
  stuck: boolean;
  /** "Leave Trafik free" cards in hand. */
  freeCards: number;
  bankrupt: boolean;
  /** Walked away from the table. */
  left: boolean;
  /** Missed too many decisions; played automatically until `back`. */
  away: boolean;
  online: boolean;
  /** Wants a trade round. */
  vote: boolean;
  /** Has said "bitsin" in the open trade round. */
  ready: boolean;
  /** Cash + tiles (mortgaged at half) + houses at cost. */
  worth: number;
}

/** Indexed like TURKIYE_RULES.tiles. */
export interface TurkiyeTile {
  /** Seat, or -1. */
  owner: number;
  /** 0 bare, 1-4 houses, 5 hotel. */
  level: number;
  mortgaged: boolean;
}

export interface TurkiyeOffer {
  id: number;
  from: number;
  to: number;
  give: number[];
  giveMoney: number;
  want: number[];
  wantMoney: number;
}

export type TurkiyeEventKind =
  | "turn" // seat's turn begins; amount = round
  | "roll" // dice
  | "move" // from -> tile, forwards, stepping over every tile between
  | "jump" // from -> tile, straight there (Trafik)
  | "start" // amount collected for passing Yola Çık
  | "buy" // tile, amount
  | "auctionStart" // tile
  | "bid" // tile, amount
  | "auctionEnd" // seat (-1 unsold), tile, amount
  | "die" // dice[0], tile
  | "rent" // seat pays other; tile, amount
  | "card" // seat drew `card`; tile = where they stand
  | "gain" // seat receives amount from the bank
  | "pay" // seat pays amount to the bank or the festival pot
  | "collect" // seat receives amount from other
  | "pot" // seat takes the festival pot; amount
  | "stuck" // seat is stuck in Trafik
  | "free" // seat left Trafik; amount paid (0 with a card)
  | "build" // tile, amount; count
  | "sell" // tile, amount
  | "mortgage" // tile, amount
  | "redeem" // tile, amount
  | "tradeOpen"
  | "trade" // seat <-> other; offer
  | "tradeClose"
  | "debt" // seat owes amount to other (-1 bank)
  | "help" // seat gives a team-mate who is short, other, amount
  | "bankrupt" // seat, to other (-1 bank)
  | "left" // seat walked away
  | "over"; // seat won, -1 draw

export interface TurkiyeEvent {
  /** Rises by one per event for the life of the table. */
  id: number;
  kind: TurkiyeEventKind;
  /** -1 when the event has none. The same goes for other, tile and from. */
  seat: number;
  other: number;
  tile: number;
  from: number;
  amount: number;
  dice?: number[];
  /** Card id, for "card". */
  card?: string;
  offer?: TurkiyeOffer;
  /** Houses of one "build" event; 1 when left out. */
  count?: number;
}

export interface TurkiyeBoard {
  phase: TurkiyePhase;
  seats: TurkiyeSeat[];
  tiles: TurkiyeTile[];
  /** Last two-dice roll, [] before the first. */
  dice: number[];
  /** Doubles thrown in a row this turn. */
  doubles: number;
  round: number;
  /** 0 when the game has no round limit. */
  roundLimit: number;
  /** Festival pot. */
  pot: number;
  /** Time left for the current decision when this was sent; 0 when none runs. */
  remainingMs: number;
  /** Everybody is offline: the game waits. */
  paused: boolean;
  /** The next bid is `bid` and a step at least; until somebody bids, `bid` is a
   *  step below the opening price and `bidder` -1. `folded` holds who may not bid
   *  any more: whoever did not buy the place is in there from the start, as the
   *  first. */
  auction: { tile: number; bid: number; bidder: number; folded: number[] } | null;
  debt: { seat: number; amount: number; creditor: number } | null;
  trade: { offers: TurkiyeOffer[] } | null;
  /** The trade button: votes needed now, and whether it can be pressed. */
  tradeVote: { needed: number; open: boolean; pending: boolean };
  /** The newest events, oldest first. A client that fell behind the first id
   *  shown here skips the animation and draws the board as it is. */
  events: TurkiyeEvent[];
}

/** Moves, spelled the way the server parses them. */
export const turkiyeMove = {
  roll: () => "roll",
  payout: () => "payout",
  freeCard: () => "freecard",
  buy: (tile: number) => `buy:${tile}`,
  pass: (tile: number) => `pass:${tile}`,
  bid: (tile: number, amount: number) => `bid:${tile}:${amount}`,
  fold: (tile: number) => `fold:${tile}`,
  draw: () => "draw",
  die: () => "die",
  build: (tile: number) => `build:${tile}`,
  /** This many in the tile's region, spread evenly; all of them or none. */
  houses: (tile: number, count: number) => `houses:${tile}:${count}`,
  sell: (tile: number) => `sell:${tile}`,
  mortgage: (tile: number) => `mortgage:${tile}`,
  redeem: (tile: number) => `redeem:${tile}`,
  bankrupt: () => "bankrupt",
  /** Gives a team-mate in debt what they are short of. */
  help: () => "help",
  end: () => "end",
  back: () => "back",
  vote: (on: boolean) => `vote:${on ? 1 : 0}`,
  ready: (on: boolean) => `ready:${on ? 1 : 0}`,
  offer: (
    to: number,
    give: number[],
    giveMoney: number,
    want: number[],
    wantMoney: number,
  ) => `offer:${to}:${give.join(",")}:${giveMoney}:${want.join(",")}:${wantMoney}`,
  accept: (offer: number) => `accept:${offer}`,
  reject: (offer: number) => `reject:${offer}`,
  cancel: (offer: number) => `cancel:${offer}`,
} as const;

/** The characters to choose from. What a player owns has the colour of theirs. */
export const TURKIYE_PAWNS = [
  { id: "patron", name: "Patron", color: "#d8343f" },
  { id: "muteahhit", name: "Müteahhit", color: "#2467d6" },
  { id: "esnaf", name: "Esnaf", color: "#e08a00" },
  { id: "girisimci", name: "Girişimci", color: "#7443c8" },
  { id: "emlakci", name: "Emlakçı", color: "#0d8f83" },
  { id: "mudur", name: "Genel müdür", color: "#3a4250" },
  { id: "kurye", name: "Kurye", color: "#4caf2f" },
  { id: "ejderha", name: "Ejderha", color: "#cf4b97" },
] as const;

/** The two sides of a game with teams. A colour always means a pawn and what it
 *  owns, so a team is told by its emblem and its name, never by a colour. */
export const TURKIYE_TEAMS = [
  { id: 1, name: "Ay" },
  { id: 2, name: "Yıldız" },
] as const;

/** Whether two seats are the same player or play on the same team. Team-mates
 *  pay each other no rent, and what they own counts together. */
export function sameSide(seats: readonly { team: number }[], one: number, other: number): boolean {
  if (one < 0 || other < 0) return false;
  return one === other || (seats[one]!.team > 0 && seats[one]!.team === seats[other]?.team);
}

/** Why a table may not start with these teams, or "". Mirrors the server. */
export function teamsRefusal(teams: readonly number[]): string {
  const [ay, yildiz] = TURKIYE_TEAMS.map(({ id }) => teams.filter((team) => team === id).length);
  return ay! > 0 && yildiz! > 0 && Math.abs(ay! - yildiz!) <= 1
    ? ""
    : "Takımlar dengeli değil. Aralarında en çok bir kişi fark olabilir.";
}

/** One flat colour per region, for the tile strip, the map and the cards. */
export const TURKIYE_REGION_COLORS: Record<TurkiyeRegionId, string> = {
  dogu: "#8b7fd6",
  guneydogu: "#e2703a",
  karadeniz: "#1f9d6b",
  ic: "#d9a514",
  akdeniz: "#e85d75",
  ege: "#2f8fdc",
  marmara: "#c23f8f",
};
