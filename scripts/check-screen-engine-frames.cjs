#!/usr/bin/env node
// Self-check for the screen engine's frame channel messages
// (src/shared/screen-engine-frames.ts, F5.2), against the layout the engine
// writes (connect-ekran docs/engine-ipc.md, "Frame channel"):
//
//   - decodes every field: kind, codec (cursor and nv12 too), stream, frameNo, a 48-bit
//     ptsUs, a UTF-8 shareId and the data, which is a copy of its own;
//   - refuses what it cannot read: another version, unknown kind or codec, a
//     message cut short, a shareId running past the end or not UTF-8;
//   - the page's CSP lets it reach the loopback frame channel.
//
//   node scripts/check-screen-engine-frames.cjs   (after build:main)
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const projectRoot = path.join(__dirname, "..");
const { decodeEngineFrame, FRAME_HEADER_LEN, FRAME_SUBPROTOCOL } = require(
  path.join(projectRoot, "dist/shared/screen-engine-frames.js"),
);

// The engine's encoder, byte for byte (frame_channel.rs `encode`).
const encode = ({ version = 1, kind, codec, stream, frameNo, ptsUs, shareId, data, idLen }) => {
  const id = Buffer.from(shareId, "utf8");
  const out = Buffer.alloc(FRAME_HEADER_LEN + id.length + data.length);
  out.writeUInt8(version, 0);
  out.writeUInt8(kind, 1);
  out.writeUInt8(codec, 2);
  out.writeUInt8(stream, 3);
  out.writeUInt32LE(frameNo, 4);
  out.writeBigUInt64LE(BigInt(ptsUs), 8);
  out.writeUInt16LE(idLen ?? id.length, 16);
  id.copy(out, FRAME_HEADER_LEN);
  Buffer.from(data).copy(out, FRAME_HEADER_LEN + id.length);
  return out.buffer.slice(out.byteOffset, out.byteOffset + out.length);
};

const base = { kind: 2, codec: 1, stream: 3, frameNo: 0xdeadbeef, ptsUs: 0x1234_5678_9abc, shareId: "share-ä1", data: [1, 2, 3, 250] };

// decodes every field
{
  const message = encode(base);
  const frame = decodeEngineFrame(message);
  assert.deepEqual(
    { ...frame, data: [...new Uint8Array(frame.data)] },
    { shareId: "share-ä1", stream: 3, frameNo: 0xdeadbeef, kind: "recovery", codec: "hevc", ptsUs: 0x1234_5678_9abc, data: [1, 2, 3, 250] },
  );
  assert.notEqual(frame.data, message, "data must not alias the message");
  const names = [["key", "h264"], ["delta", "av1"], ["key", "opus"], ["delta", "cursor"], ["key", "nv12"]];
  for (const [i, [kind, codec]] of names.entries()) {
    const f = decodeEngineFrame(encode({ ...base, kind: kind === "key" ? 0 : 1, codec: [0, 2, 3, 4, 5][i], data: [] }));
    assert.equal(f.kind, kind);
    assert.equal(f.codec, codec);
    assert.equal(f.data.byteLength, 0);
  }
}

// refuses what it cannot read
{
  assert.equal(decodeEngineFrame(encode({ ...base, version: 2 })), null, "other version");
  assert.equal(decodeEngineFrame(encode({ ...base, kind: 3 })), null, "unknown kind");
  assert.equal(decodeEngineFrame(encode({ ...base, codec: 6 })), null, "unknown codec");
  assert.equal(decodeEngineFrame(new ArrayBuffer(FRAME_HEADER_LEN - 1)), null, "cut short");
  assert.equal(decodeEngineFrame(encode({ ...base, data: [], idLen: 200 })), null, "shareId past the end");
  const bad = new Uint8Array(encode({ ...base, shareId: "ab", data: [] }));
  bad[FRAME_HEADER_LEN] = 0xff;
  assert.equal(decodeEngineFrame(bad.buffer), null, "shareId not UTF-8");
}

// the page may connect to the loopback frame channel, and offers the engine's subprotocol
{
  assert.equal(FRAME_SUBPROTOCOL, "ekran-frames.v1");
  const html = fs.readFileSync(path.join(projectRoot, "src/renderer/index.html"), "utf8");
  const csp = /http-equiv="Content-Security-Policy"\s+content="([^"]+)"/.exec(html)[1];
  const connect = csp.split(";").map((d) => d.trim()).find((d) => d.startsWith("connect-src"));
  assert.ok(connect.split(/\s+/).includes("ws://127.0.0.1:*"), "connect-src lacks ws://127.0.0.1:*");
}

console.log("screen engine frames: ok");
