import { useLayoutEffect, useRef, useState } from "react";

import type { TurkiyePanelProps } from "../contract";

import { canBuild, layPlaces, placesOf, propertyMoves } from "./helpers";
import { Icon } from "./icons";
import { MiniDeed } from "./mini-deed";

interface Props extends TurkiyePanelProps {
  /** The place whose full card is open. */
  shown: number | null;
  onOpen: (tile: number) => void;
}

/** What the viewer owns, always on the table: a pile for every region, each card
 *  lying over the one before it so that its head still shows. */
export function MyPlaces({ table, board, mySeat, settled, shown, onOpen }: Props) {
  const building = settled && propertyMoves(table, board, mySeat).build;
  const box = useRef<HTMLDivElement>(null);
  const [sizes, setSizes] = useState({ room: { w: 0, h: 0 }, card: { w: 0, h: 0 } });
  const { piles, rack, step, gap, scale } = layPlaces(placesOf(board, mySeat), sizes.card, sizes.room);
  const empty = piles.length === 0;
  const first = piles[0] && `${piles[0].id}:${piles[0].tiles[0]}`;

  // The cards say how large they are and the window how much room there is; both
  // change with the window's size only. The card that is watched can go, though:
  // sold, or drawn anew in another pile.
  useLayoutEffect(() => {
    const strip = box.current;
    const card = strip?.querySelector<HTMLElement>("button");
    if (!strip || !card) return;
    const watcher = new ResizeObserver(() => {
      if (card.offsetWidth === 0) return;
      const { paddingLeft, paddingRight, paddingTop, paddingBottom } = getComputedStyle(strip);
      const next = {
        room: {
          w: strip.clientWidth - parseFloat(paddingLeft) - parseFloat(paddingRight),
          h: strip.clientHeight - parseFloat(paddingTop) - parseFloat(paddingBottom),
        },
        card: { w: card.offsetWidth, h: card.offsetHeight },
      };
      setSizes((old) => (JSON.stringify(old) === JSON.stringify(next) ? old : next));
    });
    watcher.observe(strip);
    watcher.observe(card);
    return () => watcher.disconnect();
  }, [first]);

  if (empty) {
    return (
      <div className="tth-mine">
        <p>Aldığın yerler burada durur</p>
      </div>
    );
  }
  return (
    <div
      ref={box}
      className="tth-mine"
      data-rack={rack || undefined}
      role="group"
      aria-label="Yerlerin"
      onWheel={(event) => {
        event.currentTarget.scrollLeft += event.deltaY;
      }}
    >
      <ul style={{ zoom: scale, columnGap: gap, height: rack ? sizes.room.h / scale : undefined }}>
        {piles.map(({ id, name, tiles, full }) => (
          <li
            key={id}
            className="tth-pile"
            data-full={full || undefined}
            aria-label={full ? `${name}, tamam` : name}
            style={{ gridAutoRows: step, paddingBottom: rack ? 0 : Math.max(0, sizes.card.h - step) }}
          >
            {full && (
              <span className="tth-pile-full" title={`${name} tamam`} aria-hidden="true">
                <Icon name="check" size={11} />
              </span>
            )}
            {tiles.map((tile) => (
              <MiniDeed
                key={tile}
                board={board}
                tile={tile}
                open={shown === tile}
                ready={building && canBuild(board, tile, mySeat) === ""}
                onOpen={onOpen}
              />
            ))}
          </li>
        ))}
      </ul>
    </div>
  );
}
