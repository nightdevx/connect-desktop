import {
  CheckOutlined,
  ClockCircleOutlined,
  HomeFilled,
  LockOutlined,
  MinusOutlined,
  PlusOutlined,
} from "@ant-design/icons";
import { type CSSProperties, useEffect, useState } from "react";
import {
  TURKIYE_REGION_COLORS,
  type TurkiyeOffer,
  sameSide,
  turkiyeMove,
} from "@shared/turkiye";
import { TURKIYE_RULES } from "@shared/turkiye-rules";
import type { TurkiyeTradeProps } from "../contract";
import { press } from "../press";
import { cashAction, propertyMoves } from "../hud/helpers";
import { TeamMark, teamName } from "../hud/team-mark";
import { useAdoptFocus } from "../hud/parts";
import { type PawnLook, usePawnOf } from "../hud/seat-pawns";
import {
  type Draft,
  EMPTY_DRAFT,
  type OfferRow,
  arrangeOffers,
  clampMoney,
  completions,
  counterDraft,
  draftProblem,
  holdings,
  houseLocked,
  inGame,
  money,
  offerStillPossible,
  regionCount,
  regionName,
  sanitizeDraft,
} from "./trade-logic";

const MONEY_STEP = 50;

const seatStyle = ({ color }: PawnLook) => ({ "--tt-seat": color }) as CSSProperties;

/** A place as a licence plate: the band carries the region colour and code. */
function PlateFace({ tile }: { tile: number }) {
  const rule = TURKIYE_RULES.tiles[tile];
  const region = rule.region;
  return (
    <>
      <i
        className="tt-tr-band"
        data-region={region || "diger"}
        style={region ? { background: TURKIYE_REGION_COLORS[region] } : undefined}
      >
        {rule.plate || "TR"}
      </i>
      <span className="tt-tr-name">{rule.name}</span>
    </>
  );
}

function SeatDot({ seat }: { seat: number }) {
  return <i className="tt-tr-dot" style={seatStyle(usePawnOf()(seat))} />;
}

function useSecondsLeft(deadline: number): number | null {
  const [now, setNow] = useState(() => performance.now());
  useEffect(() => {
    if (!deadline) return;
    const tick = () => setNow(performance.now());
    // At once too: a clock that starts after mount would show a stale "now".
    const first = window.setTimeout(tick);
    const timer = window.setInterval(tick, 250);
    return () => {
      window.clearTimeout(first);
      window.clearInterval(timer);
    };
  }, [deadline]);
  return deadline ? Math.max(0, Math.ceil((deadline - now) / 1000)) : null;
}

export function TurkiyeTrade(props: TurkiyeTradeProps) {
  const { table, board, mySeat, settled, busy, act, deadline, highlight } = props;
  const pawnOf = usePawnOf();
  const name = (seat: number) =>
    seat === mySeat ? "Sen" : (table.players[seat]?.username ?? "Oyuncu");
  const offers = board.trade?.offers ?? [];
  const trading = mySeat >= 0 && inGame(table, board, mySeat);
  const locked = busy || !settled;
  const moves = propertyMoves(table, board, mySeat);

  const [picked, setPicked] = useState<Draft>(EMPTY_DRAFT);
  const draft = trading ? sanitizeDraft(table, board, mySeat, picked) : EMPTY_DRAFT;
  // Selling and mortgaging act at once, so their buttons wait behind a switch.
  const [raising, setRaising] = useState(false);
  const box = useAdoptFocus<HTMLElement>(trading);
  // The offer under the pointer or keyboard; the board outlines its places.
  const [looked, setLooked] = useState<number | null>(null);

  const lookedOffer = offers.find((offer) => offer.id === looked);
  const outlined = (
    lookedOffer ? [...lookedOffer.give, ...lookedOffer.want] : [...draft.give, ...draft.want]
  ).join();
  useEffect(() => {
    highlight(outlined ? outlined.split(",").map(Number) : []);
  }, [outlined, highlight]);
  useEffect(() => () => highlight([]), [highlight]);

  // Rows are adjusted while rendering, so a closed offer never leaves for a frame.
  const [hover, setHover] = useState(false);
  const [keys, setKeys] = useState(false);
  const hold = hover || keys;
  const stamp = `${offers.map((offer) => offer.id).join()}|${hold}`;
  const [list, setList] = useState(() => ({
    stamp,
    rows: arrangeOffers([], offers, mySeat, false),
  }));
  if (list.stamp !== stamp) {
    setList({ stamp, rows: arrangeOffers(list.rows, offers, mySeat, hold) });
  }
  // Fresh objects each render: an offer's content comes from the board, not the row.
  const rows = list.rows.map((row) => ({
    ...row,
    offer: offers.find((offer) => offer.id === row.offer.id) ?? row.offer,
  }));

  const toMe = offers.filter((offer) => offer.to === mySeat);
  const latest = toMe.reduce<TurkiyeOffer | null>(
    (last, offer) => (!last || offer.id > last.id ? offer : last),
    null,
  );
  const stillTrading = board.seats
    .map((_, seat) => seat)
    .filter(
      (seat) => inGame(table, board, seat) && board.seats[seat].online && !board.seats[seat].ready,
    );
  const left = useSecondsLeft(deadline);
  // The long idle limit is no hurry: the clock shows for the last minute only.
  const seconds = left !== null && left <= 60 ? left : null;
  const ready = trading && board.seats[mySeat].ready;

  const look = (id: number | null) => ({
    onPointerEnter: () => setLooked(id),
    onPointerLeave: () => setLooked(null),
    onFocus: () => setLooked(id),
    onBlur: () => setLooked(null),
  });

  const offerCard = ({ offer, gone }: OfferRow) => {
    const mine = offer.from === mySeat;
    const forMe = offer.to === mySeat;
    const possible = offerStillPossible(board, offer);
    const side = (label: string, tiles: number[], cash: number) => (
      <div className="tt-offer-side">
        <dt>{label}</dt>
        <dd>
          {tiles.map((tile) => (
            <span className="tt-tr-plate" key={tile}>
              <PlateFace tile={tile} />
              {board.tiles[tile]?.mortgaged && <small>ipotekli</small>}
            </span>
          ))}
          {cash > 0 && <b className="tt-offer-cash">{money(cash)}</b>}
          {tiles.length === 0 && cash === 0 && <span className="tt-offer-none">Bir şey yok</span>}
        </dd>
      </div>
    );
    return (
      <li
        key={offer.id}
        className={`tt-offer${forMe ? " is-for-me" : ""}${gone ? " is-gone" : ""}`}
        {...look(offer.id)}
      >
        <h4>
          <SeatDot seat={mine ? offer.to : offer.from} />
          <span>
            {forMe
              ? `${name(offer.from)} teklif ediyor`
              : mine
                ? `${name(offer.to)} için teklifin`
                : `${name(offer.from)} ile ${name(offer.to)}`}
          </span>
          {gone && <em>kapandı</em>}
        </h4>
        <dl className={forMe || mine ? "is-inline" : ""}>
          {forMe ? (
            <>
              {side("Verirsin", offer.want, offer.wantMoney)}
              {side("Alırsın", offer.give, offer.giveMoney)}
            </>
          ) : mine ? (
            <>
              {side("Verirsin", offer.give, offer.giveMoney)}
              {side("Alırsın", offer.want, offer.wantMoney)}
            </>
          ) : (
            <>
              {side(`${name(offer.from)} verir`, offer.give, offer.giveMoney)}
              {side(`${name(offer.to)} verir`, offer.want, offer.wantMoney)}
            </>
          )}
        </dl>
        {!gone && completed(offer)}
        {trading && forMe && (
          <div className="tt-offer-actions">
            <button
              type="button"
              className="tt-tr-btn is-go"
              {...press(locked || gone || !possible, () => act(turkiyeMove.accept(offer.id)))}
            >
              <CheckOutlined aria-hidden /> Kabul et
            </button>
            <button
              type="button"
              className="tt-tr-btn"
              {...press(locked || gone, () => act(turkiyeMove.reject(offer.id)))}
            >
              Reddet
            </button>
            <button
              type="button"
              className="tt-tr-btn"
              {...press(gone || !board.seats[offer.from].online, () => setPicked(counterDraft(offer)))}
            >
              Karşı teklif
            </button>
          </div>
        )}
        {trading && mine && (
          <div className="tt-offer-actions">
            <button
              type="button"
              className="tt-tr-btn"
              {...press(locked || gone, () => act(turkiyeMove.cancel(offer.id)))}
            >
              Geri çek
            </button>
          </div>
        )}
        {!gone && !possible && (
          <p className="tt-offer-void">Artık yapılamıyor: yerler ya da para değişti.</p>
        )}
      </li>
    );
  };

  const completed = (swap: Parameters<typeof completions>[1]) => {
    const done = completions(board, swap);
    if (done.length === 0) return null;
    return (
      <ul className="tt-completes">
        {done.map(({ seat, region }) => (
          <li key={`${seat}-${region}`} className={seat === mySeat ? "is-mine" : ""}>
            {seat === mySeat
              ? `${regionName(region)} ${board.seats[mySeat].team ? "takımında" : "sende"} tamamlanır`
              : `${name(seat)} için ${regionName(region)} tamamlanır`}
          </li>
        ))}
      </ul>
    );
  };

  const sideColumn = (kind: "give" | "want") => {
    const owner = kind === "give" ? mySeat : draft.partner;
    const other = kind === "give" ? draft.partner : mySeat;
    const chosen = draft[kind];
    const cashKey = kind === "give" ? "giveMoney" : "wantMoney";
    const cash = board.seats[owner]?.money ?? 0;
    const title = kind === "give" ? "Sen verirsin" : "Sen alırsın";
    const toggle = (tile: number) =>
      setPicked({
        ...draft,
        [kind]: chosen.includes(tile) ? chosen.filter((id) => id !== tile) : [...chosen, tile],
      });
    const setCash = (value: number) =>
      setPicked({ ...draft, [cashKey]: clampMoney(value, cash) });
    // What can be traded comes first; regions locked by houses sink.
    const lockedGroup = (tiles: number[]) => Number(houseLocked(board, tiles[0]));
    const groups = (owner >= 0 ? holdings(board, owner) : []).sort(
      (a, b) => lockedGroup(a.tiles) - lockedGroup(b.tiles),
    );
    return (
      <section className="tt-side" aria-label={title}>
        <header className="tt-money">
          <div className="tt-money-title">
            <h3>{title}</h3>
            <small>
              en çok {money(cash)}
              {kind === "want" && ` · ${name(owner)}`}
            </small>
          </div>
          <button
            type="button"
            className="tt-tr-btn"
            aria-label={`${title}: parayı ${money(MONEY_STEP)} azalt`}
            {...press(draft[cashKey] <= 0, () => setCash(draft[cashKey] - MONEY_STEP))}
          >
            <MinusOutlined aria-hidden />
          </button>
          <label>
            <span aria-hidden>₺</span>
            <input
              type="text"
              inputMode="numeric"
              aria-label={`${title}: para, en çok ${money(cash)}`}
              value={draft[cashKey].toLocaleString("tr-TR")}
              onFocus={(event) => event.target.select()}
              onChange={(event) => setCash(Number(event.target.value.replace(/\D/g, "")))}
            />
          </label>
          <button
            type="button"
            className="tt-tr-btn"
            aria-label={`${title}: parayı ${money(MONEY_STEP)} artır`}
            {...press(draft[cashKey] >= cash, () => setCash(draft[cashKey] + MONEY_STEP))}
          >
            <PlusOutlined aria-hidden />
          </button>
        </header>
        <div className="tt-places">
          {groups.length === 0 && (
            <p className="tt-empty">
              {kind === "give" ? "Henüz yerin yok." : "Henüz yeri yok."} Yalnız para konabilir.
            </p>
          )}
          {kind === "give" && groups.length > 0 && (
            <button
              type="button"
              className="tt-tr-btn tt-raise"
              aria-pressed={raising}
              onClick={() => setRaising(!raising)}
            >
              <span className="tt-box" aria-hidden>
                {raising && <CheckOutlined />}
              </span>
              Para topla
            </button>
          )}
          {groups.map((group) => {
            const houses = lockedGroup(group.tiles) === 1;
            const theirs =
              group.id !== "diger" && other >= 0 ? regionCount(board, other, group.id).have : 0;
            return (
              <div className="tt-group" key={group.id} role="group" aria-label={group.name}>
                <h5>
                  <span>{group.name}</span>
                  <b>
                    {group.tiles.length} / {group.total}
                  </b>
                  {theirs > 0 && (
                    <small>
                      {other !== mySeat ? `${name(other)}:` : board.seats[mySeat].team ? "takımında" : "sende"}{" "}
                      {theirs} / {group.total}
                    </small>
                  )}
                </h5>
                {houses && (
                  <p className="tt-group-why">
                    <LockOutlined aria-hidden /> Evler satılmadan takas edilmez
                  </p>
                )}
                <ul>
                  {group.tiles.map((tile) => {
                    const off = houseLocked(board, tile);
                    const state = board.tiles[tile];
                    const cashIn = kind === "give" && raising ? cashAction(board, tile, moves) : null;
                    const placeName = TURKIYE_RULES.tiles[tile].name;
                    return (
                      <li key={tile} className={cashIn ? "is-wide" : ""}>
                        <button
                          type="button"
                          className={`tt-tr-plate tt-place${off ? " is-locked" : ""}`}
                          aria-pressed={chosen.includes(tile)}
                          title={off ? "Önce bölgedeki evler satılmalı" : undefined}
                          {...press(off, () => toggle(tile))}
                        >
                          <PlateFace tile={tile} />
                          {state.mortgaged && <small>ipotekli</small>}
                          {state.level > 0 && (
                            <small>
                              <HomeFilled aria-hidden />
                              {state.level === 5 ? "otel" : `${state.level} ev`}
                            </small>
                          )}
                          {chosen.includes(tile) && <CheckOutlined className="tt-tick" aria-hidden />}
                        </button>
                        {cashIn && (
                          <button
                            type="button"
                            className="tt-tr-btn tt-sell"
                            aria-label={[`${placeName}: ${cashIn.label}`, cashIn.amount, cashIn.verdict]
                              .filter(Boolean)
                              .join(", ")}
                            {...press(locked || cashIn.verdict !== "", () => act(cashIn.move))}
                          >
                            <span>
                              {cashIn.label} {cashIn.amount}
                            </span>
                            {cashIn.verdict && <small>{cashIn.verdict}</small>}
                          </button>
                        )}
                      </li>
                    );
                  })}
                </ul>
              </div>
            );
          })}
        </div>
      </section>
    );
  };

  const problem = trading ? draftProblem(draft, offers, mySeat) : null;
  const summary = (tiles: number[], cash: number) =>
    [...tiles.map((tile) => TURKIYE_RULES.tiles[tile].name), ...(cash ? [money(cash)] : [])].join(
      ", ",
    ) || "bir şey yok";
  const mineAndForMe = rows.filter((row) => row.offer.to === mySeat || row.offer.from === mySeat);
  const elsewhere = rows.filter((row) => row.offer.to !== mySeat && row.offer.from !== mySeat);

  return (
    <section ref={box} tabIndex={-1} className="tt-trade" aria-label="Takas turu">
      <header className="tt-trade-head">
        <h2>Takas turu</h2>
        {seconds !== null && (
          <p className={`tt-clock${seconds <= 10 ? " is-low" : ""}`} role="timer">
            <ClockCircleOutlined aria-hidden />
            <span>Takas kapanıyor</span>
            <b>
              {Math.floor(seconds / 60)}:{String(seconds % 60).padStart(2, "0")}
            </b>
          </p>
        )}
      </header>

      <p className="tt-sr" aria-live="polite">
        {latest ? `${name(latest.from)} sana takas teklifi gönderdi` : ""}
      </p>

      {trading ? (
        <div className="tt-trade-body">
          <aside className="tt-inbox" aria-label="Teklifler">
            <header>
              <h3>Teklifler</h3>
              {toMe.length > 0 && (
                <b className="tt-inbox-count" key={latest?.id}>
                  Sana {toMe.length} teklif
                </b>
              )}
            </header>
            <div
              className="tt-inbox-scroll"
              onPointerEnter={() => setHover(true)}
              onPointerLeave={() => setHover(false)}
              onFocus={(event) => event.target.matches(":focus-visible") && setKeys(true)}
              onBlur={(event) => {
                if (!event.currentTarget.contains(event.relatedTarget)) setKeys(false);
              }}
            >
              {rows.length === 0 && (
                <p className="tt-empty">
                  Henüz teklif yok. Yerleri seçip ilk teklifi sen gönderebilirsin.
                </p>
              )}
              {mineAndForMe.length > 0 && <ul>{mineAndForMe.map(offerCard)}</ul>}
              {elsewhere.length > 0 && (
                <ul className="tt-elsewhere" aria-label="Diğer oyuncuların teklifleri">
                  {elsewhere.map(({ offer, gone }) => (
                    <li key={offer.id} className={gone ? "is-gone" : ""}>
                      {name(offer.from)} ile {name(offer.to)} arasında teklif
                      {gone ? " (kapandı)" : ""}
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </aside>

          <div className="tt-builder">
            <div className="tt-partners" role="group" aria-label="Kiminle takas">
              {board.seats.map((seat, index) => {
                if (index === mySeat || !inGame(table, board, index)) return null;
                const note = !seat.online ? "çevrimdışı" : seat.ready ? "bitsin dedi" : "";
                return (
                  <button
                    key={index}
                    type="button"
                    className="tt-partner"
                    style={seatStyle(pawnOf(index))}
                    aria-pressed={draft.partner === index}
                    title={name(index)}
                    {...press(!seat.online, () =>
                      setPicked({ ...draft, partner: index, want: [], wantMoney: 0 }),
                    )}
                  >
                    <SeatDot seat={index} />
                    <b>{name(index)}</b>
                    <small>
                      {money(seat.money)}
                      {(seat.team > 0 || note) && (
                        <em>
                          <TeamMark team={seat.team} size={13} />
                          {note ||
                            (sameSide(board.seats, index, mySeat) ? "takımında" : teamName(seat.team))}
                        </em>
                      )}
                    </small>
                  </button>
                );
              })}
            </div>
            {draft.partner >= 0 ? (
              <div className="tt-sides">
                {sideColumn("give")}
                {sideColumn("want")}
              </div>
            ) : (
              <p className="tt-empty tt-nobody">
                Şu an takas yapılabilecek oyuncu yok. Takasım bitti diyebilirsin.
              </p>
            )}
            <div className="tt-send">
              <div className="tt-send-text">
                <p>
                  <b>Verirsin:</b> {summary(draft.give, draft.giveMoney)}
                </p>
                <p>
                  <b>Alırsın:</b> {summary(draft.want, draft.wantMoney)}
                </p>
                {draft.partner >= 0 && completed({ ...draft, from: mySeat, to: draft.partner })}
              </div>
              <div className="tt-send-do">
                <button
                  type="button"
                  className="tt-tr-btn is-go is-big"
                  aria-describedby="tt-send-why"
                  {...press(locked || problem !== null, () =>
                    act(
                      turkiyeMove.offer(
                        draft.partner,
                        draft.give,
                        draft.giveMoney,
                        draft.want,
                        draft.wantMoney,
                      ),
                    ),
                  )}
                >
                  Teklifi gönder
                </button>
                <small id="tt-send-why">{problem}</small>
              </div>
            </div>
          </div>
        </div>
      ) : (
        <div className="tt-watch">
          <p>{mySeat >= 0 ? "Oyundan çıktın, takası izliyorsun." : "Takası izliyorsun."}</p>
          {rows.length === 0 ? (
            <p className="tt-empty">Henüz teklif yok.</p>
          ) : (
            <ul>{rows.map(offerCard)}</ul>
          )}
        </div>
      )}

      <footer className="tt-trade-foot">
        {trading && (
          <button
            type="button"
            className="tt-tr-btn is-ready"
            aria-pressed={ready}
            {...press(locked, () => act(turkiyeMove.ready(!ready)))}
          >
            <span className="tt-box" aria-hidden>
              {ready && <CheckOutlined />}
            </span>
            Takasım bitti
          </button>
        )}
        <div className="tt-still">
          <span>{stillTrading.length ? "Hâlâ takasta:" : "Herkes bitirdi."}</span>
          <ul>
            {stillTrading.map((seat) => (
              <li key={seat}>
                <SeatDot seat={seat} />
                <span>{name(seat)}</span>
              </li>
            ))}
          </ul>
        </div>
      </footer>
    </section>
  );
}
