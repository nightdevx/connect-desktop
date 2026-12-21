// The cursor stream's messages (engine cursor.rs, wire version 1, little endian):
//   shape:    version u8 | kind=1 u8 | id u32 | width u16 | height u16 | hotspotX i16 | hotspotY i16 | straight BGRA
//   position: version u8 | kind=2 u8 | shapeId u32 | x i32 | y i32 | flags u8 (bit 0 visible)
// x and y are the pointer tip in upright frame pixels.

export interface CursorShape {
  id: number;
  width: number;
  height: number;
  hotspotX: number;
  hotspotY: number;
  bgra: Uint8Array;
}

export interface CursorPosition {
  shapeId: number;
  x: number;
  y: number;
  visible: boolean;
}

export type CursorMessage = ({ type: "shape" } & CursorShape) | ({ type: "position" } & CursorPosition);

const VERSION = 1;
const MAX_EDGE = 256;
const SHAPE_HEADER = 14;
const POSITION_LEN = 15;

/** null for anything this page cannot use (other version, cut short, bad field). */
export const decodeCursorMessage = (data: ArrayBuffer): CursorMessage | null => {
  if (data.byteLength < 2) {
    return null;
  }
  const view = new DataView(data);
  if (view.getUint8(0) !== VERSION) {
    return null;
  }
  const kind = view.getUint8(1);
  if (kind === 2) {
    if (data.byteLength !== POSITION_LEN) {
      return null;
    }
    return {
      type: "position",
      shapeId: view.getUint32(2, true),
      x: view.getInt32(6, true),
      y: view.getInt32(10, true),
      visible: (view.getUint8(14) & 1) !== 0,
    };
  }
  if (kind === 1 && data.byteLength >= SHAPE_HEADER) {
    const id = view.getUint32(2, true);
    const width = view.getUint16(6, true);
    const height = view.getUint16(8, true);
    const hotspotX = view.getInt16(10, true);
    const hotspotY = view.getInt16(12, true);
    const valid =
      id !== 0 &&
      width >= 1 &&
      width <= MAX_EDGE &&
      height >= 1 &&
      height <= MAX_EDGE &&
      hotspotX >= 0 &&
      hotspotX < width &&
      hotspotY >= 0 &&
      hotspotY < height &&
      data.byteLength === SHAPE_HEADER + width * height * 4;
    return valid
      ? { type: "shape", id, width, height, hotspotX, hotspotY, bgra: new Uint8Array(data, SHAPE_HEADER) }
      : null;
  }
  return null;
};
