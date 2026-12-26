#!/usr/bin/env node
// Self-check for 1:1 calls over the two voice systems: voice-switch.ts,
// call-keys.ts, call-e2ee.ts and use-call-session.ts, as two pages with a fake
// backend, voice server and LiveKit between them. The key exchange is the real
// one; the engines, LiveKit's room and React are fakes.
//
//   KEYS      both sides get one code and one key; the engine has no key before
//             the answer, and never the one of the call before
//   CAMERA    LiveKit comes with the same code and key, and goes without a trace
//   REJOIN    who comes back has a new key pair, and both sides a new key
//   LIVEKIT   a call that changes systems takes its code and key along
//   PLAIN     without the engine LiveKit alone carries the call, as before
//   FLOWS     ringing, accept, reject, cancel, timeout, soft leave and return,
//             hang-up, each with its call log line, and nobody left in the call
//
//   node scripts/check-call-voice.cjs

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { mock } = require("node:test");
const { pathToFileURL } = require("node:url");

const projectRoot = path.join(__dirname, "..");
const src = path.join(projectRoot, "src/renderer/src").replace(/\\/g, "/");
const stream = `${src}/features/livekit/services/stream`;

const USERS = ["ann", "bob"];
const fakes = {
  "@/features/livekit": `export * from "${stream}/session-texts.ts";
     export * from "${stream}/screen-watchers.ts";
     export * from "${stream}/call-attributes.ts";
     export * from "${stream}/call-keys.ts";
     export const EMPTY_MEDIA_STATS = {};
     export const liveKitConnectRequest = (trigger) => ({ trigger, requestedAt: 0 });`,
  "livekit-client": `export const RoomEvent = { ParticipantAttributesChanged: "attributes", ParticipantConnected: "connected" };
     export class ExternalE2EEKeyProvider {
       async setKey(key) { this.key = Buffer.from(key).toString("base64"); }
     }`,
  "livekit-client/e2ee-worker?worker": "export default class { terminate() {} }",
  // Each page loads the hook for itself, by ?<user>.
  react: `const own = () => globalThis.hooks[new URL(import.meta.url).search];
     export const useState = (...a) => own().useState(...a);
     export const useRef = (...a) => own().useRef(...a);
     export const useEffect = (...a) => own().useEffect(...a);
     export const useCallback = (fn) => fn;`,
  "../../services": `export default new Proxy({}, {
       get: (_t, name) => (...a) => globalThis.hooks[new URL(import.meta.url).search].service[name](...a),
     });`,
  "@/features/workspace/workspace-utils": "export const getApiErrorMessage = (error) => String(error?.code);",
};

const load = async () => {
  const { build } = await import("vite");
  const cacheRoot = path.join(projectRoot, "node_modules", ".cache");
  fs.mkdirSync(cacheRoot, { recursive: true });
  const outDir = fs.mkdtempSync(path.join(cacheRoot, "ct-call-voice-"));
  const entry = {
    "voice-switch": `${src}/features/voice/voice-switch.ts`,
    "call-e2ee": `${stream}/call-e2ee.ts`,
    "call-attributes": `${stream}/call-attributes.ts`,
    "use-call-session": `${src}/features/workspace/hooks/user/use-call-session.ts`,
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
          resolveId: (id) => (id in fakes ? `\0fake:${id}` : null),
          load: (id) => (id.startsWith("\0fake:") ? fakes[id.slice(6)] : null),
        },
      ],
      build: {
        outDir,
        emptyOutDir: true,
        ssr: true,
        lib: { entry, formats: ["es"], fileName: (_format, name) => `${name}.mjs` },
      },
    });
    const from = (file) => import(pathToFileURL(path.join(outDir, file.split("?")[0])).href + file.slice(file.indexOf(".mjs") + 4));
    const modules = await Promise.all(["voice-switch.mjs", "call-e2ee.mjs", "call-attributes.mjs"].map(from));
    const hookOf = {};
    for (const user of USERS) hookOf[user] = (await from(`use-call-session.mjs?${user}`)).useCallSession;
    return Object.assign({ hookOf }, ...modules);
  } finally {
    fs.rmSync(outDir, { recursive: true, force: true });
  }
};

// The key exchange runs on threads of its own: settled is when it rests as well.
let deriving = 0;
for (const name of ["generateKey", "exportKey", "importKey", "deriveBits", "digest"]) {
  const run = crypto.subtle[name];
  crypto.subtle[name] = async (...args) => {
    deriving += 1;
    try {
      return await run.apply(crypto.subtle, args);
    } finally {
      deriving -= 1;
    }
  };
}
const settle = async () => {
  for (let still = 0; still < 20; still = deriving > 0 ? 0 : still + 1) await new Promise(setImmediate);
};
const tick = async (ms) => {
  mock.timers.tick(ms);
  await settle();
};
const ok = (data = {}) => ({ ok: true, data });

const main = async () => {
  const { createVoiceSwitch, createCallEncryptionOptions, startCallEncryption, followCallAttributes, hookOf } =
    await load();
  mock.timers.enable({ apis: ["setTimeout", "setInterval", "Date"] });
  const quiet = [console.error, console.log];
  console.error = () => {};
  console.log = () => {};
  globalThis.window = {
    setInterval: (...a) => setInterval(...a),
    clearInterval: (id) => clearInterval(id),
    addEventListener: () => {},
    removeEventListener: () => {},
  };
  globalThis.localStorage = { getItem: () => null, setItem: () => {} };

  /** The backend's calls, the voice server's rooms and LiveKit's, for the pages in `h.pages`. */
  const world = () => {
    const w = { pages: {}, calls: {}, dms: [], next: 1 };
    const inCall = (id) => Object.values(w.pages).filter((page) => page.en.room === id);
    w.tellRoom = async (id) => {
      const call = w.calls[id];
      const members = inCall(id).map(({ user, en }) => ({
        userId: user, canSpeak: true, deafened: false, music: false, quality: null, attributes: { ...en.attributes },
      }));
      for (const page of inCall(id)) page.emit({ type: "room", roomId: id, epoch: call.epoch, you: page.user, members });
    };
    w.move = (id) => {
      const call = w.calls[id];
      if (call.provider !== "ses") return;
      call.provider = "livekit";
      call.epoch += 1;
      for (const page of inCall(id)) {
        page.outOfRoom();
        page.emit({ type: "ended", reason: "providerChanged", next: "newSession" });
      }
    };
    w.signal = (type, call) => {
      const callPayload = { type, callId: call.id, callerId: call.caller, callerName: call.caller, targetUserId: call.callee };
      if (type === "call-accepted") Object.assign(callPayload, { voiceProvider: call.provider, voiceEpoch: call.epoch });
      for (const page of Object.values(w.pages)) page.onSignal?.({ type, callPayload });
    };
    /** Who hears whom: in one system, with one key. */
    w.hear = (a, b) => {
      const [x, y] = [w.pages[a], w.pages[b]];
      if (x.en.room && x.en.room === y.en.room) return x.en.key !== null && x.en.key === y.en.key;
      const [p, q] = [x.lk, y.lk];
      return Boolean(p.room && q.room && p.room.name === q.room.name && !p.videoOnly && !q.videoOnly &&
        p.keys.key && p.keys.key === q.keys.key);
    };
    return w;
  };

  const page = (w, user, { available = true } = {}) => {
    const listeners = new Set();
    const h = {
      user,
      asked: [],
      commands: [],
      codes: [],
      // The engine and main's half: what outlives a room does so here too.
      en: { room: null, key: null, attributes: {}, atJoin: [] },
      lk: { room: null, videoOnly: false, keys: {} },
      frameKey: null,
    };
    w.pages[user] = h;
    h.emit = (event) => [...listeners].forEach((listener) => listener(event));
    h.outOfRoom = () => {
      h.en.room = null;
      h.en.attributes = {};
    };
    const bridge = {
      attach: async () => ok({ available, room: null, muted: true, deafened: false, members: null, output: null }),
      onEvent: (listener) => (listeners.add(listener), () => listeners.delete(listener)),
      command: async (command) => {
        h.commands.push(command);
        if (h.refuse === command.type) return { ok: false, error: { message: "refused" } };
        if (command.type === "setE2eeKey") h.en.key = command.key;
        if (command.type === "setAttributes") {
          for (const [key, value] of Object.entries(command.set)) {
            if (value === "") delete h.en.attributes[key];
            else h.en.attributes[key] = value;
          }
          if (h.en.room) await w.tellRoom(h.en.room);
        }
        return ok();
      },
      createMediaSession: async ({ room, withoutVoiceEngine }) => {
        h.asked.push(["session", room, withoutVoiceEngine === true]);
        const call = w.calls[room.id];
        if (withoutVoiceEngine) w.move(room.id);
        return call?.provider === "ses"
          ? ok({ provider: "ses", canSpeak: true })
          : ok({ provider: "livekit", livekit: { serverUrl: "x", token: "t" } });
      },
      createLiveKitToken: async (payload) => {
        h.asked.push(["token", payload]);
        if (!payload.videoOnly) w.move(payload.room.slice("call_".length));
        return ok({ serverUrl: "x", token: "t" });
      },
    };

    // As stream-manager.ts brings a call room up and down.
    const createLiveKit = (events, videoEvents) => {
      const { lk } = h;
      const peers = () => Object.values(w.pages).filter((other) => other !== h && other.lk.room?.name === lk.room?.name);
      const close = () => {
        if (!lk.room) return;
        lk.cleanup.forEach((run) => run());
        lk.room = null;
        lk.keys = {};
        h.frameKey = null;
        videoEvents.onCallEncryptionChanged?.(null);
      };
      const connect = async (name, videoOnly) => {
        if (lk.room?.name === name && lk.videoOnly === videoOnly) return;
        close();
        const handlers = {};
        const localParticipant = {
          attributes: {},
          setAttributes: async (set) => {
            assert.ok(!videoOnly, "a video session said something about itself");
            Object.assign(localParticipant.attributes, set);
            for (const other of peers()) other.lk.room.on.attributes?.(set, localParticipant);
          },
        };
        const { keyProvider } = createCallEncryptionOptions();
        const room = {
          name,
          on: (event, run) => (handlers[event] = run, room.on[event] = run),
          off: (event) => delete room.on[event],
          setE2EEEnabled: async (on) => (lk.e2ee = on),
          localParticipant,
          get remoteParticipants() {
            return peers().map((other) => other.lk.room.localParticipant);
          },
        };
        Object.assign(lk, { room, videoOnly, keys: keyProvider, e2ee: false });
        lk.cleanup = [];
        events.onConnectionStateChanged("connected", { expected: false });
        for (const other of peers()) other.lk.room.on.connected?.(localParticipant);
        const cleanup = await startCallEncryption(room, keyProvider, {
          callId: name.slice("call_".length),
          shared: videoEvents.sharedCallKeys?.(name) ?? null,
          videoOnly,
          onState: (state) => lk.room === room && videoEvents.onCallEncryptionChanged?.(state),
          onKey: (key) => (h.frameKey = key),
        });
        lk.cleanup = [cleanup, ...(videoOnly ? [] : [followCallAttributes(room)])];
        assert.equal(lk.e2ee, true, "a call room without encryption");
      };
      const voice = {
        connect: (roomId) => connect(roomId, false),
        disconnect: async () => {
          close();
          events.onConnectionStateChanged("disconnected", { expected: true });
        },
        isRoomAliveFor: (roomId) => lk.room?.name === roomId,
        expectRoomChange: () => {},
        setMicrophoneEnabled: async () => {},
        setDeafened: () => {},
      };
      const link = {
        connect: (_url, _token, roomId, _ice, _request, videoOnly) => connect(roomId, videoOnly),
        standDown: async () => close(),
        isRoomAliveFor: voice.isRoomAliveFor,
        watchedScreens: () => [],
      };
      const video = {
        publishCameraStream: async () => {},
        unpublishCamera: async () => {},
        publishScreenStream: async () => {},
        unpublishScreen: async () => {},
        getCallFrameKey: () => h.frameKey,
        remoteParticipantsHaveAttribute: () => "livekit",
      };
      return { voice, video, link };
    };
    const createEngine = (events) => ({
      connect: async (roomId, { room }) => {
        if (h.en.room === room.id) return;
        assert.deepEqual([room.kind, roomId], w.calls[room.id] ? ["call", `call_${room.id}`] : ["room", room.id]);
        h.en.atJoin.push({ key: h.en.key, publicKey: h.en.attributes["ct.e2ee"] });
        if (w.unreachable) {
          h.emit({ type: "roomLost", room, reason: "unreachable" });
          throw new Error("unreachable");
        }
        h.en.room = room.id;
        events.onConnectionStateChanged("connected", { expected: false });
        if (w.calls[room.id]) await w.tellRoom(room.id);
      },
      disconnect: async () => {
        const was = h.en.room;
        h.outOfRoom();
        if (w.calls[was]) await w.tellRoom(was);
        if (was) events.onConnectionStateChanged("disconnected", { expected: true });
      },
      isRoomAliveFor: (roomId) => h.en.room !== null && roomId.endsWith(h.en.room),
      setMicrophoneEnabled: async () => {},
      setDeafened: () => {},
    });

    h.sw = createVoiceSwitch({
      userId: user,
      events: new Proxy({}, { get: () => () => {} }),
      videoEvents: { onCallEncryptionChanged: (state) => void h.codes.push(state) },
      bridge,
      createLiveKit,
      createEngine,
      pageSound: { start: () => {}, stop: () => {} },
      onAdopted: () => {},
    });
    h.join = async (roomId) => {
      await h.sw.voice.connect(roomId, await h.sw.requestCredentials(roomId));
      await settle();
    };
    h.leave = async () => {
      await h.sw.voice.disconnect();
      await settle();
    };
    h.code = () => h.codes.at(-1)?.safetyCode ?? null;
    return h;
  };

  const pair = (options = {}, provider = "ses") => {
    const w = world();
    w.calls.c1 = { id: "c1", caller: "ann", callee: "bob", provider, epoch: 5 };
    return { w, ann: page(w, "ann", options.ann), bob: page(w, "bob", options.bob) };
  };
  const together = ({ w, ann, bob }, name) => {
    assert.ok(w.hear("ann", "bob"), `${name}: they do not hear each other`);
    assert.match(ann.code() ?? "none", /^\d{3} \d{3} \d{3}$/, name);
    assert.equal(ann.code(), bob.code(), `${name}: the codes differ`);
    assert.equal(ann.codes.at(-1).encrypted && bob.codes.at(-1).encrypted, true, name);
    const key = ann.sw.video.getCallFrameKey();
    assert.equal(key, bob.sw.video.getCallFrameKey(), `${name}: the screen engine's keys differ`);
    assert.equal(Buffer.from(key, "base64").length, 32, name);
    return [ann.code(), key];
  };

  // --- KEYS, CAMERA, REJOIN -----------------------------------------------------
  {
    const both = pair();
    const { w, ann, bob } = both;
    await ann.join("call_c1");
    assert.deepEqual(ann.asked, [["session", { kind: "call", id: "c1" }, false]], "KEYS: the call is asked for as one");
    assert.deepEqual([ann.en.room, ann.en.key, ann.lk.room], ["c1", null, null], "KEYS: before the other side is there");
    assert.deepEqual(ann.codes, [{ encrypted: false, safetyCode: null }]);
    assert.equal(ann.sw.video.remoteParticipantsHaveAttribute("ct.ekran", "1"), false);
    await bob.join("call_c1");
    const [code, key] = together(both, "KEYS");
    assert.equal(ann.en.key, key, "KEYS: the engine's and the screen engine's key are one");
    assert.ok(ann.en.atJoin[0].publicKey, "KEYS: the public key goes in with the join");
    const publicKeys = [ann, bob].map(({ en }) => en.attributes["ct.e2ee"]);
    assert.notEqual(...publicKeys);
    const attributes = JSON.stringify([ann, bob].map((h) => h.commands.filter(({ type }) => type !== "setE2eeKey")));
    assert.ok(!attributes.includes(key) && !JSON.stringify([ann.asked, bob.asked]).includes(key), "KEYS: the key left the page");
    w.pages.bob.en.attributes["ct.ekran"] = "1";
    await w.tellRoom("c1");
    assert.equal(ann.sw.video.remoteParticipantsHaveAttribute("ct.ekran", "1"), true, "KEYS: what the peer can watch");

    // A camera, then an old-style share, which only an attribute can tell of.
    const told = ann.codes.length;
    for (const [on, off] of [["publishCameraStream", "unpublishCamera"], ["publishScreenStream", "unpublishScreen"]]) {
      await ann.sw.video[on]({});
      await settle();
      for (const h of [ann, bob]) {
        assert.deepEqual([h.lk.room?.name, h.lk.videoOnly, h.en.room], ["call_c1", true, "c1"], `CAMERA: ${on}, ${h.user}`);
        assert.equal(h.lk.keys.key, key, `CAMERA: ${on}: LiveKit's key`);
        assert.deepEqual(h.asked.at(-1), ["token", { room: "call_c1", videoOnly: true }], "CAMERA: the call would move");
      }
      assert.deepEqual(together(both, "CAMERA"), [code, key], "CAMERA: a second code");
      if (on === "publishCameraStream") {
        await ann.sw.video[off]();
        await tick(60_000);
        assert.deepEqual([ann.lk.room, bob.lk.room], [null, null], "CAMERA: LiveKit stayed");
        assert.deepEqual(together(both, "CAMERA over"), [code, key]);
      }
    }
    assert.equal(ann.codes.length, told, "CAMERA: the badge was told something");

    // Gone and back, while the share keeps LiveKit there.
    await bob.leave();
    assert.deepEqual([bob.en.room, bob.lk.room, bob.en.key, bob.codes.at(-1)], [null, null, null, null], "REJOIN: left");
    assert.equal(bob.sw.video.getCallFrameKey(), null);
    await bob.join("call_c1");
    const [nextCode, nextKey] = together(both, "REJOIN");
    assert.ok(nextCode !== code && nextKey !== key, "REJOIN: the old key");
    assert.deepEqual([ann.lk.keys.key, bob.lk.keys.key], [nextKey, nextKey], "REJOIN: LiveKit's key");

    // The next call begins without the last one's key, also straight from this one.
    w.calls.c2 = { id: "c2", caller: "ann", callee: "bob", provider: "ses", epoch: 9 };
    await ann.join("call_c2");
    assert.equal(ann.en.atJoin.at(-1).key, null, "KEYS: the last call's key");
    assert.deepEqual([ann.en.room, ann.codes.at(-1)], ["c2", { encrypted: false, safetyCode: null }]);
    // And no word of a call follows into a room.
    ann.en.attributes["ct.ekran"] = "1";
    await ann.sw.requestCredentials("lobby");
    await ann.sw.voice.connect("lobby", { provider: "ses", room: { kind: "room", id: "lobby" } });
    await settle();
    assert.deepEqual([ann.en.room, ann.en.attributes, ann.en.key], ["lobby", {}, null], "KEYS: a call's words in a room");

    // An engine that does not take the key is not let in with the one it has.
    const late = pair();
    late.ann.refuse = "setE2eeKey";
    await assert.rejects(late.ann.join("call_c1"), /refused/);
    assert.equal(late.ann.en.room, null, "KEYS: in the call without a word about the key");
    assert.equal(late.ann.sw.voice.isRoomAliveFor("call_c1"), false, "KEYS: the rejoin chain waits for nothing");
  }

  // --- LIVEKIT ------------------------------------------------------------------
  {
    const both = pair();
    const { w, ann, bob } = both;
    await ann.join("call_c1");
    await bob.join("call_c1");
    const before = together(both, "LIVEKIT before");
    w.move("c1");
    await settle();
    assert.deepEqual([ann.en.room, bob.en.room, ann.lk.videoOnly], [null, null, false], "LIVEKIT: both have moved");
    assert.deepEqual(together(both, "LIVEKIT"), before, "LIVEKIT: another code");
    // Back after a hang-up: LiveKit's own exchange, as in any call there.
    await bob.leave();
    assert.equal(bob.codes.at(-1), null);
    await bob.join("call_c1");
    assert.notEqual(together(both, "LIVEKIT, back again")[0], before[0]);
  }
  {
    // Straight from a call that came over from the voice server into the next one.
    const both = pair();
    const { w, ann, bob } = both;
    await ann.join("call_c1");
    await bob.join("call_c1");
    w.move("c1");
    await settle();
    const [code] = together(both, "LIVEKIT, first call");
    w.calls.c2 = { id: "c2", caller: "bob", callee: "ann", provider: "livekit", epoch: 9 };
    await ann.join("call_c2");
    assert.deepEqual(ann.codes.at(-1), { encrypted: false, safetyCode: null }, "LIVEKIT: alone, and encrypted");
    await bob.leave();
    await bob.join("call_c2");
    assert.notEqual(together(both, "LIVEKIT, next call")[0], code, "LIVEKIT: the last call's code");
  }
  {
    // Nobody reaches the voice server.
    const both = pair();
    const { w, ann, bob } = both;
    w.unreachable = true;
    await ann.join("call_c1");
    assert.deepEqual(ann.asked.at(-1), ["session", { kind: "call", id: "c1" }, true], "LIVEKIT: unreachable");
    await bob.join("call_c1");
    together(both, "LIVEKIT, unreachable");
  }

  // --- PLAIN --------------------------------------------------------------------
  for (const available of [false, true]) {
    const both = pair({ ann: { available }, bob: { available } }, "livekit");
    const { ann, bob } = both;
    await ann.join("call_c1");
    await bob.join("call_c1");
    const [code] = together(both, "PLAIN");
    for (const h of [ann, bob]) {
      assert.deepEqual([h.commands, h.en.room], [[], null], "PLAIN: the engine was told something");
      if (!available) assert.deepEqual(h.asked, [["token", { room: "call_c1" }]], "PLAIN: one token, as always");
    }
    assert.deepEqual(ann.codes, [{ encrypted: false, safetyCode: null }, { encrypted: true, safetyCode: code }], "PLAIN");
    await ann.leave();
    assert.equal(ann.codes.at(-1), null);
  }

  // --- FLOWS --------------------------------------------------------------------
  const ON_LIVEKIT = { ann: { available: false }, bob: { available: false } };
  const flow = async (options = {}) => {
    const w = world();
    globalThis.hooks = {};
    for (const user of USERS) {
      const h = page(w, user, options[user]);
      const service = {
        initiateCall: async ({ targetUserId }) => {
          const id = `f${w.next++}`;
          w.calls[id] = { id, caller: user, callee: targetUserId, provider: options[user]?.available === false ? "livekit" : "ses", epoch: 5 };
          w.signal("incoming-call", w.calls[id]);
          return ok({ callId: id });
        },
        acceptCall: async ({ callId }) => {
          if (options[user]?.available === false) w.move(callId);
          w.signal("call-accepted", w.calls[callId]);
          return ok();
        },
        rejectCall: async ({ callId }) => (w.signal("call-rejected", w.calls[callId]), ok()),
        cancelCall: async ({ callId }) => (w.signal("call-cancelled", w.calls[callId]), ok()),
        getCallPeerStatus: async () => ok({ peerConnected: true }),
        getRegisteredUsers: async () => ok({ users: USERS.map((userId) => ({ userId })) }),
        // The callee hears call-accepted too and writes to itself, which the backend refuses.
        sendDirectMessage: async ({ peerUserId, body }) => (peerUserId !== user && w.dms.push(`${user}: ${body}`), ok()),
        notify: async () => ok(),
        onUserDirectoryEvent: (listener) => (h.onSignal = listener, () => (h.onSignal = null)),
      };
      // React, as far as this hook needs it.
      const slots = [];
      let at = 0;
      let queued = false;
      let effects = [];
      const slot = (make) => (slots[at] ??= make(), slots[at++]);
      const hooks = {
        service,
        useState: (first) => {
          const own = slot(() => ({ value: first }));
          own.set ??= (next) => {
            own.value = typeof next === "function" ? next(own.value) : next;
            if (!queued) {
              queued = true;
              queueMicrotask(render);
            }
          };
          return [own.value, own.set];
        },
        useRef: (first) => slot(() => ({ current: first })),
        useEffect: (run, deps) => {
          const own = slot(() => ({}));
          if (own.deps && deps.every((dep, index) => dep === own.deps[index])) return;
          own.deps = deps;
          effects.push(() => {
            own.stop?.();
            own.stop = run();
          });
        },
      };
      // useCallback is identity here, so what an effect may depend on is fixed.
      const fixed = {
        currentUserId: user,
        currentUsername: user,
        setStatus: () => {},
        setActiveLobbyId: (id) => {
          const before = h.active;
          h.active = id;
          // As use-call-room-sync.ts does it.
          if (id && id !== before) void h.join(id);
        },
        voiceSwitchRef: { current: h.sw },
      };
      const render = () => {
        queued = false;
        at = 0;
        h.call = hookOf[user](fixed);
        const due = effects;
        effects = [];
        due.forEach((run) => run());
      };
      globalThis.hooks[`?${user}`] = hooks;
      render();
      h.act = async (name, ...args) => {
        void h.call[name](...args);
        await settle();
      };
      // As use-room-transitions.ts hangs up.
      h.hangUp = async (peerInRoom) => {
        await h.act("endActiveCall", peerInRoom);
        await h.leave();
      };
    }
    const { ann, bob } = w.pages;
    await ann.act("initiateCall", { userId: "bob" });
    return { w, ann, bob };
  };
  const nobody = ({ ann, bob }, name) => {
    for (const h of [ann, bob]) {
      assert.deepEqual([h.en.room, h.en.key, h.lk.room], [null, null, null], `${name}: ${h.user} stayed`);
      assert.equal(h.active ?? null, null, `${name}: ${h.user}'s page is still in the call`);
    }
  };
  {
    const both = await flow();
    const { w, ann, bob } = both;
    assert.deepEqual([ann.call.callState.status, bob.call.callState.status], ["outgoing", "incoming"], "FLOWS: ringing");
    assert.deepEqual([ann.en.room, ann.en.key, bob.en.room], ["f1", null, null], "FLOWS: the caller waits in the call");
    await bob.act("acceptCall");
    assert.deepEqual([ann.call.callState.status, bob.call.callState.status], ["active", "active"]);
    const [code] = together(both, "FLOWS: accepted");
    assert.equal(ann.asked.length, 1, "FLOWS: the answer confirmed the system, and the caller asked again");

    await ann.hangUp(true);
    assert.deepEqual([ann.en.room, bob.en.room, ann.call.ongoingCall?.callId], [null, "f1", "f1"], "FLOWS: a soft leave");
    assert.deepEqual(w.dms, ["ann: 📞 Arama başladı"]);
    await ann.act("rejoinCall");
    assert.notEqual(together(both, "FLOWS: back")[0], code);

    await ann.hangUp(true);
    await bob.hangUp(false);
    nobody(both, "FLOWS: ended");
    assert.deepEqual(w.dms, ["ann: 📞 Arama başladı", "bob: 📞 Arama bitti"]);
    assert.equal(ann.call.ongoingCall, null, "FLOWS: a call that is over can be rejoined");
  }
  {
    // The other side ends it while this one is in it.
    for (const options of [{}, ON_LIVEKIT]) {
      for (const who of USERS) {
        const both = await flow(options);
        await both.bob.act("acceptCall");
        await both[who].hangUp(false);
        nobody(both, `FLOWS: hung up by ${who}`);
      }
    }
  }
  for (const [name, dm, run] of [
    ["reject", "bob: 📞 Arama reddedildi", ({ bob }) => bob.act("rejectCall")],
    ["cancel", "ann: 📞 Cevapsız arama", ({ ann }) => ann.act("cancelCall")],
    ["timeout", "ann: 📞 Cevapsız arama", () => tick(30_000)],
  ]) {
    for (const options of [{}, ON_LIVEKIT]) {
      const both = await flow(options);
      assert.equal(both.ann.en.room ?? both.ann.lk.room?.name, options === ON_LIVEKIT ? "call_f1" : "f1");
      await run(both);
      nobody(both, `FLOWS: ${name}`);
      assert.deepEqual(both.w.dms, [dm], `FLOWS: ${name}`);
      assert.deepEqual([both.ann.call.callState.status, both.bob.call.callState.status], ["idle", "idle"], `FLOWS: ${name}`);
    }
  }
  {
    // The end comes while the way in is still being asked for: nobody goes in after it.
    const { w, ann } = pair({ ann: { available: false } }, "livekit");
    w.calls.c2 = { ...w.calls.c1, id: "c2" };
    const credentials = await ann.sw.requestCredentials("call_c1");
    ann.sw.callOver("call_c1");
    await ann.sw.voice.connect("call_c1", credentials);
    await settle();
    assert.equal(ann.lk.room, null, "FLOWS: into a call that is over");
    // The word about it comes again, late: the next call is not touched.
    await ann.join("call_c2");
    ann.sw.callOver("call_c1");
    await settle();
    assert.equal(ann.lk.room?.name, "call_c2", "FLOWS: a late word ended the next call");
  }
  {
    // Who answers has no engine: the caller, in the call already, follows.
    const both = await flow({ bob: { available: false } });
    assert.equal(both.ann.en.room, "f1");
    await both.bob.act("acceptCall");
    assert.deepEqual([both.ann.en.room, both.bob.commands], [null, []]);
    together(both, "FLOWS: answered without the engine");
  }
  {
    // The same when the answer is all the caller hears of it.
    const both = await flow();
    const { w, ann } = both;
    Object.assign(w.calls.f1, { provider: "livekit", epoch: 6 });
    w.signal("call-accepted", w.calls.f1);
    await settle();
    assert.deepEqual([ann.en.room, ann.lk.room?.name], [null, "call_f1"], "FLOWS: the answer's word was not heard");
  }

  [console.error, console.log] = quiet;
  process.exitCode = 0;
  console.log("call-voice self-check passed (keys, camera, rejoin, livekit, plain, flows)");
};

// An await nobody answers would end the process as if all was well.
process.exitCode = 1;
main().catch((error) => {
  process.stderr.write(`${error.stack ?? error}\n`);
  process.exit(1);
});
