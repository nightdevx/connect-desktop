import { useState, type ReactNode } from "react";

import type { TurkiyePanelProps } from "../contract";
import { turkiyeMove } from "@shared/turkiye";
import { TURKIYE_RULES } from "@shared/turkiye-rules";

import {
  canBuild,
  clockSeconds,
  money,
  nameOf,
  raisable,
  tileRule,
} from "./helpers";
import { SeatBadge } from "./icons";
import { Button, TimeBar } from "./parts";

const R = TURKIYE_RULES;

interface Props extends TurkiyePanelProps {
  placesOpen: boolean;
  onPlaces: () => void;
}

interface Offer {
  title: string;
  hint?: string;
  buttons: ReactNode;
}

/** Who the table waits for: the debtor in a debt, the turn's player otherwise. */
const actorOf = (props: TurkiyePanelProps): number =>
  props.board.phase === "debt" && props.board.debt ? props.board.debt.seat : props.table.turn;

/** One line for everybody who is not deciding. */
function lineOf(props: TurkiyePanelProps, actor: number): string {
  const { table, board, settled, mySeat } = props;
  if (board.paused) return "Herkes koptu. Biri dönünce oyun sürecek.";
  const seat = board.seats[actor];
  if (!seat) return "Oyun sürüyor";
  const name = nameOf(table, mySeat, actor);
  if (!settled) return actor === mySeat ? "Sıra sende" : `${name} oynuyor`;
  if (!seat.online) return `${name} çevrimdışı, sırası kendiliğinden oynanıyor`;
  if (seat.away) return `${name} uzakta, sırası kendiliğinden oynanıyor`;
  const place = tileRule(seat.pos).name;
  switch (board.phase) {
    case "roll":
      return seat.stuck ? `${name} Trafik'te, ne yapacağını seçiyor` : `${name} zar atacak`;
    case "buy":
      return `${name}, ${place} için karar veriyor`;
    case "draw":
      return `${name} kart çekecek`;
    case "die":
      return `${name}, ${place} için tek zar atacak`;
    case "debt":
      return `${name} borcu için para topluyor, ${money(Math.max(0, (board.debt?.amount ?? 0) - seat.money))} eksik`;
    case "end":
      return `${name} turunu bitirecek`;
    default:
      return `${name} oynuyor`;
  }
}

function BankruptButton({ busy, act }: Pick<Props, "busy" | "act">) {
  const [asking, setAsking] = useState(false);
  if (!asking) {
    return (
      <Button tone="quiet" onPress={() => setAsking(true)}>
        İflas et
      </Button>
    );
  }
  return (
    <>
      <Button tone="quiet" off={busy} onPress={() => act(turkiyeMove.bankrupt())}>
        Evet, iflas et
      </Button>
      <Button onPress={() => setAsking(false)}>Vazgeç</Button>
    </>
  );
}

function offerOf(props: Props): Offer | null {
  const { board, mySeat, busy, act, placesOpen, onPlaces } = props;
  const me = board.seats[mySeat]!;
  const place = tileRule(me.pos);

  switch (board.phase) {
    case "roll":
      if (me.stuck) {
        const short = me.money < R.trafficFee;
        return {
          title: "Trafik'te sıkıştın",
          hint: "Çıkıp zar at ya da bu tur bekle.",
          buttons: (
            <>
              <Button
                tone={me.freeCards > 0 ? "plain" : "main"}
                off={busy || short}
                reason={short ? "Paran yetmiyor" : ""}
                onPress={() => act(turkiyeMove.payout())}
              >
                {money(R.trafficFee)} öde
              </Button>
              {me.freeCards > 0 && (
                <Button tone="main" off={busy} onPress={() => act(turkiyeMove.freeCard())}>
                  Kartı kullan
                </Button>
              )}
              <Button off={busy} onPress={() => act(turkiyeMove.end())}>
                Bekle
              </Button>
            </>
          ),
        };
      }
      return {
        title: board.doubles > 0 ? "Çift attın, bir daha at" : "Sıra sende",
        buttons: (
          <Button tone="main" className="tth-big" off={busy} onPress={() => act(turkiyeMove.roll())}>
            Zar at
          </Button>
        ),
      };
    case "buy": {
      const short = place.price - me.money;
      return {
        title: place.name,
        hint:
          short > 0
            ? `Almak için ${money(short)} eksik.`
            : `Almazsan artırmaya çıkar. Sende ${money(me.money)} var.`,
        buttons: (
          <>
            <Button
              tone={short > 0 ? "plain" : "main"}
              off={busy || short > 0}
              onPress={() => act(turkiyeMove.buy(place.id))}
            >
              Satın al {money(place.price)}
            </Button>
            <Button
              tone={short > 0 ? "main" : "plain"}
              off={busy}
              onPress={() => act(turkiyeMove.pass(place.id))}
            >
              Artırmaya bırak
            </Button>
            {short > 0 && raisable(board, mySeat) >= short && (
              <Button expanded={placesOpen} onPress={onPlaces}>
                Para topla
              </Button>
            )}
          </>
        ),
      };
    }
    case "draw":
      return {
        title: place.name,
        hint: "Tahtadaki desteye de tıklayabilirsin.",
        buttons: (
          <Button tone="main" className="tth-big" off={busy} onPress={() => act(turkiyeMove.draw())}>
            Kartını çek
          </Button>
        ),
      };
    case "die": {
      const owner = board.tiles[me.pos]!.owner;
      const both = R.tiles.every((t) => t.kind !== "utility" || board.tiles[t.id]!.owner === owner);
      const factor = R.utilityFactor[both ? 1 : 0]!;
      return {
        title: place.name,
        hint: `Zarın ${factor} katını ödersin, en çok ${money(factor * 6)}.`,
        buttons: (
          <Button tone="main" className="tth-big" off={busy} onPress={() => act(turkiyeMove.die())}>
            Tek zar at
          </Button>
        ),
      };
    }
    case "debt": {
      const missing = Math.max(0, (board.debt?.amount ?? 0) - me.money);
      const worth = raisable(board, mySeat);
      return {
        title: `Borcun için ${money(missing)} eksik`,
        hint:
          worth >= missing
            ? `Ev sat ya da ipotek et. En çok ${money(worth)} toplarsın.`
            : `Satabileceklerin ${money(worth)}, borcuna yetmiyor.`,
        buttons: (
          <>
            {worth > 0 && (
              <Button tone="main" expanded={placesOpen} onPress={onPlaces}>
                {placesOpen ? "Listeyi kapat" : "Satacaklarını seç"}
              </Button>
            )}
            <BankruptButton busy={busy} act={act} />
          </>
        ),
      };
    }
    case "end": {
      const canGrow = board.tiles.some(
        (tile, id) =>
          tile.owner === mySeat && tileRule(id).kind === "city" && canBuild(board, id) === "",
      );
      return {
        title: "Turun bitti mi?",
        hint: canGrow ? "Bölgen tamam, ev dikebilirsin." : undefined,
        buttons: (
          <>
            {canGrow && (
              <Button expanded={placesOpen} onPress={onPlaces}>
                Ev dik
              </Button>
            )}
            <Button tone="main" className="tth-big" off={busy} onPress={() => act(turkiyeMove.end())}>
              Turu bitir
            </Button>
          </>
        ),
      };
    }
    default:
      return null;
  }
}

export function ActionDock(props: Props) {
  const { board, settled, mySeat, deadline, busy, act } = props;
  // The trade screen and the result screen speak for themselves.
  if (board.phase === "trade" || board.phase === "over" || board.phase === "auction") return null;

  const actor = actorOf(props);
  const me = board.seats[mySeat];
  let offer: Offer | null = null;
  if (me?.away && !me.bankrupt) {
    offer = {
      title: "Uzakta görünüyorsun",
      hint: "Sıran kendiliğinden oynanıyor.",
      buttons: (
        <Button tone="main" className="tth-big" off={busy} onPress={() => act(turkiyeMove.back())}>
          Döndüm
        </Button>
      ),
    };
  } else if (settled && !board.paused && me && !me.bankrupt && actor === mySeat) {
    offer = offerOf(props);
  }
  const clock = settled && <TimeBar deadline={deadline} total={clockSeconds(board, actor)} />;

  if (!offer) {
    return (
      <section className="tth-dock tth-dock-line tth-paper" aria-label="Sıra">
        <p aria-live="polite">
          {board.seats[actor] && !board.paused && <SeatBadge seat={actor} size={26} />}
          <span>{lineOf(props, actor)}</span>
        </p>
        {clock}
      </section>
    );
  }
  return (
    <section className="tth-dock tth-sign" aria-label="Sıra sende">
      <p aria-live="polite">
        <b>{offer.title}</b>
        {offer.hint && <span>{offer.hint}</span>}
      </p>
      <div className="tth-dock-acts" key={board.phase}>
        {offer.buttons}
      </div>
      {clock}
    </section>
  );
}
