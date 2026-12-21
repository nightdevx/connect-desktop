// One message of the screen engine's frame channel (F5.2): the engine sends
// each encoded frame as a binary WebSocket message straight to the page, never
// through main. Layout (little endian), as the engine's docs/engine-ipc.md
// "Frame channel" defines it:
//
//   version u8 | kind u8 | codec u8 | stream u8 | frameNo u32 | ptsUs u64 |
//   shareIdLen u16 | shareId (UTF-8) | data
//
// codec 5 ("nv12") is the sharer's own preview (F7.5b): raw, not encoded;
// data = width u16 | height u16 | Y plane | interleaved UV plane, rows packed.

export const FRAME_FORMAT_VERSION = 1;
export const FRAME_HEADER_LEN = 18;
/** Offered next to `t.<token>` when the page connects; the engine answers with it. */
export const FRAME_SUBPROTOCOL = "ekran-frames.v1";

export interface EngineFrame {
  shareId: string;
  stream: number;
  frameNo: number;
  kind: "key" | "delta" | "recovery";
  codec: "h264" | "hevc" | "av1" | "opus" | "cursor" | "nv12";
  ptsUs: number;
  data: ArrayBuffer;
}

const KINDS: readonly EngineFrame["kind"][] = ["key", "delta", "recovery"];
const CODECS: readonly EngineFrame["codec"][] = ["h264", "hevc", "av1", "opus", "cursor", "nv12"];
const utf8 = new TextDecoder("utf-8", { fatal: true });

/** null for a message this page cannot read (other version, unknown code, cut short). */
export const decodeEngineFrame = (message: ArrayBuffer): EngineFrame | null => {
  if (message.byteLength < FRAME_HEADER_LEN) {
    return null;
  }
  const view = new DataView(message);
  const kind = KINDS[view.getUint8(1)];
  const codec = CODECS[view.getUint8(2)];
  const idEnd = FRAME_HEADER_LEN + view.getUint16(16, true);
  if (view.getUint8(0) !== FRAME_FORMAT_VERSION || !kind || !codec || idEnd > message.byteLength) {
    return null;
  }
  let shareId: string;
  try {
    shareId = utf8.decode(new Uint8Array(message, FRAME_HEADER_LEN, idEnd - FRAME_HEADER_LEN));
  } catch {
    return null;
  }
  return {
    shareId,
    stream: view.getUint8(3),
    frameNo: view.getUint32(4, true),
    kind,
    codec,
    // pts carries 48 bits on the wire, well inside a double's exact range.
    ptsUs: Number(view.getBigUint64(8, true)),
    // A view would keep the whole message alive and confuse transfer; the copy is one memcpy.
    data: message.slice(idEnd),
  };
};
