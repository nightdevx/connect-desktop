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
//   - recovers from decoder error: a late start skips deltas until a key
//     frame; an error reports the frame with reset, drops deltas until a key
//     frame (the gap reported once, each recovery frame again) and the key
//     frame builds a new decoder; a full decode queue drops deltas until a
//     key or recovery frame, reported once without reset; a stale label is
//     corrected from the bitstream and reported once; a software-only cap
//     opens with prefer-software, and a refused config retries once with
//     no-preference before it counts; a codec that keeps failing is given up
//     at the limit;
//   - reports the viewport: a change (even a burst of resize steps) is reported
//     once, within 500 ms, with the new size; decode time (p95), drops and
//     freezes go out each second and count from the previous report;
//   - measures what is shown: a freeze costs the time the next picture came
//     later than the timestamps say, a still screen is no freeze and no frame
//     interval, a figure without samples is left out, and a replaced picture
//     that never reached the video is not counted.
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
          entry: {
            codecs: path.join(viewerDir, "codecs.ts"),
            decoder: path.join(viewerDir, "frame-decoder.ts"),
            report: path.join(viewerDir, "viewer-report.ts"),
            stats: path.join(viewerDir, "view-stats.ts"),
            session: path.join(viewerDir, "viewer-session.ts"),
          },
          formats: ["es"],
          fileName: (_format, name) => `${name}.mjs`,
        },
      },
    });
    const load = (name) => import(pathToFileURL(path.join(outDir, `${name}.mjs`)).href);
    return {
      codecs: await load("codecs"),
      decoder: await load("decoder"),
      report: await load("report"),
      stats: await load("stats"),
      session: await load("session"),
    };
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
  let decoders = [];
  const failed = [];
  const givenUp = [];
  const shown = [];
  const createDecoder = (init) => {
    const d = {
      init,
      state: "unconfigured",
      decodeQueueSize: 0,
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
  const makeDecoder = (deps = {}) =>
    new mod.FrameDecoder({
      createDecoder,
      createChunk: (init) => init,
      onFrame: (picture) => shown.push(picture),
      decodeFailed: (stream, frameNo, reset) => failed.push([stream, frameNo, reset]),
      codecFailed: (codec) => givenUp.push(codec),
      ...deps,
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
  const types = (d) => d.chunks.map((c) => c.type);
  let fd = makeDecoder();

  // audio and cursor frames never reach a decoder
  fd.push(frame(0, "key", { codec: "opus" }));
  fd.push(frame(0, "delta", { codec: "cursor" }));
  assert.equal(decoders.length, 0);

  // late start: old deltas before the first key are skipped, the gap reported once
  fd.push(frame(1, "delta"));
  fd.push(frame(2, "delta"));
  assert.deepEqual(failed, [[1, 1, true]]);
  assert.equal(decoders.length, 0);
  failed.length = 0;

  fd.push(frame(3, "key"));
  fd.push(frame(4, "delta"));
  assert.equal(decoders.length, 1);
  assert.deepEqual(decoders[0].configs[0], { codec: "avc1.640034", hardwareAcceleration: "prefer-hardware", optimizeForLatency: true });
  assert.deepEqual(decoders[0].chunks.map((c) => [c.type, c.timestamp]), [["key", 50_001], ["delta", 66_668]]);
  decoders[0].emit();
  assert.equal(shown.length, 1);
  assert.deepEqual(failed, []);

  // the decoder falls behind: deltas dropped until a recovery frame, reported once without reset
  decoders[0].decodeQueueSize = mod.MAX_DECODE_QUEUE + 1;
  fd.push(frame(5, "delta"));
  fd.push(frame(6, "delta"));
  assert.deepEqual(failed, [[1, 5, false]]);
  assert.deepEqual(types(decoders[0]), ["key", "delta"]);
  decoders[0].decodeQueueSize = 0;
  fd.push(frame(7, "delta"));
  assert.deepEqual(types(decoders[0]), ["key", "delta"], "still waiting for a key or recovery frame");
  fd.push(frame(8, "recovery"));
  fd.push(frame(9, "delta"));
  assert.deepEqual(types(decoders[0]), ["key", "delta", "delta", "delta"], "the recovery frame resyncs on the same decoder");
  assert.equal(decoders.length, 1);
  failed.length = 0;

  // the error: reported with the last frame handed over and reset, deltas wait for a key
  decoders[0].breakDown();
  assert.deepEqual(failed, [[1, 9, true]]);
  fd.push(frame(10, "delta"));
  fd.push(frame(11, "delta"));
  assert.deepEqual(failed, [[1, 9, true]], "the gap is already reported");
  fd.push(frame(12, "recovery"));
  assert.deepEqual(failed, [[1, 9, true], [1, 12, true]], "a recovery frame a new decoder cannot use is a miss");
  fd.push(frame(13, "key"));
  assert.equal(decoders.length, 2, "the key frame builds a new decoder");
  assert.equal(decoders[1].configs[0].hardwareAcceleration, "prefer-hardware", "it had shown a picture: no fallback");
  assert.deepEqual(types(decoders[1]), ["key"]);
  fd.push(frame(14, "recovery"));
  assert.deepEqual(types(decoders[1]), ["key", "delta"], "a recovery frame decodes as a delta");
  // a picture of the broken decoder is dropped
  const stale = decoders[0].emit();
  assert.equal(stale.closed, true);
  assert.equal(shown.length, 1);

  // a codec change whose key frame still says h264: the bitstream wins, reported with reset
  fd.push(frame(0, "key", { stream: 2, data: HEVC_KEY }));
  assert.equal(decoders.length, 3);
  assert.equal(decoders[2].configs[0].codec, "hvc1.1.6.L153.B0");
  assert.deepEqual(failed.at(-1), [2, 0, true]);

  // a synchronous decode throw is an error too
  decoders[2].emit();
  decoders[2].decode = () => {
    throw new Error("bad chunk");
  };
  failed.length = 0;
  fd.push(frame(1, "delta", { stream: 2, codec: "hevc" }));
  assert.deepEqual(failed, [[2, 1, true]]);
  assert.equal(decoders[2].state, "closed");

  // hevc keeps failing without one picture: the first rebuild gets its
  // no-preference try uncounted, then failures count up to the limit exactly
  const hevcKey = (n) => fd.push(frame(n, "key", { stream: 2, codec: "hevc", data: HEVC_KEY }));
  hevcKey(2);
  assert.equal(decoders.at(-1).configs[0].hardwareAcceleration, "prefer-hardware");
  decoders.at(-1).breakDown();
  for (let n = 2; n <= mod.CODEC_FAILURE_LIMIT; n++) {
    assert.deepEqual(givenUp, [], "not before the limit");
    hevcKey(n + 1);
    assert.equal(decoders.at(-1).configs[0].hardwareAcceleration, "no-preference");
    decoders.at(-1).breakDown();
  }
  assert.deepEqual(givenUp, ["hevc"]);

  // closed: nothing decodes, nothing is reported
  const before = [decoders.length, failed.length];
  fd.close();
  fd.push(frame(9, "key", { stream: 3 }));
  assert.deepEqual([decoders.length, failed.length], before);

  // a software-only cap opens with prefer-software; a refusal before any picture
  // retries with no-preference without counting toward the limit
  decoders = [];
  failed.length = 0;
  fd = makeDecoder({ preference: (codec) => (codec === "av1" ? "prefer-software" : undefined) });
  fd.push(frame(0, "key", { codec: "av1", data: AV1_KEY }));
  assert.equal(decoders[0].configs[0].hardwareAcceleration, "prefer-software");
  decoders[0].breakDown(); // NotSupportedError arrives through the error callback
  assert.deepEqual(failed, [[1, 0, true]]);
  for (let n = 1; n <= mod.CODEC_FAILURE_LIMIT; n++) {
    fd.push(frame(n * 10, "key", { codec: "av1", data: AV1_KEY }));
    assert.equal(decoders.at(-1).configs[0].hardwareAcceleration, "no-preference");
    if (n < mod.CODEC_FAILURE_LIMIT) decoders.at(-1).breakDown();
  }
  assert.deepEqual(givenUp, ["hevc"], "the fallback try is not a failure");
  decoders.at(-1).emit();
  assert.equal(shown.length, 3, "the no-preference decoder shows pictures");

  // configure throws: retried at once with no-preference, the key frame decodes
  let throws = 0;
  const throwingCreate = (init) => {
    const d = createDecoder(init);
    d.configure = (config) => {
      d.configs.push(config);
      if (throws > 0) {
        throws -= 1;
        throw new TypeError("refused");
      }
      d.state = "configured";
    };
    return d;
  };
  decoders = [];
  failed.length = 0;
  throws = 1;
  fd = makeDecoder({ createDecoder: throwingCreate });
  fd.push(frame(0, "key"));
  assert.deepEqual(decoders.map((d) => d.configs[0].hardwareAcceleration), ["prefer-hardware", "no-preference"]);
  assert.deepEqual(types(decoders[1]), ["key"]);
  assert.deepEqual(failed, []);

  // both refuse on a new, mislabeled stream: one report, with the new stream's
  // own frame number, and the deltas after it wait for a key
  decoders = [];
  fd = makeDecoder({ createDecoder: throwingCreate });
  fd.push(frame(500, "key"));
  fd.push(frame(501, "delta"));
  throws = 2;
  fd.push(frame(3, "key", { stream: 6, data: HEVC_KEY }));
  assert.equal(decoders.length, 3);
  assert.deepEqual(failed, [[6, 3, true]]);
  fd.push(frame(4, "delta", { stream: 6 }));
  assert.deepEqual(failed, [[6, 3, true]]);
});

test("decoder_feeds_report_figures", ({ decoder: mod }) => {
  let clock = 0;
  let d;
  const times = [];
  const drops = [];
  const freezes = [];
  const fd = new mod.FrameDecoder({
    createDecoder: (init) =>
      (d = { init, state: "unconfigured", decodeQueueSize: 0, configure: () => (d.state = "configured"), decode: () => {}, close: () => (d.state = "closed") }),
    createChunk: (init) => init,
    onFrame: () => {},
    decodeFailed: () => {},
    codecFailed: () => {},
    onDecodeTime: (ms) => times.push(ms),
    onDrop: () => drops.push(1),
    onFreeze: (lostPtsUs) => freezes.push(lostPtsUs),
    now: () => clock,
  });
  const frame = (frameNo, kind) => ({ shareId: "s1", stream: 1, frameNo, kind, codec: "h264", ptsUs: frameNo * 1000, data: kind === "key" ? H264_KEY : DELTA });
  fd.push(frame(1, "delta")); // before a key frame: dropped
  assert.equal(drops.length, 1);
  clock = 100;
  fd.push(frame(2, "key"));
  clock = 107;
  d.init.output({ timestamp: 2000, close() {} });
  assert.deepEqual(times, [7]);
  d.decodeQueueSize = mod.MAX_DECODE_QUEUE + 1;
  fd.push(frame(3, "delta"));
  assert.deepEqual([drops.length, freezes], [2, [3000]], "the freeze names the first picture lost");
  d.decodeQueueSize = 0;
  fd.push(frame(4, "recovery")); // still inside the decoder when it fails
  d.state = "closed";
  d.init.error(new Error("decode error"));
  assert.deepEqual(freezes, [3000, 4000]);
  // A chunk the decoder swallowed long ago is not where a later freeze starts.
  fd.push(frame(5, "key"));
  fd.push(frame(6, "delta"));
  fd.push(frame(7, "delta"));
  d.init.output({ timestamp: 5000, close() {} });
  d.init.output({ timestamp: 7000, close() {} });
  fd.push(frame(8, "delta"));
  d.state = "closed";
  d.init.error(new Error("decode error"));
  assert.deepEqual(freezes, [3000, 4000, 8000]);
});

test("view_stats_freeze_and_still_screen", ({ stats }) => {
  let clock = 0;
  const view = stats.createViewStats(() => clock);
  const show = (atMs, ptsMs) => {
    clock = atMs;
    view.picture(ptsMs * 1000);
  };
  view.freeze(0);
  view.decodeTime(4);
  view.decodeTime(6);
  assert.deepEqual(view.take(), { decodeMs: 5 }, "nothing shown yet: no freeze, no interval");

  show(1000, 0);
  show(1017, 17);
  assert.deepEqual(view.take(), { frameIntervalMs: 17, freezes: 0, freezeMs: 0 });

  // a still screen: the pictures are as far apart as their timestamps
  show(4017, 3017);
  assert.deepEqual(view.take(), { freezes: 0, freezeMs: 0 });

  // frames from 3034 on are lost; one queued before them is still shown
  view.freeze(3_034_000);
  view.freeze(3_034_000);
  show(4030, 3030);
  show(4330, 3330); // the recovery picture: due at 4034, came 296 ms later
  show(4346, 3346);
  assert.deepEqual(view.take(), { frameIntervalMs: 16, freezes: 1, freezeMs: 296 });

  // the lost picture is unknown: the time counts from the freeze itself
  view.freeze();
  show(4846, 3446);
  assert.deepEqual(view.take(), { freezes: 1, freezeMs: 500 });
  assert.deepEqual(view.take(), { freezes: 0, freezeMs: 0 }, "each take() gives its own period");
});

// The decoder hangs with pictures inside: the lateness lands on those, not on the recovery picture.
test("view_stats_late_queued_pictures", ({ stats }) => {
  for (const takeAt of [null, 1000]) {
    let clock = 0;
    const view = stats.createViewStats(() => clock);
    view.picture(0);
    clock = 83;
    view.freeze(83_000);
    let early = 0;
    if (takeAt !== null) {
      clock = takeAt;
      early = view.take().freezeMs;
      assert.equal(early, 917, "the freeze still going on counts from the lost picture's due time");
    }
    for (const [atMs, ptsMs] of [[2000, 17], [2001, 33], [2002, 50], [2003, 67], [2004, 200]]) {
      clock = atMs;
      view.picture(ptsMs * 1000);
    }
    const row = view.take();
    assert.equal(row.frameIntervalMs, undefined, "a stall is not a frame interval");
    assert.equal(early + row.freezeMs, 1983, "the standing picture is freeze time, counted once");
  }
});

test("view_stats_freeze_that_goes_on", ({ stats }) => {
  let clock = 0;
  const view = stats.createViewStats(() => clock);
  view.picture(0);
  view.freeze(17_000);
  clock = 2017;
  assert.deepEqual(view.take(), { freezes: 1, freezeMs: 2000 });
  clock = 4017;
  assert.deepEqual(view.take(), { freezes: 0, freezeMs: 2000 }, "the same freeze is not counted again");
  clock = 5017;
  view.picture(5_000_000);
  clock = 9000;
  assert.deepEqual(view.take(), { freezes: 0, freezeMs: 1000 }, "it ends with the picture");

  view.freeze();
  clock = 9500;
  assert.deepEqual(view.take(), { freezes: 1, freezeMs: 500 }, "lost picture unknown: from the freeze itself");
});

test("view_stats_still_screen_cadence", ({ stats }) => {
  const intervalOf = (gapMs) => {
    let clock = 0;
    const view = stats.createViewStats(() => clock);
    for (let i = 0; i < 6; i += 1) {
      clock = i * gapMs;
      view.picture(clock * 1000);
    }
    return view.take().frameIntervalMs;
  };
  assert.equal(intervalOf(200), undefined, "the engine samples an unchanged screen every 200 ms");
  assert.equal(intervalOf(150), undefined, "typing on a still screen");
  assert.equal(intervalOf(67), 67, "15 fps, the engine's lowest rate");
});

test("view_stats_recovery_requests", ({ stats }) => {
  const view = stats.createViewStats(() => 0);
  assert.deepEqual(view.take(3), { recoveryRequests: 3 });
  assert.deepEqual(view.take(5), { recoveryRequests: 2 });
  assert.deepEqual(view.take(1), { recoveryRequests: 1 }, "a restarted engine counts from 0 again");
  assert.deepEqual(view.take(undefined), {}, "an engine that does not say");
});

test("session_counts_only_shown_pictures", async ({ session, stats }) => {
  let finishWrite;
  globalThis.MediaStreamTrackGenerator = class {
    writable = { getWriter: () => ({ write: () => new Promise((r) => (finishWrite = r)), close: async () => {} }) };
    stop() {}
  };
  globalThis.MediaStream = class {};
  globalThis.EncodedVideoChunk = class {
    constructor(init) {
      Object.assign(this, init);
    }
  };
  let push;
  let out;
  let clock = 0;
  const view = stats.createViewStats(() => clock);
  const stop = session.startViewerSession(
    "s1",
    {},
    {
      subscribe: (_id, onFrame) => ((push = onFrame), () => {}),
      decodeCaps: async () => [],
      sendDecodeFailed: () => {},
      sendDecodeCaps: () => {},
      createDecoder: (init) => ((out = init.output), { state: "configured", decodeQueueSize: 0, configure() {}, decode() {}, close() {} }),
      viewStats: view,
    },
  );
  push({ shareId: "s1", stream: 1, frameNo: 1, kind: "key", codec: "h264", ptsUs: 0, data: H264_KEY });
  const emit = (atMs, ptsMs) => {
    clock = atMs;
    out({ timestamp: ptsMs * 1000, close() {} });
  };
  emit(0, 0); // being written
  emit(16, 16); // waits, then replaced
  emit(33, 33);
  clock = 40;
  finishWrite();
  await new Promise((resolve) => setTimeout(resolve, 0));
  const { decodeMs, ...shown } = view.take();
  assert.equal(typeof decodeMs, "number", "decode time not fed");
  assert.deepEqual(shown, { frameIntervalMs: 40, freezes: 0, freezeMs: 0 });
  stop();
});

test("viewport_change_reported_within_500ms", ({ report }) => {
  // A fake clock: timers fire in time order as it advances.
  let now = 0;
  let timers = [];
  const setTimer = (fn, ms) => {
    const t = { at: now + ms, fn };
    timers.push(t);
    return t;
  };
  const clearTimer = (t) => (timers = timers.filter((x) => x !== t));
  const advance = (ms) => {
    const end = now + ms;
    for (;;) {
      const next = timers.filter((t) => t.at <= end).sort((a, b) => a.at - b.at)[0];
      if (!next) break;
      timers = timers.filter((t) => t !== next);
      now = next.at;
      next.fn();
    }
    now = end;
  };
  let viewport = { w: 640, h: 360, dpr: 1, fullscreen: false, pip: false, refreshHz: 60 };
  const sent = [];
  const reporter = report.createViewerReporter({
    readViewport: () => viewport,
    send: (payload) => sent.push({ at: now, ...payload }),
    setTimer,
    clearTimer,
  });

  // a resize burst: one report, well within 500 ms of the first step, with the last size
  advance(100);
  for (let i = 1; i <= 20; i++) {
    viewport = { ...viewport, w: 640 + i * 10 };
    reporter.viewportChanged();
    advance(5);
  }
  advance(400);
  assert.equal(sent.length, 1);
  assert.ok(sent[0].at - 100 <= 500, `reported ${sent[0].at - 100} ms after the change`);
  assert.equal(sent[0].viewport.w, 840);

  // fullscreen and PiP changes are reported the same way
  const before = sent.length;
  viewport = { ...viewport, fullscreen: true, refreshHz: 144 };
  reporter.viewportChanged();
  advance(500);
  assert.equal(sent.length, before + 1);
  assert.deepEqual([sent.at(-1).viewport.fullscreen, sent.at(-1).viewport.refreshHz], [true, 144]);

  // the aggregate: p95 decode time, drops and freezes since the previous report
  sent.length = 0;
  for (let ms = 1; ms <= 20; ms++) reporter.decodeTime(ms);
  reporter.drop();
  reporter.drop();
  reporter.freeze();
  advance(report.REPORT_INTERVAL_MS);
  assert.equal(sent.length, 1);
  assert.deepEqual([sent[0].decodeMsP95, sent[0].droppedFrames, sent[0].freezes], [19, 2, 1]);
  advance(report.REPORT_INTERVAL_MS);
  assert.deepEqual([sent[1].decodeMsP95, sent[1].droppedFrames, sent[1].freezes], [0, 0, 0], "not cumulative");

  // stopped: no more reports
  reporter.stop();
  reporter.viewportChanged();
  advance(5000);
  assert.equal(sent.length, 2);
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
