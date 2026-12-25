import type { CSSProperties } from "react";
import { TURKIYE_PAWNS } from "@shared/turkiye";
import type { TurkiyeResultProps } from "../contract";
import { usePawnName } from "../hud/own-seat";
import { press } from "../press";
import { money } from "../trade/trade-logic";
import { ranking } from "./result-logic";

export function TurkiyeResult(props: TurkiyeResultProps) {
  const { table, board, mySeat, settled, busy, onRestart, onLeave } = props;
  const pawnName = usePawnName();
  const name = (seat: number) =>
    seat === mySeat ? "Sen" : (table.players[seat]?.username ?? "Oyuncu");
  const rows = ranking(table, board);
  const [first] = rows;
  const draw = table.draw || table.winner === null;
  const level = draw
    ? rows.filter((row) => !row.out && row.worth === first.worth && row.money === first.money)
    : [];
  const winner = draw ? null : table.winner;
  const seated = mySeat >= 0 && !table.players[mySeat]?.left;
  const alone = table.players.filter((player) => !player.left).length < 2;
  // Worth, not `left`: somebody leaving this screen must not rewrite how it ended.
  const capped =
    board.roundLimit > 0 &&
    board.round >= board.roundLimit &&
    // The last one at the table wins without this event.
    board.events.some((event) => event.kind === "over") &&
    board.seats.filter((seat) => !seat.bankrupt && seat.worth > 0).length > 1;

  return (
    <section className="tt-result" aria-labelledby="tt-result-title">
      <div
        className="tt-result-sign"
        style={{ "--tt-seat": TURKIYE_PAWNS[winner ?? -1]?.color } as CSSProperties}
      >
        <h2 id="tt-result-title">
          {winner === null
            ? "Berabere"
            : winner === mySeat
              ? "Sen kazandın"
              : `${name(winner)} kazandı`}
        </h2>
        {winner === null ? (
          <p className="tt-result-tied">
            {level.map((row) => name(row.seat)).join(" ve ")} eşit bitirdi
          </p>
        ) : (
          <p className="tt-result-plate">
            <i aria-hidden>TR</i>
            <span>{pawnName(winner)}</span>
            <b>{money(board.seats[winner].worth)}</b>
          </p>
        )}
        {winner !== null && capped && (
          <p className="tt-result-tied tt-result-capped">{board.roundLimit} tur doldu, en zengin kazandı</p>
        )}
      </div>

      <div className="tt-result-panel">
        <div className="tt-result-scroll">
          <table>
            <caption className="tt-sr">Sıralama, servete göre</caption>
            <thead>
              <tr>
                <th scope="col">Sıra</th>
                <th scope="col">Oyuncu</th>
                <th scope="col">Servet</th>
                <th scope="col">Nakit</th>
                <th scope="col">Yer</th>
                <th scope="col">Bölge</th>
                <th scope="col">Ev</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((row, index) => (
                <tr
                  key={row.seat}
                  className={`${row.seat === winner ? "is-winner" : ""}${row.out ? " is-out" : ""}`}
                >
                  <td>{index + 1}</td>
                  <th scope="row">
                    <span className="tt-result-who">
                      <i
                        className="tt-tr-dot"
                        style={{ "--tt-seat": TURKIYE_PAWNS[row.seat]?.color } as CSSProperties}
                      />
                      <span title={name(row.seat)}>{name(row.seat)}</span>
                      {row.out && <small>{row.out}</small>}
                    </span>
                  </th>
                  <td className="tt-result-worth">{money(row.worth)}</td>
                  <td>{money(row.money)}</td>
                  <td>{row.places}</td>
                  <td>{row.regions}</td>
                  <td>
                    {[row.houses && `${row.houses} ev`, row.hotels && `${row.hotels} otel`]
                      .filter(Boolean)
                      .join(", ") || "0"}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <div className="tt-result-actions">
          {seated && alone && (
            <p className="tt-result-why" id="tt-result-why">
              Masada başka oyuncu kalmadı
            </p>
          )}
          {seated && (
            <button
              type="button"
              className="tt-tr-btn is-go is-big"
              aria-describedby={alone ? "tt-result-why" : undefined}
              {...press(busy || !settled || alone, onRestart)}
            >
              Yeniden oyna
            </button>
          )}
          <button type="button" className="tt-tr-btn is-big" {...press(busy, onLeave)}>
            {mySeat >= 0 ? "Masadan ayrıl" : "İzlemeyi bırak"}
          </button>
        </div>
      </div>
    </section>
  );
}
