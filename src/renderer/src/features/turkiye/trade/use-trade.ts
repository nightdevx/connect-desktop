// The trade round from one player's chair: who they trade with, and what lies on
// the table between the two. That is one offer at a time: whoever changes it
// sends it back, and the other one answers.
import { useState } from "react";

import type { TurkiyeOffer } from "@shared/turkiye";
import type { TurkiyePanelProps } from "../contract";
import {
  type Draft,
  EMPTY_DRAFT,
  cleanDraft,
  dealBetween,
  houseLocked,
  inGame,
  isEmpty,
  seenFrom,
} from "./trade-logic";

export interface Trade {
  /** Everybody else who still plays. */
  others: number[];
  /** Who the trade is with, -1 while there is nobody. */
  partner: number;
  choose: (seat: number) => void;
  /** The newest open offer between the viewer and somebody else. */
  dealWith: (seat: number) => TurkiyeOffer | null;
  /** The offer in the trays, or null while the viewer writes one. */
  deal: TurkiyeOffer | null;
  /** What lies in the trays, from the viewer's chair. */
  draft: Draft;
  /** The open offer that lies under what the viewer writes. */
  under: TurkiyeOffer | null;
  /** The viewer's offer was not taken: it lies in the trays again. */
  returned: boolean;
  /** How a place can take part; null when it cannot, whoever has it. */
  part: (tile: number) => "in" | "add" | "locked" | null;
  /** Puts a place in or takes it out, with its owner as the partner. */
  toggle: (tile: number) => void;
  setCash: (side: "give" | "want", amount: number) => void;
  /** Starts writing from the offer in the trays. */
  rewrite: () => void;
  /** Lets the viewer's own writing go. */
  drop: () => void;
}

/** What the viewer writes for one partner, and their newest offer to them at that
 *  time: once there is a newer one, this has been sent. It stays all the same, so
 *  that an offer nobody took lies there to be changed. */
type Written = Draft & { after: number };

const NOTHING_WRITTEN: Readonly<Record<number, Written>> = {};
const NOTHING_SENT: Readonly<Record<number, number>> = {};

const without = <T,>(record: Readonly<Record<number, T>>, seat: number): Record<number, T> =>
  Object.fromEntries(Object.entries(record).filter(([key]) => Number(key) !== seat));

/** Null outside a trade round and for whoever only watches it. */
export function useTrade({
  table,
  board,
  mySeat,
}: Pick<TurkiyePanelProps, "table" | "board" | "mySeat">): Trade | null {
  const [chosen, setChosen] = useState(-1);
  const [written, setWritten] = useState(NOTHING_WRITTEN);
  /** The viewer's newest offer to every other seat, open or not. */
  const [sent, setSent] = useState(NOTHING_SENT);

  if (board.phase !== "trade" || !inGame(table, board, mySeat)) {
    if (chosen !== -1) setChosen(-1);
    if (written !== NOTHING_WRITTEN) setWritten(NOTHING_WRITTEN);
    if (sent !== NOTHING_SENT) setSent(NOTHING_SENT);
    return null;
  }

  const offers = board.trade?.offers ?? [];
  const newest = (seat: number): number => sent[seat] ?? 0;
  const fresh = offers.filter(({ id, from, to }) => from === mySeat && id > newest(to));
  if (fresh.length > 0) setSent({ ...sent, ...Object.fromEntries(fresh.map(({ id, to }) => [to, id])) });

  const others = board.seats.map((_, seat) => seat).filter((seat) => seat !== mySeat && inGame(table, board, seat));
  const here = (seat: number): boolean => others.includes(seat) && board.seats[seat]!.online;
  const dealWith = (seat: number): TurkiyeOffer | null => dealBetween(offers, mySeat, seat);
  // Whoever touched nothing yet is shown the offer they were made.
  const asking = offers.filter(({ to, from }) => to === mySeat && others.includes(from)).at(-1)?.from;
  const partner =
    here(chosen) || (others.includes(chosen) && dealWith(chosen)) ? chosen : (asking ?? others.find(here) ?? -1);

  const wasSent = (seat: number): boolean => !!written[seat] && newest(seat) > written[seat].after;
  /** What the viewer writes for `seat`; null while an offer as it was made lies there. */
  const writing = (seat: number): Draft | null => {
    const mine = written[seat];
    if (!mine || (wasSent(seat) && (dealWith(seat)?.id ?? 0) >= newest(seat))) return null;
    return cleanDraft(board, mySeat, seat, mine);
  };
  const trays = (seat: number): Draft => {
    const deal = dealWith(seat);
    return writing(seat) ?? (deal ? seenFrom(deal, mySeat) : EMPTY_DRAFT);
  };

  // The places changed hands: that one is done with, money and all.
  const used = written[partner];
  if (used && used.give.length + used.want.length > 0) {
    const { give, want } = cleanDraft(board, mySeat, partner, used);
    if (give.length + want.length === 0) setWritten(without(written, partner));
  }

  const draft = trays(partner);
  const newestDeal = dealWith(partner);
  const isWriting = writing(partner) !== null || newestDeal === null;

  const write = (seat: number, next: Draft): void => {
    setChosen(seat);
    // Empty trays with nothing under them are nobody's writing.
    setWritten(
      isEmpty(next) && !dealWith(seat)
        ? without(written, seat)
        : { ...written, [seat]: { ...next, after: newest(seat) } },
    );
  };
  /** Whose trays a place goes to: its owner's, or the partner's for one's own. */
  const chairOf = (tile: number): number => {
    const owner = board.tiles[tile]?.owner ?? -1;
    return owner === mySeat ? partner : owner;
  };
  const isIn = (chair: number, tile: number): boolean => {
    const { give, want } = trays(chair);
    return give.includes(tile) || want.includes(tile);
  };

  return {
    others,
    partner,
    choose: setChosen,
    dealWith,
    deal: isWriting ? null : newestDeal,
    draft,
    under: isWriting ? newestDeal : null,
    returned: isWriting && wasSent(partner),
    part: (tile) => {
      const chair = chairOf(tile);
      if (!others.includes(chair)) return null;
      if (chair === partner && isIn(chair, tile)) return "in";
      if (!here(chair)) return null;
      return houseLocked(board, tile) ? "locked" : "add";
    },
    toggle: (tile) => {
      const chair = chairOf(tile);
      const side = board.tiles[tile]?.owner === mySeat ? "give" : "want";
      const now = trays(chair);
      const rest = now[side].filter((id) => id !== tile);
      // A place is taken out of the trays one sees; in those of another player it
      // stays, and they come to the front.
      const out = chair === partner && now[side].includes(tile);
      write(chair, { ...now, [side]: out ? rest : [...rest, tile] });
    },
    setCash: (side, amount) => write(partner, { ...draft, [side === "give" ? "giveMoney" : "wantMoney"]: amount }),
    rewrite: () => write(partner, draft),
    drop: () => {
      setChosen(partner);
      setWritten(without(written, partner));
    },
  };
}
