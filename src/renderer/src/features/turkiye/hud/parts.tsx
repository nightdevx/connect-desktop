import { useEffect, useRef, useState, type ReactNode, type Ref } from "react";

import type { TurkiyeRegionId } from "@shared/turkiye";
import { TURKIYE_REGION_COLORS } from "@shared/turkiye";
import { press } from "../press";

interface ButtonProps {
  children: ReactNode;
  onPress: () => void;
  tone?: "main" | "plain" | "quiet";
  off?: boolean;
  /** Shown under the label when the button is off. */
  reason?: string;
  className?: string;
  pressed?: boolean;
  expanded?: boolean;
  label?: string;
  ref?: Ref<HTMLButtonElement>;
}

export function Button({
  children,
  onPress,
  tone = "plain",
  off = false,
  reason = "",
  className = "",
  pressed,
  expanded,
  label,
  ref,
}: ButtonProps) {
  return (
    <button
      ref={ref}
      type="button"
      className={`tth-button ${className}`}
      data-tone={tone}
      aria-pressed={pressed}
      aria-expanded={expanded}
      aria-label={label}
      {...press(off, onPress)}
    >
      <span className="tth-button-label">{children}</span>
      {reason && <small>{reason}</small>}
    </button>
  );
}

/** Seconds left until `deadline`, or null without a clock. */
export function useSecondsLeft(deadline: number): number | null {
  const [now, setNow] = useState(() => performance.now());
  useEffect(() => {
    if (deadline <= 0) return;
    const timer = window.setInterval(() => setNow(performance.now()), 200);
    return () => window.clearInterval(timer);
  }, [deadline]);
  return deadline > 0 ? Math.max(0, (deadline - now) / 1000) : null;
}

export function TimeBar({ deadline, total }: { deadline: number; total: number }) {
  const left = useSecondsLeft(deadline);
  if (left === null) return null;
  return (
    <span className="tth-time" data-low={left <= total / 4 || undefined} role="timer" aria-label="Kalan süre">
      <span className="tth-time-track">
        <span style={{ transform: `scaleX(${Math.min(1, left / total)})` }} />
      </span>
      <b>{Math.ceil(left)} sn</b>
    </span>
  );
}

/** The licence plate: blue TR band, black code. */
export function Plate({ code }: { code: string }) {
  return (
    <span className="tth-plate" aria-hidden="true">
      <i>TR</i>
      {code}
    </span>
  );
}

export function RegionDot({ region }: { region: TurkiyeRegionId }) {
  return <i className="tth-region-dot" style={{ background: TURKIYE_REGION_COLORS[region] }} />;
}

/** Takes the focus only when nothing holds it: replacing a list by a card drops
 *  it to <body>, while somebody typing in the chat must keep it. The window
 *  itself, or what `idle` names, holds it only for want of anything better. */
export function useAdoptFocus<T extends HTMLElement>(key: unknown, idle = ".tt-shell") {
  const ref = useRef<T>(null);
  useEffect(() => {
    const box = ref.current;
    if (!box) return;
    const { activeElement: held, body } = box.ownerDocument;
    if (!held || held === body || held.matches(idle)) box.focus({ preventScroll: true });
  }, [key, idle]);
  return ref;
}

/** For the dock: a card that opened by itself holds the focus for want of anything
 *  better, too. */
export const IDLE_FOCUS = '.tt-shell, .tth-hud [tabindex="-1"]';

/** Modal from the start: nothing behind it can be reached, and closing it gives
 *  the keyboard back to whatever opened it. */
const modal = (dialog: HTMLDialogElement): (() => void) => {
  dialog.showModal();
  return () => dialog.close();
};

export function Confirm({
  label,
  text,
  yes,
  off = false,
  onYes,
  onClose,
}: {
  label: string;
  text: string;
  yes: string;
  off?: boolean;
  onYes: () => void;
  onClose: () => void;
}) {
  return (
    <dialog
      ref={modal}
      className="tt-shell-confirm"
      role="alertdialog"
      aria-label={label}
      // Escape closes this, not also the panel or the window behind it.
      onKeyDown={(event) => event.stopPropagation()}
      onClose={(event) => {
        // Strict mode closes and reopens: the event comes when it is open again.
        if (!event.currentTarget.open) onClose();
      }}
    >
      <p>{text}</p>
      <button type="button" className="tt-shell-button" onClick={onClose}>
        Vazgeç
      </button>
      <button type="button" className="tt-shell-button is-bad" {...press(off, onYes)}>
        {yes}
      </button>
    </dialog>
  );
}
