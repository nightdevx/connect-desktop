import { useCallback, useEffect, useEffectEvent, useRef, useState } from "react";

import { turkiyeMove } from "@shared/turkiye";
import type { TurkiyeHudProps } from "../contract";
import { useGameWindow } from "../game-window";
import { TradeTable, TradeWatch } from "../trade/trade-table";
import { useTrade } from "../trade/use-trade";

import { ActionDock } from "./action-dock";
import { Auction } from "./auction";
import { CardReveal } from "./card-reveal";
import { EventFeed } from "./event-feed";
import { arrivalOf } from "./helpers";
import { Icon } from "./icons";
import { MyPlaces } from "./my-places";
import { Places } from "./places";
import { PlayerBar } from "./player-bar";
import { TileCard } from "./tile-card";
import { TradeButton } from "./trade-button";

/** Air between the board and the column it makes room for. */
const AIR = 10;
/** Where the lowest tag under the player bar ends, with some air. */
const BAR = 104;
/** The same where the view buttons lie in a row under it, and how high the line over
 *  the card stands that says what has just happened. */
const SPLIT = { bar: 128, line: 26 };

interface Props extends TurkiyeHudProps {
  /** How many pixels the panels take from the board: on the right, at the bottom and at the top. */
  cover: (right: number, bottom: number, top?: number) => void;
  /** Outlines places on the board. */
  highlight: (tiles: number[]) => void;
  /** What a click on the deck on the board does; null while there is nothing to draw. */
  onDeck: (draw: (() => void) | null) => void;
  /** The rules are open, in the place of the side panels. */
  rules: boolean;
}

export function TurkiyeHud(props: Props) {
  const { table, board, mySeat, busy, act, selectedTile, selectTile } = props;
  const { reveal, onRevealDone, focus, cover, highlight, onDeck, rules } = props;
  // A card being read counts as an animation still running.
  const settled = props.settled && reveal === null;
  const [openSeat, setOpenSeat] = useState<number | null>(null);
  const me = board.seats[mySeat];
  const { phase } = board;
  const trading = phase === "trade";
  const trade = useTrade(props);
  // Whoever trades has the board on the left, a card under it, and the trade on
  // the right.
  const split = trade !== null;
  // What somebody owns lies in their half.
  if (split && openSeat !== null) setOpenSeat(null);
  // A card that was looked at for the trade goes with it: the next one to show is
  // of the place somebody comes to.
  const wasSplit = useRef(split);
  useEffect(() => {
    if (wasSplit.current && !split) selectTile(null);
    wasSplit.current = split;
  }, [split, selectTile]);

  /** The place under the pointer, among somebody's places or in the deal: found on
   *  the map. Without one it is the place whose card is open, then the whole deal. */
  const [looked, setLooked] = useState<number | null>(null);
  if (!trade && looked !== null) setLooked(null);
  const eyed = looked ?? selectedTile;
  const outlined = trade ? (eyed !== null ? [eyed] : [...trade.draft.give, ...trade.draft.want]).join() : "";
  useEffect(() => {
    highlight(outlined ? outlined.split(",").map(Number) : []);
  }, [outlined, highlight]);
  useEffect(() => () => highlight([]), [highlight]);

  // A trade of mine went through: the open card makes way for the line that says so.
  const traded = board.events
    .filter(({ kind, seat, other }) => kind === "trade" && (seat === mySeat || other === mySeat))
    .at(-1)?.id;
  useEffect(() => {
    if (traded !== undefined) selectTile(null);
  }, [traded, selectTile]);

  // My own list is there to raise money with; what I own lies on the table.
  if (openSeat === mySeat && phase !== "buy" && phase !== "debt") setOpenSeat(null);

  const toggleSeat = (seat: number) => {
    if (trade) {
      trade.choose(seat);
      return;
    }
    selectTile(null);
    setOpenSeat(openSeat === seat && selectedTile === null ? null : seat);
  };
  const openTile = (tile: number) => {
    selectTile(tile);
    if (!trading) focus({ kind: "tile", tile });
  };
  // The camera stays with what is open and goes back once that is closed.
  useEffect(() => {
    if (trading || selectedTile !== null) return;
    if (openSeat === null || openSeat === mySeat) focus({ kind: "back" });
    else focus({ kind: "seat", seat: openSeat, glance: true });
  }, [trading, selectedTile, openSeat, mySeat, focus]);
  useEffect(() => () => focus({ kind: "back" }), [focus]);
  /** The game goes on: the eye belongs on the board again. */
  const goOn = (move: string) => {
    setOpenSeat(null);
    selectTile(null);
    act(move);
  };
  // The deck on the board is the button in the dock once more.
  const draws = settled && !busy && phase === "draw" && mySeat >= 0 && table.turn === mySeat;
  const draw = useEffectEvent(() => goOn(turkiyeMove.draw()));
  useEffect(() => {
    onDeck(draws ? () => draw() : null);
    return () => onDeck(null);
  }, [draws, onDeck]);
  /** From somebody's places into the deal; its card opens under the map. */
  const pickTile = (tile: number) => {
    selectTile(tile);
    const part = trade?.part(tile);
    if (!trade?.deal && (part === "add" || part === "in")) trade?.toggle(tile);
  };
  const tradeOf = (tile: number) => {
    const part = trade?.part(tile);
    if (!trade || !part) return undefined;
    const mine = board.tiles[tile]?.owner === mySeat;
    return {
      label: part === "in" ? "Tekliften çıkar" : mine ? "Teklife koy" : "Bunu iste",
      // Beside an offer that waits for a yes, that is the button to press.
      main: trade.deal === null && part === "add",
      off: part === "locked" ? "Önce bölgedeki evler satılmalı" : "",
      onPress: () => trade.toggle(tile),
    };
  };

  // Seat and place, not the event: a long auction pushes the walk off the list.
  const arrival = arrivalOf(board, table.turn);
  const came = arrival ? `${arrival.seat}:${arrival.tile}` : "";
  const [closed, setClosed] = useState("");
  if (closed !== "" && closed !== came) setClosed("");

  const auctioned = phase === "auction" ? (board.auction?.tile ?? null) : null;
  const tileProps = { table, board, mySeat, settled, busy, act };
  let side = null;
  let shown: number | null = null;
  if (rules && !trade) {
    // Nothing: the rules lie there.
  } else if (selectedTile !== null) {
    shown = selectedTile;
    side = (
      <TileCard
        key={selectedTile}
        {...tileProps}
        tile={selectedTile}
        trade={tradeOf(selectedTile)}
        onBack={openSeat === null ? undefined : () => selectTile(null)}
        onClose={() => {
          setOpenSeat(null);
          selectTile(null);
        }}
      />
    );
  } else if (openSeat !== null && board.seats[openSeat]) {
    side = <Places {...tileProps} seat={openSeat} onTile={openTile} onClose={() => setOpenSeat(null)} />;
  } else if (auctioned !== null) {
    shown = auctioned;
    side = <TileCard key={auctioned} {...tileProps} tile={auctioned} />;
  } else if (arrival && closed !== came && !trading) {
    shown = arrival.tile;
    side = (
      <TileCard
        key={came}
        {...tileProps}
        tile={arrival.tile}
        arrival={arrival.seat}
        onClose={() => setClosed(came)}
      />
    );
  }

  const win = useGameWindow();
  const hud = useRef<HTMLDivElement>(null);
  const column = useRef<HTMLDivElement>(null);
  const foot = useRef<HTMLDivElement>(null);
  // The room is kept for the whole game, whether a card is up or not: a board
  // that moves aside for every card never comes to rest.
  const measure = useCallback((): void => {
    if (!hud.current || !column.current || !foot.current) return;
    // The HUD is zoomed in big windows, the canvas is not.
    const room = hud.current.getBoundingClientRect();
    const zoom = room.width / hud.current.clientWidth;
    cover(
      room.right - column.current.getBoundingClientRect().left + AIR,
      room.bottom - foot.current.getBoundingClientRect().top + AIR + (split ? SPLIT.line * zoom : 0),
      (split ? SPLIT.bar : BAR) * zoom,
    );
  }, [cover, split]);
  useEffect(() => {
    measure();
    win.addEventListener("resize", measure);
    return () => {
      win.removeEventListener("resize", measure);
      cover(0, 0);
    };
  }, [win, measure, cover, trading]);

  /** What a player can put into the trade. */
  const hand = (seat: number) => (
    <MyPlaces
      key={seat}
      {...{ table, board, mySeat, settled, seat, shown }}
      badge={(tile) => {
        const part = trade?.part(tile);
        return part === "add" && trade?.deal ? undefined : (part ?? undefined);
      }}
      spread
      onOpen={pickTile}
      onLook={setLooked}
    />
  );
  const feed = (
    <EventFeed table={table} events={board.events} mySeat={mySeat} brief={rules || trading}>
      <TradeButton {...props} />
    </EventFeed>
  );

  return (
    <div
      ref={hud}
      className="tth-hud"
      data-trade={split ? "" : undefined}
      onKeyDown={(event) => {
        if (event.key !== "Escape" || (selectedTile === null && openSeat === null)) return;
        event.stopPropagation();
        if (selectedTile !== null) selectTile(null);
        else setOpenSeat(null);
      }}
    >
      <PlayerBar
        {...{ table, board, mySeat }}
        openSeat={openSeat}
        onSeat={(seat) => {
          // My own places lie on the table already: that is "Piyonum".
          if (seat !== mySeat) toggleSeat(seat);
          else if (!trading) focus({ kind: "seat", seat });
        }}
      />
      <div ref={foot} className="tth-foot">
        {me && !me.bankrupt && !trade && phase !== "over" && (
          <MyPlaces {...{ table, board, mySeat, settled, shown }} onOpen={openTile} />
        )}
        {trade ? (
          <>
            {side ?? (
              <p className="ttr-empty">
                <Icon name="card" size={26} />
                Bir yere tıkla, kartı burada açılsın
              </p>
            )}
            {feed}
          </>
        ) : trading ? (
          <TradeWatch {...props} />
        ) : phase === "auction" ? (
          <Auction {...props} settled={settled} />
        ) : (
          <ActionDock
            {...props}
            act={goOn}
            settled={settled}
            placesOpen={openSeat === mySeat && selectedTile === null}
            onPlaces={() => toggleSeat(mySeat)}
            onTile={openTile}
          />
        )}
      </div>
      <div ref={column} className="tth-column">
        {trade ? (
          <TradeTable {...props} settled={settled} trade={trade} hand={hand} onOpen={openTile} onLook={setLooked} />
        ) : (
          <>
            {side}
            {feed}
          </>
        )}
      </div>
      {reveal && (
        <CardReveal
          key={`${reveal.seat}:${reveal.card}`}
          {...{ table, mySeat, reveal }}
          onDone={onRevealDone}
        />
      )}
    </div>
  );
}
