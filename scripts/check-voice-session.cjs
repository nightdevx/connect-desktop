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
//   WISHES    what is muted or deafened while a join is under way counts, though
//             the join began before it (use-audio-controls.ts, WorkspaceShell.tsx)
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

// use-audio-controls.ts, with as much of React as it needs.
const loadAudioControls = async () => {
  const { build } = await import("vite");
  const outDir = fs.mkdtempSync(path.join(projectRoot, "node_modules", ".cache", "ct-audio-controls-"));
  const fakes = {
    react: `export const useState = (...a) => globalThis.__react.useState(...a);
      export const useRef = (...a) => globalThis.__react.useRef(...a);
      export const useEffect = (...a) => globalThis.__react.useEffect(...a);
      export const useCallback = (fn) => fn;`,
    "@/features/sound-effects": "export const soundEffectManager = { playMicToggle() {}, playHeadphoneToggle() {} };",
    "../../services": "export default globalThis.__service;",
    "../../workspace-media-utils":
      "export const readAudioPreferences = () => ({ defaultMicEnabled: true, defaultHeadphoneEnabled: true });",
  };
  try {
    await build({
      root: projectRoot,
      logLevel: "error",
      configFile: false,
      publicDir: false,
      plugins: [
        {
          name: "fakes",
          enforce: "pre",
          resolveId: (id) => (id in fakes ? `\0${id}` : null),
          load: (id) => fakes[id.slice(1)] ?? null,
        },
      ],
      build: {
        outDir,
        emptyOutDir: true,
        ssr: true,
        lib: {
          entry: path.join(projectRoot, "src/renderer/src/features/workspace/hooks/media/use-audio-controls.ts"),
          formats: ["es"],
          fileName: () => "use-audio-controls.mjs",
        },
      },
    });
    return (await import(pathToFileURL(path.join(outDir, "use-audio-controls.mjs")).href)).useAudioControls;
  } finally {
    fs.rmSync(outDir, { recursive: true, force: true });
  }
};

const checkWishes = async () => {
  const declared = [];
  globalThis.__service = {
    setLobbyMuted: async ({ muted }) => (declared.push(["muted", muted]), { ok: true }),
    setLobbyDeafened: async ({ deafened }) => (declared.push(["deafened", deafened]), { ok: true }),
  };
  const useAudioControls = await loadAudioControls();
  const slots = [];
  let at = 0;
  const slot = (make) => (slots[at] ??= make(), slots[at++]);
  globalThis.__react = {
    useState: (first) => {
      const own = slot(() => ({ value: typeof first === "function" ? first() : first }));
      return [own.value, (next) => void (own.value = next)];
    },
    useRef: (first) => slot(() => ({ current: first })),
    useEffect: () => {},
  };
  const session = { microphone: null, deafened: null };
  const parameters = {
    currentUserId: "me",
    activeLobbyRef: { current: null },
    voiceSessionRef: {
      current: {
        setMicrophoneEnabled: async (on) => void (session.microphone = on),
        setDeafened: (on) => void (session.deafened = on),
      },
    },
    setStatus() {},
    patchLobbyMemberState() {},
  };
  const render = () => ((at = 0), useAudioControls(parameters));

  // The join holds on to the render it began in; the user deafens after that.
  const began = render();
  began.handleHeadphoneToggle();
  render();
  await began.syncLobbyAudioState("room");
  assert.equal(session.deafened, true, "WISHES: the join undid the deafen");
  assert.deepEqual(declared, [["muted", true], ["deafened", true]], "WISHES: the others are told the old state");
  assert.equal(began.micEnabledRef.current, false, "WISHES: the join opens a muted microphone");

  const shell = fs.readFileSync(path.join(projectRoot, "src/renderer/src/app/WorkspaceShell.tsx"), "utf8");
  const join = shell.slice(shell.indexOf("const performPostJoinSynchronization"), shell.indexOf("// ----- WORKSPACE LOBBIES STATE"));
  assert.match(
    join,
    /requestCredentials\([\s\S]*setMicrophoneEnabled\(micEnabledRef\.current\)/,
    "WISHES: the join must read the microphone's state after the wait for the credentials",
  );
  assert.doesNotMatch(join, /\bmicEnabled\b/, "WISHES: the join must not hold on to a microphone state");
};

const main = async () => {
  await checkWishes();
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

  console.log("voice-session self-check passed (wishes, members, speaking, stats, leaving, connect)");
};

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
