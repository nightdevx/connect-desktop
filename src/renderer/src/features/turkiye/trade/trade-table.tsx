import { type CSSProperties, useEffect, useState } from "react";

import { turkiyeMove } from "@shared/turkiye";
import type { TurkiyePanelProps } from "../contract";
import { money, nameOf, tileRule } from "../hud/helpers";
import { Icon, PawnMark, SeatBadge } from "../hud/icons";
import { MiniDeed } from "../hud/mini-deed";
import { Button, IDLE_FOCUS, useAdoptFocus, useSecondsLeft } from "../hud/parts";
import { inkOn, usePawnOf } from "../hud/seat-pawns";
import { TeamMark } from "../hud/team-mark";
import { press } from "../press";
import { clampMoney, completions, houseLocked, inGame, offerStillPossible, regionName, sumOf } from "./trade-logic";
import type { Trade } from "./use-trade";

const MONEY_STEP = 50;
/** The long idle limit is no hurry: the clock shows for the last minute only. */
const HURRY = 60;
/** An offer that has just come, or was changed, cannot be taken before it was seen. */
const SEEN_MS = 700;

type Side = "give" | "want";

/** Who still trades, how many of them are done, and the clock once it matters. */
function useRound({ table, board, deadline }: Pick<TurkiyePanelProps, "table" | "board" | "deadline">) {
  const left = useSecondsLeft(deadline);
  const present = board.seats.filter((seat, index) => inGame(table, board, index) && seat.online);
  const seconds = left !== null && left <= HURRY ? Math.ceil(left) : null;
  return {
    done: `${present.filter((seat) => seat.ready).length} / ${present.length}`,
    clock: seconds !== null && (
      <p className="ttr-clock" data-low={seconds <= 10 || undefined} role="timer" title="Takas kapanıyor">
        {Math.floor(seconds / 60)}:{String(seconds % 60).padStart(2, "0")}
      </p>
    ),
  };
}

interface Props extends TurkiyePanelProps {
  trade: Trade;
  onOpen: (tile: number) => void;
  onLook: (tile: number | null) => void;
}

/** Money lies among the cards as one more card. */
function Cash({ label, amount, most, onSet }: { label: string; amount: number; most: number; onSet?: (amount: number) => void }) {
  return (
    <div className="ttr-cash" data-none={amount === 0 || undefined}>
      <b>Para</b>
      {onSet ? (
        <>
          <label>
            <span aria-hidden="true">₺</span>
            <input
              type="text"
              inputMode="numeric"
              aria-label={`${label}, en çok ${money(most)}`}
              style={{ "--chars": amount.toLocaleString("tr-TR").length } as CSSProperties}
              value={amount.toLocaleString("tr-TR")}
              onFocus={(event) => event.target.select()}
              onChange={(event) => onSet(clampMoney(Number(event.target.value.replace(/\D/g, "")), most))}
            />
          </label>
          <span className="ttr-cash-steps">
            <button
              type="button"
              aria-label={`${label}: ${money(MONEY_STEP)} azalt`}
              {...press(amount <= 0, () => onSet(clampMoney(amount - MONEY_STEP, most)))}
            >
              <svg viewBox="0 0 12 12" aria-hidden="true"><path d="M2 6h8" /></svg>
            </button>
            <button
              type="button"
              aria-label={`${label}: ${money(MONEY_STEP)} artır`}
              {...press(amount >= most, () => onSet(clampMoney(amount + MONEY_STEP, most)))}
            >
              <svg viewBox="0 0 12 12" aria-hidden="true"><path d="M6 2v8M2 6h8" /></svg>
            </button>
          </span>
        </>
      ) : (
        <strong>{money(amount)}</strong>
      )}
    </div>
  );
}

/** The trade round in the place of the dock: what one gives on the left, what the
 *  other gives on the right, and the one decision between them. */
export function TradeTable(props: Props) {
  const { table, board, mySeat, settled, busy, act, trade, onOpen, onLook } = props;
  const { others, partner, deal, draft } = trade;
  const box = useAdoptFocus<HTMLElement>("trade", IDLE_FOCUS);
  const locked = busy || !settled;
  const name = (seat: number): string => nameOf(table, mySeat, seat);
  const lookOf = usePawnOf();

  const incoming = deal !== null && deal.to === mySeat;
  const [seen, setSeen] = useState(-1);
  const newest = incoming ? deal.id : -1;
  useEffect(() => {
    const timer = window.setTimeout(() => setSeen(newest), SEEN_MS);
    return () => window.clearTimeout(timer);
  }, [newest]);

  const { clock, done } = useRound(props);
  const ready = board.seats[mySeat]!.ready;

  /** What a tab says under the name, if there is anything to say. */
  const stateOf = (seat: number): string => {
    const open = trade.dealWith(seat);
    if (open) return open.to === mySeat ? "Teklif etti" : "Bekliyor";
    if (!board.seats[seat]!.online) return "Koptu";
    return board.seats[seat]!.ready ? "Bitirdi" : "";
  };

  const whole = partner < 0 ? [] : completions(board, { from: mySeat, to: partner, give: draft.give, want: draft.want });
  const tray = (side: Side) => {
    const giver = side === "give" ? mySeat : partner;
    const taker = side === "give" ? partner : mySeat;
    const tiles = draft[side];
    const cash = draft[side === "give" ? "giveMoney" : "wantMoney"];
    const { color } = lookOf(giver);
    const title = side === "give" ? "Sen verirsin" : `${name(partner)} verir`;
    const regions = whole.filter(({ seat }) => seat === taker);
    const sum = sumOf(board, tiles, cash);
    const hint = !board.tiles.some((place, tile) => place.owner === giver && !houseLocked(board, tile))
      ? "Takas edilecek yeri yok"
      : side === "give"
        ? "Vereceğin yere soldan tıkla"
        : "İstediğin yere sağdan tıkla";
    return (
      <section
        className="ttr-tray"
        data-side={side}
        style={{ "--tt-seat": color, "--on": inkOn(color) } as CSSProperties}
        aria-label={title}
      >
        <h3>
          <PawnMark seat={giver} size={42} />
          <span title={title}>{title}</span>
          {sum > 0 && <small title="Yerlerin fiyatı ve para">{money(sum)}</small>}
        </h3>
        <div className="ttr-cards">
          {tiles.length === 0 ? (
            (!deal || cash === 0) && <p>{deal ? "Karşılıksız" : hint}</p>
          ) : (
            <ul>
              {tiles.map((tile) => (
                <li key={tile}>
                  <MiniDeed
                    board={board}
                    tile={tile}
                    badge={deal ? undefined : "out"}
                    onOpen={(id) => {
                      onOpen(id);
                      if (!deal) trade.toggle(id);
                    }}
                    onLook={onLook}
                  />
                </li>
              ))}
            </ul>
          )}
          {(!deal || cash > 0) && (
            <Cash
              label={`${title}, para`}
              amount={cash}
              most={board.seats[giver]!.money}
              onSet={deal ? undefined : (amount) => trade.setCash(side, amount)}
            />
          )}
        </div>
        <p className="ttr-note">
          {regions.map(({ region }) => (
            <span key={region} data-good={taker === mySeat || undefined}>
              {taker === mySeat
                ? `${regionName(region)} ${board.seats[mySeat]!.team ? "takımında" : "sende"} tamamlanır`
                : `${name(taker)} için ${regionName(region)} tamamlanır`}
            </span>
          ))}
        </p>
      </section>
    );
  };

  const middle = () => {
    if (incoming) {
      const possible = offerStillPossible(board, deal);
      return (
        <>
          <Button
            tone="main"
            className="ttr-go"
            off={locked || !possible || seen !== deal.id}
            reason={possible ? "" : "Artık yapılamıyor"}
            onPress={() => {
              trade.drop();
              act(turkiyeMove.accept(deal.id));
            }}
          >
            Kabul et
          </Button>
          <Button off={!board.seats[partner]!.online} onPress={trade.rewrite}>
            Karşı teklif
          </Button>
          <Button tone="quiet" off={locked} onPress={() => act(turkiyeMove.reject(deal.id))}>
            Reddet
          </Button>
        </>
      );
    }
    if (deal) {
      return (
        <>
          <p role="status">
            <b>Gönderildi</b>
            Yanıt bekleniyor
          </p>
          <Button
            off={locked}
            onPress={() => {
              trade.rewrite();
              act(turkiyeMove.cancel(deal.id));
            }}
          >
            Geri çek
          </Button>
        </>
      );
    }
    const empty = draft.give.length + draft.want.length === 0;
    return (
      <>
        {!trade.under && (
          <span className="ttr-swap">
            <Icon name="swap" size={26} />
          </span>
        )}
        <Button
          tone="main"
          className="ttr-go"
          off={locked || empty}
          onPress={() => act(turkiyeMove.offer(partner, draft.give, draft.giveMoney, draft.want, draft.wantMoney))}
        >
          Teklifi gönder
        </Button>
        {trade.under ? (
          <Button tone="quiet" onPress={trade.drop}>
            {trade.under.from === mySeat ? "Gönderdiğine dön" : "Gelen teklife dön"}
          </Button>
        ) : (
          <small>{empty ? "En az bir yer seç" : trade.returned ? "Kabul edilmedi, istersen değiştir" : ""}</small>
        )}
      </>
    );
  };

  const calls = others.filter((seat) => trade.dealWith(seat)?.to === mySeat);
  return (
    <section ref={box} tabIndex={-1} className="ttr-table tth-sign" aria-label="Takas turu">
      <header className="ttr-top">
        <h2 data-crowd={others.length > 3 || undefined}>Kiminle takas?</h2>
        <div className="ttr-who" role="group" aria-label="Kiminle takas?">
          {others.map((seat) => {
            const state = stateOf(seat);
            const { online, team } = board.seats[seat]!;
            return (
              <button
                key={seat}
                type="button"
                className="ttr-tab"
                style={{ "--tt-seat": lookOf(seat).color } as CSSProperties}
                aria-pressed={seat === partner}
                data-calls={trade.dealWith(seat)?.to === mySeat || undefined}
                title={name(seat)}
                {...press(!online && !trade.dealWith(seat), () => trade.choose(seat))}
              >
                <i>
                  <SeatBadge seat={seat} size={34} />
                </i>
                <b>
                  {team > 0 && <TeamMark team={team} size={12} />}
                  {name(seat)}
                </b>
                {state && <small>{state}</small>}
              </button>
            );
          })}
        </div>
        {clock}
        <button
          type="button"
          className="ttr-done"
          aria-pressed={ready}
          title="Herkes bitirince takas turu kapanır"
          {...press(locked, () => act(turkiyeMove.ready(!ready)))}
        >
          <i>{ready && <Icon name="check" size={14} />}</i>
          Takasım bitti
          <b>{done}</b>
        </button>
      </header>
      <p className="tth-sr" aria-live="polite">
        {calls.map((seat) => `${name(seat)} sana takas teklif etti`).join(". ")}
      </p>
      {partner < 0 ? (
        <p className="ttr-nobody">Şu an takas yapılabilecek kimse yok.</p>
      ) : (
        <div className="ttr-mat" data-deal={incoming ? "in" : deal ? "sent" : undefined} key={partner}>
          {tray("give")}
          <div className="ttr-mid">{middle()}</div>
          {tray("want")}
        </div>
      )}
    </section>
  );
}

/** The round for whoever only watches: what lies open between the others. */
export function TradeWatch(props: TurkiyePanelProps) {
  const { table, board, mySeat } = props;
  const { clock, done } = useRound(props);
  const offers = board.trade?.offers ?? [];
  const what = (tiles: number[], cash: number): string =>
    [...tiles.map((tile) => tileRule(tile).name), cash > 0 && money(cash)].filter(Boolean).join(", ") || "Karşılıksız";
  const side = (seat: number, tiles: number[], cash: number) => (
    <span>
      <SeatBadge seat={seat} size={22} />
      <span>
        <b>{nameOf(table, mySeat, seat)}</b> {what(tiles, cash)}
      </span>
    </span>
  );
  return (
    <section className="ttr-watch tth-paper" aria-label="Takas turu">
      <header>
        <h2>Takas turu</h2>
        <p>
          Bitiren <b>{done}</b>
        </p>
        {clock}
      </header>
      {offers.length === 0 ? (
        <p>Oyuncular aralarında takas yapıyor. Şu an açık teklif yok.</p>
      ) : (
        <ul className="tth-scroll">
          {[...offers].reverse().map(({ id, from, to, give, giveMoney, want, wantMoney }) => (
            <li key={id}>
              {side(from, give, giveMoney)}
              <Icon name="swap" size={18} />
              {side(to, want, wantMoney)}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
