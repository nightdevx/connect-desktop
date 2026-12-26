/** The game's own look, light or dark; the app's theme is another matter, and the
 *  map stays in daylight either way. Kept on this device. */
export type TurkiyeTheme = "light" | "dark";

const KEY = "ct.turkiye.theme";

export function readTheme(): TurkiyeTheme {
  return localStorage.getItem(KEY) === "dark" ? "dark" : "light";
}

export function saveTheme(theme: TurkiyeTheme): void {
  localStorage.setItem(KEY, theme);
}
