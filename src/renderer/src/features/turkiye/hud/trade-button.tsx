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
        Tur bitince takas açılacak
      </p>
    );
  }
  const votes = board.seats.filter((seat) => seat.vote && seat.online && !seat.bankrupt).length;
  const last = board.roundLimit > 0 && board.round >= board.roundLimit;
  return (
    <Button
      className="tth-ask"
      pressed={open ? me.vote : undefined}
      off={busy || !open}
      reason={open ? "" : last ? "Son turda takas yok" : "Yeni yapıldı, bir tur bekle"}
      label={
        open
          ? `Takas iste, ${votes} oy var, ${needed} oy gerekli`
          : undefined
      }
      onPress={() => act(turkiyeMove.vote(!me.vote))}
    >
      <Icon name="swap" />
      {me.vote && open ? "İsteği geri al" : "Takas iste"}
      {open && (
        <b>
          {votes} / {needed}
        </b>
      )}
    </Button>
  );
}
