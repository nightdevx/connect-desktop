// Where the cursor lands on screen: pure geometry, no DOM.

export interface Size {
  width: number;
  height: number;
}

export interface Rect {
  x: number;
  y: number;
  width: number;
  height: number;
}

export type ObjectFit = "contain" | "cover" | "fill";

/** The part of a `box` (CSS px) the picture covers, as object-fit places it (centred). */
export const contentRect = (frame: Size, box: Size, fit: ObjectFit): Rect => {
  if (fit === "fill" || frame.width <= 0 || frame.height <= 0) {
    return { x: 0, y: 0, width: box.width, height: box.height };
  }
  const pick = fit === "cover" ? Math.max : Math.min;
  const scale = pick(box.width / frame.width, box.height / frame.height);
  const width = frame.width * scale;
  const height = frame.height * scale;
  return { x: (box.width - width) / 2, y: (box.height - height) / 2, width, height };
};

/**
 * The shape image's box in CSS px, or null when nothing is drawn: hidden by the
 * sender, or its tip is outside the frame. `dpr` snaps the tip to whole device
 * pixels so the pointer stays crisp on scaled displays.
 */
export const placeCursor = (
  tip: { x: number; y: number; visible: boolean },
  shape: { width: number; height: number; hotspotX: number; hotspotY: number },
  frame: Size,
  content: Rect,
  dpr: number,
): Rect | null => {
  if (!tip.visible || tip.x < 0 || tip.y < 0 || tip.x >= frame.width || tip.y >= frame.height) {
    return null;
  }
  const scale = content.width / frame.width;
  const snap = (css: number): number => Math.round(css * dpr) / dpr;
  return {
    x: snap(content.x + (tip.x - shape.hotspotX) * scale),
    y: snap(content.y + (tip.y - shape.hotspotY) * scale),
    width: shape.width * scale,
    height: shape.height * scale,
  };
};
