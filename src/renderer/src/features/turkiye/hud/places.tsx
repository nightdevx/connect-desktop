import type { CSSProperties } from "react";

import type { MinigameTable } from "@shared/minigames";
import type { TurkiyeBoard } from "@shared/turkiye";
import { TURKIYE_REGION_COLORS, sameSide, turkiyeMove } from "@shared/turkiye";
import { press } from "../press";

import {
  canBuild,
  canMortgage,
  canSell,
  houseCost,
  houseRefund,
  money,
  mortgageValue,
  nameOf,
  placesOf,
  propertyMoves,
  tileRule,
} from "./helpers";
import { Houses, Icon, SeatBadge } from "./icons";
import { Plate, useAdoptFocus } from "./parts";
import { TeamMark, teamName } from "./team-mark";

interface Props {
  table: MinigameTable;
  board: TurkiyeBoard;
  mySeat: number;
  seat: number;
  settled: boolean;
  busy: boolean;
  act: (move: string) => void;
  onTile: (tile: number) => void;
  onClose: () => void;
}

/** One player's places by region. For my own seat it is the short way to raise
 *  money, for a team-mate's the short way to build in a region we share. */
export function Places(props: Props) {
  const { table, board, mySeat, seat, settled, busy, act, onTile, onClose } = props;
  const box = useAdoptFocus<HTMLElement>(seat);
  const mine = seat === mySeat;
  const holder = board.seats[seat]!;
  const moves = propertyMoves(table, board, mySeat);
  const raising = mine && settled && (board.phase === "debt" || board.phase === "buy") && moves.raise;
  const building = settled && moves.build;
  const groups = placesOf(board, seat);
  return (
    <aside className="tth-panel tth-paper" ref={box} tabIndex={-1} aria-label="Yerler">
      <div className="tth-panel-head">
        <SeatBadge seat={seat} size={30} />
        <div>
          <h2 title={table.players[seat]?.username}>
            {mine ? "Para topla" : nameOf(table, mySeat, seat)}
          </h2>
          {holder.team > 0 && !mine && (
            <p>
              <TeamMark team={holder.team} size={13} />
              {sameSide(board.seats, seat, mySeat) ? "Takım arkadaşın" : `${teamName(holder.team)} takımı`}
            </p>
          )}
          {mine ? (
            <p>Sende {money(holder.money)} var</p>
          ) : (
            !holder.bankrupt && !holder.left && <p>Şu an: {tileRule(holder.pos).name}</p>
          )}
        </div>
        <button type="button" className="tth-icon-button" aria-label="Kapat" onClick={onClose}>
          <Icon name="close" />
        </button>
      </div>
      <div className="tth-scroll">
        {groups.length === 0 && (
          <p className="tth-empty">
            {mine ? "Henüz yerin yok. Boş bir yere gelince satın alabilirsin." : "Hiç yeri yok."}
          </p>
        )}
        {groups.map((group) => (
          <section
            key={group.id}
            className="tth-group"
            style={
              group.id === "transport" || group.id === "utility"
                ? undefined
                : ({ "--place": TURKIYE_REGION_COLORS[group.id] } as CSSProperties)
            }
          >
            <h3>
              {group.name}
              <span>
                {group.full && <Icon name="check" size={13} />}
                {group.full ? "Tamam" : `${group.tiles.length} / ${group.size}`}
              </span>
            </h3>
            <ul>
              {group.tiles.map((id) => {
                const tile = board.tiles[id]!;
                const rule = tileRule(id);
                let quick: { label: string; amount: string; move: string } | null = null;
                if (building && rule.kind === "city" && canBuild(board, id, mySeat) === "") {
                  quick = {
                    label: tile.level === 4 ? "Otel yap" : "Ev dik",
                    amount: money(houseCost(id)),
                    move: turkiyeMove.build(id),
                  };
                } else if (raising && canSell(board, id) === "") {
                  quick = {
                    label: "Ev sat",
                    amount: `+${money(houseRefund(id))}`,
                    move: turkiyeMove.sell(id),
                  };
                } else if (raising && canMortgage(board, id) === "") {
                  quick = {
                    label: "İpotek et",
                    amount: `+${money(mortgageValue(id))}`,
                    move: turkiyeMove.mortgage(id),
                  };
                }
                return (
                  <li key={id}>
                    <button type="button" className="tth-place" onClick={() => onTile(id)}>
                      {rule.plate && <Plate code={rule.plate} />}
                      <span>{rule.name}</span>
                      {tile.mortgaged ? <small>İpotekli</small> : <Houses level={tile.level} />}
                    </button>
                    {quick && (
                      <button
                        type="button"
                        className="tth-quick"
                        data-tone={board.phase === "debt" ? "main" : undefined}
                        aria-label={`${rule.name}: ${quick.label}, ${quick.amount}`}
                        {...press(busy, () => act(quick.move))}
                      >
                        {quick.label}
                        <b>{quick.amount}</b>
                      </button>
                    )}
                  </li>
                );
              })}
            </ul>
          </section>
        ))}
      </div>
    </aside>
  );
}
