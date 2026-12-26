import { useRef } from "react";

import type { TurkiyePanelProps } from "../contract";
import { turkiyeMove } from "@shared/turkiye";
import { TURKIYE_RULES } from "@shared/turkiye-rules";

import { clockSeconds, money, nameOf, tileRule } from "./helpers";
import { SeatBadge } from "./icons";
import { Button, IDLE_FOCUS, Plate, RegionDot, TimeBar, useAdoptFocus } from "./parts";

const STEPS = [10, 50, 100];
/** Over the opening price, which may be bid as it is. */
const OPENING = [0, 50, 100];

function Bid({
  amount,
  step,
  off,
  onBid,
}: {
  amount: number;
  step: number;
  off: boolean;
  onBid: (amount: number) => void;
}) {
  // A rival's bid can move the label between press and release. What was read
  // when the finger went down is what is sent, never more.
  const pressed = useRef<number | null>(null);
  return (
    <button
      type="button"
      className="tth-button tth-bid"
      data-tone="main"
      aria-disabled={off || undefined}
      aria-label={`${money(amount)} teklif et`}
      onPointerDown={() => {
        pressed.current = amount;
      }}
      onPointerLeave={() => {
        pressed.current = null;
      }}
      onClick={() => {
        const read = pressed.current ?? amount;
        pressed.current = null;
        if (!off) onBid(read);
      }}
    >
      <span className="tth-button-label">{money(amount)}</span>
      <small>{step > 0 ? `+${step}` : "yarı fiyat"}</small>
    </button>
  );
}

export function Auction(props: TurkiyePanelProps) {
  const { table, board, settled, mySeat, deadline, busy, act } = props;
  const auction = board.auction;
  const me = board.seats[mySeat];
  const out = !me || me.bankrupt || !auction || auction.folded.includes(mySeat);
  const box = useAdoptFocus<HTMLElement>(`${auction?.tile} ${out}`, IDLE_FOCUS);
  if (!auction) return null;

  const rule = tileRule(auction.tile);
  const leading = auction.bidder === mySeat && mySeat >= 0;
  const cash = me?.money ?? 0;
  const opening = auction.bidder < 0;
  const lowest = auction.bid + TURKIYE_RULES.auctionStep;

  let note = "";
  if (me && !me.bankrupt) {
    if (auction.folded[0] === mySeat) note = "Burayı almadın, teklif veremezsin";
    else if (auction.folded.includes(mySeat)) note = "Çekildin, artırmayı izliyorsun";
    else if (leading) note = "En yüksek teklif senin";
    else if (cash < lowest) note = `Paran yetmiyor, sende ${money(cash)} var`;
    else note = `Sende ${money(cash)} var`;
  }

  return (
    <section ref={box} tabIndex={-1} className="tth-auction tth-sign" aria-label="Açık artırma">
      <div className="tth-auction-top">
        <div className="tth-auction-place">
          <h2>
            {rule.plate && <Plate code={rule.plate} />}
            {rule.name}
          </h2>
          <p>
            {rule.region && <RegionDot region={rule.region} />}
            Açık artırma, fiyatı {money(rule.price)}
          </p>
        </div>
        {auction.folded.length > 0 && (
          <div className="tth-folded">
            Katılmayanlar
            <span>
              {auction.folded.map((seat) => (
                <span key={seat} title={nameOf(table, mySeat, seat)}>
                  <SeatBadge seat={seat} size={22} />
                  <span className="tth-sr">{nameOf(table, mySeat, seat)}</span>
                </span>
              ))}
            </span>
          </div>
        )}
        <div className="tth-auction-bid" aria-live="polite">
          {auction.bidder >= 0 ? (
            <>
              <b key={auction.bid}>{money(auction.bid)}</b>
              <span>
                <SeatBadge seat={auction.bidder} size={22} />
                <span>{nameOf(table, mySeat, auction.bidder)}</span>
              </span>
            </>
          ) : (
            <span>Henüz teklif yok</span>
          )}
        </div>
      </div>
      {!out && (
        <div className="tth-auction-acts">
          {(opening ? OPENING : STEPS).map((step, index) => {
            const amount = (opening ? lowest : auction.bid) + step;
            return (
              <Bid
                key={index}
                amount={amount}
                step={step}
                off={busy || !settled || leading || amount > cash}
                onBid={(value) => act(turkiyeMove.bid(auction.tile, value))}
              />
            );
          })}
          <Button
            onPress={() => act(turkiyeMove.fold(auction.tile))}
            off={busy || !settled || leading}
          >
            Çekil
          </Button>
        </div>
      )}
      <div className="tth-auction-foot">
        {note && <span>{note}</span>}
        <TimeBar deadline={deadline} total={clockSeconds(board, -1)} />
      </div>
    </section>
  );
}
