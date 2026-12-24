import type { MinigameTable } from "@shared/minigames";
import type { TurkiyeBoard } from "@shared/turkiye";
import { turkiyeMove } from "@shared/turkiye";
import { TURKIYE_RULES } from "@shared/turkiye-rules";

import {
  canBuild,
  canMortgage,
  canRedeem,
  canSell,
  doublesRent,
  heldOfKind,
  houseCost,
  houseRefund,
  levelName,
  money,
  mortgageValue,
  nameOf,
  ownsRegion,
  propertyMoves,
  redeemCost,
  regionOf,
  regionTiles,
  tileRule,
  type Verdict,
} from "./helpers";
import { Icon, SeatBadge } from "./icons";
import { Button, Plate, RegionDot, useAdoptFocus } from "./parts";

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
}

function plainText(board: TurkiyeBoard, tile: number): string {
  const rule = tileRule(tile);
  if (rule.kind === "utility") {
    const [one, both] = R.utilityFactor;
    return `Buraya gelen tek zar atar ve zarın ${one} katını öder. Baraj ile Rüzgâr Santrali aynı kişideyse ${both} katını öder.`;
  }
  if (rule.kind === "card") {
    return rule.deck === "sans"
      ? "Buraya gelen bir Şans kartı çeker."
      : "Buraya gelen bir Kamu Fonu kartı çeker.";
  }
  switch (rule.corner) {
    case "start":
      return `Buradan geçen ya da buraya gelen ${money(R.startBonus)} alır.`;
    case "tea":
      return "Mola yeri. Burada bir şey ödenmez, bir şey alınmaz.";
    case "festival":
      return `Cezalar burada birikir, buraya gelen hepsini alır. Şu an ${money(board.pot)} var.`;
    case "traffic":
      return `Buraya gelen sıkışır. Sonraki sırasında ${money(R.trafficFee)} öder ya da bir tur bekler.`;
    default:
      return "";
  }
}

export function TileCard(props: Props) {
  const { table, board, mySeat, tile, settled, busy, act, onClose, onBack } = props;
  const box = useAdoptFocus<HTMLElement>(tile);
  const rule = tileRule(tile);
  const state = board.tiles[tile]!;
  const region = regionOf(rule.region);
  const full = ownsRegion(board, tile);
  const doubled = doublesRent(board, tile);
  const mine = state.owner >= 0 && state.owner === mySeat;
  const moves = propertyMoves(table, board, mySeat);

  const rows: { name: string; rent: number; now: boolean }[] =
    rule.kind === "city"
      ? rule.rent.map((rent, level) => ({
          name: levelName(level),
          rent: level === 0 && doubled ? rent * R.fullRegionFactor : rent,
          now: state.owner >= 0 && !state.mortgaged && state.level === level,
        }))
      : rule.kind === "transport"
        ? R.transportRent.map((rent, index) => ({
            name: `${index + 1} ulaşım yeri`,
            rent,
            now:
              state.owner >= 0 &&
              !state.mortgaged &&
              heldOfKind(board, "transport", state.owner) === index + 1,
          }))
        : [];

  const action = (label: string, amount: string, verdict: Verdict, move: string) => (
    <Button key={label} onPress={() => act(move)} off={busy || verdict !== ""} reason={verdict}>
      {label} <b>{amount}</b>
    </Button>
  );

  const actions = [
    moves.build && rule.kind === "city" && state.level < 5 && !state.mortgaged
      ? action(
          state.level === 4 ? "Otel yap" : "Ev dik",
          money(houseCost(tile)),
          canBuild(board, tile),
          turkiyeMove.build(tile),
        )
      : null,
    moves.raise && state.level > 0
      ? action("Ev sat", `+${money(houseRefund(tile))}`, canSell(board, tile), turkiyeMove.sell(tile))
      : null,
    moves.raise && !state.mortgaged && state.level === 0
      ? action(
          "İpotek et",
          `+${money(mortgageValue(tile))}`,
          canMortgage(board, tile),
          turkiyeMove.mortgage(tile),
        )
      : null,
    moves.redeem && state.mortgaged
      ? action(
          "İpoteği kaldır",
          money(redeemCost(tile)),
          canRedeem(board, tile),
          turkiyeMove.redeem(tile),
        )
      : null,
  ].filter(Boolean);

  const have = region
    ? regionTiles(region.id).filter((id) => board.tiles[id]!.owner === state.owner).length
    : 0;

  return (
    <aside className="tth-panel tth-sign tth-card" ref={box} tabIndex={-1} aria-label={rule.name}>
      <div className="tth-card-head">
        {onBack && (
          <button type="button" className="tth-icon-button" aria-label="Listeye dön" onClick={onBack}>
            <Icon name="back" />
          </button>
        )}
        <h2>{rule.name}</h2>
        {onClose && (
          <button type="button" className="tth-icon-button" aria-label="Kapat" onClick={onClose}>
            <Icon name="close" />
          </button>
        )}
      </div>
      <div className="tth-scroll">
        {rule.price > 0 && (
          <p className="tth-card-region">
            {rule.plate && <Plate code={rule.plate} />}
            {region ? (
              <span>
                <RegionDot region={region.id} />
                {region.name}
              </span>
            ) : (
              <span>{rule.kind === "transport" ? "Ulaşım" : "Enerji"}</span>
            )}
            <b>{money(rule.price)}</b>
          </p>
        )}
        {rule.price > 0 && (
          <p className="tth-card-owner">
            {state.owner >= 0 ? (
              <>
                <SeatBadge seat={state.owner} size={26} />
                <span title={table.players[state.owner]?.username}>
                  {mine ? "Burası senin" : `Sahibi ${nameOf(table, mySeat, state.owner)}`}
                </span>
                {state.mortgaged && <b>İpotekli, kira yok</b>}
              </>
            ) : (
              <span>Sahibi yok, satılık</span>
            )}
          </p>
        )}
        {rows.length > 0 && (
          <dl className="tth-rent" aria-label="Kira">
            {rows.map((row) => (
              <div key={row.name} data-now={row.now || undefined}>
                <dt>
                  {row.name}
                  {row.now && <small>şimdi</small>}
                </dt>
                <dd>{money(row.rent)}</dd>
              </div>
            ))}
          </dl>
        )}
        {rule.kind !== "city" && rule.kind !== "transport" && (
          <p className="tth-card-text">{plainText(board, tile)}</p>
        )}
        {region && (
          <p className="tth-card-note">
            {full && !doubled
              ? "Bölge tamam ama ipotekli şehir var. İpotek kalkmadan ev dikilmez."
              : full
              ? `Bölge tamam. Evsiz kira iki katı, ev ${money(region.houseCost)}.`
              : `${state.owner >= 0 ? `Bölgede ${have} / 3. ` : ""}Üç şehir tamamlanınca kira iki katı olur, ev dikilir.`}
          </p>
        )}
        {mine && settled && actions.length > 0 && <div className="tth-card-acts">{actions}</div>}
        {mine && settled && !actions.length && !moves.raise && (
          <p className="tth-card-note">Ev ve ipotek işini kendi sıranda yaparsın.</p>
        )}
      </div>
    </aside>
  );
}
