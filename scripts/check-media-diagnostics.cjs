#!/usr/bin/env node
// Self-check for the media diagnostics contract.
//
// The whole point of these logs is that somebody reads them WEEKS later, on a
// machine they have never seen, against a build they no longer have. That only
// works while three things stay true, and none of them is visible at runtime:
//
//   * the schema version on the wire matches the one the server stores by,
//   * every problem tag the collector can emit has a label the reader can
//     resolve, and
//   * the collector is actually fed — logLiveKitDebug is the source of ~90 call
//     sites, and it used to return early in production.
//
//   node scripts/check-media-diagnostics.cjs

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const projectRoot = path.join(__dirname, "..");
const read = (relativePath) =>
  fs.readFileSync(path.join(projectRoot, relativePath), "utf8").replace(/\r\n/g, "\n");

const shared = read("src/shared/media-diagnostics.ts");
const collector = read("src/renderer/src/services/media-diagnostics.ts");
const debugLog = read("src/renderer/src/services/debug-log.ts");
const goSharedPath = path.join(require("./backend-dir.cjs"), "internal", "mediadiag", "mediadiag.go");
const goShared = fs.existsSync(goSharedPath)
  ? fs.readFileSync(goSharedPath, "utf8")
  : null;

const tsVersion = shared.match(/MEDIA_DIAGNOSTICS_SCHEMA_VERSION\s*=\s*(\d+)/);
assert.ok(tsVersion, "the client declares no schema version");

// --- every problem tag is resolvable ---------------------------------------
const problemValues = [
  ...shared.matchAll(/^\s{2}[a-zA-Z]+:\s*"([a-z-]+)",$/gm),
]
  .map((match) => match[1])
  .filter((value) => value !== "");

const problemBlock = shared.slice(
  shared.indexOf("MEDIA_DIAGNOSTIC_PROBLEMS = {"),
  shared.indexOf("} as const;", shared.indexOf("MEDIA_DIAGNOSTIC_PROBLEMS = {")),
);
const tags = [...problemBlock.matchAll(/"([a-z-]+)"/g)].map((match) => match[1]);
assert.ok(tags.length >= 10, `expected the full problem vocabulary, found ${tags.length}`);

const labelBlock = shared.slice(shared.indexOf("MEDIA_DIAGNOSTIC_PROBLEM_LABELS"));
for (const tag of tags) {
  assert.ok(
    labelBlock.includes(`"${tag}"`) || labelBlock.includes(`${tag}:`),
    `problem tag "${tag}" has no label; the admin table and the schema doc would show a bare slug`,
  );
}
assert.ok(problemValues.length >= 0);

// --- the doc documents every tag -------------------------------------------
const doc = read("docs/media-diagnostics.md");
for (const tag of tags) {
  assert.ok(
    doc.includes(`\`${tag}\``),
    `problem tag "${tag}" is missing from docs/media-diagnostics.md — the file is what an analysis is handed with the logs`,
  );
}
assert.ok(
  doc.includes("Şema sürümü: " + tsVersion[1]),
  "docs/media-diagnostics.md states a different schema version than the code",
);

// --- the collector is fed in EVERY build -----------------------------------
const recordIndex = debugLog.indexOf("mediaDiagnostics.record(");
const devGateIndex = debugLog.indexOf("import.meta.env.DEV");
assert.notEqual(recordIndex, -1, "logLiveKitDebug no longer feeds the collector");
assert.notEqual(devGateIndex, -1, "the development console gate went missing");
assert.ok(
  recordIndex < devGateIndex,
  "the collector must be fed BEFORE the development-only return, or production records nothing at all — which is the bug this whole feature exists to fix",
);

// --- caps exist, so one session cannot fill the table ----------------------
for (const cap of [
  "flushIntervalMs",
  "maxEntriesPerBatch",
  "maxEntriesPerSession",
  "maxDataBytesPerEntry",
  "maxPendingEntries",
]) {
  assert.ok(shared.includes(`${cap}:`), `MEDIA_DIAGNOSTICS_LIMITS is missing ${cap}`);
}

// --- the two halves agree, when both halves are here ----------------------
let crossRepo = "cross-repo checks skipped";
if (goShared) {
  const goVersion = goShared.match(/SchemaVersion\s*=\s*(\d+)/);
  assert.ok(goVersion, "the server declares no schema version");
  assert.equal(
    tsVersion[1],
    goVersion[1],
    "client and server schema versions have drifted; a reader cannot tell which shape a stored session has",
  );

  const batchCap = Number(
    shared.match(/maxEntriesPerBatch:\s*([\d_]+)/)[1].replace(/_/g, ""),
  );
  const goBatchCap = Number(goShared.match(/MaxEntriesPerBatch\s*=\s*(\d+)/)[1]);
  assert.ok(
    goBatchCap >= batchCap,
    `the server truncates batches at ${goBatchCap} but the client sends up to ${batchCap}; entries would be silently dropped`,
  );

  const sessionCap = Number(
    shared.match(/maxEntriesPerSession:\s*([\d_]+)/)[1].replace(/_/g, ""),
  );
  const goSessionCap = Number(
    goShared.match(/MaxEntriesPerSession\s*=\s*(\d+)/)[1],
  );
  assert.equal(
    goSessionCap,
    sessionCap,
    "client and server disagree on the per-session entry cap",
  );

  const goEntryBytes = goShared.match(/MaxEntryBytes\s*=\s*(\d+)\s*<<\s*(\d+)/);
  assert.equal(
    Number(goEntryBytes[1]) << Number(goEntryBytes[2]),
    Number(shared.match(/maxEntryBytes:\s*([\d_]+)/)[1].replace(/_/g, "")),
    "client and server disagree on the per-entry byte cap; the server drops what is over it",
  );

  crossRepo = "caps aligned";
} else {
  console.log(
    "check-media-diagnostics: connect-backend is not checked out beside this repo — " +
      "the schema-version and entry-cap parity checks were SKIPPED",
  );
}

// --- the summary carries what a diagnosis reads first ----------------------
for (const field of [
  "problems",
  "eventCounts",
  "warnings",
  "outboundVideo",
  "inboundVideo",
  "rttMs",
  "packetLossOutboundPct",
  "truncated",
  // Added in schema v2. Tags say a problem happened somewhere in three hours;
  // these say when, to whom, and what the cause was.
  "episodes",
  "remotes",
  "verdicts",
]) {
  assert.ok(
    shared.includes(`${field}:`),
    `MediaDiagnosticsSummary lost ${field}; the admin list and the export header read it`,
  );
}

// --- the collector derives problems rather than only counting -------------
assert.ok(
  collector.includes("deriveEventProblems"),
  "events no longer contribute problem tags, so a codec fallback would leave no trace in the summary",
);
assert.ok(
  collector.includes("MEDIA_DIAGNOSTIC_PROBLEMS.softwareEncoder"),
  "the software-encoder tag is never raised",
);

// --- a tag has to mean something -------------------------------------------
//
// Every sample-derived tag used to be raised by a SINGLE sample crossing a
// threshold, so "packet-loss" appeared on every session ever uploaded —
// including ones whose mean loss was 0.01%. The tags are the admin table's
// filter, so a tag that never discriminates costs the whole feature.
assert.ok(
  /problemDwellSamples:\s*[2-9]/.test(shared),
  "problem tags have no dwell, so one sample can tag a whole session",
);
assert.ok(
  collector.includes("commitSampleProblems"),
  "sample-derived tags no longer route through the dwell gate",
);
for (const raised of [
  "MEDIA_DIAGNOSTIC_PROBLEMS.packetLoss",
  "MEDIA_DIAGNOSTIC_PROBLEMS.audioConcealment",
  "MEDIA_DIAGNOSTIC_PROBLEMS.highRtt",
]) {
  assert.ok(
    collector.includes(`breached.add(${raised})`),
    `${raised} is raised straight onto the session instead of through the dwell gate`,
  );
}

// --- the client context survives joining a room ----------------------------
//
// startSession used to rebuild the client record from emptyClient(), which
// discarded everything the async setClientContext IPC had already resolved:
// app version, platform, Electron/Chrome versions, CPU threads and the GPU
// feature status. Every session ever uploaded carried "platform": "" and
// "gpu": null — the exact fields needed to explain a software encoder.
assert.ok(
  !/startSession[\s\S]*?this\.client\s*=\s*\{\s*\.\.\.emptyClient\(\)/.test(collector),
  "startSession resets the client context, discarding what setClientContext resolved",
);
assert.ok(
  /this\.client\s*=\s*\{\s*\.\.\.this\.client,\s*\.\.\.\(client \?\? \{\}\)/.test(collector),
  "startSession no longer merges onto the already-resolved client context",
);

// --- the screen engine's probe reaches the uploaded client record ------------
//
// ekranCaps comes from the main-process context answer; the session hook
// spreads that answer into setClientContext, and the collector merges the patch
// whole. A hook that picked fields one by one would drop it silently.
const sessionHook = read("src/renderer/src/features/voice/hooks/use-voice-session.ts");
assert.ok(
  /setClientContext\(\{\s*\.\.\.context\.data/.test(sessionHook),
  "the session hook no longer spreads the context answer into setClientContext: ekranCaps would not reach the upload",
);
assert.ok(
  /public setClientContext\(patch[^)]*\)[^{]*\{\s*this\.client = \{ \.\.\.this\.client, \.\.\.patch \}/.test(collector),
  "setClientContext no longer merges the whole patch onto the client record",
);
assert.ok(/ekranCaps:\s*EkranCaps \| null/.test(shared), "MediaDiagnosticsClient lost its ekranCaps field");
assert.ok(
  /ekranCaps:\s*screenDiagnosticsCaps\(\)/.test(read("src/main/ipc/handlers/media-diagnostics-handlers.ts")),
  "the context handler does not answer with ekranCaps",
);

// --- the sample cadence is the one actually used ---------------------------
//
// This constant sizes the per-session entry budget. It said 10s while the real
// producer ran at 2s, so the budget was spent five times faster than planned.
const statsCollector = read(
  "src/renderer/src/features/livekit/services/stream/stats-collector.ts",
);
const declaredInterval = Number(
  shared.match(/sampleIntervalMs:\s*([\d_]+)/)[1].replace(/_/g, ""),
);
const realInterval = Number(
  statsCollector.match(/DEFAULT_INTERVAL_MS\s*=\s*([\d_]+)/)[1].replace(/_/g, ""),
);
assert.equal(
  declaredInterval,
  realInterval,
  `MEDIA_DIAGNOSTICS_LIMITS.sampleIntervalMs (${declaredInterval}) does not match MediaStatsCollector's ${realInterval}ms`,
);

// --- a reconnect is observable, whichever kind it was -----------------------
//
// LiveKit only emits Reconnecting for a full ICE restart; a signal-channel drop
// emits SignalReconnecting and then Reconnected. Keying the tag on the
// "reconnecting" state alone missed three of four reconnects in the field.
const roomEvents = read(
  "src/renderer/src/features/livekit/services/stream/room-event-manager.ts",
);
assert.ok(
  roomEvents.includes("RoomEvent.SignalReconnecting"),
  "a signal-only reconnect is invisible: the log shows a room-reconnected with no beginning",
);
assert.ok(
  /name === "room-reconnected"/.test(collector),
  "the reconnects tag still keys only on the reconnecting state, so signal-only reconnects go untagged",
);

// --- the encoder's own account of itself -----------------------------------
//
// "Requested 60fps, encoded 27" was unanswerable from the old logs because only
// the encoder's output was recorded. The capture side lives on the media-source
// stat, and the cost side on totalEncodeTime / qualityLimitationDurations.
const mediaStats = read("src/shared/media-stats.ts");
for (const [field, why] of [
  [
    "media-source",
    "the capture framerate is never read, so a starved capture and an overloaded encoder stay indistinguishable",
  ],
  [
    "totalEncodeTime",
    "encoder cost per frame is never measured, so 'the CPU cannot keep up' stays an inference",
  ],
  [
    "qualityLimitationDurations",
    "only the instantaneous limitation reason is sampled, which says how many samples landed inside a limitation rather than how long it lasted",
  ],
  [
    "silentConcealedSamples",
    "the DTX share of concealment is not measured",
  ],
]) {
  assert.ok(mediaStats.includes(field), `${field} is not read: ${why}`);
}

// --- the readout, not just the record ---------------------------------------
assert.ok(
  shared.includes("deriveVerdicts"),
  "there is no verdict engine, so a reader is back to interpreting raw thresholds",
);
assert.ok(
  /export const deriveVerdicts = \(\s*summary: MediaDiagnosticsSummary,?\s*\)/.test(shared),
  "deriveVerdicts must be a pure function of the summary so a stored session can be re-judged later",
);
const adminUi = read(
  "src/renderer/src/features/admin/components/admin-diagnostics.tsx",
);
assert.ok(
  adminUi.includes("deriveVerdicts"),
  "the admin drawer does not show verdicts, so the new summary fields have no reader",
);
for (const field of ["episodes", "remotes"]) {
  assert.ok(
    adminUi.includes(field),
    `the admin drawer never renders summary.${field}`,
  );
}

// A per-participant breakdown is the only way to separate "their uplink" from
// "this machine's downlink", which pooled numbers cannot express.
assert.ok(
  collector.includes("trackRemote"),
  "inbound stats are pooled again; per-participant attribution is gone",
);
assert.ok(
  collector.includes("trackEpisodes"),
  "problem episodes are no longer recorded, so a tag cannot be located in time",
);

// --- the verdict engine actually decides -----------------------------------
//
// Exercised against the shapes the field logs actually produced, because a rule
// engine that compiles is not a rule engine that is right.
const compiled = require(path.join(projectRoot, "dist", "shared", "media-diagnostics.js"));
const { deriveVerdicts } = compiled;

const stat = (mean, min = mean, max = mean) => ({ n: 30, min, max, mean });
const baseSummary = (overrides = {}) => ({
  durationMs: 600_000,
  entries: 0,
  events: 0,
  samples: 300,
  truncated: false,
  rttMs: stat(25),
  availableOutgoingBitrateBps: null,
  outboundAudioBitrateBps: null,
  outboundVideo: null,
  inboundVideo: null,
  inboundAudioConcealmentPct: null,
  inboundAudioJitterMs: null,
  packetLossOutboundPct: null,
  packetLossInboundPct: null,
  eventCounts: {},
  warnings: {},
  problems: [],
  episodes: [],
  remotes: [],
  verdicts: [],
  ...overrides,
});
const video = (overrides = {}) => ({
  codecs: { H264: 100 },
  encoderImplementations: { "SimulcastEncoderAdapter (OpenH264, OpenH264)": 100 },
  hardwareEncoderSamples: 0,
  softwareEncoderSamples: 100,
  resolutions: { "1920x1080": 100 },
  layerCounts: { 2: 100 },
  fps: stat(27),
  bitrateBps: stat(2_800_000),
  limitation: { none: 90, cpu: 10, bandwidth: 0, other: 0 },
  limitationSeconds: { cpu: 0, bandwidth: 0, other: 0 },
  encodeMsPerFrame: stat(18),
  framesDroppedPct: stat(0),
  sourceFps: stat(27),
  sourceResolutions: { "1920x1080": 100 },
  retransmittedPct: null,
  ...overrides,
});
const codesOf = (summary) => deriveVerdicts(summary).map((verdict) => verdict.code);

assert.deepEqual(codesOf(baseSummary()), [], "a clean session gets no verdict");

// The headline finding: three hours of software H.264, CPU-bound.
const softwareCpu = codesOf(
  baseSummary({
    outboundVideo: video({ limitationSeconds: { cpu: 240, bandwidth: 0, other: 0 } }),
  }),
);
assert.ok(
  softwareCpu.includes("software-encoder-cpu-bound"),
  "a software encoder held back by CPU must be named as one verdict, not two tags",
);
assert.ok(
  !softwareCpu.includes("cpu-bound"),
  "the generic CPU verdict must not double up with the software-encoder one",
);

// Same limitation, but hardware encoding: a different fix, so a different verdict.
assert.ok(
  codesOf(
    baseSummary({
      outboundVideo: video({
        hardwareEncoderSamples: 100,
        softwareEncoderSamples: 0,
        limitationSeconds: { cpu: 240, bandwidth: 0, other: 0 },
      }),
    }),
  ).includes("cpu-bound"),
  "a hardware encoder that is still CPU-bound gets the generic verdict",
);

// Capture starvation vs encoder overload: the pair v1 could not tell apart.
assert.ok(
  codesOf(
    baseSummary({ outboundVideo: video({ sourceFps: stat(60), fps: stat(27) }) }),
  ).includes("encoder-drops-frames"),
  "capture at 60 and encode at 27 is an encoder that cannot keep up",
);
const starved = codesOf(
  baseSummary({
    outboundVideo: video({ sourceFps: stat(27, 20, 60), fps: stat(27, 20, 60) }),
  }),
);
assert.ok(
  starved.includes("capture-starved"),
  "capture and encode both averaging 27 on a 1080p60 share is a starved capture",
);
assert.ok(
  !codesOf(
    baseSummary({
      outboundVideo: video({ sourceFps: stat(29, 25, 31), fps: stat(29, 25, 31) }),
    }),
  ).includes("capture-starved"),
  "a 1080p30 share capturing 29 is doing what it was asked",
);
assert.ok(
  !starved.includes("encoder-drops-frames"),
  "a starved capture must not be blamed on the encoder",
);

// A coarse picture with the uplink to spare: the preset's ceiling is too low.
const hardwareH264 = (overrides = {}) =>
  video({
    encoderImplementations: { "MediaFoundationVideoEncodeAccelerator": 100 },
    hardwareEncoderSamples: 100,
    softwareEncoderSamples: 0,
    limitation: { none: 100, cpu: 0, bandwidth: 0, other: 0 },
    // 720p, so the capture-starved rule (1080p and up under 45 fps) stays out.
    resolutions: { "1280x720": 100 },
    sourceResolutions: { "1280x720": 100 },
    ...overrides,
  });
assert.ok(
  codesOf(baseSummary({ outboundVideo: hardwareH264({ qp: stat(39, 31, 45) }) })).includes(
    "encoder-quality-bound",
  ),
  "H.264 at QP 39 with no bandwidth limit is a ceiling too low for the content",
);
const uplinkShort = codesOf(
  baseSummary({
    outboundVideo: hardwareH264({
      qp: stat(39),
      limitationSeconds: { cpu: 0, bandwidth: 40, other: 0 },
    }),
  }),
);
assert.ok(
  !uplinkShort.includes("encoder-quality-bound") && uplinkShort.includes("uplink-bound"),
  "a coarse picture under a bandwidth limit is the uplink's, not the ceiling's",
);
assert.ok(
  !codesOf(
    baseSummary({ outboundVideo: hardwareH264({ codecs: { VP8: 100 }, qp: stat(60) }) }),
  ).includes("encoder-quality-bound"),
  "VP8 counts QP on another scale; 37 means nothing there",
);
assert.deepEqual(
  codesOf(baseSummary({ outboundVideo: hardwareH264({ qp: stat(30) }) })),
  [],
  "QP 30 is a healthy picture",
);
assert.deepEqual(
  codesOf(baseSummary({ outboundVideo: hardwareH264() })),
  [],
  "a session recorded before QP was is not judged on it",
);

// Whose fault is the bad audio. This is the inference that pooled numbers could
// not express, and the one that saves the most time on a report.
const badRemote = (identity) => ({
  identity,
  samples: 30,
  packetLossPct: stat(17),
  concealmentPct: stat(14),
  jitterMs: stat(9),
  bitrateBps: stat(40_000),
});
const goodRemote = (identity) => ({
  identity,
  samples: 30,
  packetLossPct: stat(0),
  concealmentPct: stat(0),
  jitterMs: stat(4),
  bitrateBps: stat(48_000),
});

assert.ok(
  codesOf(
    baseSummary({ remotes: [badRemote("a"), badRemote("b"), badRemote("c")] }),
  ).includes("local-downlink"),
  "every remote arriving damaged is this machine's downlink, not three broken peers",
);
assert.ok(
  codesOf(
    baseSummary({ remotes: [badRemote("a"), goodRemote("b"), goodRemote("c")] }),
  ).includes("remote-uplink"),
  "one bad remote among healthy ones is that peer's uplink",
);
assert.deepEqual(
  codesOf(baseSummary({ remotes: [badRemote("a")] })),
  [],
  "a single remote cannot distinguish the two, so it must claim neither",
);

// Off the direct UDP path. RTT and loss read the same on TCP or through a
// relay, so the per-path sample counts are the only witness and the verdict
// has to read them right.
const onPaths = (publisher, subscriber = publisher) => ({
  icePathSamples: { publisher, subscriber },
});
assert.deepEqual(
  codesOf(baseSummary(onPaths({ "udp/host": 290, "udp/srflx": 10 }))),
  [],
  "a session that stayed on UDP is no fallback, whatever its candidate types",
);
assert.deepEqual(
  codesOf(baseSummary(onPaths({ "udp/srflx": 299, "tcp/host": 1 }))),
  [],
  "one sample on a TCP pair while ICE settles is not a fallback",
);
const pinnedToTcp = deriveVerdicts(
  baseSummary(onPaths({ "udp/srflx": 40, "tcp/host": 260 })),
).find((verdict) => verdict.code === "fallback-path");
assert.ok(pinnedToTcp, "media pinned to ICE/TCP must be named; nothing else shows it");
assert.ok(
  !pinnedToTcp.headline.includes("TURN"),
  "a TCP fallback must not be reported as a relay",
);
const relayed = deriveVerdicts(
  baseSummary(onPaths({ "udp/relay": 300 }, { "udp/host": 300 })),
).find((verdict) => verdict.code === "fallback-path");
assert.ok(relayed, "media through a TURN relay must be named");
assert.ok(relayed.headline.includes("TURN"), "a relayed session must be told apart from a TCP one");
assert.equal(
  relayed.evidence.length,
  1,
  "only the relayed connection is evidence; the direct one beside it is not",
);

// Every verdict has to carry its numbers, or nobody can check it.
for (const verdict of deriveVerdicts(
  baseSummary({
    outboundVideo: video({ limitationSeconds: { cpu: 240, bandwidth: 90, other: 0 } }),
    remotes: [badRemote("a"), badRemote("b")],
    eventCounts: { "stream-manager/room-reconnected": 2 },
    rttMs: stat(310, 20, 1424),
    ...onPaths({ "tcp/host": 30 }, { "udp/relay": 30 }),
  }),
)) {
  assert.ok(verdict.headline.length > 0, `${verdict.code} has no headline`);
  assert.ok(
    verdict.evidence.length > 0,
    `${verdict.code} states no evidence; a headline nobody can check is one nobody acts on`,
  );
}

// --- an upload stays under the server's caps -------------------------------
{
  const { batchEntryCount, diagnosticsEntryBytes, MEDIA_DIAGNOSTICS_LIMITS: limits } = compiled;
  assert.equal(batchEntryCount([10, 10, 10], 400, 25), 2, "the byte budget was exceeded");
  assert.equal(batchEntryCount([10, 10, 10], 2, 1000), 2, "the entry count cap was exceeded");
  assert.equal(batchEntryCount([5000, 10], 400, 100), 1, "an entry over the budget alone must still go");
  assert.equal(batchEntryCount([], 400, 100), 0);
  // A full pending queue of the largest entries the collector keeps.
  const sizes = Array.from({ length: limits.maxPendingEntries }, () => limits.maxEntryBytes);
  let remaining = sizes;
  let uploads = 0;
  while (remaining.length > 0) {
    const count = batchEntryCount(remaining);
    assert.ok(count > 0, "a batch made no progress");
    const bytes = remaining.slice(0, count).reduce((sum, size) => sum + size, 0);
    assert.ok(bytes + 16_384 + 65_536 < 1 << 20, `a batch of ${bytes} entry bytes is over the server's 1 MiB body cap`);
    remaining = remaining.slice(count);
    uploads += 1;
  }
  assert.ok(uploads > 1, "4,000 entries of 4 KiB fitted one upload");
  assert.equal(diagnosticsEntryBytes({ name: "ğ" }), 13, "entry size must count UTF-8 bytes, as the server does");
}

// --- own screen-share engine fields (schema v4) ---------------------------
{
  const diag = require(path.join(projectRoot, "dist", "shared", "media-diagnostics.js"));
  const summary = diag.accumulateEkranStats(
    diag.accumulateEkranStats(
      null,
      [{ encoder: "nvenc", codec: "h264", encodeMs: 4, fps: 60, bitrateBps: 8e6, estimateBps: 9e6, lossPct: 1, fecPct: 5, nacks: 3, ltrRecoveries: 1, keyFrames: 2 }],
      [],
    ),
    [{ encodeMs: 6, fps: 58, nacks: 7 }],
    [{ decodeMs: 2, frameIntervalMs: 16, freezeMs: 120, freezes: 1, cursorBadMessages: 2, cursorEvictedShapes: 1, silenceFilled: 9 }],
  );
  assert.equal(summary.engine.encoder, "nvenc", "ekran summary lost the encoder name");
  assert.equal(summary.engine.codec, "h264", "ekran summary lost the codec");
  assert.equal(summary.engine.encodeMs.n, 2, "ekran encode ms is not accumulated");
  assert.equal(summary.engine.encodeMs.max, 6, "ekran encode ms max is wrong");
  assert.equal(summary.engine.nacks, 7, "ekran counters must keep the latest value");
  assert.equal(summary.engine.keyFrames, 2, "ekran counter dropped when a later row omits it");
  assert.equal(summary.viewer.freezeMs, 120, "ekran viewer freeze ms missing");
  assert.deepEqual(
    [summary.viewer.cursorBadMessages, summary.viewer.cursorEvictedShapes, summary.viewer.silenceFilled],
    [2, 1, 9],
    "the page's own viewer counters (cursor, silence fill) are missing",
  );
  const unmeasured = diag.accumulateEkranStats(null, [], [{ shareId: "s" }]);
  assert.deepEqual(
    [unmeasured.viewer.freezes, unmeasured.viewer.freezeMs, unmeasured.viewer.recoveryRequests],
    [null, null, null],
    "unmeasured freezes must not read as 0",
  );
  const kept = diag.accumulateEkranStats(summary, [], [{ shareId: "s" }]);
  assert.deepEqual([kept.viewer.freezes, kept.viewer.freezeMs], [1, 120], "a row without the fields keeps the totals");
  // Two shares at once, then the first one watched again: every row is a period of its own watch.
  const measured = (shareId, freezes, freezeMs, recoveryRequests) => ({ shareId, freezes, freezeMs, recoveryRequests });
  const parallel = diag.accumulateEkranStats(null, [], [measured("a", 5, 4000, 6), measured("b", 0, 0, 2)]);
  const again = diag.accumulateEkranStats(parallel, [], [measured("a", 1, 200, 0)]);
  assert.deepEqual(
    [parallel, again].map(({ viewer }) => [viewer.freezes, viewer.freezeMs, viewer.recoveryRequests]),
    [[5, 4000, 8], [6, 4200, 8]],
    "another watch must add to the freezes, not replace them",
  );
  assert.equal(diag.accumulateEkranStats(null, [], []), null, "an empty stats event must leave the summary empty");
  assert.ok(shared.includes("ekran?:"), "MediaDiagnosticsSummary lost the ekran field");
  assert.ok(collector.includes("ekran: this.ekran"), "buildSummary no longer carries the ekran fields");
  assert.ok(shared.includes("ekranCaps: EkranCaps | null"), "client lost ekranCaps");
  assert.ok(Number(tsVersion[1]) >= 4, "ekran fields need schema v4");
  console.log("summary includes ekran fields: ok");
}

console.log(
  `media-diagnostics self-check passed (schema v${tsVersion[1]}, ${tags.length} problem tags, ${crossRepo})`,
);
