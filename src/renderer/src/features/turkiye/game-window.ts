// Which window the game is drawn in: the app's own or one beside it. Both run
// this same page's code, so `window` and `document` always mean the app's; what
// belongs to the game's window (keys, focus, frames, size) goes through here or
// through an element's ownerDocument.
import { createContext, useContext, useEffect, useEffectEvent } from "react";
import { onWindowShownChange, windowShown } from "@/features/screen-engine";
import { moveTurkiye, useTurkiyeView } from "@/store/turkiye-view";

export type GameWindow = Window & typeof globalThis;

const Context = createContext<GameWindow>(window);
export const GameWindowProvider = Context.Provider;
export const useGameWindow = (): GameWindow => useContext(Context);

export const windowOf = (element: Element): GameWindow => element.ownerDocument.defaultView ?? window;

/** Keys pressed while the game is there to be played; none while it runs on behind the app. */
export function useGameKeys(onKey: (event: KeyboardEvent) => void, on = true, capture = false): void {
  const win = useGameWindow();
  const listening = useTurkiyeView(({ place }) => place !== "behind") && on;
  const handle = useEffectEvent(onKey);
  useEffect(() => {
    if (!listening) return;
    const listener = (event: KeyboardEvent): void => handle(event);
    win.addEventListener("keydown", listener, capture);
    return () => win.removeEventListener("keydown", listener, capture);
  }, [win, listening, capture]);
}

/** Somebody can see the game. */
export const gameShown = (win: GameWindow): boolean =>
  win === window
    ? useTurkiyeView.getState().place !== "behind" && windowShown()
    : win.document.visibilityState !== "hidden";

/** Called whenever gameShown() may have changed. */
export function onGameShownChange(win: GameWindow, listener: () => void): () => void {
  if (win !== window) {
    const { document } = win;
    document.addEventListener("visibilitychange", listener);
    return () => document.removeEventListener("visibilitychange", listener);
  }
  const offPlace = useTurkiyeView.subscribe((now, before) => {
    if (now.place !== before.place) listener();
  });
  const offShown = onWindowShownChange(listener);
  return () => {
    offPlace();
    offShown();
  };
}

const STYLES = 'style, link[rel="stylesheet"]';

/** Keeps the app's styles in the other window: screens and icons that load later
 *  bring their own. */
function mirrorStyles(own: GameWindow): void {
  const { head } = own.document;
  const copies = new Map<Element, Element>();
  const sync = (): void => {
    const sources = [...document.head.querySelectorAll(STYLES)];
    for (const [source, copy] of copies) {
      if (source.isConnected) continue;
      copy.remove();
      copies.delete(source);
    }
    sources.forEach((source, index) => {
      let copy = copies.get(source);
      if (!copy) {
        copy = own.document.importNode(source, true);
        // The other window has no address of its own to resolve it from.
        if (source instanceof HTMLLinkElement) copy.setAttribute("href", source.href);
        copies.set(source, copy);
      } else if (copy.textContent !== source.textContent) {
        copy.textContent = source.textContent;
      }
      // Only what is out of place is moved: a moved stylesheet loads again.
      if (head.children[index] !== copy) head.insertBefore(copy, head.children[index] ?? null);
    });
  };
  sync();
  const watcher = new MutationObserver(sync);
  watcher.observe(document.head, { childList: true, subtree: true, characterData: true });
  own.addEventListener("pagehide", () => watcher.disconnect());
}

/** Takes the game out into a window of its own; false when there is none to be had. */
export function takeOut(): boolean {
  // The one name and address main lets through (src/main/game-window.ts).
  const own = window.open("about:blank", "turkiye-turu") as GameWindow | null;
  if (!own) return false;
  // An empty page is in quirks mode, where a table takes the body's colour and the
  // browser's font size and not those of the screen it lies on.
  own.document.open();
  own.document.write("<!doctype html><html><head></head><body></body></html>");
  own.document.close();
  const root = own.document.documentElement;
  for (const { name, value } of document.documentElement.attributes) root.setAttribute(name, value);
  // The window's own frame has the title bar.
  root.style.setProperty("--ct-titlebar-height", "0px");
  root.style.background = "#fbcba4";
  own.document.title = "Türkiye Turu";
  mirrorStyles(own);
  // Closed by its X the game goes on behind the app, which ends it without a table.
  own.addEventListener("pagehide", () => {
    if (useTurkiyeView.getState().own === own) moveTurkiye("behind");
  });
  moveTurkiye("window", own);
  return true;
}

/** Back over the app's own screens, wherever the app's window is just now. */
export function takeIn(): void {
  moveTurkiye("here");
  void window.desktopApi.showWindow({ window: "app" });
}
