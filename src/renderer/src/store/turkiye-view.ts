/**
 * Whether the Türkiye Turu window is up, and what outlives it.
 *
 * A store of its own, outside both features: the games page, the live tables and
 * the profile card open the window, and none of them may import the feature
 * that draws it (that would close a cycle).
 */
import { create } from "zustand";

interface TurkiyeView {
  open: boolean;
  /** The table to sit down at once the window is up, so a refusal is shown
   *  where it is read. */
  joining: string | null;
  /** The table whose character screen has been answered. */
  dressed: string;
}

export const useTurkiyeView = create<TurkiyeView>(() => ({ open: false, joining: null, dressed: "" }));

/** Opens the game: at this account's table, at its start screen without one. */
export const openTurkiye = (joining: string | null = null): void =>
  useTurkiyeView.setState({ open: true, joining });

export const closeTurkiye = (): void => useTurkiyeView.setState({ open: false, joining: null });

export const setTurkiyeDressed = (dressed: string): void => useTurkiyeView.setState({ dressed });

/** The table to sit down at, handed out once. */
export function takeTurkiyeJoin(): string | null {
  const { joining } = useTurkiyeView.getState();
  if (joining) {
    useTurkiyeView.setState({ joining: null });
  }
  return joining;
}
