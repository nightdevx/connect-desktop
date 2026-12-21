// Whether the app window is on screen, for the screen engine's pictures: a
// watched share asks for its smallest layer and the own preview stops while it
// is not. document.visibilityState alone cannot tell: the main window runs with
// backgroundThrottling off, so the page can stay "visible" while the window is
// minimised or hidden in the tray. Main says it (onWindowShownChanged: shown
// and not minimised); the page's own visibility is the second signal.

type WindowStateAnswer = { isVisible?: boolean; minimized?: boolean };

let mainShown = true;
let started = false;
const listeners = new Set<() => void>();

const notify = (): void => {
  for (const listener of [...listeners]) {
    listener();
  }
};

const setMainShown = (shown: boolean): void => {
  if (shown !== mainShown) {
    mainShown = shown;
    notify();
  }
};

// Once per page, for the page's life: one main listener whatever the number of watches.
const start = (): void => {
  if (started) {
    return;
  }
  started = true;
  const api = typeof window === "undefined" ? undefined : window.desktopApi;
  api?.onWindowShownChanged?.(setMainShown);
  void api
    ?.getWindowState?.()
    .then((result) => {
      const state = result.ok ? (result.data as WindowStateAnswer | undefined) : undefined;
      if (state && typeof state.isVisible === "boolean") {
        setMainShown(state.isVisible && state.minimized !== true);
      }
    })
    .catch(() => undefined);
  document.addEventListener("visibilitychange", notify);
};

/** The window is on screen: shown, not minimised, the page not hidden. */
export const windowShown = (): boolean => {
  start();
  return mainShown && document.visibilityState !== "hidden";
};

/** Called whenever windowShown() may have changed. */
export const onWindowShownChange = (listener: () => void): (() => void) => {
  start();
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
};
