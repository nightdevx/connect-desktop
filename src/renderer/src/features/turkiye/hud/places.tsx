import type { MinigameTable } from "@shared/minigames";
import type { TurkiyeBoard } from "@shared/turkiye";
import { turkiyeMove } from "@shared/turkiye";
import { TURKIYE_RULES } from "@shared/turkiye-rules";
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
  propertyMoves,
  regionTiles,
  tileRule,
} from "./helpers";
import { Houses, Icon, SeatBadge } from "./icons";
import { Plate, RegionDot, useAdoptFocus } from "./parts";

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

/** One player's places by region. For my own seat it is also the short way to
 *  build, and while I owe money, the short way to raise it. */
export function Places(props: Props) {
  const { table, board, mySeat, seat, settled, busy, act, onTile, onClose } = props;
  const box = useAdoptFocus<HTMLElement>(seat);
  const mine = seat === mySeat;
  const holder = board.seats[seat]!;
  const moves = propertyMoves(table, board, mySeat);
  const raising = mine && settled && (board.phase === "debt" || board.phase === "buy") && moves.raise;
  const building = mine && settled && moves.build;

  const own = (id: number) => board.tiles[id]!.owner === seat;
  const groups = [
    ...TURKIYE_RULES.regions.map((region) => {
      const all = regionTiles(region.id);
      return { id: region.id, name: region.name, size: all.length, tiles: all.filter(own) };
    }),
    ...(["transport", "utility"] as const).map((kind) => {
      const all = TURKIYE_RULES.tiles.filter((tile) => tile.kind === kind).map((tile) => tile.id);
      return {
        id: kind,
        name: kind === "transport" ? "Ulaşım" : "Enerji",
        size: all.length,
        tiles: all.filter(own),
      };
    }),
  ].filter((group) => group.tiles.length > 0);

  return (
    <aside className="tth-panel tth-paper" ref={box} tabIndex={-1} aria-label="Yerler">
      <div className="tth-panel-head">
        <SeatBadge seat={seat} size={30} />
        <div>
          <h2 title={table.players[seat]?.username}>
            {mine ? "Yerlerim" : nameOf(table, mySeat, seat)}
          </h2>
          {!holder.bankrupt && !holder.left && <p>Şu an: {tileRule(holder.pos).name}</p>}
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
          <section key={group.id} className="tth-group">
            <h3>
              {group.id !== "transport" && group.id !== "utility" && <RegionDot region={group.id} />}
              {group.name}
              <span>
                {group.tiles.length === group.size && group.size === 3
                  ? "Tamam"
                  : `${group.tiles.length} / ${group.size}`}
              </span>
            </h3>
            <ul>
              {group.tiles.map((id) => {
                const tile = board.tiles[id]!;
                const rule = tileRule(id);
                let quick: { label: string; amount: string; move: string } | null = null;
                if (building && rule.kind === "city" && canBuild(board, id) === "") {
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
