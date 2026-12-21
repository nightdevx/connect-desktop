#!/usr/bin/env node
// Self-check for the viewer's cursor overlay (src/renderer/src/features/
// screen-engine/viewer/cursor-*.ts): the geometry and the wire decoding.
//
//   - cursor maps to scaled video: the tip lands where the video's scale, its
//     letterbox and the display's pixel ratio put it, the image is scaled the
//     same and offset by its hotspot; the wire messages decode as the engine
//     writes them;
//   - cursor hidden outside frame: a tip outside the frame, or a hidden
//     cursor, draws nothing; the frame's edge pixels still draw.
//
//   node scripts/check-screen-engine-cursor.cjs
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { pathToFileURL } = require("node:url");

const projectRoot = path.join(__dirname, "..");
const viewerDir = path.join(projectRoot, "src/renderer/src/features/screen-engine/viewer");

const buildModules = async () => {
  const { build } = await import("vite");
  const cacheRoot = path.join(projectRoot, "node_modules", ".cache");
  fs.mkdirSync(cacheRoot, { recursive: true });
  const outDir = fs.mkdtempSync(path.join(cacheRoot, "ct-screen-engine-cursor-"));
  try {
    await build({
      root: projectRoot,
      logLevel: "error",
      configFile: false,
      build: {
        outDir,
        emptyOutDir: true,
        ssr: true,
        lib: {
          entry: { map: path.join(viewerDir, "cursor-map.ts"), wire: path.join(viewerDir, "cursor-wire.ts") },
          formats: ["es"],
          fileName: (_format, name) => `${name}.mjs`,
        },
      },
    });
    const load = (name) => import(pathToFileURL(path.join(outDir, `${name}.mjs`)).href);
    return { map: await load("map"), wire: await load("wire") };
  } finally {
    fs.rmSync(outDir, { recursive: true, force: true });
  }
};

const shapeBytes = (id, w, h, hx, hy) => {
  const b = Buffer.alloc(14 + w * h * 4);
  b.writeUInt8(1, 0);
  b.writeUInt8(1, 1);
  b.writeUInt32LE(id, 2);
  b.writeUInt16LE(w, 6);
  b.writeUInt16LE(h, 8);
  b.writeInt16LE(hx, 10);
  b.writeInt16LE(hy, 12);
  b.fill(7, 14);
  return b;
};
const positionBytes = (shapeId, x, y, flags) => {
  const b = Buffer.alloc(15);
  b.writeUInt8(1, 0);
  b.writeUInt8(2, 1);
  b.writeUInt32LE(shapeId, 2);
  b.writeInt32LE(x, 6);
  b.writeInt32LE(y, 10);
  b.writeUInt8(flags, 14);
  return b;
};
const ab = (buf) => buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength);

const cases = [];
const test = (name, run) => cases.push({ name, run });

const frame = { width: 1920, height: 1080 };
const shape = { width: 32, height: 32, hotspotX: 4, hotspotY: 2 };

test("cursor_maps_to_scaled_video", ({ map, wire }) => {
  // 960x540 box: half scale, no letterbox
  let box = { width: 960, height: 540 };
  let content = map.contentRect(frame, box, "contain");
  assert.deepEqual(content, { x: 0, y: 0, width: 960, height: 540 });
  let at = map.placeCursor({ x: 1000, y: 400, visible: true }, shape, frame, content, 1);
  assert.deepEqual(at, { x: 498, y: 199, width: 16, height: 16 });

  // 1000x1000 box: letterboxed top and bottom
  box = { width: 1000, height: 1000 };
  content = map.contentRect(frame, box, "contain");
  assert.ok(Math.abs(content.x) < 1e-9);
  assert.ok(Math.abs(content.y - (1000 - 562.5) / 2) < 1e-9);
  at = map.placeCursor({ x: 0, y: 0, visible: true }, { ...shape, hotspotX: 0, hotspotY: 0 }, frame, content, 1);
  assert.ok(Math.abs(at.x) < 1e-9 && Math.abs(at.y - 219) < 1e-9);

  // cover crops: the content is larger than the box
  content = map.contentRect(frame, { width: 1000, height: 1000 }, "cover");
  assert.ok(content.width > 1000 && content.x < 0);

  // display pixel ratio 1.5: the tip snaps to whole device pixels
  content = map.contentRect(frame, { width: 960, height: 540 }, "contain");
  at = map.placeCursor({ x: 101, y: 0, visible: true }, { ...shape, hotspotX: 0, hotspotY: 0 }, frame, content, 1.5);
  assert.ok(Math.abs(at.x * 1.5 - Math.round(at.x * 1.5)) < 1e-9);
  assert.ok(Math.abs(at.x - 50.5) <= 1 / 3);

  // wire: shape and position decode as the engine writes them
  const s = wire.decodeCursorMessage(ab(shapeBytes(5, 2, 3, 1, 2)));
  assert.equal(s.type, "shape");
  assert.deepEqual([s.id, s.width, s.height, s.hotspotX, s.hotspotY, s.bgra.length], [5, 2, 3, 1, 2, 24]);
  const p = wire.decodeCursorMessage(ab(positionBytes(5, -3, 40, 1)));
  assert.deepEqual(p, { type: "position", shapeId: 5, x: -3, y: 40, visible: true });
  // unusable messages are dropped
  assert.equal(wire.decodeCursorMessage(ab(shapeBytes(0, 2, 3, 1, 2))), null);
  assert.equal(wire.decodeCursorMessage(ab(shapeBytes(5, 2, 3, 2, 2))), null);
  assert.equal(wire.decodeCursorMessage(ab(positionBytes(5, 0, 0, 1)).slice(0, 14)), null);
  assert.equal(wire.decodeCursorMessage(new ArrayBuffer(1)), null);
  const other = positionBytes(5, 0, 0, 1);
  other.writeUInt8(2, 0);
  assert.equal(wire.decodeCursorMessage(ab(other)), null);
});

test("cursor_hidden_outside_frame", ({ map }) => {
  const content = map.contentRect(frame, { width: 960, height: 540 }, "contain");
  const draw = (x, y, visible = true) => map.placeCursor({ x, y, visible }, shape, frame, content, 1);
  assert.ok(draw(0, 0));
  assert.ok(draw(1919, 1079));
  assert.equal(draw(-1, 10), null);
  assert.equal(draw(10, -1), null);
  assert.equal(draw(1920, 10), null);
  assert.equal(draw(10, 1080), null);
  assert.equal(draw(500, 500, false), null);
});

const run = async () => {
  const modules = await buildModules();
  for (const { name, run: body } of cases) {
    body(modules);
    console.log(`  ok  ${name}`);
  }
  process.stdout.write("screen-engine-cursor self-check passed\n");
};

run().then(
  () => process.exit(0),
  (error) => {
    process.stderr.write(`${error.stack || error}\n`);
    process.exit(1);
  },
);
