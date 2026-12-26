import type { CSSProperties } from "react";

import type { MinigameTable } from "@shared/minigames";
import type { TurkiyeBoard, TurkiyeSeat } from "@shared/turkiye";
import { TURKIYE_TEAMS } from "@shared/turkiye";

import { money, nameOf, sideWorth } from "./helpers";
import { Icon, PawnMark } from "./icons";
import { usePawnOf } from "./seat-pawns";
import { TeamMark } from "./team-mark";

/** In full, and in the few letters a small window has room for. */
function stateOf(seat: TurkiyeSeat, trading: boolean): [string, string] | null {
  if (seat.left) return ["Ayrıldı", "Ayrıldı"];
  if (seat.bankrupt) return ["İflas etti", "İflas"];
  if (!seat.online) return ["Çevrimdışı", "Koptu"];
  if (seat.away) return ["Uzakta", "Uzakta"];
  if (trading) return seat.ready ? ["Takası bitti", "Bitti"] : null;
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
  const pawnOf = usePawnOf();
  const trading = board.phase === "trade";
  // Nobody in particular is waited for in an auction or a trade round.
  const actor =
    board.phase === "debt" && board.debt
      ? board.debt.seat
      : board.phase === "auction" || trading || board.phase === "over"
        ? -1
        : table.turn;

  const card = (index: number) => {
    const seat = board.seats[index]!;
    const turn = actor === index;
    const state = stateOf(seat, trading);
    const votes = seat.vote && !trading;
    // A wish to trade shows as an icon beside whatever else is said.
    const [tag, shortTag] =
      state ?? (turn ? (index === mySeat ? ["Sıra sende", "Sende"] : ["Oynuyor", "Sırada"]) : ["Takas istiyor", "Takas"]);
    const name = nameOf(table, mySeat, index);
    const places = board.tiles.filter((tile) => tile.owner === index).length;
    return (
      <li
        key={index}
        data-turn={turn || undefined}
        data-out={seat.bankrupt || seat.left || undefined}
        style={{ "--tt-seat": pawnOf(index).color } as CSSProperties}
      >
        <button
          type="button"
          className="tth-seat"
          aria-expanded={index === mySeat ? undefined : openSeat === index}
          aria-label={[
            name,
            money(seat.money),
            `${places} yer`,
            turn ? "sıra onda" : "",
            state?.[0],
            votes ? "takas istiyor" : "",
            index === mySeat ? "piyonunu göster" : "yerlerini göster",
          ]
            .filter(Boolean)
            .join(", ")}
          title={table.players[index]?.username}
          onClick={() => onSeat(index)}
        >
          <i>
            <PawnMark seat={index} size={48} />
          </i>
          <span className="tth-seat-name">{name}</span>
          <b className="tth-seat-money">{money(seat.money)}</b>
          <span className="tth-seat-places" title={`${places} yer`}>
            {places}
          </span>
        </button>
        {(state || turn || votes) && (
          <span className="tth-seat-tag" data-turn={turn || undefined} aria-hidden="true">
            {votes && <Icon name="swap" size={13} />}
            <span>{tag}</span>
            <span>{shortTag}</span>
          </span>
        )}
      </li>
    );
  };

  const all = board.seats.map((_, index) => index);
  // My own side first; the audience sees them in their fixed order.
  const mine = board.seats[mySeat]?.team ?? 0;
  const teams = TURKIYE_TEAMS.filter(({ id }) => board.seats.some((seat) => seat.team === id)).sort(
    (a, b) => Number(b.id === mine) - Number(a.id === mine),
  );
  return (
    <header className="tth-bar" data-teams={teams.length > 0 || undefined}>
      <div className="tth-round tth-sign">
        {board.roundLimit > 0 ? (
          <b>{`Tur ${board.round} / ${board.roundLimit}`}</b>
        ) : (
          <b title="Tur sınırı yok, son kalan kazanır">
            Tur {board.round} <small>sınırsız</small>
          </b>
        )}
        <span title="Festival karesine gelen alır">
          Festival <b>{money(board.pot)}</b>
        </span>
      </div>
      {teams.length === 0 ? (
        <ul className="tth-seats" aria-label="Oyuncular">
          {all.map(card)}
        </ul>
      ) : (
        teams.map(({ id, name }) => {
          const seats = all.filter((index) => board.seats[index]!.team === id);
          return (
            <section
              key={id}
              className="tth-team"
              style={{ "--tt-size": seats.length } as CSSProperties}
              data-out={seats.every((index) => board.seats[index]!.bankrupt) || undefined}
              aria-label={`${name} takımı`}
            >
              <h3 title="Takımın toplam serveti">
                <TeamMark team={id} size={14} />
                <span>{name}</span>
                <b>{money(sideWorth(board, id))}</b>
              </h3>
              <ul className="tth-seats">{seats.map(card)}</ul>
            </section>
          );
        })
      )}
    </header>
  );
}
