// Turns the server's boards into a paced story: each event is played once, and
// the numbers on screen change when its piece arrives, not when the frame does.
// No React and no DOM, so scripts/check-turkiye.cjs runs it as it is.

import type { TurkiyeBoard, TurkiyeEvent, TurkiyeEventKind } from "@shared/turkiye";

export interface PlaybackHooks {
  play: (event: TurkiyeEvent) => Promise<void>;
  /** Finishes whatever `play` is doing. */
  skip: () => void;
  /** The board to draw now; settled once it is the live one and nothing plays. */
  show: (board: TurkiyeBoard, settled: boolean) => void;
  /** The same board for the pieces; never called in the middle of a `play`. */
  place: (board: TurkiyeBoard) => void;
  reveal: (card: { card: string; seat: number } | null) => void;
  /** Nobody is looking: do not animate. */
  hidden: () => boolean;
}

export interface Playback {
  push: (board: TurkiyeBoard) => void;
  /** Drops what is left to play and shows the live board. */
  jump: () => void;
  /** The next board is drawn as it is (the socket was lost in between). */
  resync: () => void;
  dismissCard: () => void;
  dispose: () => void;
}

const INSTANT: ReadonlySet<TurkiyeEventKind> = new Set<TurkiyeEventKind>(["bid", "turn", "debt"]);
const TILE_COUNT = 36;

const isDouble = ({ dice }: TurkiyeEvent): boolean => dice?.length === 2 && dice[0] === dice[1];

/** About how long the scene takes, only to tell a backlog too long to sit through. */
export function eventCost(event: TurkiyeEvent): number {
  if (INSTANT.has(event.kind)) return 0;
  if (event.kind === "roll") return isDouble(event) ? 2400 : 1200;
  if (event.kind === "move") return 200 + 220 * ((event.tile - event.from + TILE_COUNT) % TILE_COUNT);
  if (event.kind === "card") return 3000;
  return 600;
}

/** `board` with one event done to it. */
export function applyEvent(board: TurkiyeBoard, event: TurkiyeEvent): TurkiyeBoard {
  const seats = board.seats.map((seat) => ({ ...seat }));
  const tiles = board.tiles.map((tile) => ({ ...tile }));
  const next: TurkiyeBoard = { ...board, seats, tiles, events: [...board.events, event] };
  const seat = seats[event.seat];
  const other = seats[event.other];
  const tile = tiles[event.tile];
  const money = (who: typeof seat, amount: number): void => {
    if (who) who.money += amount;
  };

  switch (event.kind) {
    case "turn":
      next.round = event.amount;
      next.doubles = 0;
      break;
    case "roll":
      next.dice = event.dice ?? next.dice;
      next.doubles = isDouble(event) ? next.doubles + 1 : 0;
      break;
    case "move":
    case "jump":
      if (seat) seat.pos = event.tile;
      break;
    case "start":
    case "gain":
      money(seat, event.amount);
      break;
    // Fines and the Trafik fee go to the festival pot; the bank gets the rest.
    case "pay":
      money(seat, -event.amount);
      next.pot += event.amount;
      break;
    case "buy":
    case "auctionEnd":
      if (seat && tile) {
        tile.owner = event.seat;
        money(seat, -event.amount);
      }
      break;
    case "rent":
      money(seat, -event.amount);
      money(other, event.amount);
      break;
    case "help":
      money(seat, -event.amount);
      money(other, event.amount);
      break;
    case "collect":
      money(seat, event.amount);
      money(other, -event.amount);
      break;
    case "pot":
      money(seat, event.amount);
      next.pot = 0;
      break;
    case "stuck":
      if (seat) seat.stuck = true;
      break;
    case "free":
      if (seat) seat.stuck = false;
      money(seat, -event.amount);
      next.pot += event.amount;
      break;
    case "build":
    case "sell":
      if (tile) tile.level += event.kind === "build" ? (event.count ?? 1) : -1;
      money(seat, event.kind === "build" ? -event.amount : event.amount);
      break;
    case "mortgage":
    case "redeem":
      if (tile) tile.mortgaged = event.kind === "mortgage";
      money(seat, event.kind === "mortgage" ? event.amount : -event.amount);
      break;
    case "trade": {
      const offer = event.offer;
      if (!offer) break;
      for (const id of offer.give) if (tiles[id]) tiles[id].owner = offer.to;
      for (const id of offer.want) if (tiles[id]) tiles[id].owner = offer.from;
      money(seats[offer.from], offer.wantMoney - offer.giveMoney);
      money(seats[offer.to], offer.giveMoney - offer.wantMoney);
      break;
    }
    case "bankrupt":
    case "left":
      if (seat) {
        seat[event.kind] = true;
        seat.money = 0;
      }
      money(other, event.amount);
      for (const held of tiles) {
        if (held.owner === event.seat) {
          held.owner = event.other;
          held.level = 0;
        }
      }
      break;
    default:
      break;
  }
  return next;
}

/** The shown board under a newer live one: what events move stays as shown,
 *  the rest (clock, presence, votes) is already true. */
function under(shown: TurkiyeBoard, live: TurkiyeBoard): TurkiyeBoard {
  return {
    ...live,
    phase: shown.phase,
    auction: shown.auction,
    debt: shown.debt,
    trade: shown.trade,
    dice: shown.dice,
    doubles: shown.doubles,
    round: shown.round,
    pot: shown.pot,
    // The feed and whose turn it is are read from these: no news before its time.
    events: shown.events,
    tiles: shown.tiles,
    seats: live.seats.map((seat, index) => {
      const held = shown.seats[index];
      if (!held) return seat;
      const { pos, money, stuck, freeCards, bankrupt, left, worth } = held;
      return { ...seat, pos, money, stuck, freeCards, bankrupt, left, worth };
    }),
  };
}

export function createPlayback(
  hooks: PlaybackHooks,
  limits: { stallMs: number; cardMs: number; backlogMs: number } = {
    stallMs: 8000,
    // Only a net: the card itself says when it has been read (card-reveal.tsx).
    cardMs: 16_000,
    backlogMs: 12_000,
  },
): Playback {
  let live: TurkiyeBoard | null = null;
  let shown: TurkiyeBoard | null = null;
  /** The newest event id queued or skipped. */
  let seen = 0;
  let queue: TurkiyeEvent[] = [];
  let playing: TurkiyeEvent | null = null;
  let running = false;
  let skipNext = false;
  /** Rises when the running loop must give up. */
  let generation = 0;
  let dismiss: (() => void) | null = null;

  const publish = (settled: boolean, place = true): void => {
    if (!shown) return;
    hooks.show(shown, settled);
    if (place) hooks.place(shown);
  };

  const abort = (): void => {
    const wasRunning = running;
    generation += 1;
    queue = [];
    playing = null;
    running = false;
    dismiss?.();
    if (wasRunning) {
      hooks.reveal(null);
      hooks.skip();
    }
  };

  const start = (event: TurkiyeEvent): Promise<void> => {
    try {
      return hooks.play(event).catch(() => undefined);
    } catch {
      return Promise.resolve();
    }
  };

  /** Resolves with `done`, or after `ms`; `expired` runs in the second case. */
  const within = (done: Promise<void>, ms: number, expired?: () => void): Promise<void> =>
    new Promise((resolve) => {
      const timer = setTimeout(() => {
        expired?.();
        resolve();
      }, ms);
      void done.then(() => {
        clearTimeout(timer);
        resolve();
      });
    });

  const run = async (): Promise<void> => {
    running = true;
    const mine = generation;
    for (let event = queue.shift(); event; event = queue.shift()) {
      if (INSTANT.has(event.kind)) {
        void start(event);
        if (shown) shown = applyEvent(shown, event);
        continue;
      }
      playing = event;
      publish(false);
      await within(start(event), limits.stallMs, () => {
        if (mine === generation) hooks.skip();
      });
      if (mine !== generation) return;
      if (event.kind === "card" && event.card) {
        hooks.reveal({ card: event.card, seat: event.seat });
        await within(
          new Promise<void>((resolve) => {
            dismiss = resolve;
          }),
          limits.cardMs,
        );
        if (mine !== generation) return;
        dismiss = null;
        hooks.reveal(null);
      }
      if (shown) shown = applyEvent(shown, event);
      playing = null;
    }
    running = false;
    shown = live;
    publish(true);
  };

  const jump = (): void => {
    if (!running) return;
    abort();
    shown = live;
    publish(true);
  };

  return {
    push(board) {
      live = board;
      const last = board.events.at(-1)?.id;
      const fresh = board.events.filter((event) => event.id > seen);
      const waiting = [...(playing ? [playing] : []), ...queue, ...fresh];
      const skipIt =
        !shown ||
        skipNext ||
        hooks.hidden() ||
        // Ids that went backwards, or a hole the newest events no longer cover.
        (last !== undefined && last < seen) ||
        (fresh.length > 0 && fresh[0].id > seen + 1) ||
        waiting.reduce((sum, event) => sum + eventCost(event), 0) > limits.backlogMs;
      skipNext = false;
      seen = last ?? seen;

      if (skipIt) {
        abort();
        shown = board;
        publish(true);
        return;
      }
      queue.push(...fresh);
      if (!running && fresh.length === 0) {
        shown = board;
        publish(true);
        return;
      }
      shown = under(shown as TurkiyeBoard, board);
      if (running) publish(false, false);
      else void run();
    },
    jump,
    resync() {
      skipNext = true;
    },
    dismissCard() {
      dismiss?.();
    },
    dispose() {
      generation += 1;
      queue = [];
      dismiss?.();
    },
  };
}
