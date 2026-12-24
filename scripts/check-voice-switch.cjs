#!/usr/bin/env node
// Self-check for createVoiceSwitch in
// src/renderer/src/features/voice/voice-switch.ts: one voice session over the
// two voice systems.
//
//   PLAIN     without a voice engine a room asks for one LiveKit token, enters
//             LiveKit, and nothing else happens
//   ENTER     the backend's answer decides; only one system is ever in a room
//   CHANGE    whichever source tells it first starts one change; the second one
//             changes nothing; the user hears nothing; the wishes survive
//   FAILS     a change that fails is one ordinary drop
//   VIDEO     LiveKit is there for a camera or an old-style share, and goes 60 s
//             after the last one
//   WATCHING  who watches whom, over room messages
//   RELOAD    a room that ran through a page reload is taken over, not entered
//   SOUND     the page's sound goes through the engine while it is in the room
//             with an open speaker
//   REAL      the same change with the real engine session
//
//   node scripts/check-voice-switch.cjs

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
  const outDir = fs.mkdtempSync(path.join(cacheRoot, "ct-voice-switch-"));
  const fakes = {
    // The feature's real words without livekit-client.
    "@/features/livekit": `export * from "${stream}/session-texts.ts";
       export * from "${stream}/screen-watchers.ts";
       export * from "${stream}/call-attributes.ts";
       export * from "${stream}/call-keys.ts";
       export const EMPTY_MEDIA_STATS = { empty: true };
       export const liveKitConnectRequest = (trigger) => ({ trigger, requestedAt: 0 });`,
    "@/services/debug-log": "export const logLiveKitDebug = () => {};",
  };
  try {
    await build({
      root: projectRoot,
      logLevel: "error",
      configFile: false,
      publicDir: false,
      resolve: { alias: { "@shared": path.join(projectRoot, "src/shared") } },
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
          entry: {
            "voice-switch": `${src}/features/voice/voice-switch.ts`,
            "engine-voice": `${src}/features/voice/engine-voice.ts`,
          },
          formats: ["es"],
          fileName: (_format, name) => `${name}.mjs`,
        },
      },
    });
    const from = (name) => import(pathToFileURL(path.join(outDir, `${name}.mjs`)).href);
    return { ...(await from("voice-switch")), ...(await from("engine-voice")) };
  } finally {
    fs.rmSync(outDir, { recursive: true, force: true });
  }
};

const settle = async () => {
  for (let i = 0; i < 60; i += 1) await Promise.resolve();
};
// Leaving a room takes its time.
const aWhile = async () => {
  for (let i = 0; i < 10; i += 1) await Promise.resolve();
};
const tick = async (ms) => {
  mock.timers.tick(ms);
  await settle();
};

const NO_ROOM = {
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
const PREFERENCES = { masterVolume: 80, engine: { inputDevice: "x" } };
const FALLEN = { ok: false, error: { message: "down" } };
const LIVEKIT = { serverUrl: "ws://x", token: "t", iceServers: [] };

const person = (userId, attributes = {}) => ({
  userId,
  canSpeak: true,
  deafened: false,
  music: false,
  quality: null,
  attributes,
});
const roomEvent = (roomId, epoch, members = [person("me")]) => ({
  type: "room",
  roomId,
  epoch,
  you: "me",
  members,
});
const row = (over = {}) => ({
  isLocal: false,
  microphone: { published: true, subscribed: true, muted: false },
  cameraEnabled: false,
  screenAvailable: false,
  ekranShareId: null,
  ...over,
});

const main = async () => {
  const { createVoiceSwitch, createEngineVoice } = await load();
  mock.timers.enable({ apis: ["setTimeout", "Date"] });
  const error = console.error;
  console.error = () => {};

  const setup = async ({ snapshot = NO_ROOM, provider = "ses", realEngine = false } = {}) => {
    const listeners = new Set();
    const h = {
      provider,
      asked: [],
      commands: [],
      log: [],
      lk: { room: null, video: false, mic: null, deafened: null, prefs: null, people: {}, watched: [], fail: false, calls: [] },
      en: { room: null, mic: null, deafened: null, prefs: null, people: {}, fail: false, calls: [], hang: false },
      sound: [],
      adopted: null,
    };
    h.send = async (event) => {
      for (const listener of [...listeners]) listener(event);
      await settle();
    };
    // Never two systems with a voice at once.
    const alone = () => assert.ok(!(h.en.room && h.lk.room && !h.lk.video), "both systems were in a room");

    const liveKitOf = (events, videoEvents) => {
      h.lkEvents = events;
      h.lkVideoEvents = videoEvents;
      const connect = async (roomId, video) => {
        h.lk.calls.push(["connect", roomId, video ? "video" : "voice"]);
        if (h.lk.fail) throw new Error("livekit down");
        if (h.lk.room === roomId && h.lk.video === video) return;
        h.lk.room = roomId;
        h.lk.video = video;
        alone();
        events.onConnectionStateChanged("connecting", { expected: false });
        if (!video) events.onRoomStarted(roomId, { prefs: null });
        events.onConnectionStateChanged("connected", { expected: false });
      };
      const voice = {
        connect: (roomId) => connect(roomId, false),
        disconnect: async () => {
          h.lk.calls.push(["disconnect"]);
          await aWhile();
          h.lk.room = null;
          events.onRoomEnded();
          events.onConnectionStateChanged("disconnected", { expected: true });
        },
        isRoomAliveFor: (roomId) => h.lk.room === roomId,
        expectRoomChange: () => h.lk.calls.push(["expect"]),
        setMicrophoneEnabled: async (on) => void (h.lk.mic = on),
        setDeafened: (on) => void (h.lk.deafened = on),
        setParticipantAudio: (id, audio) => void (h.lk.people[id] = audio),
        setAudioPreferences: (prefs) => void (h.lk.prefs = prefs),
        refreshMicrophone: async () => void h.lk.calls.push(["refresh"]),
        warmUp: async () => {},
      };
      const video = new Proxy(
        {},
        {
          get: (_t, name) => async (...args) => {
            h.lk.calls.push([name, h.lk.room]);
            if (name === "setScreenSubscription") h.lk.watched = args[1] ? [args[0]] : [];
          },
        },
      );
      const link = {
        connect: (_url, _token, roomId, _ice, _request, video) => connect(roomId, video),
        standDown: async (roomId, same) => {
          h.lk.calls.push(["standDown", roomId, same]);
          if (h.lk.room) await aWhile();
          h.lk.room = null;
        },
        isRoomAliveFor: voice.isRoomAliveFor,
        watchedScreens: () => h.lk.watched,
      };
      return { voice, video, link };
    };

    const engineOf = (events) => {
      h.enEvents = events;
      const enter = (roomId) => {
        h.en.room = roomId;
        alone();
        events.onRoomStarted(roomId, { prefs: { videoCodec: "none", hardwareAcceleration: false } });
        events.onConnectionStateChanged("connecting", { expected: false });
        events.onConnectionStateChanged("connected", { expected: false });
        events.onMembersChanged({ me: row({ isLocal: true }), bob: row() });
      };
      return {
        connect: async (roomId) => {
          h.en.calls.push(["connect", roomId]);
          if (h.en.hang) return new Promise(() => {});
          if (h.en.fail) {
            events.onConnectionStateChanged("disconnected", { expected: false });
            throw new Error("engine down");
          }
          if (h.en.room !== roomId) enter(roomId);
        },
        adopt: (snapshotOf) => {
          h.en.calls.push(["adopt", snapshotOf.room.id]);
          enter(snapshotOf.room.id);
          return snapshotOf.room.id;
        },
        disconnect: async () => {
          h.en.calls.push(["disconnect"]);
          const was = h.en.room;
          await aWhile();
          h.en.room = null;
          events.onRoomEnded();
          if (was) events.onConnectionStateChanged("disconnected", { expected: true });
        },
        isRoomAliveFor: (roomId) => h.en.room === roomId,
        expectRoomChange: () => h.en.calls.push(["expect"]),
        setMicrophoneEnabled: async (on) => void (h.en.mic = on),
        setDeafened: (on) => void (h.en.deafened = on),
        setParticipantAudio: (id, audio) => void (h.en.people[id] = audio),
        setAudioPreferences: (prefs) => void (h.en.prefs = prefs),
        refreshMicrophone: async () => {},
        warmUp: async () => {},
      };
    };

    const bridge = {
      attach: async () => ({ ok: true, data: snapshot }),
      onEvent: (listener) => (listeners.add(listener), () => listeners.delete(listener)),
      command: async (command) => (h.commands.push(command), { ok: true }),
      createMediaSession: async (request) => {
        h.asked.push(["session", request.withoutVoiceEngine === true]);
        if (h.slow) await new Promise((resolve) => setTimeout(resolve, 100));
        if (h.provider === "down") return FALLEN;
        const answer = request.withoutVoiceEngine ? "livekit" : h.provider;
        return {
          ok: true,
          data: answer === "ses" ? { provider: "ses", canSpeak: true } : { provider: "livekit", livekit: LIVEKIT },
        };
      },
      createLiveKitToken: async (payload) => (h.asked.push(["token", payload]), { ok: true, data: LIVEKIT }),
    };
    if (realEngine) {
      globalThis.window = {
        desktopApi: {
          voiceEngineAttach: bridge.attach,
          voiceEngineJoin: async (ref) => {
            h.en.calls.push(["join", ref.id]);
            return { ok: true };
          },
          voiceEngineLeave: async () => (h.en.calls.push(["leave"]), { ok: true }),
          voiceEngineCommand: bridge.command,
          onVoiceEngineEvent: bridge.onEvent,
        },
      };
    }

    h.sw = createVoiceSwitch({
      userId: "me",
      events: new Proxy({}, { get: (_t, name) => (...args) => void h.log.push([name, ...args]) }),
      videoEvents: { onScreenWatchersChanged: (map) => void (h.watchers = map), onMediaStats: () => {} },
      bridge,
      createLiveKit: liveKitOf,
      createEngine: realEngine ? createEngineVoice : engineOf,
      pageSound: { start: () => h.sound.push("start"), stop: () => h.sound.push("stop") },
      onAdopted: (adopted) => void (h.adopted = adopted),
    });
    h.states = () => h.log.filter(([name]) => name === "onConnectionStateChanged").map(([, state]) => state);
    /** The system that carries the room, as the device menus follow it. */
    h.carriers = () =>
      h.log.flatMap(([name, , , provider]) =>
        name === "onRoomStarted" ? [provider] : name === "onRoomEnded" ? [null] : [],
      );
    h.members = () => h.log.filter(([name]) => name === "onMembersChanged").at(-1)?.[1];
    // As performPostJoinSynchronization does it.
    h.join = async (roomId) => {
      await h.sw.voice.connect(roomId, await h.sw.requestCredentials(roomId));
      await settle();
    };
    await settle();
    return h;
  };

  const told = (provider, epoch, id = "room") => [{ id, voiceProvider: provider, voiceEpoch: epoch }];

  // --- PLAIN --------------------------------------------------------------------
  {
    const h = await setup({ snapshot: { ...NO_ROOM, available: false } });
    await h.sw.voice.setMicrophoneEnabled(true);
    await h.join("room");
    h.sw.roomsTold([{ id: "room" }]);
    h.sw.rosterTold("room", [{ userId: "bob", screenSharing: true }]);
    await h.sw.video.publishCameraStream({});
    assert.deepEqual(h.asked, [["token", { room: "room" }]], "PLAIN: one token, asked for as always");
    assert.deepEqual(h.lk.calls, [["connect", "room", "voice"], ["publishCameraStream", "room"]], "PLAIN");
    assert.equal(h.enEvents, undefined, "PLAIN: an engine session was made");
    assert.deepEqual(h.states(), ["connecting", "connected"]);
    await h.sw.voice.disconnect();
    assert.deepEqual(h.lk.calls.at(-1), ["disconnect"]);
    assert.deepEqual(h.states(), ["connecting", "connected", "disconnected"]);
    assert.deepEqual(h.carriers(), ["livekit", null], "PLAIN: who carries the room");
    assert.deepEqual([h.commands, h.sound], [[], []], "PLAIN: the engine was told something");
  }

  // --- LEFT ---------------------------------------------------------------------
  // Left while the way in was still being asked for: the answer opens nothing.
  for (const [name, options] of [
    ["ses", {}],
    ["livekit", { provider: "livekit" }],
    ["no engine", { snapshot: { ...NO_ROOM, available: false } }],
  ]) {
    const h = await setup(options);
    const late = await h.sw.requestCredentials("room");
    await h.sw.voice.disconnect();
    await h.sw.voice.connect("room", late);
    await settle();
    assert.deepEqual([h.en.room, h.lk.room, h.states().includes("connecting")], [null, null, false], `LEFT: ${name}`);
    // Another room asked for since: the first answer is not wanted any more.
    const first = await h.sw.requestCredentials("room");
    const second = await h.sw.requestCredentials("other");
    await h.sw.voice.connect("room", first);
    await h.sw.voice.connect("other", second);
    await settle();
    assert.equal(h.en.room ?? h.lk.room, "other", `LEFT: ${name}, the room asked for last`);
  }

  // --- ENTER --------------------------------------------------------------------
  {
    const h = await setup();
    h.sw.video.setVideoPublishPreferences({ codec: "h264", hardwareAcceleration: true });
    h.sw.voice.setAudioPreferences(PREFERENCES);
    h.sw.voice.setParticipantAudio("bob", { muted: true });
    h.sw.voice.setDeafened(true);
    await h.sw.voice.setMicrophoneEnabled(true);
    await h.join("room");
    assert.deepEqual(h.asked, [["session", false]], "ENTER: a ses room needs no LiveKit token");
    assert.equal(h.lk.room, null, "ENTER: LiveKit was connected");
    assert.deepEqual(
      [h.en.room, h.en.mic, h.en.deafened, h.en.prefs, h.en.people],
      ["room", true, true, PREFERENCES, { bob: { muted: true } }],
      "ENTER: what was wished before the engine session existed",
    );
    assert.deepEqual(
      h.log.find(([name]) => name === "onRoomStarted")[2].prefs,
      { videoCodec: "h264", hardwareAcceleration: true },
      "ENTER: the diagnostics get the real video settings",
    );
    assert.equal(h.sw.voice.isRoomAliveFor("room"), true);

    // A room on LiveKit next, then back, then a call there (check-call-voice.cjs has the rest).
    h.provider = "livekit";
    await h.join("other");
    assert.deepEqual([h.en.room, h.lk.room, h.lk.video, h.lk.mic], [null, "other", false, true]);
    h.provider = "ses";
    await h.join("room");
    assert.deepEqual([h.en.room, h.lk.room], ["room", null]);
    h.provider = "livekit";
    await h.join("call_1");
    assert.deepEqual([h.en.room, h.lk.room], [null, "call_1"]);

    // Clicking through rooms: the last click counts.
    h.provider = "ses";
    const first = h.join("a");
    const second = h.join("b");
    await Promise.all([first, second]);
    assert.deepEqual([h.en.room, h.lk.room], ["b", null]);
    await h.sw.voice.disconnect();
    assert.deepEqual([h.en.room, h.lk.room, h.states().at(-1)], [null, null, "disconnected"]);
    assert.deepEqual(h.members(), {});
  }

  {
    // In a ses room: deafening reaches the shared screens' sound, a refused next
    // room leaves this one, and another room ends the camera and the share.
    const h = await setup();
    await h.join("room");
    h.sw.voice.setDeafened(true);
    assert.deepEqual([h.en.deafened, h.lk.deafened], [true, true], "ENTER: deafened in both");
    await h.sw.video.publishCameraStream({});
    await h.sw.video.publishScreenStream({});

    h.provider = "down";
    const calls = h.en.calls.length;
    await assert.rejects(h.join("full"), /down/);
    assert.deepEqual([h.en.room, h.en.calls.length, h.lk.room], ["room", calls, "room"], "ENTER: refused, stays");

    h.provider = "ses";
    h.commands.length = 0;
    h.lk.calls.length = 0;
    await h.join("next");
    assert.deepEqual(h.lk.calls, [["standDown", "next", false]], "ENTER: the next room starts without both");
    assert.deepEqual([h.en.room, h.lk.room], ["next", null]);
    assert.ok(
      h.commands.every((command) => command.set?.["ct.camera"] !== "1"),
      "ENTER: the camera was announced in the next room",
    );
    await h.sw.dispose();
  }

  // --- CHANGE -------------------------------------------------------------------
  const sources = {
    stream: async (h) => h.sw.roomsTold(told("livekit", 2)),
    engine: async (h) => {
      await h.send({ type: "ended", reason: "providerChanged", next: "newSession" });
      h.en.room = null;
      h.enEvents.onConnectionStateChanged("disconnected", { expected: false });
    },
    main: async (h) => {
      await h.send({ type: "roomLost", room: { kind: "room", id: "room" }, reason: "providerChanged" });
      h.en.room = null;
      h.enEvents.onConnectionStateChanged("disconnected", { expected: false });
    },
  };
  for (const first of Object.keys(sources)) {
    for (const second of Object.keys(sources).filter((name) => name !== first)) {
      for (const early of [true, false]) {
        const name = `CHANGE ${first}, then ${second} ${early ? "at once" : "later"}`;
        const h = await setup();
        h.sw.roomsTold(told("ses", 1));
        h.sw.voice.setDeafened(true);
        await h.sw.voice.setMicrophoneEnabled(true);
        await h.join("room");
        await h.send(roomEvent("room", 1));
        h.log.length = 0;
        h.asked.length = 0;
        h.provider = "livekit";
        h.slow = true;

        const start = sources[first](h);
        if (early) await sources[second](h);
        await start;
        assert.equal(h.sw.voice.isRoomAliveFor("room"), true, `${name}: the rejoin chain would step in`);
        await tick(100);
        if (!early) await sources[second](h);
        await tick(2_000);
        assert.deepEqual([h.en.room, h.lk.room, h.lk.video], [null, "room", false], name);
        assert.deepEqual([h.lk.mic, h.lk.deafened], [true, true], `${name}: the wishes`);
        assert.deepEqual(h.asked, [["session", false]], `${name}: asked once`);
        assert.equal(h.lk.calls.filter(([call]) => call === "connect").length, 1, `${name}: entered once`);
        assert.deepEqual(h.states(), ["connected"], `${name}: the user heard of it`);
        assert.ok(!h.log.some(([event]) => event === "onWarning"), name);
        assert.equal(h.carriers().at(-1), "livekit", `${name}: who carries the room`);
      }
    }
  }
  {
    // The other way, and words that are old, wrong, or about another room.
    const h = await setup({ provider: "livekit" });
    h.sw.roomsTold(told("livekit", 4));
    await h.join("room");
    h.sw.roomsTold(told("ses", 3));
    h.sw.roomsTold(told("ses", 9, "elsewhere"));
    await tick(5_000);
    assert.equal(h.asked.length, 1, "CHANGE: an old word, or one about another room, was acted on");
    h.sw.roomsTold(told("ses", 5));
    await settle();
    assert.equal(h.asked.length, 2);
    assert.equal(h.lk.room, "room", "CHANGE: a wrong word tore the room down");
    h.provider = "ses";
    h.sw.roomsTold(told("ses", 6));
    await settle();
    assert.deepEqual([h.en.room, h.lk.room], ["room", null], "CHANGE: to the own voice server");
  }
  {
    // The server does not answer at all: the backend is asked as without an engine.
    const h = await setup();
    h.en.hang = true;
    const joining = h.join("room");
    await settle();
    await h.send({ type: "roomLost", room: { kind: "room", id: "room" }, reason: "unreachable" });
    await joining;
    assert.deepEqual(h.asked, [["session", false], ["session", true]], "CHANGE: withoutVoiceEngine");
    assert.equal(h.lk.room, "room");
    h.en.hang = false;
    await h.join("other");
    await h.join("room");
    assert.deepEqual(h.asked.at(-1), ["session", false], "CHANGE: the next entry asks as usual");
  }

  // --- FAILS --------------------------------------------------------------------
  {
    const h = await setup();
    await h.join("room");
    h.log.length = 0;
    h.provider = "down";
    await sources.engine(h);
    await tick(500);
    await tick(1_000);
    await tick(0);
    assert.deepEqual(h.states(), ["disconnected"], "FAILS: one drop for the rejoin chain");
    assert.deepEqual(h.log.find(([name]) => name === "onConnectionStateChanged")[2], { expected: false });
    assert.equal(h.sw.voice.isRoomAliveFor("room"), false);
    h.provider = "livekit";
    await h.join("room");
    assert.equal(h.lk.room, "room", "FAILS: the ordinary rejoin");

    // What the engine session reports itself is passed on as it is.
    const g = await setup();
    await g.join("room");
    g.enEvents.onConnectionStateChanged("reconnecting", { expected: false });
    g.enEvents.onConnectionStateChanged("connected", { expected: false });
    g.enEvents.onConnectionStateChanged("closed", { expected: false });
    assert.deepEqual(g.states().slice(-3), ["reconnecting", "connected", "closed"]);
    assert.equal(g.asked.length, 1, "FAILS: nothing here rejoins after a final end");
  }

  // --- VIDEO --------------------------------------------------------------------
  {
    const h = await setup();
    await h.join("room");
    await h.send(roomEvent("room", 1, [person("me"), person("bob", { "ct.camera": "1" })]));
    assert.deepEqual(h.asked.at(-1), ["token", { room: "room", videoOnly: true }], "VIDEO: somebody's camera");
    assert.deepEqual([h.lk.room, h.lk.video, h.en.room], ["room", true, "room"]);
    h.log.length = 0;
    h.lkEvents.onMicrophonePermissionChanged(true);
    h.lkEvents.onConnectionStateChanged("reconnecting", { expected: false });
    h.lkEvents.onRoomStarted("room", {});
    h.lkEvents.onSpeakingChanged(["bob"]);
    assert.deepEqual(h.log, [], "VIDEO: LiveKit's voice half was heard");
    h.lkEvents.onMembersChanged({ bob: row({ cameraEnabled: true }), ghost: row() });
    assert.deepEqual(Object.keys(h.members()), ["me", "bob"], "VIDEO: who is there is the voice's to say");
    assert.equal(h.members().bob.cameraEnabled, true);

    await h.send(roomEvent("room", 1, [person("me"), person("bob")]));
    await tick(59_000);
    assert.equal(h.lk.room, "room", "VIDEO: closed too early");
    h.sw.rosterTold("room", [
      { userId: "me", screenSharing: true },
      { userId: "dan", screenSharing: true, screenProvider: "ekran" },
    ]);
    await tick(1_000);
    assert.equal(h.lk.room, null, "VIDEO: 60 s after the last one");
    h.sw.rosterTold("room", [{ userId: "bob", screenSharing: true }]);
    await settle();
    assert.equal(h.lk.room, "room", "VIDEO: an old-style share");
    assert.equal(h.members().bob.screenAvailable, true);
    // Lost: opened again while it is wanted, and the voice does not notice.
    h.lk.room = null;
    h.lkEvents.onConnectionStateChanged("disconnected", { expected: false });
    await tick(1_000);
    assert.equal(h.lk.room, "room", "VIDEO: a lost connection comes back");
    assert.equal(h.states().includes("disconnected"), false);
    h.sw.rosterTold("room", []);
    await tick(60_000);
    assert.equal(h.lk.room, null);

    // The own camera: told first, connected, published; and cleared after.
    h.commands.length = 0;
    h.lk.calls.length = 0;
    await h.sw.video.publishCameraStream({});
    assert.deepEqual(h.commands, [{ type: "setAttributes", set: { "ct.camera": "1" } }]);
    assert.deepEqual(h.lk.calls, [["connect", "room", "video"], ["publishCameraStream", "room"]]);
    await h.sw.video.unpublishCamera();
    assert.deepEqual(h.commands.at(-1), { type: "setAttributes", set: { "ct.camera": "" } });
    await tick(60_000);
    assert.equal(h.lk.room, null);

    // Without LiveKit there is no camera, and nobody waits for one.
    h.lk.fail = true;
    await assert.rejects(h.sw.video.publishCameraStream({}), /livekit down/);
    assert.deepEqual(h.commands.at(-1), { type: "setAttributes", set: { "ct.camera": "" } });
    h.lk.fail = false;

    // The camera goes along when the room changes systems, and ends with the room.
    await h.sw.video.publishCameraStream({});
    h.provider = "livekit";
    await sources.engine(h);
    await settle();
    assert.deepEqual([h.lk.room, h.lk.video], ["room", false]);
    h.provider = "ses";
    await h.join("next");
    assert.deepEqual(h.lk.calls.at(-1), ["standDown", "next", false]);
    assert.equal(h.lk.room, null);
  }

  // --- WATCHING -----------------------------------------------------------------
  {
    const h = await setup();
    await h.join("room");
    await h.send(roomEvent("room", 1, [person("me"), person("bob")]));
    const messages = () => h.commands.filter(({ type }) => type === "roomMessage");
    assert.equal(messages().length, 1, "WATCHING: everybody is told once on entering");
    const { topic } = messages()[0];
    h.sw.video.setScreenSubscription("bob", true);
    assert.equal(messages().length, 2);
    assert.match(messages()[1].data, /bob/);
    assert.deepEqual(h.watchers, { bob: ["me"] });
    await h.send({ type: "roomMessage", from: "bob", topic, data: messages()[1].data.replace("bob", "me") });
    assert.deepEqual(h.watchers, { bob: ["me"], me: ["bob"] });
    await h.send(roomEvent("room", 1, [person("me"), person("bob"), person("eve")]));
    assert.deepEqual(messages()[2].to, ["eve"], "WATCHING: a newcomer is told");
    await h.send(roomEvent("room", 1, [person("me"), person("eve")]));
    assert.deepEqual(h.watchers, { bob: ["me"] }, "WATCHING: who left watches nothing");
    await h.sw.voice.disconnect();
    assert.deepEqual(h.watchers, {});
  }

  // --- RELOAD, SOUND ------------------------------------------------------------
  {
    const h = await setup({
      snapshot: {
        ...NO_ROOM,
        room: { kind: "room", id: "room" },
        muted: false,
        deafened: false,
        members: roomEvent("room", 7),
        output: { type: "deviceState", direction: "output", state: "open" },
      },
    });
    assert.deepEqual(h.adopted, { roomId: "room", micEnabled: true, headphoneEnabled: true }, "RELOAD");
    assert.deepEqual(h.en.calls, [["adopt", "room"]], "RELOAD: neither left nor entered again");
    assert.deepEqual([h.asked, h.lk.mic], [[], true]);
    assert.equal(h.sw.voice.isRoomAliveFor("room"), true, "RELOAD: the rejoin chain would step in");
    h.sw.roomsTold(told("livekit", 6));
    await settle();
    assert.deepEqual(h.asked, [], "RELOAD: a word older than the adopted room");
    assert.equal(h.sound.at(-1), "start", "SOUND: after a reload");
    // The membership is gone: the ordinary rejoin enters the same room.
    await h.join("room");
    assert.equal(h.en.room, "room");
    await h.sw.voice.disconnect();
    assert.equal(h.sound.at(-1), "stop");
  }
  {
    const h = await setup();
    const speaker = (state) => h.send({ type: "deviceState", direction: "output", state });
    await speaker("open");
    assert.ok(!h.sound.includes("start"), "SOUND: the microphone test is not a room");
    await speaker("closed");
    await h.join("room");
    assert.ok(!h.sound.includes("start"), "SOUND: before the speaker is open");
    await speaker("open");
    assert.equal(h.sound.at(-1), "start", "SOUND: room and speaker");
    // Crashed and back in the room, told by main; the capture ended by itself.
    h.sound.length = 0;
    await h.send({ type: "connection", state: "connecting" });
    await h.send({ type: "connection", state: "joined" });
    assert.deepEqual(h.sound, ["start"], "SOUND: again after a crash");
    await speaker("failed");
    assert.equal(h.sound.at(-1), "stop", "SOUND: the speaker closed");
    await speaker("open");
    h.provider = "livekit";
    h.sound.length = 0;
    await sources.main(h);
    assert.deepEqual(h.sound, ["stop"], "SOUND: a change to LiveKit");
  }

  // --- REAL ---------------------------------------------------------------------
  {
    const h = await setup({ realEngine: true });
    await h.sw.voice.setMicrophoneEnabled(true);
    const joining = h.join("room");
    await settle();
    await h.send({ type: "connection", state: "connecting" });
    await h.send(roomEvent("room", 1, [person("me"), person("bob")]));
    await joining;
    assert.deepEqual([h.states(), Object.keys(h.members())], [["connecting", "connected"], ["me", "bob"]], "REAL");
    h.provider = "livekit";
    h.log.length = 0;
    await h.send({ type: "ended", reason: "providerChanged", next: "newSession" });
    await tick(0);
    assert.deepEqual([h.lk.room, h.states()], ["room", ["connected"]], "REAL: the change is silent");
    h.provider = "ses";
    h.sw.roomsTold(told("ses", 2));
    await settle();
    await h.send({ type: "connection", state: "connecting" });
    await h.send(roomEvent("room", 2));
    assert.deepEqual([h.lk.room, h.en.calls.at(-1), h.states()], [null, ["join", "room"], ["connected", "connected"]]);
    // A kick is final, and nothing here goes back in.
    const before = h.asked.length;
    await h.send({ type: "ended", reason: "kicked", next: "stop" });
    await tick(5_000);
    assert.equal(h.states().at(-1), "closed");
    assert.equal(h.asked.length, before);
    await h.sw.dispose();
  }

  console.error = error;
  process.exitCode = 0;
  console.log("voice-switch self-check passed (plain, enter, change, fails, video, watching, reload, sound, real engine)");
};

// An await nobody answers would end the process as if all was well.
process.exitCode = 1;
main().catch((error) => {
  process.stderr.write(`${error.stack ?? error}\n`);
  process.exit(1);
});
