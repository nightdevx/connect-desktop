#!/usr/bin/env node
// Self-check for the congestion reactions in
// src/renderer/src/features/livekit/services/stream/link-guards.ts.
//
// AUDIO GUARD  a screen share filling the uplink delays the voice queued behind
//              it. The guard cuts the share's bitrate ceiling when the
//              microphone's RTT climbs well above its floor, and gives it back
//              slowly once the voice is on time again.
//   - one late sample is not congestion; two in a row is
//   - the floor is the lowest recent RTT, including samples before the share
//   - cuts stop at a floor of the preset; restores stop at the preset
//   - not sharing resets the ceiling
//   - a stall (RTT of a second, or ICE disconnected) drops the top layer to
//     the floor once; it comes back after a few on-time samples in a row
//
// QP BAND      a calm screen's top layer gets a lower ceiling.
//   - cuts only after holdSamples under lowQp, and gapSamples apart
//   - each cut: step x the ceiling, or sent x headroom when lower; never under the floor
//   - QP over highQp gives the whole preset back on that tick
//
// ENCODER GUARD  which encoder limitations change anything.
//   - CPU: a screen share steps down after the dwell, once per episode
//   - bandwidth: never a step-down (the encoder adapts by itself); one note
//     per share after a minute
//   - recovery counts any tick without a CPU limit while sharing
//
// DOWNLINK     everybody arriving damaged at once is this machine's download.
//   - needs two people actually speaking; one cannot tell the two apart
//   - fires once per episode, after the dwell
//
//   node scripts/check-link-guards.cjs

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { pathToFileURL } = require("node:url");

const projectRoot = path.join(__dirname, "..");

const main = async () => {
  const { build } = await import("vite");

  const cacheRoot = path.join(projectRoot, "node_modules", ".cache");
  fs.mkdirSync(cacheRoot, { recursive: true });
  const outDir = fs.mkdtempSync(path.join(cacheRoot, "ct-link-guards-"));

  await build({
    root: projectRoot,
    logLevel: "error",
    // Not vite.config.ts: it carries the Sentry plugin, which would upload a
    // source map for this throwaway bundle on every check run.
    configFile: false,
    resolve: { alias: { "@shared": path.join(projectRoot, "src/shared") } },
    build: {
      outDir,
      emptyOutDir: true,
      ssr: true,
      lib: {
        entry: path.join(
          projectRoot,
          "src/renderer/src/features/livekit/services/stream/link-guards.ts",
        ),
        formats: ["es"],
        fileName: () => "link-guards.mjs",
      },
      rollupOptions: { external: ["electron"] },
    },
  });

  const guards = await import(pathToFileURL(path.join(outDir, "link-guards.mjs")).href);
  const {
    AUDIO_GUARD,
    AUDIO_GUARD_FLOOR_BPS,
    DOWNLINK,
    ENCODER_GUARD,
    HARDWARE_FALLBACK_TICKS,
    guardedBitrate,
    stalledBitrate,
    initialAudioGuard,
    initialEncoderGuard,
    initialHardwareFallback,
    stepAudioGuard,
    stepDownlink,
    stepEncoderGuard,
    stepHardwareFallback,
    QP_BAND,
    initialQpBand,
    inQpBandGroup,
    qpBandFloorBps,
    stepQpBand,
    topEncodingIndex,
  } = guards;

  // Feeds RTT samples through the guard and returns the actions taken.
  const run = (samples, sharing = () => true, from = initialAudioGuard()) => {
    let state = from;
    const actions = [];
    samples.forEach((rtt, index) => {
      const step = stepAudioGuard(state, rtt, sharing(index));
      state = step.state;
      actions.push(step.action);
    });
    return { state, actions };
  };
  const calm = (n, rtt = 30) => Array.from({ length: n }, () => rtt);

  // --- audio guard ---------------------------------------------------------
  {
    const { state, actions } = run([...calm(5), 400]);
    assert.equal(state.factor, 1, "one late sample must not cut the share");
    assert.ok(actions.every((a) => a === null));
  }
  {
    const { state, actions } = run([...calm(5), 400, 400]);
    assert.equal(actions.at(-1), "throttle", "two late samples in a row must cut");
    assert.equal(state.factor, AUDIO_GUARD.cutFactor);
  }
  {
    // Inside the margin is not congestion.
    const margin = 30 + AUDIO_GUARD.rttMarginMs;
    const { state } = run([...calm(5), margin, margin, margin]);
    assert.equal(state.factor, 1, "an RTT at floor + margin is not queueing");
  }
  {
    // Sustained congestion cuts every triggerSamples and stops at the floor.
    const { state, actions } = run([...calm(5), ...calm(40, 600)]);
    assert.equal(state.factor, AUDIO_GUARD.minFactor, "cuts must stop at the floor");
    const cuts = actions.filter((a) => a === "throttle").length;
    assert.ok(cuts >= 3 && cuts <= 5, `expected a handful of cuts, got ${cuts}`);
  }
  {
    // Recovery: one step per restoreAfterSamples calm samples, up to 1.
    const congested = run([...calm(5), 600, 600, 600, 600]);
    assert.ok(congested.state.factor < 1);
    const recovered = run(calm(200), () => true, congested.state);
    assert.equal(recovered.state.factor, 1, "a calm link must get the whole preset back");
    const firstRestore = recovered.actions.indexOf("restore");
    assert.equal(
      firstRestore,
      AUDIO_GUARD.restoreAfterSamples - 1,
      "the first step back waits restoreAfterSamples calm samples",
    );
    assert.ok(
      recovered.actions.filter((a) => a === "restore").length <= Math.ceil(1 / AUDIO_GUARD.restoreStep),
      "restoring stops at the preset",
    );
  }
  {
    // The floor includes what the link looked like before the share started.
    const beforeShare = run(calm(10, 20), () => false);
    const { state } = run([120, 120], () => true, beforeShare.state);
    assert.equal(state.factor, AUDIO_GUARD.cutFactor, "the floor measured before sharing must count");
  }
  {
    // Stopping the share resets the ceiling.
    const congested = run([...calm(5), 600, 600]);
    const stopped = run([30], () => false, congested.state);
    assert.equal(stopped.state.factor, 1);
    assert.deepEqual(stopped.actions, [null], "not sharing takes no action");
  }
  {
    // No floor yet, or no sample: nothing to judge.
    assert.equal(run([500, 500]).state.factor, 1, "no floor before minBaselineSamples");
    assert.equal(run([...calm(5), null, null]).state.factor, 1, "a missing sample is not a late one");
  }
  {
    // A stall drops the top layer at once, once, and leaves the factor alone.
    const stalled = run([...calm(5), 1_200, 1_500, 1_300]);
    assert.deepEqual(stalled.actions.slice(-3), ["stall", null, null], "one action per stall");
    assert.equal(stalled.state.stalled, true);
    assert.equal(stalled.state.factor, 1, "a stall is not a cut");
    assert.equal(run([AUDIO_GUARD.stallRttMs]).actions[0], "stall", "a stall needs no floor");

    // Back after resumeAfterSamples on-time samples in a row; a late one restarts the count.
    const back = run(calm(AUDIO_GUARD.resumeAfterSamples), () => true, stalled.state);
    assert.equal(back.actions.at(-1), "recover");
    assert.equal(back.actions.filter((a) => a !== null).length, 1);
    assert.equal(back.state.stalled, false);
    const slow = run([30, 30, 300, ...calm(AUDIO_GUARD.resumeAfterSamples)], () => true, stalled.state);
    assert.equal(slow.actions.indexOf("recover"), 2 + AUDIO_GUARD.resumeAfterSamples, "a late sample restarts the count");

    // ICE disconnected is a stall even while the last round trip on hand looks fine.
    const ice = stepAudioGuard(run(calm(5)).state, 30, true, true);
    assert.equal(ice.action, "stall");
    assert.equal(stepAudioGuard(ice.state, 30, true, true).action, null);

    // Stopping the share clears the stall.
    const stopped = run([30], () => false, stalled.state);
    assert.equal(stopped.state.stalled, false);
    assert.deepEqual(stopped.actions, [null]);
  }
  {
    assert.equal(guardedBitrate(4_000_000, 0.5), 2_000_000);
    assert.equal(guardedBitrate(4_000_000, 1), 4_000_000, "never above the preset");
    assert.equal(guardedBitrate(400_000, 0.25), AUDIO_GUARD_FLOOR_BPS, "never below the floor");
    assert.equal(guardedBitrate(100_000, 0.25), 100_000, "a layer under the floor keeps its own cap");
    assert.equal(stalledBitrate(5_000_000), AUDIO_GUARD_FLOOR_BPS, "a stall puts the top layer on the floor");
    assert.equal(stalledBitrate(100_000), 100_000, "never above its own cap");
  }

  // --- QP band ---------------------------------------------------------------
  {
    const PRESET = 5_240_000;
    const FLOOR = qpBandFloorBps(60);
    // Feeds [qp, bitrate] samples and returns the ceiling after each one.
    const band = (samples, from = initialQpBand()) => {
      let state = from;
      const caps = samples.map(([qp, bps]) => {
        state = stepQpBand(state, qp, bps, PRESET, FLOOR).state;
        return state.capBps;
      });
      return { state, caps };
    };
    const calmScreen = (n) => Array.from({ length: n }, () => [17, 4_700_000]);

    assert.deepEqual(band(calmScreen(QP_BAND.holdSamples - 1)).caps.at(-1), null, "one calm sample is not a calm screen");
    const first = band(calmScreen(QP_BAND.holdSamples)).caps.at(-1);
    assert.equal(first, Math.round(PRESET * QP_BAND.step), "the first cut is one step off the preset");

    const long = band(calmScreen(60));
    assert.equal(long.state.capBps, FLOOR, "a long calm scene ends on the floor");
    const cutAt = long.caps.map((cap, i) => (cap !== (long.caps[i - 1] ?? null) ? i : -1)).filter((i) => i >= 0);
    assert.ok(cutAt.every((at, i) => i === 0 || at - cutAt[i - 1] >= QP_BAND.gapSamples), "cuts stay gapSamples apart");

    // A ceiling far above what is sent drops straight to sent x headroom.
    const sending = band(Array.from({ length: QP_BAND.holdSamples }, () => [18, 2_200_000]));

    assert.equal(sending.state.capBps, Math.round(2_200_000 * QP_BAND.headroom));

    // A busy scene takes the whole preset back at once.
    const busy = stepQpBand(long.state, QP_BAND.highQp + 1, 1_500_000, PRESET, FLOOR);
    assert.equal(busy.changed, true);
    assert.equal(busy.state.capBps, null);
    assert.equal(stepQpBand(busy.state, QP_BAND.highQp + 3, 5_000_000, PRESET, FLOOR).changed, false, "once");

    // Inside the band nothing moves; a fight never cuts.
    assert.equal(band(Array.from({ length: 30 }, () => [23, 3_000_000])).state.capBps, null);
    assert.equal(band(Array.from({ length: 30 }, () => [34, 5_000_000])).state.capBps, null);
    assert.equal(band([[null, null], [null, 4_000_000], [17, null]]).state.capBps, null, "no sample, no judgement");
    // A preset already at the floor has nothing to give.
    assert.equal(stepQpBand({ ...initialQpBand(), low: 5 }, 17, 900_000, FLOOR, FLOOR).changed, false);

    assert.equal(qpBandFloorBps(30), 1_000_000);
    assert.equal(qpBandFloorBps(null), 1_500_000);
    assert.equal(inQpBandGroup("user-a"), inQpBandGroup("user-a"), "fixed per user");
    const ids = Array.from({ length: 400 }, (_, i) => `user-${i}`);
    const share = ids.filter(inQpBandGroup).length / ids.length;
    assert.ok(share > 0.4 && share < 0.6, `about half the publishers, got ${share}`);
    assert.equal(topEncodingIndex([{ scaleResolutionDownBy: 3 }, { scaleResolutionDownBy: 1 }]), 1);
    assert.equal(topEncodingIndex([{}]), 0);
  }

  // --- encoder guard ---------------------------------------------------------
  // Feeds limitations through the guard; sharing is true unless said otherwise.
  const guard = (limitations, sharing = () => true, from = initialEncoderGuard()) => {
    let state = from;
    const actions = [];
    limitations.forEach((limitation, index) => {
      const step = stepEncoderGuard(state, limitation, sharing(index));
      state = step.state;
      actions.push(step.action);
    });
    return { state, actions };
  };
  const times = (n, value) => Array.from({ length: n }, () => value);
  const only = (actions) => actions.filter((a) => a !== null);

  {
    // CPU: nothing before the dwell, a step-down on it, then quiet while it lasts.
    const { actions } = guard(times(ENCODER_GUARD.cpuTicks + 10, "cpu"));
    assert.deepEqual(
      actions.slice(0, ENCODER_GUARD.cpuTicks - 1),
      times(ENCODER_GUARD.cpuTicks - 1, null),
      "a CPU blip shorter than the dwell changes nothing",
    );
    assert.equal(actions[ENCODER_GUARD.cpuTicks - 1], "step-down");
    assert.deepEqual(only(actions), ["step-down"], "one step-down per episode, not one per tick");
  }
  {
    // Without a share there is nothing to step down: say so instead.
    const { actions } = guard(times(ENCODER_GUARD.cpuTicks, "cpu"), () => false);
    assert.deepEqual(only(actions), ["cpu-notice"]);
  }
  {
    // A new episode after a clean tick can step down again.
    const { actions } = guard([
      ...times(ENCODER_GUARD.cpuTicks, "cpu"),
      null,
      ...times(ENCODER_GUARD.cpuTicks, "cpu"),
    ]);
    assert.deepEqual(only(actions), ["step-down", "step-down"]);
  }
  {
    // The regression: a bandwidth limit never steps the share down, however
    // long it lasts. It earns one note, after a minute, once per share.
    const { actions } = guard(times(ENCODER_GUARD.bandwidthNoticeTicks * 3, "bandwidth"));
    assert.ok(!actions.includes("step-down"), "bandwidth must never step a share down");
    // step-up is the recovery heartbeat (a bandwidth tick is not a CPU one); at
    // the preset the user chose it changes nothing.
    assert.deepEqual(
      only(actions).filter((a) => a !== "step-up"),
      ["bandwidth-notice"],
      "one note, not one per tick",
    );
    assert.equal(
      actions.indexOf("bandwidth-notice"),
      ENCODER_GUARD.bandwidthNoticeTicks - 1,
      "the note waits a minute of sustained limitation",
    );
  }
  {
    // A short bandwidth limit, the kind a share has every time it goes from a
    // still screen to motion, says nothing at all.
    const { actions } = guard([
      ...times(10, "bandwidth"),
      null,
      ...times(10, "bandwidth"),
    ]);
    assert.deepEqual(only(actions), []);
  }
  {
    // Recovery after a CPU step: bandwidth ticks do not hold it back.
    const mixed = Array.from({ length: ENCODER_GUARD.recoveryTicks }, (_, i) =>
      i % 3 === 0 ? "bandwidth" : null,
    );
    const { actions } = guard(mixed);
    assert.equal(actions.at(-1), "step-up", "recovery counts every tick without a CPU limit");
    assert.equal(only(actions).filter((a) => a === "step-up").length, 1);
  }
  {
    // A CPU tick restarts the recovery count; not sharing earns nothing.
    const interrupted = guard([
      ...times(ENCODER_GUARD.recoveryTicks - 1, null),
      "cpu",
      ...times(ENCODER_GUARD.recoveryTicks - 1, null),
    ]);
    assert.ok(!interrupted.actions.includes("step-up"), "a CPU limit restarts the recovery count");
    const idle = guard(times(ENCODER_GUARD.recoveryTicks * 2, null), () => false);
    assert.ok(!idle.actions.includes("step-up"), "no share, no step-up");
  }

  // --- downlink --------------------------------------------------------------
  const speaking = (identity, packetLossPct) => ({ identity, packetLossPct, bitrateBps: 48_000 });
  const silent = (identity, packetLossPct) => ({ identity, packetLossPct, bitrateBps: 2_000 });
  const lossy = DOWNLINK.lossPct + 2;

  const episode = (samples) => {
    let streak = 0;
    return samples.map((remotes) => {
      const step = stepDownlink(streak, remotes);
      streak = step.streak;
      return step;
    });
  };

  {
    const steps = episode([
      [speaking("a", lossy), speaking("b", lossy)],
      [speaking("a", lossy), speaking("b", lossy)],
      [speaking("a", lossy), speaking("b", lossy)],
    ]);
    assert.deepEqual(steps.map((s) => s.started), [false, true, false], "fires once, after the dwell");
    assert.deepEqual(steps.map((s) => s.active), [false, true, true]);
  }
  assert.equal(
    episode([[speaking("a", lossy)], [speaking("a", lossy)]]).some((s) => s.active),
    false,
    "one remote cannot tell its uplink from this downlink",
  );
  assert.equal(
    episode([
      [speaking("a", lossy), speaking("b", 0)],
      [speaking("a", lossy), speaking("b", 0)],
    ]).some((s) => s.active),
    false,
    "one damaged remote among healthy ones is that remote's uplink",
  );
  assert.equal(
    episode([
      [speaking("a", lossy), silent("b", lossy)],
      [speaking("a", lossy), silent("b", lossy)],
    ]).some((s) => s.active),
    false,
    "a silent track's loss is noise and must not count as a second witness",
  );
  {
    const steps = episode([
      [speaking("a", lossy), speaking("b", lossy)],
      [speaking("a", 0), speaking("b", 0)],
      [speaking("a", lossy), speaking("b", lossy)],
      [speaking("a", lossy), speaking("b", lossy)],
    ]);
    assert.deepEqual(steps.map((s) => s.started), [false, false, false, true], "a gap restarts the dwell");
  }

  // --- hardware encoder lost mid-share -----------------------------------------
  // Each tick is [hardwareEncoder, width, height] of the share's top layer.
  const fallback = (ticks) => {
    let state = initialHardwareFallback();
    return ticks.map(([hardware, width, height]) => {
      const step = stepHardwareFallback(state, hardware, width, height);
      state = step.state;
      return step.fellBack;
    });
  };
  const hw = [true, 1920, 1080];
  const sw = [false, 1920, 1080];
  {
    const steps = fallback([hw, hw, ...times(HARDWARE_FALLBACK_TICKS + 5, sw)]);
    assert.equal(steps.indexOf(true), 2 + HARDWARE_FALLBACK_TICKS - 1, "told after the dwell");
    assert.equal(steps.filter(Boolean).length, 1, "once per share, not once per tick");
  }
  assert.ok(
    !fallback(times(HARDWARE_FALLBACK_TICKS * 3, sw)).includes(true),
    "a share that never had the hardware (no GPU encoder, acceleration off) is not a fallback",
  );
  assert.ok(
    !fallback([hw, ...times(HARDWARE_FALLBACK_TICKS - 1, sw), hw, ...times(HARDWARE_FALLBACK_TICKS - 1, sw)]).includes(true),
    "an encoder rebuild that comes back to the hardware is not one",
  );
  assert.ok(
    !fallback([hw, ...times(HARDWARE_FALLBACK_TICKS * 3, [false, 640, 300])]).includes(true),
    "a window shrunk under 360 tall goes to software by Chromium's design",
  );
  assert.ok(
    !fallback([hw, ...times(HARDWARE_FALLBACK_TICKS * 3, [false, 300, 640])]).includes(true),
    "and a portrait one under 360 wide",
  );
  assert.ok(
    !fallback([hw, ...times(HARDWARE_FALLBACK_TICKS * 3, [null, null, null])]).includes(true),
    "no verdict from Chromium is not a software verdict",
  );

  // --- a room whose voice is not LiveKit's ------------------------------------
  // No microphone is published there: the guard goes by the voice's own round
  // trip, told from outside, and not by the share's.
  await build({
    root: projectRoot,
    logLevel: "error",
    configFile: false,
    publicDir: false,
    resolve: { alias: { "@shared": path.join(projectRoot, "src/shared") } },
    plugins: [
      {
        name: "no-debug-log",
        enforce: "pre",
        resolveId: (id) => (id === "@/services/debug-log" ? "\0log" : null),
        load: (id) => (id === "\0log" ? "export const logLiveKitDebug = () => {};" : null),
      },
    ],
    build: {
      outDir,
      emptyOutDir: true,
      ssr: true,
      lib: {
        entry: path.join(projectRoot, "src/renderer/src/features/livekit/services/stream/link-monitor.ts"),
        formats: ["es"],
        fileName: () => "link-monitor.mjs",
      },
    },
  });
  const { LinkMonitor } = await import(pathToFileURL(path.join(outDir, "link-monitor.mjs")).href);

  // What the guard leaves of a 1 Mbps share after the given samples.
  const ceiling = async (videoOnly, samples) => {
    let parameters = { encodings: [{ maxBitrate: 1_000_000 }] };
    const sender = {
      getParameters: () => structuredClone(parameters),
      setParameters: async (next) => void (parameters = next),
    };
    const monitor = new LinkMonitor({
      videoOnly,
      desiredScreenEnabled: true,
      room: { localParticipant: { identity: "me", getTrackPublication: () => ({ track: { sender } }) } },
    });
    for (const [video, voice] of samples) {
      if (voice !== undefined) monitor.setVoiceRoundTrip(voice);
      monitor.evaluateAudioGuard({ rttMs: video, outbound: [] });
      await new Promise((resolve) => setImmediate(resolve));
    }
    return parameters.encodings[0].maxBitrate;
  };
  const many = (count, sample) => Array.from({ length: count }, () => sample);
  const floor = AUDIO_GUARD.minBaselineSamples + 1;
  const lateVoice = [...many(floor, [20, 20]), ...many(3, [20, 400])];
  const lateVideo = [...many(floor, [20, 20]), ...many(3, [400, 20])];
  assert.ok((await ceiling(true, lateVoice)) < 1_000_000, "ses room: a late voice did not cut the share");
  assert.equal(await ceiling(true, lateVideo), 1_000_000, "ses room: the share's own round trip was used");
  assert.ok((await ceiling(false, lateVideo)) < 1_000_000, "LiveKit room: the snapshot's round trip as before");
  assert.equal(await ceiling(false, lateVoice), 1_000_000, "LiveKit room: the told one is not used");
  assert.equal(
    await ceiling(true, [...many(floor, [20, 20]), [20, 400], ...many(3, [20])]),
    1_000_000,
    "ses room: one late word counted twice",
  );

  // The way there: the engine's stats in the hook, the session, the monitor.
  const read = (file) => fs.readFileSync(path.join(projectRoot, "src/renderer/src/features", file), "utf8");
  assert.match(read("voice/hooks/use-voice-session.ts"), /liveKitLink\?\.setVoiceRoundTrip\(stats\.rttMs\)/);
  assert.match(read("livekit/services/stream/stream-manager.ts"), /this\.link\.setVoiceRoundTrip\(rttMs\)/);

  fs.rmSync(outDir, { recursive: true, force: true });
  console.log("link-guards self-check passed (audio guard, QP band, encoder guard, hardware fallback, downlink diagnosis, ses room)");
};

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
