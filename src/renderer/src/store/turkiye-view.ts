/**
 * Whether the Türkiye Turu window is up, and what it was opened to do.
 *
 * A store of its own, outside both features: the games page, the live tables and
 * the profile card open the window, and none of them may import the feature
 * that draws it (that would close a cycle).
 */
import { create } from "zustand";

/** Done by the window once it is up, so a refusal is shown where it is read. */
export type TurkiyeIntent = { kind: "open" } | { kind: "join"; tableId: string };

export const useTurkiyeView = create<{ open: boolean; intent: TurkiyeIntent | null }>(() => ({
  open: false,
  intent: null,
}));

export const openTurkiye = (intent: TurkiyeIntent | null = null): void =>
  useTurkiyeView.setState({ open: true, intent });

export const closeTurkiye = (): void => useTurkiyeView.setState({ open: false, intent: null });

/** The pending intent, handed out once. */
export function takeTurkiyeIntent(): TurkiyeIntent | null {
  const { intent } = useTurkiyeView.getState();
  if (intent) {
    useTurkiyeView.setState({ intent: null });
  }
  return intent;
}
