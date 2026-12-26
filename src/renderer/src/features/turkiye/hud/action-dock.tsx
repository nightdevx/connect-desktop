import { useState, type ReactNode } from "react";

import type { TurkiyePanelProps } from "../contract";
import { sameSide, turkiyeMove } from "@shared/turkiye";
import { TURKIYE_RULES } from "@shared/turkiye-rules";

import {
  canBuild,
  clockSeconds,
  heldOfKind,
  helpNeeded,
  money,
  nameOf,
  raisable,
  tileRule,
} from "./helpers";
import { SeatBadge } from "./icons";
import { Button, Confirm, IDLE_FOCUS, TimeBar, useAdoptFocus } from "./parts";

const R = TURKIYE_RULES;

interface Props extends TurkiyePanelProps {
  placesOpen: boolean;
  onPlaces: () => void;
  /** Opens the card of a place. */
  onTile: (tile: number) => void;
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
      if (seat.stuck) return `${name} Trafik'te, ne yapacağını seçiyor`;
      return board.doubles > 0 ? `${name} çift attı, bir daha atacak` : `${name} zar atacak`;
    case "buy":
      return `${name}, ${place} için karar veriyor`;
    case "draw":
      return `${name} kart çekecek`;
    case "die":
      return `${name}, ${place} için tek zar atacak`;
    case "debt":
      return `${name} borcu için para topluyor, ${money(Math.max(0, (board.debt?.amount ?? 0) - seat.money))} eksik`;
    case "end":
      return `${name} sırasını bitirecek`;
    default:
      return `${name} oynuyor`;
  }
}

function BankruptButton({ busy, act }: Pick<Props, "busy" | "act">) {
  const [asking, setAsking] = useState(false);
  return (
    <>
      <Button tone="quiet" onPress={() => setAsking(true)}>
        İflas et
      </Button>
      {asking && (
        <Confirm
          label="İflas et"
          text="İflas edersen oyundan çıkarsın. Geri alınamaz."
          yes="İflas et"
          off={busy}
          onYes={() => {
            setAsking(false);
            act(turkiyeMove.bankrupt());
          }}
          onClose={() => setAsking(false)}
        />
      )}
    </>
  );
}

function offerOf(props: Props): Offer | null {
  const { board, mySeat, busy, act, placesOpen, onPlaces, onTile } = props;
  const me = board.seats[mySeat]!;
  const place = tileRule(me.pos);

  switch (board.phase) {
    case "roll":
      if (me.stuck) {
        const short = me.money < R.trafficFee;
        return {
          title: "Trafik'te sıkıştın",
          hint: "Öde ve zar at ya da bu sıranı geç.",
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
            ? `Almak için ${money(short)} eksik. Bırakırsan artırmaya katılamazsın.`
            : `Almazsan artırmaya çıkar, sen katılamazsın. Sende ${money(me.money)} var.`,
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
                {placesOpen ? "Listeyi kapat" : "Para topla"}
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
      const both = heldOfKind(board, "utility", owner) > 1;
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
      const { amount = 0, creditor = -1 } = board.debt ?? {};
      const missing = Math.max(0, amount - me.money);
      const to = creditor < 0 ? "Banka" : nameOf(props.table, mySeat, creditor);
      const worth = raisable(board, mySeat);
      const helper = board.seats.some(
        (seat, index) =>
          index !== mySeat && !seat.bankrupt && seat.money >= missing && sameSide(board.seats, index, mySeat),
      );
      return {
        title: `Borcun ${money(amount)}, ${money(missing)} eksik`,
        hint: `Alacaklı: ${to}. ${
          worth >= missing
            ? `Satış ve ipotekle en çok ${money(worth)} toplarsın.`
            : `Satabileceklerin ${money(worth)}, borcuna yetmiyor.`
        }${helper ? " Takım arkadaşın da ödeyebilir." : ""}`,
        buttons: (
          <>
            {worth > 0 && (
              <Button tone={placesOpen ? "plain" : "main"} expanded={placesOpen} onPress={onPlaces}>
                {placesOpen ? "Listeyi kapat" : "Satacaklarını seç"}
              </Button>
            )}
            <BankruptButton busy={busy} act={act} />
          </>
        ),
      };
    }
    case "end": {
      // The next one in line: houses go up evenly.
      const [next] = TURKIYE_RULES.tiles
        .filter(({ id, kind }) => kind === "city" && canBuild(board, id, mySeat) === "")
        .sort((a, b) => board.tiles[a.id]!.level - board.tiles[b.id]!.level);
      return {
        title: "Başka işin var mı?",
        hint: next ? "Bölgen tamam, ev dikebilirsin." : undefined,
        buttons: (
          <>
            {next && <Button onPress={() => onTile(next.id)}>Ev dik</Button>}
            <Button tone="main" className="tth-big" off={busy} onPress={() => act(turkiyeMove.end())}>
              Sıramı bitir
            </Button>
          </>
        ),
      };
    }
    default:
      return null;
  }
}

/** For the team-mate of somebody who is short of money. */
function helpOffer({ table, board, mySeat, busy, act }: Props): Offer | null {
  const need = helpNeeded(board, mySeat);
  if (!need) return null;
  const poor = board.seats[mySeat]!.money < need.amount;
  return {
    title: `${nameOf(table, mySeat, need.seat)} borcunu ödeyemiyor`,
    hint: `Takım arkadaşın. Sende ${money(board.seats[mySeat]!.money)} var.`,
    buttons: (
      <Button
        tone="main"
        off={busy || poor}
        reason={poor ? "Paran yetmiyor" : ""}
        onPress={() => act(turkiyeMove.help())}
      >
        Eksiği öde <b>{money(need.amount)}</b>
      </Button>
    ),
  };
}

export function ActionDock(props: Props) {
  const { board, settled, mySeat, deadline, busy, act } = props;
  // The trade screen and the result screen speak for themselves.
  const silent = board.phase === "trade" || board.phase === "over" || board.phase === "auction";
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
  } else if (settled && !board.paused && me && !me.bankrupt) {
    offer = actor === mySeat ? offerOf(props) : helpOffer(props);
  }
  // The section, not its button: an Enter pressed once more must not buy a place.
  const box = useAdoptFocus<HTMLElement>(silent ? "" : `${board.phase} ${offer !== null}`, IDLE_FOCUS);
  if (silent) return null;
  const clock = settled && <TimeBar deadline={deadline} total={clockSeconds(board, actor)} />;

  if (!offer) {
    return (
      <section ref={box} tabIndex={-1} className="tth-dock tth-dock-line tth-paper" aria-label="Sıra">
        <p aria-live="polite">
          {board.seats[actor] && !board.paused && <SeatBadge seat={actor} size={26} />}
          <span>{lineOf(props, actor)}</span>
        </p>
        {clock}
      </section>
    );
  }
  return (
    <section
      ref={box}
      tabIndex={-1}
      className="tth-dock tth-sign"
      aria-label={actor === mySeat ? "Sıra sende" : "Takım arkadaşın"}
    >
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
