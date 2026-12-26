// The game's screens are built anew in every window. What a player would miss
// there goes along: the camera's lock, a trade that is only half written.
import { useEffect, useState } from "react";

const carried = new Map<string, unknown>();

/** The game was closed: the next one starts without it. */
export const dropCarried = (): void => carried.clear();

/** `useState` for what goes along to another window. */
export function useCarried<T>(key: string, initial: T) {
  const state = useState<T>(() => (carried.has(key) ? (carried.get(key) as T) : initial));
  const [value] = state;
  useEffect(() => {
    carried.set(key, value);
  }, [key, value]);
  return state;
}
