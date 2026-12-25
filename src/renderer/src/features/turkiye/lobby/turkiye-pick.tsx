// The character screen: whoever sits down first picks the figure to play with.
import { useEffect, useRef } from "react";
import { TURKIYE_PAWNS } from "@shared/turkiye";
import type { TurkiyePickProps } from "../contract";
import { nameOf } from "../hud/helpers";
import { Icon } from "../hud/icons";
import { Button, useAdoptFocus } from "../hud/parts";
import { OWN_PAWN, pawnLook } from "../hud/seat-pawns";

const PAWNS = [...TURKIYE_PAWNS.keys()];
/** Leafing past a figure does not take it. */
const CLAIM_MS = 200;

export function TurkiyePick(props: TurkiyePickProps) {
  const { table, mySeat, pawns, own, shown, busy, onShow, onPick, onDone } = props;
  const choices = own ? [...PAWNS, OWN_PAWN] : PAWNS;
  const lookOf = (pawn: number) =>
    pawn === OWN_PAWN ? pawnLook(pawns[mySeat] ?? 0, true) : pawnLook(pawn);
  /** Who else has it, or "". */
  const takenBy = (pawn: number): string => {
    const seat = pawns.indexOf(pawn);
    return seat < 0 || seat === mySeat ? "" : nameOf(table, mySeat, seat);
  };
  /** Only heard, never written on the screen. */
  const labelOf = (pawn: number): string => {
    const who = takenBy(pawn);
    return who ? `${lookOf(pawn).name}, ${who} seçti` : lookOf(pawn).name;
  };
  const free = shown !== OWN_PAWN && !pawns.includes(shown);
  const taken = takenBy(shown);
  const main = useAdoptFocus<HTMLButtonElement>(shown);

  // The one being looked at is theirs at once: the game may start any moment.
  const asked = useRef(-1);
  useEffect(() => {
    if (!free || busy || asked.current === shown) return;
    const timer = window.setTimeout(() => {
      asked.current = shown;
      onPick(shown);
    }, CLAIM_MS);
    return () => window.clearTimeout(timer);
  }, [free, busy, shown, onPick]);

  const turn = (step: number): void =>
    onShow(choices[(choices.indexOf(shown) + step + choices.length) % choices.length]!);
  useEffect(() => {
    const onKey = (event: KeyboardEvent): void => {
      const step = event.key === "ArrowLeft" ? -1 : event.key === "ArrowRight" ? 1 : 0;
      if (!step || event.altKey || event.ctrlKey || event.metaKey || document.querySelector("dialog[open]")) return;
      if (event.target instanceof Element && event.target.closest("input, textarea, [contenteditable]")) return;
      event.preventDefault();
      turn(step);
      // Enter now takes this one, not the face the keyboard was on.
      if (document.activeElement?.closest(".tth-pick")) main.current?.focus({ preventScroll: true });
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  return (
    // A click leaves the keyboard on the main button, so Enter always answers.
    <div className="tth-lobby tth-pick" onMouseDown={(event) => event.preventDefault()}>
      <h1 className="tth-sign">Karakterini seç</h1>
      <div className="tth-pick-turn">
        <button type="button" aria-label="Önceki karakter" onClick={() => turn(-1)}>
          <Icon name="arrow" size={38} />
        </button>
        <button type="button" aria-label="Sonraki karakter" onClick={() => turn(1)}>
          <Icon name="arrow" size={38} />
        </button>
      </div>
      <p className="tth-sr" role="status">
        {labelOf(shown)}
      </p>
      <section className="tth-pick-row tth-paper">
        <div role="group" aria-label="Karakterler">
          {choices.map((pawn) => {
            const look = lookOf(pawn);
            const who = takenBy(pawn);
            const kept = pawn === pawns[mySeat] && pawn !== shown;
            return (
              <button
                key={pawn}
                type="button"
                aria-pressed={pawn === shown}
                aria-label={kept ? `${labelOf(pawn)}, sende` : labelOf(pawn)}
                title={who && `${who} seçti`}
                data-taken={Boolean(who) || undefined}
                style={who ? undefined : { background: look.color }}
                onClick={() => onShow(pawn)}
              >
                <img className="tth-pawn" src={look.portrait} alt="" draggable={false} />
              </button>
            );
          })}
        </div>
        <Button
          ref={main}
          tone="main"
          className="tth-big"
          off={Boolean(taken)}
          onPress={() => {
            if (free) onPick(shown);
            onDone();
          }}
        >
          {taken ? (
            <>
              <span>{taken}</span> seçti
            </>
          ) : (
            "Bununla oyna"
          )}
        </Button>
      </section>
    </div>
  );
}
