#!/usr/bin/env node
// Self-check for the engine share viewer (src/renderer/src/features/
// screen-engine/viewer/): decoding the engine's frames in the page.
//
//   - decoder config from codec: each engine codec maps to its one WebCodecs
//     string with prefer-hardware and optimizeForLatency; audio and cursor
//     frames are no video codec; a key frame's bitstream names its codec;
//   - reports hw decode caps: the startup query asks prefer-hardware first
//     and names the largest size; a codec only software decodes is hw false;
//     a codec nothing decodes is left out;
//   - recovers from decoder error: an error reports the frame to the engine,
//     drops deltas until a key frame (reporting the gap once, each recovery
//     frame again), and the key frame builds a new decoder; a stale label
//     after a codec change is corrected from the bitstream and reported; a
//     codec that keeps failing is given up.
//
// Built with Vite, as the other renderer checks are; WebCodecs is faked.
//
//   node scripts/check-screen-engine-viewer.cjs
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { pathToFileURL } = require("node:url");

const projectRoot = path.join(__dirname, "..");
const viewerDir = path.join(projectRoot, "src/renderer/src/features/screen-engine/viewer");

const buildViewer = async () => {
  const { build } = await import("vite");
  const cacheRoot = path.join(projectRoot, "node_modules", ".cache");
  fs.mkdirSync(cacheRoot, { recursive: true });
  const outDir = fs.mkdtempSync(path.join(cacheRoot, "ct-screen-engine-viewer-"));
  try {
    await build({
      root: projectRoot,
      logLevel: "error",
      configFile: false,
      resolve: { alias: { "@shared": path.join(projectRoot, "src/shared") } },
      build: {
        outDir,
        emptyOutDir: true,
        ssr: true,
        lib: {
          entry: { codecs: path.join(viewerDir, "codecs.ts"), decoder: path.join(viewerDir, "frame-decoder.ts") },
          formats: ["es"],
          fileName: (_format, name) => `${name}.mjs`,
        },
      },
    });
    const load = (name) => import(pathToFileURL(path.join(outDir, `${name}.mjs`)).href);
    return { codecs: await load("codecs"), decoder: await load("decoder") };
  } finally {
    fs.rmSync(outDir, { recursive: true, force: true });
  }
};

// Bitstream heads: H.264 SPS, HEVC VPS, AV1 temporal delimiter + sequence header.
const H264_KEY = new Uint8Array([0, 0, 0, 1, 0x67, 0x64, 0, 0x34, 0, 0, 0, 1, 0x68, 0xee, 0, 0, 1, 0x65, 0x88]).buffer;
const HEVC_KEY = new Uint8Array([0, 0, 0, 1, 0x40, 0x01, 0x0c, 0, 0, 0, 1, 0x42, 0x01, 0x01, 0, 0, 1, 0x26, 0x01]).buffer;
const AV1_KEY = new Uint8Array([0x12, 0x00, 0x0a, 0x0b, 0x00, 0x00, 0x00]).buffer;
const DELTA = new Uint8Array([0, 0, 0, 1, 0x41, 0x9a]).buffer;

const cases = [];
const test = (name, run) => cases.push({ name, run });

test("decoder_config_from_codec", ({ codecs }) => {
  const want = { h264: "avc1.640034", hevc: "hvc1.1.6.L153.B0", av1: "av01.0.13M.08" };
  assert.deepEqual({ ...codecs.CODEC_STRINGS }, want);
  for (const [codec, string] of Object.entries(want)) {
    assert.deepEqual(codecs.decoderConfig(codec), {
      codec: string,
      hardwareAcceleration: "prefer-hardware",
      optimizeForLatency: true,
    });
    assert.equal(codecs.isVideoCodec(codec), true);
  }
  for (const other of ["opus", "cursor", "vp9", "toString"]) {
    assert.equal(codecs.isVideoCodec(other), false, other);
  }
  assert.equal(codecs.sniffCodec(H264_KEY), "h264");
  assert.equal(codecs.sniffCodec(HEVC_KEY), "hevc");
  assert.equal(codecs.sniffCodec(AV1_KEY), "av1");
  assert.equal(codecs.sniffCodec(new Uint8Array([0, 0, 1, 0x65, 0x88, 0]).buffer), null, "IDR slice without SPS");
  assert.equal(codecs.sniffCodec(new Uint8Array([0xff, 1, 2]).buffer), null);
  assert.equal(codecs.sniffCodec(new ArrayBuffer(0)), null);
});

test("reports_hw_decode_caps", async ({ codecs }) => {
  const asked = [];
  const support = {
    "avc1.640034/prefer-hardware/3840": true,
    "hvc1.1.6.L153.B0/prefer-hardware/1920": true,
    "av01.0.13M.08/prefer-software/3840": true,
  };
  const isConfigSupported = async (config) => {
    asked.push(config);
    assert.equal(config.optimizeForLatency, true);
    if (config.codec === "boom") throw new TypeError("bad");
    return { supported: !!support[`${config.codec}/${config.hardwareAcceleration}/${config.codedWidth}`], config };
  };
  const caps = await codecs.queryDecodeCaps(isConfigSupported);
  assert.deepEqual(caps, [
    { codec: "h264", hw: true, maxW: 3840, maxH: 2160, maxFps: 60 },
    { codec: "hevc", hw: true, maxW: 1920, maxH: 1080, maxFps: 60 },
    { codec: "av1", hw: false, maxW: 3840, maxH: 2160, maxFps: 60 },
  ]);
  assert.equal(asked[0].hardwareAcceleration, "prefer-hardware", "hardware asked first");
  assert.equal(asked.length, 1 + 2 + 3, "stops at the first supported answer");

  // Nothing decodes (or the query throws): an empty list, never a rejection.
  assert.deepEqual(await codecs.queryDecodeCaps(async () => ({ supported: false })), []);
  assert.deepEqual(
    await codecs.queryDecodeCaps(async () => {
      throw new Error("gone");
    }),
    [],
  );
});

test("recovers_from_decoder_error", ({ decoder: mod }) => {
  const decoders = [];
  const failed = [];
  const givenUp = [];
  const shown = [];
  const createDecoder = (init) => {
    const d = {
      init,
      state: "unconfigured",
      configs: [],
      chunks: [],
      configure: (config) => (d.configs.push(config), (d.state = "configured")),
      decode: (chunk) => d.chunks.push(chunk),
      close: () => (d.state = "closed"),
      // An error closes a WebCodecs decoder before the callback runs.
      breakDown: () => ((d.state = "closed"), init.error(new Error("decode error"))),
      emit: () => {
        const picture = { closed: false, close: () => (picture.closed = true) };
        init.output(picture);
        return picture;
      },
    };
    decoders.push(d);
    return d;
  };
  const fd = new mod.FrameDecoder({
    createDecoder,
    createChunk: (init) => init,
    onFrame: (picture) => shown.push(picture),
    decodeFailed: (stream, frameNo) => failed.push([stream, frameNo]),
    codecFailed: (codec) => givenUp.push(codec),
  });
  const frame = (frameNo, kind, extra = {}) => ({
    shareId: "s1",
    stream: 1,
    frameNo,
    kind,
    codec: "h264",
    ptsUs: frameNo * 16_667,
    data: kind === "key" ? H264_KEY : DELTA,
    ...extra,
  });

  // audio and cursor frames never reach a decoder
  fd.push(frame(0, "key", { codec: "opus" }));
  fd.push(frame(0, "delta", { codec: "cursor" }));
  assert.equal(decoders.length, 0);

  fd.push(frame(1, "key"));
  fd.push(frame(2, "delta"));
  assert.equal(decoders.length, 1);
  assert.deepEqual(decoders[0].configs[0], { codec: "avc1.640034", hardwareAcceleration: "prefer-hardware", optimizeForLatency: true });
  assert.deepEqual(decoders[0].chunks.map((c) => [c.type, c.timestamp]), [["key", 16_667], ["delta", 33_334]]);
  decoders[0].emit();
  assert.equal(shown.length, 1);
  assert.deepEqual(failed, []);

  // the error: reported with the last frame handed over, deltas wait for a key
  decoders[0].breakDown();
  assert.deepEqual(failed, [[1, 2]]);
  fd.push(frame(3, "delta"));
  fd.push(frame(4, "delta"));
  assert.deepEqual(failed, [[1, 2]], "the gap is already reported");
  fd.push(frame(5, "recovery"));
  assert.deepEqual(failed, [[1, 2], [1, 5]], "a recovery frame a new decoder cannot use is a miss");
  fd.push(frame(6, "key"));
  assert.equal(decoders.length, 2, "the key frame builds a new decoder");
  assert.equal(decoders[1].state, "configured");
  assert.deepEqual(decoders[1].chunks.map((c) => c.type), ["key"]);
  fd.push(frame(7, "recovery"));
  assert.deepEqual(decoders[1].chunks.map((c) => c.type), ["key", "delta"], "a recovery frame decodes as a delta");
  // a picture of the broken decoder is dropped
  const stale = decoders[0].emit();
  assert.equal(stale.closed, true);
  assert.equal(shown.length, 1);

  // a codec change whose key frame still says h264: the bitstream wins, and it is reported
  fd.push(frame(0, "key", { stream: 2, data: HEVC_KEY }));
  assert.equal(decoders.length, 3);
  assert.equal(decoders[2].configs[0].codec, "hvc1.1.6.L153.B0");
  assert.deepEqual(failed.at(-1), [2, 0]);

  // a synchronous decode throw is an error too
  decoders[2].decode = () => {
    throw new Error("bad chunk");
  };
  failed.length = 0;
  fd.push(frame(1, "delta", { stream: 2, codec: "hevc" }));
  assert.deepEqual(failed, [[2, 1]]);
  assert.equal(decoders[2].state, "closed");

  // hevc keeps failing without one picture: given up once, after the limit
  for (let n = 2; n < 2 + mod.CODEC_FAILURE_LIMIT; n++) {
    fd.push(frame(n, "key", { stream: 2, codec: "hevc", data: HEVC_KEY }));
    decoders.at(-1).breakDown();
  }
  assert.deepEqual(givenUp, ["hevc"]);

  // closed: nothing decodes, nothing is reported
  const before = [decoders.length, failed.length];
  fd.close();
  fd.push(frame(9, "key", { stream: 3 }));
  assert.deepEqual([decoders.length, failed.length], before);
});

const run = async () => {
  const modules = await buildViewer();
  for (const { name, run: body } of cases) {
    await body(modules);
    console.log(`  ok  ${name}`);
  }
  process.stdout.write("screen-engine-viewer self-check passed\n");
};

run().then(
  () => process.exit(0),
  (error) => {
    process.stderr.write(`${error.stack || error}\n`);
    process.exit(1);
  },
);
