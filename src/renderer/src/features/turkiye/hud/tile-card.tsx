import { type CSSProperties, type ReactNode, useState } from "react";

import type { MinigameTable } from "@shared/minigames";
import type { TurkiyeBoard, TurkiyeTileRule } from "@shared/turkiye";
import { sameSide, turkiyeMove } from "@shared/turkiye";
import { TURKIYE_RULES } from "@shared/turkiye-rules";
import { press } from "../press";

import { arrivalCost } from "./arrival";
import {
  canBuild,
  cashAction,
  heldOfKind,
  houseCost,
  levelName,
  money,
  mortgageValue,
  mostHouses,
  nameOf,
  ownsRegion,
  propertyMoves,
  regionOf,
  regionTiles,
  spreadHouses,
  tileRule,
  type Verdict,
} from "./helpers";
import { Houses, Icon, PawnMark, SeatBadge } from "./icons";
import { Button, Plate, useAdoptFocus } from "./parts";
import { isLight, placeColor, PlaceIcon, Scene } from "./scenes";
import { inkOn, usePawnOf } from "./seat-pawns";
import { TeamMark, teamName } from "./team-mark";

const R = TURKIYE_RULES;

interface Props {
  table: MinigameTable;
  board: TurkiyeBoard;
  mySeat: number;
  tile: number;
  settled: boolean;
  busy: boolean;
  act: (move: string) => void;
  /** Absent while the card shows by itself for a purchase or an auction. */
  onClose?: () => void;
  /** Present when the card was opened from a list of places. */
  onBack?: () => void;
  /** The seat that has just come here. The card then shows by itself, and says
   *  who came and what that costs them. */
  arrival?: number;
  /** In a trade round: what can be done with this place there, as its first button. */
  trade?: { label: string; main: boolean; off: Verdict; onPress: () => void };
}

/** What happens on a square nobody can own: a sentence, and the money in it. */
function squareText(board: TurkiyeBoard, rule: TurkiyeTileRule): { text: string; sum?: [string, string] } {
  if (rule.kind === "card") {
    return {
      text: `Buraya gelen bir ${rule.name} kartı çeker. Kart para getirir, para götürür ya da başka bir yere yollar.`,
    };
  }
  switch (rule.corner) {
    case "start":
      return { text: "Buradan geçen ya da buraya gelen bankadan para alır.", sum: ["Her geçişte", `+${money(R.startBonus)}`] };
    case "festival":
      return { text: "Cezalar burada birikir, buraya gelen hepsini alır.", sum: ["Kasada", money(board.pot)] };
    case "traffic":
      return { text: "Buraya gelen sıkışır. Sonraki sırasında öder ya da o sırayı geçer.", sum: ["Çıkış", money(R.trafficFee)] };
    default:
      return { text: "Mola yeri. Burada bir şey ödenmez, bir şey alınmaz." };
  }
}

function Owner({ table, board, mySeat, tile }: Pick<Props, "table" | "board" | "mySeat" | "tile">) {
  const { owner, mortgaged } = board.tiles[tile]!;
  const look = usePawnOf();
  if (owner < 0) {
    return (
      <p className="ttk-owner" data-free>
        <span>{board.auction?.tile === tile ? "Açık artırmada" : "Sahibi yok, satılık"}</span>
      </p>
    );
  }
  const { color } = look(owner);
  const team = board.seats[owner]!.team;
  return (
    <p className="ttk-owner" style={{ background: color, color: inkOn(color) }}>
      <PawnMark seat={owner} size={50} />
      <span title={table.players[owner]?.username}>
        {owner === mySeat ? "Burası senin" : `Sahibi ${nameOf(table, mySeat, owner)}`}
      </span>
      {team > 0 && (
        <>
          <TeamMark team={team} />
          <span className="tth-sr">{teamName(team)} takımı</span>
        </>
      )}
      {mortgaged && (
        <b>İpotekli, kira yok</b>
      )}
    </p>
  );
}

function Arrival({ table, board, mySeat, tile, seat }: Pick<Props, "table" | "board" | "mySeat" | "tile"> & { seat: number }) {
  const { big, small } = arrivalCost(board, mySeat, tile, seat);
  return (
    <p className="ttk-arrival" role="status">
      <SeatBadge seat={seat} size={36} />
      <span>
        {seat === mySeat ? (
          <b>Buraya geldin</b>
        ) : (
          <>
            <b title={table.players[seat]?.username}>{nameOf(table, mySeat, seat)}</b> buraya geldi
          </>
        )}
      </span>
      <span className="ttk-cost" data-words={!/\d/.test(big) || undefined}>
        <small>{small}</small> <b>{big}</b>
      </span>
    </p>
  );
}

const PROPS = R.tiles.filter(({ kind }) => kind === "transport").map(({ prop }) => prop);

const Die = () => (
  <svg viewBox="0 0 24 24" width="26" height="26" aria-hidden="true">
    <rect x="1.5" y="1.5" width="21" height="21" rx="5" style={{ fill: "var(--tt-card)" }} stroke="currentColor" strokeWidth="1.8" />
    {[[7, 7], [17, 7], [12, 12], [7, 17], [17, 17]].map(([x, y]) => (
      <circle key={`${x}${y}`} cx={x} cy={y} r="2.1" fill="currentColor" />
    ))}
  </svg>
);

/** What it costs to come here, by houses, by places held or by the die. The
 *  line that holds now is marked. */
function Rents({ board, tile }: { board: TurkiyeBoard; tile: number }) {
  const rule = tileRule(tile);
  const { owner, level, mortgaged } = board.tiles[tile]!;
  const paid = owner >= 0 && !mortgaged;
  const held = owner >= 0 ? heldOfKind(board, rule.kind, owner) : 0;

  if (rule.kind === "utility") {
    return (
      <dl className="ttk-dice" aria-label="Kira">
        {R.utilityFactor.map((factor, index) => (
          <div key={factor} data-now={(paid && held === index + 1) || undefined}>
            <dt>
              {index === 0 ? "Biri varsa" : "İkisi de varsa"}
              {paid && held === index + 1 && <span className="tth-sr"> şimdi</span>}
            </dt>
            <dd>
              <Die />
              <b>× {factor}</b>
              <span>
                {money(factor)} ile {money(factor * 6)} arası
              </span>
            </dd>
          </div>
        ))}
      </dl>
    );
  }

  const row = (icon: ReactNode, name: string, rent: number, on: boolean) => (
    <div key={name} data-now={on || undefined}>
      <dt>
        <i aria-hidden="true">{icon}</i>
        {name}
        {on && <small>şimdi</small>}
      </dt>
      <dd>{money(rent)}</dd>
    </div>
  );
  // A whole region counts only where no house stands: houses have a fixed rent.
  const [bare = 0, ...built] = rule.rent;
  const full = ownsRegion(board, tile);
  return (
    <dl className="ttk-rent" data-kind={rule.kind} aria-label="Kira">
      {rule.kind === "transport"
        ? R.transportRent.map((rent, index) =>
            row(
              // The place itself stays lit in every row.
              [...PROPS].sort((a, b) => Number(b === rule.prop) - Number(a === rule.prop)).map((prop, place) => (
                <span key={prop} data-off={place > index || undefined}>
                  <PlaceIcon of={prop} size={18} />
                </span>
              )),
              `${index + 1} yer`,
              rent,
              paid && held === index + 1,
            ),
          )
        : [
            row(null, levelName(0), bare, paid && level === 0 && !full),
            row(<Icon name="check" size={17} />, "Bölge tamam", bare * R.fullRegionFactor, paid && level === 0 && full),
            ...built.map((rent, index) =>
              row(<Houses level={index + 1} />, levelName(index + 1), rent, paid && level === index + 1),
            ),
          ]}
    </dl>
  );
}

/** How many houses go up at once, in the place of the button that builds them. */
function HouseStepper({ board, tile, count, most, busy, onCount, onBuild }: {
  board: TurkiyeBoard;
  tile: number;
  count: number;
  most: number;
  busy: boolean;
  onCount: (count: number) => void;
  onBuild: () => void;
}) {
  const hotel = count === 1 && spreadHouses(board, tile, 1).some(({ from, to }) => to === 5 && from < 5);
  return (
    <div className="ttk-build" role="group" aria-label="Ev dik" data-many={count > 1 || undefined}>
      <button type="button" aria-label="Bir ev azalt" {...press(busy || count <= 1, () => onCount(count - 1))}>
        <Icon name="less" size={18} />
      </button>
      <button type="button" className="ttk-build-go" {...press(busy, onBuild)}>
        <span>{hotel ? "Otel yap" : count === 1 ? "Ev dik" : `${count} ev dik`}</span>
        <b>{money(count * houseCost(tile))}</b>
      </button>
      <button type="button" aria-label="Bir ev artır" {...press(busy || count >= most, () => onCount(count + 1))}>
        <Icon name="more" size={18} />
      </button>
    </div>
  );
}

/** Where those houses go; "" when it is the one house of the card's own city. */
function housesText(board: TurkiyeBoard, tile: number, count: number): string {
  const cities = spreadHouses(board, tile, count);
  if (count === 1 && cities.some((city) => city.tile === tile && city.to > city.from)) return "";
  if (cities.every(({ to }) => to === 5)) return "Üç şehir de otel olur.";
  const list = cities.map(({ tile: id, to }) => `${tileRule(id).name} ${to === 5 ? "otel" : to}`).join(", ");
  return `${list}${cities.at(-1)!.to === 5 ? "" : " ev"} olur.`;
}

/** The three cities of the region, each with the face of who holds it, and
 *  what holding all of them does; `brief` leaves that out. `plan` says instead
 *  what the houses about to be built make of them. */
function Region({ board, tile, brief, plan }: { board: TurkiyeBoard; tile: number; brief: boolean; plan: string }) {
  const cities = regionTiles(tileRule(tile).region);
  const pledged = cities.some((id) => board.tiles[id]!.mortgaged);
  return (
    <div className="ttk-region">
      <ul aria-hidden="true">
        {cities.map((id) => {
          const { owner } = board.tiles[id]!;
          return (
            <li key={id} data-here={id === tile || undefined} data-free={owner < 0 || undefined}>
              {owner >= 0 && <SeatBadge seat={owner} size={18} />}
              {tileRule(id).name}
            </li>
          );
        })}
      </ul>
      {(!brief || plan) && (
        <p aria-live="polite">
          {plan ||
            (!ownsRegion(board, tile)
              ? "Üçü de alınırsa evsiz kira iki katı, ev dikilir."
              : pledged
                ? "Bölge tamam. İpotek kalkmadan ev dikilmez."
                : "Bölge tamam. Evsiz kira iki katı, ev dikilir.")}
        </p>
      )}
    </div>
  );
}

export function TileCard(props: Props) {
  const { table, board, mySeat, tile, settled, busy, act, onClose, onBack, arrival, trade } = props;
  const box = useAdoptFocus<HTMLElement>(tile);
  const rule = tileRule(tile);
  const state = board.tiles[tile]!;
  const region = regionOf(rule.region);
  const owned = rule.price > 0;
  const mine = state.owner >= 0 && state.owner === mySeat;
  const moves = propertyMoves(table, board, mySeat);
  const square = squareText(board, rule);

  const action = (label: string, amount: string, verdict: Verdict, move: string) => (
    <Button key={label} onPress={() => act(move)} off={busy || verdict !== ""} reason={verdict}>
      {label} <b>{amount}</b>
    </Button>
  );
  // Selling and mortgaging are the owner's; a whole region may be built on by
  // every one of its side.
  const cash = mine ? cashAction(board, tile, moves) : null;
  const building = mine || (ownsRegion(board, tile) && sameSide(board.seats, state.owner, mySeat));
  // From any city of a region the whole region is built on.
  const most = settled && moves.build && rule.kind === "city" ? mostHouses(board, tile, mySeat) : 0;
  const [picked, setPicked] = useState(1);
  const houses = Math.min(picked, most);
  const actions = [
    trade ? (
      <Button
        key="trade"
        tone={trade.main ? "main" : "plain"}
        off={trade.off !== ""}
        reason={trade.off}
        onPress={trade.onPress}
      >
        {trade.label}
      </Button>
    ) : null,
    houses > 0 ? (
      <HouseStepper
        key="build"
        {...{ board, tile, most, busy }}
        count={houses}
        onCount={setPicked}
        onBuild={() => {
          setPicked(1);
          act(turkiyeMove.houses(tile, houses));
        }}
      />
    ) : building && moves.build && rule.kind === "city" && state.level < 5 && !state.mortgaged
      ? action(
          state.level === 4 ? "Otel yap" : "Ev dik",
          money(houseCost(tile)),
          canBuild(board, tile, mySeat),
          turkiyeMove.build(tile),
        )
      : null,
    cash ? action(cash.label, cash.amount, cash.verdict, cash.move) : null,
  ].filter(Boolean);

  return (
    <aside
      className="tth-panel ttk-deed"
      data-weave={rule.region || rule.deck || rule.kind}
      data-light={isLight(rule) || undefined}
      data-mortgaged={state.mortgaged || undefined}
      style={{ "--place": placeColor(rule) } as CSSProperties}
      ref={box}
      tabIndex={-1}
      aria-label={rule.name}
    >
      <header className="ttk-head">
        {onBack && (
          <button type="button" className="tth-icon-button" aria-label="Listeye dön" onClick={onBack}>
            <Icon name="back" />
          </button>
        )}
        <div>
          <h2 data-long={rule.name.length > 11 || undefined}>{rule.name}</h2>
          {owned && <p>{region?.name ?? (rule.kind === "transport" ? "Ulaşım" : "Enerji")}</p>}
        </div>
        {rule.plate ? <Plate code={rule.plate} /> : <PlaceIcon of={rule.prop || rule.deck} size={34} />}
        {onClose && (
          <button type="button" className="tth-icon-button" aria-label="Kapat" onClick={onClose}>
            <Icon name="close" />
          </button>
        )}
      </header>
      <Scene rule={rule} />
      {owned && <Owner {...{ table, board, mySeat, tile }} />}
      {arrival !== undefined && <Arrival {...{ table, board, mySeat, tile }} seat={arrival} />}
      <div className="tth-scroll ttk-body">
        {owned ? (
          <>
            {rule.kind === "utility" && <p className="ttk-text">Buraya gelen tek zar atar, zarın katını öder.</p>}
            <Rents board={board} tile={tile} />
            <dl className="ttk-facts">
              <div>
                <dt>Fiyat</dt>
                <dd>{money(rule.price)}</dd>
              </div>
              {region && (
                <div>
                  <dt>Bir ev</dt>
                  <dd>{money(region.houseCost)}</dd>
                </div>
              )}
              <div>
                <dt>İpotek</dt>
                <dd>{money(mortgageValue(tile))}</dd>
              </div>
            </dl>
            {region && (
              <Region
                {...{ board, tile }}
                brief={arrival !== undefined || trade !== undefined}
                plan={houses > 0 ? housesText(board, tile, houses) : ""}
              />
            )}
          </>
        ) : (
          <>
            <p className="ttk-text">{square.text}</p>
            {square.sum && arrival === undefined && (
              <p className="ttk-sum">
                {square.sum[0]} <b>{square.sum[1]}</b>
              </p>
            )}
          </>
        )}
        {/* What goes into an offer does not wait for somebody else's trade to play. */}
        {(settled || trade) && actions.length > 0 && <div className="ttk-acts">{actions}</div>}
        {mine && settled && !actions.length && !moves.raise && (
          <p className="ttk-note">Ev ve ipotek işini kendi sıranda yaparsın.</p>
        )}
      </div>
    </aside>
  );
}
