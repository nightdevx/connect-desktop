import { useCallback, useEffect, useRef, useState } from "react";

import type { TurkiyeHudProps } from "../contract";

import { ActionDock } from "./action-dock";
import { Auction } from "./auction";
import { CardReveal } from "./card-reveal";
import { EventFeed } from "./event-feed";
import { Icon } from "./icons";
import { Places } from "./places";
import { PlayerBar } from "./player-bar";
import { TileCard } from "./tile-card";
import { TradeButton } from "./trade-button";

/** Air between the board and the panel it makes room for. */
const AIR = 10;

interface Props extends TurkiyeHudProps {
  /** How many pixels the panels take from the board: on the right, and at the bottom. */
  cover: (right: number, bottom: number) => void;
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

  const toggleSeat = (seat: number) => {
    if (trading) return;
    selectTile(null);
    setOpenSeat(openSeat === seat && selectedTile === null ? null : seat);
  };
  const openTile = (tile: number) => {
    selectTile(tile);
    focus({ kind: "tile", tile });
  };

  // The place being decided on shows its card without a click.
  let decided: number | null = null;
  if (phase === "auction") decided = board.auction?.tile ?? null;
  else if (phase === "buy" && settled && table.turn === mySeat && me) decided = me.pos;

  let side = null;
  if (selectedTile !== null && !trading) {
    side = (
      <TileCard
        {...{ table, board, mySeat, settled, busy, act }}
        tile={selectedTile}
        onBack={openSeat === null ? undefined : () => selectTile(null)}
        onClose={() => {
          setOpenSeat(null);
          selectTile(null);
        }}
      />
    );
  } else if (openSeat !== null && board.seats[openSeat]) {
    side = (
      <Places
        {...{ table, board, mySeat, settled, busy, act }}
        seat={openSeat}
        onTile={openTile}
        onClose={() => setOpenSeat(null)}
      />
    );
  } else if (decided !== null) {
    side = <TileCard {...{ table, board, mySeat, settled, busy, act }} tile={decided} />;
  }

  const hud = useRef<HTMLDivElement>(null);
  const measure = useCallback((): void => {
    const box = hud.current;
    if (!box) return;
    // The rules belong to the window around this.
    const panel = box.parentElement?.querySelector<HTMLElement>(".tth-panel");
    const dock = box.querySelector<HTMLElement>(".tth-dock, .tth-auction");
    cover(
      panel ? box.clientWidth - panel.offsetLeft + AIR : 0,
      dock ? box.clientHeight - dock.offsetTop : 0,
    );
  }, [cover]);
  // After every drawing: the dock grows with what it asks.
  useEffect(measure);
  useEffect(() => {
    window.addEventListener("resize", measure);
    return () => {
      window.removeEventListener("resize", measure);
      cover(0, 0);
    };
  }, [measure, cover]);

  const placesOpen = openSeat === mySeat && selectedTile === null;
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
          toggleSeat(seat);
          focus({ kind: "seat", seat });
        }}
      />
      {phase === "auction" ? (
        <Auction {...props} settled={settled} />
      ) : (
        <ActionDock
          {...props}
          settled={settled}
          placesOpen={placesOpen}
          onPlaces={() => toggleSeat(mySeat)}
        />
      )}
      {side}
      {me && phase !== "over" && phase !== "trade" && (
        <div className="tth-corner">
          <button
            type="button"
            className="tth-button"
            aria-expanded={placesOpen}
            onClick={() => toggleSeat(mySeat)}
          >
            <span className="tth-button-label">
              <Icon name="list" />
              Yerlerim
              <b>{board.tiles.filter((tile) => tile.owner === mySeat).length}</b>
            </span>
          </button>
          <TradeButton {...props} />
        </div>
      )}
      {board.phase === "trade" ? null : (
        <EventFeed table={table} events={board.events} mySeat={mySeat} brief={side !== null || rules} />
      )}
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
