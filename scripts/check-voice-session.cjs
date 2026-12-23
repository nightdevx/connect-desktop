#!/usr/bin/env node
// Self-check for createLiveKitVoice in
// src/renderer/src/features/voice/livekit-voice.ts: what the UI is told about a
// room through VoiceSessionEvents, whichever voice system is behind it.
//
//   MEMBERS   who is there, with their microphone, camera and share, and no
//             LiveKit object among it
//   SPEAKING  measured audio first; the server's list only for people this
//             client receives nothing from; sorted
//   STATS     video never counts against the voice, and of two paths the worse
//             one is reported
//   LEAVING   a deliberate leave is marked expected, and a room's start and end
//             reach the diagnostics owner
//
//   node scripts/check-voice-session.cjs

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { pathToFileURL } = require("node:url");

const projectRoot = path.join(__dirname, "..");

const load = async () => {
  const { build } = await import("vite");
  const cacheRoot = path.join(projectRoot, "node_modules", ".cache");
  fs.mkdirSync(cacheRoot, { recursive: true });
  const outDir = fs.mkdtempSync(path.join(cacheRoot, "ct-voice-session-"));
  try {
    await build({
      root: projectRoot,
      logLevel: "error",
      configFile: false,
      publicDir: false,
      resolve: { alias: { "@shared": path.join(projectRoot, "src/shared") } },
      plugins: [
        {
          name: "fake-livekit",
          enforce: "pre",
          resolveId: (id) => (id === "@/features/livekit" ? "\0fake" : null),
          load: (id) =>
            id === "\0fake"
              ? `export class LiveKitMediaSession {
                   constructor(callbacks) { globalThis.__session = this; this.callbacks = callbacks; }
                   connect(...args) { this.connected = args; return Promise.resolve(); }
                 }`
              : null,
        },
      ],
      build: {
        outDir,
        emptyOutDir: true,
        ssr: true,
        lib: {
          entry: path.join(projectRoot, "src/renderer/src/features/voice/livekit-voice.ts"),
          formats: ["es"],
          fileName: () => "livekit-voice.mjs",
        },
      },
    });
    return await import(pathToFileURL(path.join(outDir, "livekit-voice.mjs")).href);
  } finally {
    fs.rmSync(outDir, { recursive: true, force: true });
  }
};

const main = async () => {
  const { createLiveKitVoice } = await load();
  const told = {};
  const events = new Proxy({}, { get: (_t, name) => (...args) => { told[name] = args; } });
  const { voice } = createLiveKitVoice(events, {});
  const session = globalThis.__session;
  const livekit = session.callbacks;

  const microphone = { published: true, subscribed: true, muted: false };
  const bob = {
    isLocal: false,
    microphone,
    cameraEnabled: true,
    screenEnabled: false,
    screenAvailable: true,
    ekranShareId: null,
    camera: {},
    screen: null,
    cameraStream: {},
    screenStream: null,
  };
  livekit.onRemoteStreamsChanged({ bob });
  assert.deepEqual(
    told.onMembersChanged,
    [{ bob: { isLocal: false, microphone, cameraEnabled: true, screenAvailable: true, ekranShareId: null } }],
    "MEMBERS",
  );

  livekit.onSpeakingChanged(["dave"]);
  livekit.onActiveSpeakersChanged(["carol", "bob"]);
  assert.deepEqual(
    told.onSpeakingChanged,
    [["carol", "dave"]],
    "SPEAKING: bob is received here and measured silent, so the server's word for him must not count",
  );

  const pair = (protocol) => ({ protocol });
  livekit.onMediaStats({
    at: 5,
    rttMs: 20,
    outbound: [
      { kind: "audio", window: { packets: 1000, packetsLost: 0 } },
      { kind: "video", window: { packets: 1000, packetsLost: 500 } },
    ],
    inbound: [],
    icePaths: { publisher: pair("udp"), subscriber: pair("tcp") },
  });
  const [stats] = told.onStats;
  assert.equal(stats.packetLossPct, 0, "STATS: video loss was counted against the voice");
  assert.equal(stats.transportPath, "tcp", "STATS: the worse of the two paths must be reported");
  assert.equal(stats.rttMs, 20);

  livekit.onConnectionStateChanged("disconnected", { expected: true });
  assert.deepEqual(told.onConnectionStateChanged, ["disconnected", { expected: true }], "LEAVING");
  livekit.onConnectionStateChanged("disconnected");
  assert.deepEqual(told.onConnectionStateChanged, ["disconnected", { expected: false }], "LEAVING: a drop is not expected");
  livekit.onRoomStarted("room", { prefs: null });
  livekit.onRoomEnded();
  assert.deepEqual(told.onRoomStarted, ["room", { prefs: null }], "LEAVING: room start");
  assert.deepEqual(told.onRoomEnded, [], "LEAVING: room end");

  const request = { trigger: "user-join", requestedAt: 1 };
  await voice.connect("room", { provider: "livekit", serverUrl: "ws://x", token: "t" }, request);
  assert.deepEqual(session.connected, ["ws://x", "t", "room", undefined, request]);

  console.log("voice-session self-check passed (members, speaking, stats, leaving, connect)");
};

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
