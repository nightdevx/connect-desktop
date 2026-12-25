import type { MinigameTable } from "@shared/minigames";
import type { TurkiyeBoard, TurkiyeSeat } from "@shared/turkiye";

import { money, nameOf, pawnOf } from "./helpers";
import { Icon, PawnMark } from "./icons";
import { usePawnName } from "./own-seat";

/** In full, and in the few letters a small window has room for. */
function stateOf(seat: TurkiyeSeat): [string, string] | null {
  if (seat.left) return ["Ayrıldı", "Ayrıldı"];
  if (seat.bankrupt) return ["İflas etti", "İflas"];
  if (!seat.online) return ["Çevrimdışı", "Koptu"];
  if (seat.away) return ["Uzakta", "Uzakta"];
  if (seat.stuck) return ["Trafik'te", "Trafik"];
  return null;
}

interface Props {
  table: MinigameTable;
  board: TurkiyeBoard;
  mySeat: number;
  openSeat: number | null;
  onSeat: (seat: number) => void;
}

export function PlayerBar({ table, board, mySeat, openSeat, onSeat }: Props) {
  const pawnName = usePawnName();
  // Nobody in particular is waited for in an auction or a trade round.
  const actor =
    board.phase === "debt" && board.debt
      ? board.debt.seat
      : board.phase === "auction" || board.phase === "trade" || board.phase === "over"
        ? -1
        : table.turn;
  return (
    <header className="tth-bar">
      <div className="tth-round tth-sign">
        <b>{board.roundLimit > 0 ? `Tur ${board.round} / ${board.roundLimit}` : `Tur ${board.round}`}</b>
        <span title="Festival karesine gelen alır">
          Festival <b>{money(board.pot)}</b>
        </span>
      </div>
      <ul className="tth-seats" aria-label="Oyuncular">
        {board.seats.map((seat, index) => {
          const turn = actor === index;
          const state = stateOf(seat);
          const [tag, shortTag] = state ?? [index === mySeat ? "Sıra sende" : "Oynuyor", "Sırada"];
          const name = nameOf(table, mySeat, index);
          return (
            <li key={index} data-turn={turn || undefined} data-out={seat.bankrupt || seat.left || undefined}>
              <button
                type="button"
                className="tth-seat"
                aria-expanded={openSeat === index}
                aria-label={[
                  name,
                  pawnName(index),
                  money(seat.money),
                  turn ? "sıra onda" : "",
                  state?.[0],
                  seat.vote ? "takas istiyor" : "",
                  "yerlerini göster",
                ]
                  .filter(Boolean)
                  .join(", ")}
                title={table.players[index]?.username}
                onClick={() => onSeat(index)}
              >
                <i style={{ background: pawnOf(index).color }}>
                  <PawnMark seat={index} size={48} />
                </i>
                <span className="tth-seat-text">
                  <span>{name}</span>
                  <b>{money(seat.money)}</b>
                </span>
                {seat.vote && (
                  <em title="Takas istiyor">
                    <Icon name="swap" size={14} />
                  </em>
                )}
              </button>
              {(state || turn) && (
                <span className="tth-seat-tag" data-turn={turn || undefined} aria-hidden="true">
                  <span>{tag}</span>
                  <span>{shortTag}</span>
                </span>
              )}
            </li>
          );
        })}
      </ul>
    </header>
  );
}
