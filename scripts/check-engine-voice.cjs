#!/usr/bin/env node
// Self-check for createEngineVoice in
// src/renderer/src/features/voice/engine-voice.ts: the scenarios of
// check-voice-session.cjs with our own engine behind the interface, and what is
// easy to get wrong there.
//
//   CONNECT    one attempt per room, a superseded one ends quietly, and the old
//              room's late end does not touch the new one
//   DROPS      a drop the engine repairs within a second is not shown
//   ENDS       final ones say why and are never followed by a rejoin; a move is
//              not a removal
//   MEMBERS    microphone, camera and share out of the attributes; the music bot
//   SPEAKING   sorted, also people muted for oneself; the own ring goes out on mute
//   MICROPHONE a moderator's mute leaves the user's wish alone
//   SETTINGS   all before the join, then only what changed
//   ADOPT      a room that ran through a page reload
//
//   node scripts/check-engine-voice.cjs

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { mock } = require("node:test");
const { pathToFileURL } = require("node:url");

const projectRoot = path.join(__dirname, "..");
const src = path.join(projectRoot, "src/renderer/src").replace(/\\/g, "/");
const stream = `${src}/features/livekit/services/stream`;

const load = async () => {
  const { build } = await import("vite");
  const cacheRoot = path.join(projectRoot, "node_modules", ".cache");
  fs.mkdirSync(cacheRoot, { recursive: true });
  const outDir = fs.mkdtempSync(path.join(cacheRoot, "ct-engine-voice-"));
  try {
    await build({
      root: projectRoot,
      logLevel: "error",
      configFile: false,
      publicDir: false,
      resolve: { alias: { "@shared": path.join(projectRoot, "src/shared") } },
      plugins: [
        {
          // The feature's real words without livekit-client.
          name: "light-livekit",
          enforce: "pre",
          resolveId: (id) =>
            id === "@/features/livekit" ? "\0livekit" : id === "@/services/debug-log" ? "\0log" : null,
          load: (id) =>
            id === "\0livekit"
              ? `export * from "${stream}/session-texts.ts";
                 export { EKRAN_SHARE_ATTRIBUTE } from "${stream}/call-attributes.ts";
                 export const liveKitConnectRequest = (trigger) => ({ trigger, requestedAt: 0 });`
              : id === "\0log"
                ? "export const logLiveKitDebug = () => {};"
                : null,
        },
      ],
      build: {
        outDir,
        emptyOutDir: true,
        ssr: true,
        lib: {
          entry: `${src}/features/voice/engine-voice.ts`,
          formats: ["es"],
          fileName: () => "engine-voice.mjs",
        },
      },
    });
    return await import(pathToFileURL(path.join(outDir, "engine-voice.mjs")).href);
  } finally {
    fs.rmSync(outDir, { recursive: true, force: true });
  }
};

const settle = async () => {
  for (let i = 0; i < 20; i += 1) await Promise.resolve();
};

const EMPTY_SNAPSHOT = {
  available: true,
  room: null,
  muted: true,
  deafened: false,
  connection: null,
  members: null,
  speakers: null,
  devices: null,
  input: null,
  output: null,
};

const PREFERENCES = {
  enhancedNoiseSuppressionEnabled: true,
  echoCancellationEnabled: true,
  noiseSuppressionPreset: "balanced",
  selectedAudioInputDeviceId: "browser-id",
  selectedAudioOutputDeviceId: null,
  masterVolume: 80,
  microphoneVolume: 120,
  voiceLevellingEnabled: true,
};

const member = (userId, over = {}) => ({
  userId,
  canSpeak: true,
  deafened: false,
  music: false,
  quality: null,
  attributes: {},
  ...over,
});
const roomEvent = (roomId, members = [member("me")]) => ({ type: "room", roomId, epoch: 1, you: "me", members });
const connection = (state) => ({ type: "connection", state });
const ses = (id, kind = "room") => ({ provider: "ses", room: { kind, id } });

const main = async () => {
  const { createEngineVoice } = await load();

  // One session with a fake bridge. `calls` is what main was asked, `log` what the UI was told.
  const setup = () => {
    const listeners = new Set();
    const calls = [];
    const log = [];
    const answers = { join: { ok: true }, command: { ok: true }, snapshot: EMPTY_SNAPSHOT };
    globalThis.window = {
      desktopApi: {
        voiceEngineAttach: async () => ({ ok: true, data: answers.snapshot }),
        voiceEngineJoin: async (ref) => (calls.push(["join", ref.id]), answers.join),
        voiceEngineLeave: async () => (calls.push(["leave"]), { ok: true }),
        voiceEngineCommand: async (command) => (calls.push([command.type, command]), answers.command),
        onVoiceEngineEvent: (listener) => (listeners.add(listener), () => listeners.delete(listener)),
      },
    };
    const events = new Proxy({}, { get: (_t, name) => (...args) => { log.push([name, ...args]); } });
    const voice = createEngineVoice(events);
    const h = {
      voice,
      calls,
      log,
      answers,
      listeners,
      emit: (...sent) => sent.forEach((event) => [...listeners].forEach((listener) => listener(event))),
      told: (name) => log.filter(([event]) => event === name).map(([, ...args]) => args),
      last: (name) => h.told(name).at(-1),
      states: () => h.told("onConnectionStateChanged").map(([state]) => state),
      commands: (type) => calls.filter(([name]) => name === type).map(([, command]) => command),
      clear: () => { log.length = 0; calls.length = 0; },
      enter: async (id = "a", members) => {
        const done = voice.connect(id, ses(id));
        await settle();
        h.emit(connection("connecting"), connection("joined"), roomEvent(id, members));
        await done;
      },
    };
    return h;
  };

  // CONNECT
  {
    const h = setup();
    let resolved = false;
    const first = h.voice.connect("a", ses("a")).then(() => { resolved = true; });
    const second = h.voice.connect("a", ses("a"));
    await settle();
    assert.equal(h.calls.filter(([name]) => name === "join").length, 1, "CONNECT: one join for two calls");
    assert.equal(h.voice.isRoomAliveFor("a"), true, "CONNECT: alive while entering");
    h.emit(connection("connecting"), connection("joined"));
    await settle();
    assert.equal(resolved, false, "CONNECT: joined alone is not the room");
    h.emit(roomEvent("a"));
    await Promise.all([first, second]);
    assert.deepEqual(h.states(), ["connecting", "connected"]);
    await h.voice.connect("a", ses("a"));
    assert.equal(h.calls.filter(([name]) => name === "join").length, 1, "CONNECT: nothing while alive");
    assert.equal(h.told("onRoomStarted").length, 1);

    h.clear();
    const toB = h.voice.connect("b", ses("b"));
    assert.deepEqual(h.last("onMembersChanged"), [{}], "CONNECT: the old room's people are gone");
    h.emit({ type: "ended", reason: "kicked", next: "stop" }, roomEvent("a", [member("me"), member("old")]));
    await settle();
    assert.equal(h.told("onWarning").length, 0, "CONNECT: the old room's late end was told");
    assert.deepEqual(h.last("onMembersChanged"), [{}], "CONNECT: the old room's people came back");
    h.emit(connection("switching"), connection("joined"), roomEvent("b"));
    await toB;
    assert.equal(h.voice.isRoomAliveFor("b"), true);
    assert.equal(h.voice.isRoomAliveFor("a"), false);
    assert.deepEqual(h.states(), ["connecting", "connected"], "CONNECT: a change of rooms is no drop");
    assert.equal(h.told("onRoomEnded").length, 0, "CONNECT: a change of rooms reports only the new start");

    // Superseded while entering: quiet, and the overtaken one never joins.
    h.clear();
    const c = h.voice.connect("c", ses("c"));
    const d = h.voice.connect("d", ses("d"));
    await c;
    await settle();
    assert.deepEqual(h.calls.filter(([name]) => name === "join"), [["join", "d"]]);
    h.emit(connection("connecting"), roomEvent("c"));
    assert.equal(h.states().includes("connected"), false, "CONNECT: entered on another room's word");
    h.emit(roomEvent("d"));
    await d;

    h.clear();
    const e = h.voice.connect("e", ses("e"));
    await h.voice.disconnect();
    await e;
    await settle();
    assert.deepEqual(h.calls.filter(([name]) => name === "join"), [], "CONNECT: joined after leaving");
    assert.deepEqual(h.last("onConnectionStateChanged"), ["disconnected", { expected: true }], "LEAVING");
    assert.equal(h.told("onRoomEnded").length, 1, "LEAVING: room end");
    assert.equal(h.listeners.size, 0, "LEAVING: still listening");

    h.clear();
    await h.voice.disconnect();
    assert.deepEqual(h.calls, [], "LEAVING: nothing to leave, and the room may be another page's");
  }

  // CONNECT: failures
  for (const [name, fail] of [
    ["refused join", (h) => { h.answers.join = { ok: false, error: { message: "no" } }; }],
    ["roomLost", (h) => h.emit({ type: "roomLost", room: { kind: "room", id: "a" }, reason: "unreachable" })],
    ["ended", (h) => h.emit(connection("connecting"), { type: "ended", reason: "providerChanged", next: "newSession" })],
    ["room full", (h) => h.emit(connection("connecting"), { type: "serverError", code: "room_full", message: "" })],
    ["refused switch", (h) => h.emit(connection("switching"), { type: "serverError", code: "internal", message: "" })],
  ]) {
    const h = setup();
    const attempt = h.voice.connect("a", ses("a"));
    if (name === "refused join") fail(h);
    const rejected = assert.rejects(attempt, undefined, `CONNECT: ${name}`);
    await settle();
    if (name !== "refused join") fail(h);
    await rejected;
    assert.deepEqual(h.states(), ["connecting", "disconnected"], `CONNECT: ${name}`);
    assert.equal(h.voice.isRoomAliveFor("a"), false);
  }
  {
    const h = setup();
    await assert.rejects(h.voice.connect("a", { provider: "livekit", serverUrl: "", token: "" }));
    const attempt = h.voice.connect("a", ses("a"));
    await settle();
    h.emit(connection("connecting"), { type: "serverError", code: "bad_ticket", message: "" });
    h.emit({ type: "roomLost", room: { kind: "room", id: "z" }, reason: "engine" });
    h.emit(roomEvent("a"));
    await attempt;
  }

  // DROPS
  {
    mock.timers.enable({ apis: ["setTimeout"] });
    const h = setup();
    await h.enter();
    h.clear();
    h.emit(connection("waiting"), connection("connecting"));
    mock.timers.tick(900);
    h.emit(connection("joined"));
    mock.timers.tick(5_000);
    assert.deepEqual(h.states(), [], "DROPS: a short one was shown");
    h.emit(connection("waiting"));
    mock.timers.tick(600);
    h.emit(connection("connecting"));
    mock.timers.tick(400);
    assert.deepEqual(h.states(), ["reconnecting"], "DROPS: a second after it began, not after the last try");
    assert.equal(h.voice.isRoomAliveFor("a"), true, "DROPS: the engine is restoring it");
    h.emit(connection("joined"));
    assert.deepEqual(h.states(), ["reconnecting", "connected"]);
    h.emit(connection("waiting"), { type: "roomLost", room: { kind: "room", id: "a" }, reason: "engine" });
    mock.timers.tick(5_000);
    assert.deepEqual(h.last("onConnectionStateChanged"), ["disconnected", { expected: false }], "DROPS: lost");
    assert.equal(h.told("onRoomEnded").length, 0, "DROPS: the diagnostics go on through a rejoin");
    mock.timers.reset();
  }

  // ENDS
  for (const [reason, next, state, text] of [
    ["replaced", "stop", "closed", "Bu hesap başka bir cihazda sese katıldı, bu bağlantı kapatıldı."],
    ["kicked", "stop", "closed", "Sesli odadan çıkarıldınız."],
    ["banned", "stop", "closed", "Sesli odadan çıkarıldınız."],
    ["roomDeleted", "stop", "closed", "Sesli oda kapatıldı."],
    ["moved", "newSession", "closed", null],
    ["sessionEnded", "stop", "closed", null],
    ["providerChanged", "newSession", "disconnected", null],
  ]) {
    const h = setup();
    await h.enter();
    h.emit({ type: "ended", reason, next });
    assert.deepEqual(h.last("onConnectionStateChanged"), [state, { expected: false }], `ENDS: ${reason}`);
    assert.deepEqual(h.told("onWarning"), text ? [[text]] : [], `ENDS: ${reason}`);
    assert.deepEqual(h.last("onMembersChanged"), [{}], `ENDS: ${reason}`);
  }
  {
    const h = setup();
    await h.enter();
    h.voice.expectRoomChange();
    h.emit({ type: "ended", reason: "kicked", next: "stop" });
    assert.deepEqual(h.told("onWarning"), [], "ENDS: an announced move was called a removal");
    assert.equal(h.states().at(-1), "closed");
    h.voice.expectRoomChange();
    await h.enter("b");
    h.emit({ type: "ended", reason: "kicked", next: "stop" });
    assert.equal(h.told("onWarning").length, 1, "ENDS: arriving ends the move");
  }

  // MEMBERS, SPEAKING, STATS
  {
    const h = setup();
    await h.voice.setMicrophoneEnabled(true);
    h.voice.setParticipantAudio("bob", { muted: true, volumePercent: 100 });
    h.voice.setParticipantAudio("bot:music:a", { muted: false, volumePercent: 30 });
    const people = [
      member("me", { quality: "good" }),
      member("bob", { quality: "poor", attributes: { "ct.camera": "1", "ct.ekran.share": "s1" } }),
      member("carol", { attributes: { muted: "1" } }),
      member("m-1", { music: true }),
    ];
    await h.enter("a", people);
    const microphone = { published: true, subscribed: true, muted: false };
    const plain = { isLocal: false, microphone, cameraEnabled: false, screenAvailable: false, ekranShareId: null };
    assert.deepEqual(
      h.last("onMembersChanged"),
      [{
        me: { ...plain, isLocal: true },
        bob: { ...plain, cameraEnabled: true, ekranShareId: "s1" },
        carol: { ...plain, microphone: { ...microphone, muted: true } },
        "bot:music:a": plain,
      }],
      "MEMBERS",
    );
    assert.deepEqual(
      h.commands("setVolume").map(({ userId, percent }) => [userId, percent]),
      [["bob", 0], ["m-1", 30]],
      "SETTINGS: a person muted for oneself, and the bot by the engine's id",
    );
    assert.deepEqual(h.told("onConnectionQualityChanged"), [
      ["me", "excellent"], ["bob", "poor"], ["carol", "unknown"], ["bot:music:a", "unknown"],
    ]);

    h.clear();
    h.emit(roomEvent("a", people));
    assert.equal(h.told("onMembersChanged").length, 0, "MEMBERS: told again without a change");
    assert.equal(h.told("onConnectionQualityChanged").length, 0);

    h.emit({ type: "speakers", userIds: ["me", "carol", "bob"] });
    assert.deepEqual(h.last("onSpeakingChanged"), [["bob", "me"]], "SPEAKING: sorted, bob muted for me, carol muted");
    void h.voice.setMicrophoneEnabled(false);
    assert.deepEqual(h.last("onSpeakingChanged"), [["bob"]], "SPEAKING: the own ring goes out at once");
    assert.equal(h.last("onMembersChanged")[0].me.microphone.muted, true);
    void h.voice.setMicrophoneEnabled(true);
    assert.deepEqual(h.last("onSpeakingChanged"), [["bob"]], "SPEAKING: lit by what was said before the mute");
    h.voice.setDeafened(true);
    h.emit({ type: "speakers", userIds: ["bob"] });
    assert.deepEqual(h.last("onSpeakingChanged"), [["bob"]], "SPEAKING: while deafened");
    assert.equal(h.last("onMembersChanged")[0].bob.microphone.subscribed, false);

    h.emit({ type: "stats", rttMs: 20, path: "tunnel", up: { lossPct: 1, jitterMs: 9 }, down: { lossPct: 5, jitterMs: 73 }, latency: null, talkers: [{}] });
    const [{ at, ...stats }] = h.last("onStats");
    assert.ok(at > 0);
    // One voice: its jitter may be its speaker's own link.
    assert.deepEqual(stats, { rttMs: 20, packetLossPct: 5, jitterMs: 9, transportPath: "tcp", latency: null }, "STATS");
    h.emit({ type: "stats", rttMs: 20, path: "udp", up: { lossPct: 0, jitterMs: 9 }, down: { lossPct: 0, jitterMs: 40 }, latency: null, talkers: [{}, {}] });
    assert.equal(h.last("onStats")[0].jitterMs, 40, "STATS every voice late is this machine's link");
    h.emit({ type: "stats", rttMs: 20, path: "udp", up: null, down: { lossPct: 0, jitterMs: 73 }, latency: null, talkers: [{}] });
    assert.equal(h.last("onStats")[0].jitterMs, null, "STATS muted, with one other voice");
    h.emit({ type: "stats", rttMs: null, path: null, up: null, down: null, latency: null, talkers: [] });
    assert.equal(h.last("onStats")[0].packetLossPct, null, "STATS: unknown is not zero");
    const latency = { totalMs: 165, networkMs: 24, jitterBufferMs: 83, outputMs: 21, processingMs: 37 };
    const measured = { totalMs: 165.4324325, networkMs: 24.356499, jitterBufferMs: 83.041664, outputMs: 21.403, processingMs: 36.618 };
    h.emit({ type: "stats", rttMs: 20, path: "udp", up: null, down: null, latency: measured, talkers: [] });
    assert.deepEqual([h.last("onStats")[0].transportPath, h.last("onStats")[0].latency], ["udp", latency], "STATS");

    h.clear();
    void h.voice.setMicrophoneEnabled(false);
    assert.deepEqual(h.calls.map(([name]) => name), ["setMuted"], "MICROPHONE: muting does not leave the room");
    h.clear();
    h.voice.setParticipantAudio("bob", { muted: false, volumePercent: 250 });
    assert.deepEqual(h.commands("setVolume").map(({ percent }) => percent), [200], "SETTINGS: volume is 0 to 200");
    h.clear();
    await h.enter("b", [member("me"), member("bob")]);
    assert.deepEqual(
      h.commands("setVolume").map(({ userId, percent }) => [userId, percent]),
      [["bob", 200]],
      "SETTINGS: a person's volume goes along to the next room",
    );
  }

  // MICROPHONE
  {
    const h = setup();
    await h.voice.setMicrophoneEnabled(true);
    const muted = [member("me", { canSpeak: false })];
    await h.enter("a", muted);
    assert.equal(h.told("onMicrophonePermissionChanged").length, 0, "MICROPHONE: entering muted is no news");
    h.clear();
    h.emit(roomEvent("a"), roomEvent("a"), roomEvent("a", muted), roomEvent("a", muted));
    assert.deepEqual(h.told("onMicrophonePermissionChanged"), [[true], [false]], "MICROPHONE: once per change");
    assert.equal(h.last("onMembersChanged")[0].me.microphone.published, false);
    assert.deepEqual(h.commands("setMuted"), [], "MICROPHONE: the user's wish stays");
    h.clear();
    h.emit(roomEvent("a"));
    assert.equal(h.told("onMicrophoneSwitchedOff").length, 1, "MICROPHONE: taken and given back at once is an admin's switch");
    assert.equal(h.told("onMicrophonePermissionChanged").length, 0, "MICROPHONE: and no restriction that was lifted");
    h.emit(roomEvent("a", muted));
    const later = Date.now() + 2_000;
    const clock = mock.method(Date, "now", () => later);
    h.clear();
    h.emit(roomEvent("a"));
    clock.mock.restore();
    assert.equal(h.told("onMicrophoneSwitchedOff").length, 0, "MICROPHONE: a mute that lasted leaves the switch alone");
    assert.deepEqual(h.told("onMicrophonePermissionChanged"), [[true]]);

    const failed = { type: "deviceState", direction: "input", state: "failed", device: null, effects: [], error: "device-busy" };
    h.emit(failed, failed);
    assert.equal(h.told("onWarning").length, 1, "MICROPHONE: once per reason");
    await h.voice.setMicrophoneEnabled(false);
    h.emit({ ...failed, error: "no-device" });
    assert.equal(h.told("onWarning").length, 1, "MICROPHONE: a closed one is not missed");
    await h.voice.setMicrophoneEnabled(true);
    assert.equal(h.told("onWarning").length, 2);

    h.answers.command = { ok: false };
    await assert.rejects(h.voice.setMicrophoneEnabled(false), undefined, "MICROPHONE: a lost mute is told");
    h.answers.command = { ok: true };
    h.clear();
    h.emit(connection("joined"));
    assert.deepEqual(h.commands("setMuted"), [{ type: "setMuted", on: true }], "MICROPHONE: and sent again");
  }

  // SETTINGS
  {
    const h = setup();
    h.voice.setAudioPreferences(PREFERENCES);
    h.voice.setDeafened(true);
    assert.deepEqual(h.calls, [], "SETTINGS: the engine is left alone without a room");
    await h.enter();
    assert.deepEqual(
      h.calls.map(([name]) => name),
      ["setMuted", "setDeafened", "setMasterVolume", "setLevelling", "setProcessing", "setDevices", "join"],
      "SETTINGS: all of them before the join, once",
    );
    assert.deepEqual(h.commands("setProcessing"), [
      { type: "setProcessing", noise: "balanced", echo: "auto", gain: true, microphonePercent: 120 },
    ]);
    assert.deepEqual(h.commands("setDevices"), [
      { type: "setDevices", input: null, output: null, windowsProcessing: [] },
    ], "SETTINGS: a browser's device id means nothing to the engine");
    assert.deepEqual(h.last("onNoiseSuppressionModeChanged"), ["processor"]);
    h.clear();
    h.voice.setAudioPreferences({
      ...PREFERENCES,
      enhancedNoiseSuppressionEnabled: false,
      echoCancellationEnabled: false,
      engine: { inputDeviceId: null, outputDeviceId: null, echo: "always", windowsProcessing: [] },
    });
    assert.deepEqual(h.calls, [
      ["setProcessing", { type: "setProcessing", noise: "off", echo: "off", gain: true, microphonePercent: 120 }],
    ], "SETTINGS: only what changed");
    assert.deepEqual(h.last("onNoiseSuppressionModeChanged"), ["none"]);
    h.clear();
    h.voice.setAudioPreferences({
      ...PREFERENCES,
      noiseSuppressionPreset: "aggressive",
      engine: { inputDeviceId: null, outputDeviceId: null, echo: "auto", windowsProcessing: ["noiseSuppression"] },
    });
    assert.deepEqual(h.calls, [
      ["setProcessing", { type: "setProcessing", noise: "aggressive", echo: "auto", gain: true, microphonePercent: 120 }],
      ["setDevices", { type: "setDevices", input: null, output: null, windowsProcessing: ["noiseSuppression"] }],
    ], "SETTINGS: our suppressor and Windows' processing are two choices");
  }

  // ADOPT
  {
    const h = setup();
    assert.equal(h.voice.adopt(EMPTY_SNAPSHOT), null);
    await h.voice.setMicrophoneEnabled(false);
    const id = h.voice.adopt({
      ...EMPTY_SNAPSHOT,
      room: { kind: "call", id: "x" },
      muted: false,
      deafened: true,
      connection: connection("joined"),
      members: roomEvent("x", [member("me"), member("bob")]),
      speakers: { type: "speakers", userIds: ["me", "bob"] },
    });
    assert.equal(id, "call_x");
    await settle();
    assert.deepEqual(h.states(), ["connecting", "connected"], "ADOPT");
    assert.deepEqual(h.last("onSpeakingChanged"), [["bob", "me"]], "ADOPT: speakers");
    assert.equal(h.last("onMembersChanged")[0].me.microphone.muted, false, "ADOPT: unmuted, as main has it");
    assert.deepEqual(h.commands("setMuted"), [{ type: "setMuted", on: false }]);
    assert.deepEqual(h.commands("setDeafened"), [{ type: "setDeafened", on: true }]);
    await h.voice.connect("call_x", ses("x", "call"));
    assert.equal(h.calls.some(([name]) => name === "join"), false, "ADOPT: joined again");
  }

  console.log("engine-voice self-check passed (connect, drops, ends, members, speaking, microphone, settings, adopt)");
};

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
