import { useCallback, useEffect, useRef, useState } from "react";

import type { TurkiyeHudProps } from "../contract";

import { ActionDock } from "./action-dock";
import { Auction } from "./auction";
import { CardReveal } from "./card-reveal";
import { EventFeed } from "./event-feed";
import { arrivalOf } from "./helpers";
import { MyPlaces } from "./my-places";
import { Places } from "./places";
import { PlayerBar } from "./player-bar";
import { TileCard } from "./tile-card";
import { TradeButton } from "./trade-button";

/** Air between the board and the column it makes room for. */
const AIR = 10;
/** Where the lowest tag under the player bar ends, with some air. */
const BAR = 104;

interface Props extends TurkiyeHudProps {
  /** How many pixels the panels take from the board: on the right, at the bottom and at the top. */
  cover: (right: number, bottom: number, top?: number) => void;
  /** The rules are open, in the place of the side panels. */
  rules: boolean;
}

export function TurkiyeHud(props: Props) {
  const { table, board, mySeat, busy, act, selectedTile, selectTile } = props;
  const { reveal, onRevealDone, focus, cover, rules } = props;
  // A card being read counts as an animation still running.
  const settled = props.settled && reveal === null;
  const [openSeat, setOpenSeat] = useState<number | null>(null);
  const me = board.seats[mySeat];
  const { phase } = board;
  // The trade sheet covers the side panel's place, so nothing opens under it.
  const trading = phase === "trade";
  if (trading && openSeat !== null) setOpenSeat(null);
  useEffect(() => {
    if (trading && selectedTile !== null) selectTile(null);
  }, [trading, selectedTile, selectTile]);

  // My own list is there to raise money with; what I own lies on the table.
  if (openSeat === mySeat && phase !== "buy" && phase !== "debt") setOpenSeat(null);

  const toggleSeat = (seat: number) => {
    if (trading) return;
    selectTile(null);
    setOpenSeat(openSeat === seat && selectedTile === null ? null : seat);
  };
  const openTile = (tile: number) => {
    if (trading) return;
    selectTile(tile);
    focus({ kind: "tile", tile });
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
  if (trading || rules) {
    // Nothing: the sheet or the rules lie there.
  } else if (selectedTile !== null) {
    shown = selectedTile;
    side = (
      <TileCard
        key={selectedTile}
        {...tileProps}
        tile={selectedTile}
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
  } else if (arrival && closed !== came) {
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

  const hud = useRef<HTMLDivElement>(null);
  const column = useRef<HTMLDivElement>(null);
  const foot = useRef<HTMLDivElement>(null);
  // The room is kept for the whole game, whether a card is up or not: a board
  // that moves aside for every card never comes to rest.
  const measure = useCallback((): void => {
    if (!hud.current || !column.current || !foot.current) return;
    // The HUD is zoomed in big windows, the canvas is not.
    const room = hud.current.getBoundingClientRect();
    cover(
      room.right - column.current.getBoundingClientRect().left + AIR,
      room.bottom - foot.current.getBoundingClientRect().top + AIR,
      (BAR * room.width) / hud.current.clientWidth,
    );
  }, [cover]);
  useEffect(() => {
    measure();
    window.addEventListener("resize", measure);
    return () => {
      window.removeEventListener("resize", measure);
      cover(0, 0);
    };
  }, [measure, cover]);

  return (
    <div
      ref={hud}
      className="tth-hud"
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
          // My own places lie on the table already.
          if (seat !== mySeat) toggleSeat(seat);
          focus({ kind: "seat", seat });
        }}
      />
      <div ref={foot} className="tth-foot">
        {me && !me.bankrupt && !trading && phase !== "over" && (
          <MyPlaces {...props} settled={settled} shown={shown} onOpen={openTile} />
        )}
        {phase === "auction" ? (
          <Auction {...props} settled={settled} />
        ) : (
          <ActionDock
            {...props}
            settled={settled}
            placesOpen={openSeat === mySeat && selectedTile === null}
            onPlaces={() => toggleSeat(mySeat)}
            onTile={openTile}
          />
        )}
      </div>
      <div ref={column} className="tth-column">
        {side}
        {!trading && (
          <EventFeed table={table} events={board.events} mySeat={mySeat} brief={rules}>
            <TradeButton {...props} />
          </EventFeed>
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
