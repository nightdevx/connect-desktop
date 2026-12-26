#!/usr/bin/env node
// Self-check for what the own voice engine puts into the media diagnostics
// (src/renderer/src/services/media-diagnostics.ts): the samples, that running
// counts become differences, that nothing names a device, and that a session
// that crosses a change of voice system stays within the server's limits.
//
//   node scripts/check-voice-diagnostics.cjs

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { pathToFileURL } = require("node:url");

const projectRoot = path.join(__dirname, "..");

const load = async () => {
  const { build } = await import("vite");
  const cacheRoot = path.join(projectRoot, "node_modules", ".cache");
  fs.mkdirSync(cacheRoot, { recursive: true });
  const outDir = fs.mkdtempSync(path.join(cacheRoot, "ct-voice-diagnostics-"));
  try {
    await build({
      root: projectRoot,
      logLevel: "error",
      configFile: false,
      publicDir: false,
      resolve: { alias: { "@shared": path.join(projectRoot, "src/shared") } },
      build: {
        outDir,
        emptyOutDir: true,
        ssr: true,
        lib: {
          entry: path.join(projectRoot, "src/renderer/src/services/media-diagnostics.ts"),
          formats: ["es"],
          fileName: () => "media-diagnostics.mjs",
        },
      },
    });
    return await import(pathToFileURL(path.join(outDir, "media-diagnostics.mjs")).href);
  } finally {
    fs.rmSync(outDir, { recursive: true, force: true });
  }
};

// The server's limits, when it is checked out; its own numbers otherwise.
const serverLimits = () => {
  const limits = {
    MaxEntriesPerBatch: 500,
    MaxEntryBytes: 4 << 10,
    MaxClientBytes: 16 << 10,
    MaxSummaryBytes: 64 << 10,
    MaxBatchBytes: 1 << 20,
  };
  const file = path.join(require("./backend-dir.cjs"), "internal", "mediadiag", "mediadiag.go");
  if (!fs.existsSync(file)) {
    console.log("check-voice-diagnostics: connect-backend is not here, using the recorded limits");
    return limits;
  }
  const go = fs.readFileSync(file, "utf8");
  for (const name of Object.keys(limits)) {
    const [, value, shift] = go.match(new RegExp(`${name}\\s*=\\s*(\\d+)(?:\\s*<<\\s*(\\d+))?`));
    limits[name] = Number(value) << Number(shift ?? 0);
  }
  return limits;
};

const talker = (userId, counts = {}) => ({
  userId,
  delayMs: 80,
  targetMs: 60,
  played: 0,
  concealed: 0,
  late: 0,
  skipped: 0,
  ...counts,
});

const stats = (patch = {}) => ({
  type: "stats",
  rttMs: 40,
  path: "udp",
  up: { lossPct: 0, jitterMs: 2 },
  down: { lossPct: 1, jitterMs: 3 },
  protection: "clean",
  noiseTier: "full",
  echoPath: "cancel",
  echoLeakDb: -42,
  missedInput: 5,
  missedOutput: 7,
  latency: { totalMs: 120, networkMs: 20, jitterBufferMs: 60, outputMs: 30, processingMs: 10 },
  talkers: [],
  ...patch,
});

const device = (id, handsFree) => ({
  id,
  name: `Secret headset ${id}`,
  default: true,
  communications: true,
  handsFree,
});

const main = async () => {
  const batches = [];
  globalThis.window = {
    setInterval: () => 1,
    clearInterval: () => {},
    desktopApi: {
      uploadMediaDiagnostics: async (batch) => {
        batches.push(JSON.parse(JSON.stringify(batch)));
        return { ok: true, data: { enabled: true } };
      },
    },
  };
  let now = 1_000_000;
  Date.now = () => now;
  const { mediaDiagnostics: collector } = await load();
  const tell = (event, afterMs = 2_000) => {
    now += afterMs;
    collector.recordEngineEvent(event);
  };
  const end = async () => {
    await collector.endSession();
    const sent = batches.splice(0);
    return {
      sent,
      summary: sent.at(-1).summary,
      entries: sent.flatMap((batch) => batch.entries),
    };
  };

  // --- an engine room --------------------------------------------------------
  // Devices are told before any room.
  tell({ type: "devices", inputs: [device("mic-1", true)], outputs: [device("out-1", false)] });
  collector.startSession("room-a");
  collector.setVoiceProvider("ses");
  tell({ type: "deviceState", direction: "input", state: "open", device: "mic-1", effects: [], error: null });
  tell({ type: "deviceState", direction: "output", state: "open", device: "out-1", effects: [], error: null });
  tell(stats({ talkers: [talker("u1", { played: 48_000, concealed: 4_800, late: 3, skipped: 1 })] }));
  tell(stats(), 1_000); // the engine's in-between second
  tell(stats({
    missedInput: 9,
    missedOutput: 2, // reopened: counts from zero again
    talkers: [talker("u1", { played: 93_600, concealed: 7_200, late: 5, skipped: 1 })],
  }), 1_000);
  tell(stats({ path: "tunnel", talkers: [talker("u1", { played: 93_600, concealed: 7_200, late: 5, skipped: 1 })] }));
  tell(stats({ path: "tunnel" }));
  tell({ type: "connection", state: "connecting" });
  tell({ type: "deviceState", direction: "input", state: "failed", device: null, effects: [], error: "device-lost" });
  let session = await end();

  const samples = session.entries.filter((entry) => entry.name === "voice-stats").map((entry) => entry.data);
  assert.equal(samples.length, 4, "one sample per two seconds");
  assert.equal(session.summary.samples, 4);
  assert.deepEqual(
    [samples[0].missedInput, samples[1].missedInput, samples[1].missedOutput],
    [0, 4, 2],
    "device counts are differences",
  );
  assert.deepEqual(samples[1].talkers, [
    { userId: "u1", delayMs: 80, targetMs: 60, concealed: 2_400, late: 2, skipped: 0 },
  ]);
  assert.deepEqual(samples[2].talkers, [], "a silent person is left out");
  assert.equal(session.summary.voiceProvider, "ses");
  assert.equal(session.summary.voice.late, 2);
  assert.deepEqual(session.summary.voice.path, { udp: 2, tunnel: 2 });
  assert.equal(session.summary.voice.bufferMs.mean, 60);
  assert.equal(session.summary.voice.handsFreeOutput, false);
  assert.equal(session.summary.voice.handsFreeInput, null, "the failed input is not open");
  assert.ok(session.summary.problems.includes("tcp-media"));
  assert.equal(session.summary.remotes[0].identity, "u1");
  assert.equal(session.summary.inboundAudioConcealmentPct.max, 5, "2400 of 48000");
  for (const name of ["engine-connection", "device-failed"]) {
    assert.ok(session.entries.some((entry) => entry.scope === "voice" && entry.name === name), name);
  }
  const wire = JSON.stringify(session.sent);
  for (const secret of ["Secret headset", "mic-1", "out-1"]) {
    assert.ok(!wire.includes(secret), `${secret} left the machine`);
  }

  // --- a LiveKit room: only the tag is new -----------------------------------
  collector.startSession("room-b");
  collector.setVoiceProvider("livekit");
  tell(stats());
  session = await end();
  assert.equal(session.summary.voiceProvider, "livekit");
  assert.equal("voice" in session.summary, false);
  assert.deepEqual(
    session.entries.map((entry) => entry.name),
    ["session-started", "session-ended"],
    "an idle engine writes nothing into a LiveKit room",
  );

  // --- a change of system, a full room, the server's limits ------------------
  const limits = serverLimits();
  const crowd = (round) =>
    Array.from({ length: 50 }, (_, i) =>
      talker(`00000000-0000-4000-8000-${String(i).padStart(12, "0")}`, {
        played: round * 96_000,
        concealed: round * 9_600,
        late: round * 100,
        skipped: round * 100,
      }),
    );
  collector.setClientContext({ appVersion: "1.0.0" });
  collector.startSession("room-c");
  collector.setVoiceProvider("ses");
  for (let round = 1; round <= 450; round += 1) {
    tell(stats({ talkers: crowd(round) }));
  }
  // LiveKit's video samples of an engine room must not end the engine's episodes.
  const video = { at: 0, rttMs: 20, availableOutgoingBitrateBps: null, outbound: [], inbound: [] };
  tell(stats({ down: { lossPct: 10, jitterMs: 3 } }));
  collector.recordStats(video);
  tell(stats({ down: { lossPct: 10, jitterMs: 3 } }));
  collector.recordStats(video);
  tell(stats({ down: { lossPct: 10, jitterMs: 3 } }));
  collector.setVoiceProvider("livekit");
  tell(stats());
  session = await end();

  assert.ok(session.summary.problems.includes("packet-loss"));
  assert.equal(session.summary.episodes.filter((episode) => episode.problem === "packet-loss").length, 1);
  assert.equal(session.summary.voiceProvider, "livekit");
  assert.equal(session.summary.voice.samples, 453);
  assert.ok(session.entries.some((entry) => entry.name === "voice-system-changed"));
  const bytes = (value) => Buffer.byteLength(JSON.stringify(value));
  for (const batch of session.sent) {
    assert.ok(batch.entries.length <= limits.MaxEntriesPerBatch);
    assert.ok(bytes(batch) <= limits.MaxBatchBytes);
    assert.ok(bytes(batch.client) <= limits.MaxClientBytes);
    assert.ok(bytes(batch.summary) <= limits.MaxSummaryBytes);
    for (const entry of batch.entries) {
      assert.ok(bytes(entry) <= limits.MaxEntryBytes, `${entry.name} is ${bytes(entry)} bytes`);
      assert.ok(!entry.data?.truncated, `${entry.name} was cut`);
    }
  }

  console.log("voice diagnostics check passed");
};

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
