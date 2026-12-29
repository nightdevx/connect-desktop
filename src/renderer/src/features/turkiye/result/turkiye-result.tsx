import type { CSSProperties, ReactNode } from "react";
import type { TurkiyeResultProps } from "../contract";
import { usePawnOf } from "../hud/seat-pawns";
import { TeamMark } from "../hud/team-mark";
import { press } from "../press";
import { money } from "../hud/helpers";
import { type Standing, ranking, ranOut, sides } from "./result-logic";

const listOf = (names: string[]): string =>
  names.length < 2 ? names.join("") : `${names.slice(0, -1).join(", ")} ve ${names.at(-1)}`;

type Sums = Pick<Standing, "worth" | "money" | "places" | "regions" | "houses" | "hotels">;

function Row({ rank, sums, className, children }: {
  rank: number | null;
  sums: Sums;
  className: string;
  children: ReactNode;
}) {
  return (
    <tr className={className}>
      <td>{rank}</td>
      <th scope="row">
        <span className="tt-result-who">{children}</span>
      </th>
      <td className="tt-result-worth">{money(sums.worth)}</td>
      <td>{money(sums.money)}</td>
      <td>{sums.places}</td>
      <td>{sums.regions}</td>
      <td>
        {[sums.houses && `${sums.houses} ev`, sums.hotels && `${sums.hotels} otel`].filter(Boolean).join(", ") || "0"}
      </td>
    </tr>
  );
}

export function TurkiyeResult(props: TurkiyeResultProps) {
  const { table, board, mySeat, settled, busy, onRestart, onLeave } = props;
  const pawnOf = usePawnOf();
  const name = (seat: number) =>
    seat === mySeat ? "Sen" : (table.players[seat]?.username ?? "Oyuncu");
  const rows = ranking(table, board);
  const teams = sides(table, board);
  const [first] = rows;
  const draw = table.draw || table.winner === null;
  const level = draw
    ? rows.filter((row) => !row.out && row.worth === first.worth && row.money === first.money)
    : [];
  const winner = draw ? null : table.winner;
  const seated = mySeat >= 0 && !table.players[mySeat]?.left;
  const alone = table.players.filter((player) => !player.left).length < 2;
  const won = winner === null ? undefined : teams[0];
  const mine = won !== undefined && board.seats[mySeat]?.team === won.team;
  const how = ranOut(board)
    ? `${board.roundLimit} tur doldu, en zengin ${won ? "takım" : ""} kazandı`
    : `${board.round}. turda son kalan ${won ? "takım" : ""} kazandı`;
  let title = "Berabere";
  if (won) title = mine ? "Takımın kazandı" : `${won.name} takımı kazandı`;
  else if (winner !== null) title = winner === mySeat ? "Sen kazandın" : `${name(winner)} kazandı`;

  const playerRow = (row: Standing, rank: number | null) => (
    <Row
      key={row.seat}
      rank={rank}
      sums={row}
      className={`${!won && row.seat === winner ? "is-winner" : ""}${row.out ? " is-out" : ""}`}
    >
      <i className="tt-tr-dot" style={{ "--tt-seat": pawnOf(row.seat).color } as CSSProperties} />
      <span title={name(row.seat)}>{name(row.seat)}</span>
      {row.out && <small>{row.out}</small>}
    </Row>
  );

  return (
    <section className="tt-result" data-won={winner !== null || undefined} aria-labelledby="tt-result-title">
      <div
        className="tt-result-sign"
        style={{ "--tt-seat": winner === null || won ? undefined : pawnOf(winner).color } as CSSProperties}
      >
        <h2 id="tt-result-title">
          {won && <TeamMark team={won.team} size={38} />}
          {title}
        </h2>
        {winner === null ? (
          <p className="tt-result-tied">
            {teams.length > 0 ? "İki takım eşit bitirdi" : `${listOf(level.map((row) => name(row.seat)))} eşit bitirdi`}
          </p>
        ) : (
          <p className="tt-result-plate">
            <i aria-hidden>TR</i>
            <b>{money(won ? won.worth : board.seats[winner].worth)}</b>
          </p>
        )}
        {won && <p className="tt-result-tied">{listOf(won.rows.map((row) => name(row.seat)))}</p>}
        {winner !== null && <p className="tt-result-tied tt-result-capped">{how.replace("  ", " ")}</p>}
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
            {teams.length === 0 ? (
              <tbody>{rows.map((row, index) => playerRow(row, index + 1))}</tbody>
            ) : (
              teams.map((side, index) => (
                <tbody key={side.team}>
                  <Row
                    rank={draw ? null : index + 1}
                    sums={side}
                    className={`is-side${side.team === won?.team ? " is-winner" : ""}`}
                  >
                    <TeamMark team={side.team} size={18} />
                    <span>{side.name} takımı</span>
                  </Row>
                  {side.rows.map((row) => playerRow(row, null))}
                </tbody>
              ))
            )}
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
