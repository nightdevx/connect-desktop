import { useEffect, useRef, useState, type ReactNode } from "react";

import type { TurkiyeRegionId } from "@shared/turkiye";
import { TURKIYE_REGION_COLORS } from "@shared/turkiye";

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
}

/** aria-disabled, not disabled: a button that goes off for the length of a
 *  request would otherwise drop the keyboard focus on every press. */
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
}: ButtonProps) {
  return (
    <button
      type="button"
      className={`tth-button ${className}`}
      data-tone={tone}
      aria-disabled={off || undefined}
      aria-pressed={pressed}
      aria-expanded={expanded}
      aria-label={label}
      onClick={() => {
        if (!off) onPress();
      }}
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
 *  it to <body>, while somebody typing in the chat must keep it. */
export function useAdoptFocus<T extends HTMLElement>(key: unknown) {
  const ref = useRef<T>(null);
  useEffect(() => {
    if (document.activeElement === document.body) ref.current?.focus({ preventScroll: true });
  }, [key]);
  return ref;
}
