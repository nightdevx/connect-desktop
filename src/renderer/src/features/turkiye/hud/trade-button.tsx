import type { TurkiyePanelProps } from "../contract";
import { turkiyeMove } from "@shared/turkiye";

import { Icon } from "./icons";
import { Button } from "./parts";

export function TradeButton({ board, mySeat, busy, act }: TurkiyePanelProps) {
  const me = board.seats[mySeat];
  if (!me || me.bankrupt || board.phase === "trade" || board.phase === "over") return null;

  const { needed, open, pending } = board.tradeVote;
  if (pending) {
    return (
      <p className="tth-ask-pending tth-paper" role="status">
        <Icon name="swap" />
        Bu sıra bitince takas açılacak
      </p>
    );
  }
  const votes = board.seats.filter((seat) => seat.vote && seat.online && !seat.bankrupt).length;
  const mine = open && me.vote;
  const text = mine ? "İsteği geri al" : "Takas iste";
  const last = board.roundLimit > 0 && board.round >= board.roundLimit;
  return (
    <Button
      className={mine ? "is-voted" : ""}
      off={busy || !open}
      reason={open ? "" : last ? "Son turda takas yok" : "Yeni yapıldı, bir tur bekle"}
      label={open ? `${text}, ${votes} oy var, ${needed} oy gerekli` : undefined}
      onPress={() => act(turkiyeMove.vote(!me.vote))}
    >
      <Icon name="swap" />
      {text}
      {open && (
        <b>
          {votes} / {needed}
        </b>
      )}
    </Button>
  );
}
