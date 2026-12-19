import type { ShareSource } from "./screen-engine-protocol";

// The share picker's source as the screen engine wants it. Electron's
// desktopCapturer names a monitor "screen:<n>:0" (its display_id says which)
// and a window "window:<hwnd>:<n>".

/** A monitor: Electron's display id and its bounds in physical pixels. */
export interface EngineDisplay {
  id: string;
  rect: { x: number; y: number; w: number; h: number };
}

/** null when the id is neither, or the monitor is no longer attached. */
export const toShareSource = (
  sourceId: string,
  displayId: string | null,
  displays: EngineDisplay[],
): ShareSource | null => {
  const window = /^window:(\d{1,20}):\d+$/.exec(sourceId);
  if (window) {
    return { kind: "window", hwnd: window[1] };
  }
  if (!sourceId.startsWith("screen:") || !displayId) {
    return null;
  }
  const display = displays.find((candidate) => candidate.id === displayId);
  return display ? { kind: "display", displayId, rect: { ...display.rect } } : null;
};
