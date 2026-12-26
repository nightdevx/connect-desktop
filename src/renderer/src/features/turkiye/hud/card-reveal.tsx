import { useEffect, useEffectEvent, useRef, useState } from "react";

import type { MinigameTable } from "@shared/minigames";
import { TURKIYE_RULES } from "@shared/turkiye-rules";

import { money, nameOf, tileRule } from "./helpers";
import { Houses, SeatBadge } from "./icons";
import { Button, Plate, useAdoptFocus } from "./parts";
import { CardScene, deckName, PlaceIcon, type TurkiyeCard } from "./scenes";

/** Time to read a card: longer for the one it happens to. */
const READ_MS = { mine: 15_000, other: 5000 };

/** What the card does, readable before the sentence is. */
function Outcome({ card, teamed }: { card: TurkiyeCard; teamed: boolean }) {
  switch (card.action) {
    case "go": {
      const { plate, name } = tileRule(card.tile);
      return (
        <div className="ttk-outcome" data-tone="go">
          {plate && <Plate code={plate} />}
          {name}
        </div>
      );
    }
    case "nearestTransport":
      return (
        <div className="ttk-outcome" data-tone="go">
          <PlaceIcon of="train" size={30} />
          En yakın durak
        </div>
      );
    case "traffic":
      return (
        <div className="ttk-outcome" data-tone="go">
          Trafik
        </div>
      );
    case "gain":
    case "collectEach":
      return (
        <div className="ttk-outcome" data-tone="good">
          <b>+{money(card.amount)}</b>
          {card.action === "collectEach" && <small>{teamed ? "her rakipten" : "her oyuncudan"}</small>}
        </div>
      );
    case "pay":
      return (
        <div className="ttk-outcome" data-tone="bad">
          <b>-{money(card.amount)}</b>
        </div>
      );
    case "repairs":
      return (
        <div className="ttk-outcome" data-tone="each">
          <span>
            <Houses level={1} /> {money(card.amount)}
          </span>
          <span>
            <Houses level={5} /> {money(card.hotelAmount)}
          </span>
        </div>
      );
    case "freeCard":
      return <div className="ttk-outcome">Kart sende kalır</div>;
  }
}

/** Mount with a key per card: one mount calls onDone exactly once. */
export function CardReveal({
  table,
  mySeat,
  reveal,
  onDone,
}: {
  table: MinigameTable;
  mySeat: number;
  reveal: { card: string; seat: number };
  onDone: () => void;
}) {
  const told = useRef(false);
  // Turned over, the card lies flat again: text on a tilted layer stays soft.
  const [turned, setTurned] = useState(false);
  const box = useAdoptFocus<HTMLDivElement>(reveal.card, ".tt-shell, .tth-dock");
  const finish = () => {
    if (told.current) return;
    told.current = true;
    onDone();
  };
  const mine = reveal.seat === mySeat;
  const onTimer = useEffectEvent(finish);
  useEffect(() => {
    const timer = window.setTimeout(() => onTimer(), mine ? READ_MS.mine : READ_MS.other);
    return () => window.clearTimeout(timer);
  }, [mine]);

  const card = TURKIYE_RULES.cards.find((entry) => entry.id === reveal.card);
  if (!card) return null;
  const deck = deckName(card.deck);
  // Team-mates are not asked to pay, which the shared sentence cannot know.
  const teamed = (table.turkiye?.seats[reveal.seat]?.team ?? 0) > 0;
  const text = teamed ? card.text.replace("Her oyuncudan", "Her rakipten") : card.text;
  return (
    <div className="tth-reveal">
      <div
        className="ttk-flip"
        data-deck={card.deck}
        data-weave={card.deck}
        data-turned={turned || undefined}
        ref={box}
        tabIndex={-1}
        role="group"
        aria-label={`${deck} kartı`}
        onAnimationEnd={(event) => event.target === event.currentTarget && setTurned(true)}
      >
        {!turned && <CardBack deck={card.deck} />}
        <div className="ttk-face">
          <h2>
            <PlaceIcon of={card.deck} size={26} />
            {deck}
          </h2>
          <CardScene card={card} />
          <p role="status">{text}</p>
          <Outcome card={card} teamed={teamed} />
          {mine ? (
            <Button tone="main" onPress={finish}>
              Tamam
            </Button>
          ) : (
            <span className="ttk-who">
              <SeatBadge seat={reveal.seat} size={30} />
              <span>{nameOf(table, mySeat, reveal.seat)} çekti</span>
            </span>
          )}
        </div>
      </div>
    </div>
  );
}

export function CardBack({ deck }: { deck: TurkiyeCard["deck"] }) {
  return (
    <div className="ttk-back" data-deck={deck} data-weave={deck} aria-hidden="true">
      <span className="ttk-back-weave" />
      <span className="ttk-back-seal">
        <PlaceIcon of={deck} size={84} />
      </span>
      <b>{deckName(deck)}</b>
    </div>
  );
}
