/**
 * Where the Türkiye Turu game is, and what outlives its screen.
 *
 * A store of its own, outside both features: the games page, the live tables and
 * the profile card open the window, and none of them may import the feature
 * that draws it (that would close a cycle).
 */
import { create } from "zustand";

/** Nowhere; over the app's own screens; running on behind them; or in a window of
 *  its own beside them. */
export type TurkiyePlace = "closed" | "here" | "behind" | "window";

interface TurkiyeView {
  place: TurkiyePlace;
  /** The table to sit down at once the window is up, so a refusal is shown
   *  where it is read. */
  joining: string | null;
  /** The table whose character screen has been answered. */
  dressed: string;
}

export const useTurkiyeView = create<TurkiyeView>(() => ({ place: "closed", joining: null, dressed: "" }));

/** Opens the game or goes back to it: at this account's table, at its start screen
 *  without one. In a window of its own it stays there. */
export const openTurkiye = (joining: string | null = null): void =>
  useTurkiyeView.setState(({ place }) => ({ place: place === "window" ? place : "here", joining }));

/** To the app's own screens; the game goes on behind them. */
export const hideTurkiye = (): void => useTurkiyeView.setState({ place: "behind" });

export const closeTurkiye = (): void => useTurkiyeView.setState({ place: "closed", joining: null });

export const setTurkiyeDressed = (dressed: string): void => useTurkiyeView.setState({ dressed });

/** The table to sit down at, handed out once. */
export function takeTurkiyeJoin(): string | null {
  const { joining } = useTurkiyeView.getState();
  if (joining) {
    useTurkiyeView.setState({ joining: null });
  }
  return joining;
}
