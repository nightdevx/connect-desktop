#!/usr/bin/env node
// Self-check for an engine share's sound (src/renderer/src/features/
// screen-engine/viewer/screen-audio.ts):
//
//   - av sync within 40 ms: with network jitter on both streams, a decode
//     delay on pictures and the loop's latency, every sound frame is heard
//     within ±40 ms of its picture on screen; late sound is skipped (counted)
//     until it is in step again, at most 500 ms of it; no picture yet: sound
//     plays at once;
//   - dtx gap keeps sync: a quiet moment in the sound stream (the engine
//     sends nothing in silence) is filled with silence, paced, so the loop's
//     input has no hole; sound after it is in step; the filling stops at its cap;
//   - hold changes are no hitch: the loop's latency changing in steps, and sound
//     that stops and comes back, leave the pictures evenly spaced and dropped
//     ones at none, and the sound is in step again within the second;
//   - volume applies: today's per-share control (percent 0–200, muted) maps
//     to the LiveKit path's gain, ramps over one frame, clips at ±1, and gain
//     1 passes frames through untouched.
//
// Built with Vite, as the other renderer checks are; WebCodecs and timers are
// faked on a simulated clock, so nothing plays and nothing waits.
//
//   node scripts/check-screen-engine-audio.cjs
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { pathToFileURL } = require("node:url");

const projectRoot = path.join(__dirname, "..");
const viewerDir = path.join(projectRoot, "src/renderer/src/features/screen-engine/viewer");

const buildAudio = async () => {
  const { build } = await import("vite");
  const cacheRoot = path.join(projectRoot, "node_modules", ".cache");
  fs.mkdirSync(cacheRoot, { recursive: true });
  const outDir = fs.mkdtempSync(path.join(cacheRoot, "ct-screen-engine-audio-"));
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
          entry: { audio: path.join(viewerDir, "screen-audio.ts") },
          formats: ["es"],
          fileName: (_format, name) => `${name}.mjs`,
        },
      },
    });
    return await import(pathToFileURL(path.join(outDir, "audio.mjs")).href);
  } finally {
    fs.rmSync(outDir, { recursive: true, force: true });
  }
};

// Simulated time: timers run in order of due time, the clock jumps to each.
const makeClock = () => {
  let now = 0;
  let seq = 0;
  const timers = [];
  return {
    now: () => now,
    setTimer: (run, ms) => {
      const timer = { at: now + Math.max(0, ms), run, seq: seq++ };
      timers.push(timer);
      return timer;
    },
    clearTimer: (timer) => {
      const i = timers.indexOf(timer);
      if (i >= 0) {
        timers.splice(i, 1);
      }
    },
    runUntil: (end) => {
      for (;;) {
        timers.sort((a, b) => a.at - b.at || a.seq - b.seq);
        const next = timers[0];
        if (!next || next.at > end) {
          break;
        }
        timers.shift();
        now = Math.max(now, next.at);
        next.run();
      }
      now = end;
    },
  };
};

// A decoded frame: 4 samples per channel, stereo.
const makeAudioData = ({ timestamp, numberOfFrames = 4, numberOfChannels = 2, planes }) => {
  const data = {
    timestamp,
    // Stands for 20 ms, as the engine's frames are.
    duration: 20_000,
    numberOfFrames,
    numberOfChannels,
    sampleRate: 48000,
    closed: false,
    planes: planes ?? Array.from({ length: numberOfChannels }, () => new Float32Array([0.8, -0.8, 0.4, 0.2])),
    copyTo: (dest, { planeIndex, format }) => {
      assert.equal(format, "f32-planar");
      dest.set(data.planes[planeIndex]);
    },
    close: () => (data.closed = true),
  };
  return data;
};

// Decodes at once. As Chromium's does, it numbers its output on from its first
// chunk: a hole in the input does not show in the timestamps. sentPts is the
// chunk's own, for the checks.
const fakeDecoder = (init) => {
  let next = null;
  const decoder = {
    state: "unconfigured",
    configure: () => (decoder.state = "configured"),
    decode: (chunk) => {
      const timestamp = next ?? chunk.timestamp;
      next = timestamp + 20_000;
      init.output(Object.assign(makeAudioData({ timestamp }), { sentPts: chunk.timestamp }));
    },
    close: () => (decoder.state = "closed"),
  };
  return decoder;
};

// The loop's silence: the real 960-sample frame, so the checks can tell it from sound.
const createAudioData = (init) => {
  assert.equal(init.format, "f32-planar");
  const n = init.numberOfFrames;
  const planes = Array.from({ length: init.numberOfChannels }, (_, i) => init.data.slice(i * n, (i + 1) * n));
  return makeAudioData({ ...init, planes });
};
const ptsMs = (data) => (data.sentPts ?? data.timestamp) / 1000;
const isSilence = (data) => data.numberOfFrames === 960 && data.planes.every((p) => p.every((x) => x === 0));

const opus = (ptsUs) => ({ shareId: "s", stream: 1, frameNo: 0, kind: "key", codec: "opus", ptsUs, data: new ArrayBuffer(3) });

const cases = [];
const test = (name, run) => cases.push({ name, run });

test("av_sync_within_40ms", (mod) => {
  // Deterministic jitter, 0..1.
  let seed = 7;
  const rand = () => ((seed = (seed * 1103515245 + 12345) % 2 ** 31) / 2 ** 31);

  const scenario = ({ loopMs, audioJitterMs, videoJitterMs, decodeMs, audioLagMs = 0 }) => {
    const clock = makeClock();
    const heard = []; // { pts (ms), at (ms) }
    const shown = []; // { pts (ms), at (ms) }
    const audio = new mod.ScreenAudio({
      play: (data) => heard.push({ pts: ptsMs(data), at: clock.now() + loopMs, silent: isSilence(data) }),
      loopLatencyMs: () => loopMs,
      createDecoder: fakeDecoder,
      createChunk: (init) => init,
      createAudioData,
      now: clock.now,
      setTimer: clock.setTimer,
      clearTimer: clock.clearTimer,
    });
    const netMs = 30;
    const durationMs = 3_000;
    // The engine's jitter buffer hands each stream over in pts order: arrivals never overtake.
    let videoAt = 0;
    for (let pts = 0; pts < durationMs; pts += 1000 / 60) {
      const ptsUs = Math.round(pts * 1000);
      videoAt = Math.max(videoAt, pts + netMs + rand() * videoJitterMs + decodeMs);
      clock.setTimer(() => {
        const picture = { timestamp: ptsUs, close: () => undefined };
        audio.showPicture(picture, (p) => shown.push({ pts: p.timestamp / 1000, at: clock.now() }));
      }, videoAt);
    }
    let audioAt = 0;
    for (let pts = 0; pts < durationMs; pts += 20) {
      audioAt = Math.max(audioAt, pts + netMs + rand() * audioJitterMs + audioLagMs);
      clock.setTimer(() => audio.push(opus(pts * 1000)), audioAt);
    }
    clock.runUntil(durationMs + 1_000);
    return { audio, heard, shown };
  };

  // The picture on screen at `t`, on the publisher's clock.
  const pictureAt = (shown, t) => {
    let last = null;
    for (const entry of shown) {
      if (entry.at <= t) {
        last = entry;
      }
    }
    return last ? last.pts : null;
  };

  for (const params of [
    { loopMs: 40, audioJitterMs: 15, videoJitterMs: 10, decodeMs: 8 },
    { loopMs: 60, audioJitterMs: 25, videoJitterMs: 5, decodeMs: 15 },
    { loopMs: 20, audioJitterMs: 5, videoJitterMs: 30, decodeMs: 4 },
    // The sound stream's own buffer runs 25 ms behind the picture's.
    { loopMs: 40, audioJitterMs: 10, videoJitterMs: 10, decodeMs: 8, audioLagMs: 25 },
  ]) {
    const { audio, heard, shown } = scenario(params);
    assert.equal(audio.stats.droppedOverflow, 0);
    // After the first picture (sound before it plays unsynced, by design).
    const firstShown = shown[0].at;
    const synced = heard.filter((h) => !h.silent && h.at - params.loopMs > firstShown + 100);
    assert.ok(synced.length > 100, `enough frames: ${synced.length}`);
    for (const h of synced) {
      const picture = pictureAt(shown, h.at);
      const offset = h.pts - picture;
      assert.ok(
        Math.abs(offset) <= mod.AV_SYNC_TOLERANCE_MS,
        `${JSON.stringify(params)}: pts ${h.pts} heard with picture ${picture} (${offset.toFixed(1)} ms)`,
      );
    }
    assert.equal(mod.AV_SYNC_TOLERANCE_MS, 40);
  }

  // The sound path lags 150 ms for good: half a second is skipped, then it is heard late, not silenced.
  {
    const { audio, heard } = scenario({ loopMs: 40, audioJitterMs: 0, videoJitterMs: 0, decodeMs: 0, audioLagMs: 150 });
    assert.ok(audio.stats.droppedLate > 0 && audio.stats.droppedLate <= 1 + mod.MAX_CATCH_UP_MS / 20, `${audio.stats.droppedLate}`);
    const sound = heard.filter((h) => !h.silent).length;
    assert.ok(sound >= 150 - 1 - mod.MAX_CATCH_UP_MS / 20, `${sound}`);
  }

  // Sound stalls 300 ms then floods in: the backlog is skipped and counted, then in step again.
  {
    const clock = makeClock();
    const heard = [];
    const shown = [];
    const audio = new mod.ScreenAudio({
      play: (data) => heard.push({ pts: ptsMs(data), at: clock.now() + 40, silent: isSilence(data) }),
      loopLatencyMs: () => 40,
      createDecoder: fakeDecoder,
      createChunk: (init) => init,
      createAudioData,
      now: clock.now,
      setTimer: clock.setTimer,
      clearTimer: clock.clearTimer,
    });
    for (let pts = 0; pts < 2_000; pts += 1000 / 60) {
      const ptsUs = Math.round(pts * 1000);
      clock.setTimer(() => audio.showPicture({ timestamp: ptsUs, close: () => undefined }, (p) => shown.push({ pts: p.timestamp / 1000, at: clock.now() })), pts + 30);
    }
    for (let pts = 0; pts < 2_000; pts += 20) {
      const stalled = pts >= 800 && pts < 1_100;
      clock.setTimer(() => audio.push(opus(pts * 1000)), stalled ? 1_130 : pts + 30);
    }
    clock.runUntil(3_000);
    assert.ok(audio.stats.droppedLate > 0, "backlog skipped");
    const sound = heard.filter((h) => !h.silent);
    assert.equal(sound.length + audio.stats.droppedLate, 100, "every frame heard or counted");
    for (const h of sound.filter((x) => x.pts >= 1_200)) {
      assert.ok(Math.abs(h.pts - pictureAt(shown, h.at)) <= 40, `in step again at ${h.pts}`);
    }
  }

  // No picture yet: sound is heard at once, not held.
  {
    const clock = makeClock();
    const played = [];
    const audio = new mod.ScreenAudio({
      play: () => played.push(clock.now()),
      loopLatencyMs: () => 40,
      createDecoder: fakeDecoder,
      createChunk: (init) => init,
      createAudioData,
      now: clock.now,
      setTimer: clock.setTimer,
      clearTimer: clock.clearTimer,
    });
    clock.runUntil(500);
    audio.push(opus(123_000));
    assert.deepEqual(played, [500]);
    // Pictures wait the loop while the share has sound.
    const shownAt = [];
    audio.showPicture({ timestamp: 0, close: () => undefined }, () => shownAt.push(clock.now()));
    clock.runUntil(600);
    assert.deepEqual(shownAt, [540]);
    audio.close();
  }
});

test("volume_applies", (mod) => {
  const gain = mod.screenAudioGain;
  assert.equal(gain(100, false), 1);
  assert.equal(gain(50, false), 0.5);
  assert.equal(gain(200, false), 2);
  assert.equal(gain(350, false), 2);
  assert.equal(gain(-5, false), 0);
  assert.equal(gain(Number.NaN, false), 1);
  assert.equal(gain(100, true), 0);

  const clock = makeClock();
  const played = [];
  const audio = new mod.ScreenAudio({
    play: (data) => played.push(data),
    loopLatencyMs: () => 40,
    createDecoder: fakeDecoder,
    createChunk: (init) => init,
    createAudioData,
    now: clock.now,
    setTimer: clock.setTimer,
    clearTimer: clock.clearTimer,
  });
  const samples = (data) => data.planes.map((p) => Array.from(p, (x) => Math.round(x * 1000) / 1000));

  audio.push(opus(0));
  assert.deepEqual(samples(played[0]), [[0.8, -0.8, 0.4, 0.2], [0.8, -0.8, 0.4, 0.2]], "gain 1 untouched");
  assert.equal(played[0].closed, false, "passed through, not copied");

  audio.setVolume(50, false);
  audio.push(opus(20_000));
  // Ramp 1 to 0.5 over the frame: 0.875, 0.75, 0.625, 0.5.
  assert.deepEqual(samples(played[1])[0], [0.7, -0.6, 0.25, 0.1]);
  audio.push(opus(40_000));
  assert.deepEqual(samples(played[2])[1], [0.4, -0.4, 0.2, 0.1], "steady at 0.5");

  audio.setVolume(50, true);
  audio.push(opus(60_000));
  audio.push(opus(80_000));
  assert.equal(samples(played[3])[0].at(-1), 0, "muted by the end of the ramp");
  assert.ok(samples(played[4]).flat().every((x) => x === 0), "muted");

  audio.setVolume(200, false);
  audio.push(opus(100_000));
  audio.push(opus(120_000));
  assert.deepEqual(samples(played[6])[0], [1, -1, 0.8, 0.4], "doubled and clipped at ±1");

  audio.setVolume(100, false);
  audio.push(opus(140_000));
  audio.push(opus(160_000));
  assert.equal(played[8].closed, false);
  assert.deepEqual(samples(played[8])[0], [0.8, -0.8, 0.4, 0.2], "back to untouched");
  assert.equal(audio.stats.played, 9);
  audio.close();
});

test("dtx_gap_keeps_sync", (mod) => {
  const clock = makeClock();
  const written = []; // what enters the loop: { pts (ms), at (ms), silent }
  const shown = [];
  const audio = new mod.ScreenAudio({
    play: (data) => written.push({ pts: ptsMs(data), at: clock.now(), silent: isSilence(data) }),
    loopLatencyMs: () => 40,
    createDecoder: fakeDecoder,
    createChunk: (init) => init,
    createAudioData,
    now: clock.now,
    setTimer: clock.setTimer,
    clearTimer: clock.clearTimer,
  });
  for (let pts = 0; pts < 3_000; pts += 1000 / 60) {
    const ptsUs = Math.round(pts * 1000);
    clock.setTimer(
      () => audio.showPicture({ timestamp: ptsUs, close: () => undefined }, (p) => shown.push({ pts: p.timestamp / 1000, at: clock.now() })),
      pts + 30,
    );
  }
  // Sound, a quiet moment (nothing but one frame at 1200), sound again.
  const sent = [];
  for (let pts = 0; pts < 3_000; pts += 20) {
    if (pts < 1_000 || pts === 1_200 || pts >= 1_400) {
      sent.push(pts);
      clock.setTimer(() => audio.push(opus(pts * 1000)), pts + 30);
    }
  }
  clock.runUntil(3_100);

  const lastReal = written.findLastIndex((w) => !w.silent);
  const stream = written.slice(0, lastReal + 1);
  assert.ok(audio.stats.silenceFilled > 0 && stream.some((w) => w.silent), "holes filled");
  assert.deepEqual(stream.filter((w) => !w.silent).map((w) => w.pts), sent, "every real frame written");
  for (let i = 1; i < stream.length; i++) {
    // No hole in pts, and none in time longer than the slack plus a frame.
    assert.equal(stream[i].pts, stream[i - 1].pts + 20, `pts continuous at ${stream[i].pts}`);
    assert.ok(stream[i].at - stream[i - 1].at <= mod.FILL_SLACK_MS + 20, `paced at ${stream[i].pts}`);
  }
  const pictureAt = (t) => shown.filter((s) => s.at <= t).at(-1).pts;
  for (const w of stream.filter((x) => !x.silent && x.pts >= 1_200)) {
    assert.ok(Math.abs(w.pts - pictureAt(w.at + 40)) <= mod.AV_SYNC_TOLERANCE_MS, `in step after the gap at ${w.pts}`);
  }

  // The stream stops: silence stops after the cap.
  clock.runUntil(3_100 + mod.SILENCE_FILL_MAX_MS + 1_000);
  const tail = written.slice(lastReal + 1);
  assert.ok(tail.every((w) => w.silent));
  assert.equal(tail.length, mod.SILENCE_FILL_MAX_MS / 20, "capped");
  audio.close();
});

test("hold_changes_are_no_hitch", (mod) => {
  const clock = makeClock();
  const shown = [];
  const heard = [];
  // The loop's stats change once a second, as in the app.
  const latency = () => [40, 75, 100, 180, 60][Math.floor(clock.now() / 1000)] ?? 60;
  const audio = new mod.ScreenAudio({
    play: (data) => heard.push({ pts: ptsMs(data), at: clock.now() + latency(), silent: isSilence(data) }),
    loopLatencyMs: latency,
    createDecoder: fakeDecoder,
    createChunk: (init) => init,
    createAudioData,
    now: clock.now,
    setTimer: clock.setTimer,
    clearTimer: clock.clearTimer,
  });
  const gap = 1000 / 60;
  let sent = 0;
  for (let pts = 0; pts < 10_000; pts += gap, sent++) {
    const ptsUs = Math.round(pts * 1000);
    clock.setTimer(
      () => audio.showPicture({ timestamp: ptsUs, close: () => undefined }, (p) => shown.push({ pts: p.timestamp / 1000, at: clock.now() })),
      pts + 30,
    );
  }
  // Sound from the start, a pause of two seconds, sound again.
  for (let pts = 0; pts < 10_000; pts += 20) {
    if (pts < 5_000 || pts >= 7_000) {
      clock.setTimer(() => audio.push(opus(pts * 1000)), pts + 25);
    }
  }
  clock.runUntil(11_000);
  assert.equal(shown.length, sent, "every picture shown");
  assert.equal(audio.stats.picturesEarly, 0, "none pushed out early");
  assert.equal(audio.stats.droppedLate, 0, "no sound skipped");
  for (let i = 1; i < shown.length; i++) {
    const off = shown[i].at - shown[i - 1].at - gap;
    assert.ok(Math.abs(off) <= 2, `even at ${shown[i].pts.toFixed(0)}: ${off.toFixed(1)} ms off`);
  }
  const pictureAt = (t) => shown.filter((s) => s.at <= t).at(-1).pts;
  for (const [from, to] of [[1_800, 1_950], [2_800, 2_950], [4_800, 4_950], [9_000, 9_900]]) {
    for (const h of heard.filter((x) => !x.silent && x.pts >= from && x.pts < to)) {
      const offset = h.pts - pictureAt(h.at);
      assert.ok(Math.abs(offset) <= mod.AV_SYNC_TOLERANCE_MS, `in step at ${h.pts}: ${offset.toFixed(1)} ms`);
    }
  }
  audio.close();
});

const run = async () => {
  const mod = await buildAudio();
  for (const { name, run: body } of cases) {
    await body(mod);
    console.log(`  ok  ${name}`);
  }
  process.stdout.write("screen-engine-audio self-check passed\n");
};

run().then(
  () => process.exit(0),
  (error) => {
    process.stderr.write(`${error.stack || error}\n`);
    process.exit(1);
  },
);
