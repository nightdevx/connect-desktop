#!/usr/bin/env node
// Self-check for LiveKitMediaSession's room lifecycle in
// src/renderer/src/features/livekit/services/stream/stream-manager.ts: what is
// left when a room change is overtaken while the old room still closes. Runs
// the real file; LiveKit and the parts it drives are fakes.
//
//   LEAVE      the user leaves: no room comes back, and the UI hears the end once
//   STAND DOWN the voice goes elsewhere: no room, no microphone, no word
//   NEWER      a third room wins, and the second is never opened
//   AGAIN      into the same room right after leaving it: one connection
//   SAME ROOM  a rebuild keeps the camera running; another room ends it
//
//   node scripts/check-room-race.cjs

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { pathToFileURL } = require("node:url");

const projectRoot = path.join(__dirname, "..");
const file = path.join(projectRoot, "src/renderer/src/features/livekit/services/stream/stream-manager.ts");

const FAKES = `
const any = () => new Proxy(function () {}, {
  get: (t, k) => (k === "then" ? undefined : k === Symbol.toPrimitive ? () => "" : k === "prototype" ? t.prototype : any()),
  apply: () => any(), construct: () => any(), set: () => true,
});
export const log = [];
const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const fakes = {
  ConnectionState: { Connected: "connected", Disconnected: "disconnected" },
  liveKitConnectRequest: (trigger) => ({ trigger }),
  codecForRoom: () => "h264",
  createSessionContext: (callbacks) => ({
    callbacks, room: null, videoOnly: false, watchedScreenIdentities: new Set(),
    desiredCameraEnabled: false, desiredCameraStream: null, desiredScreenEnabled: false, desiredScreenStream: null,
    audioProcessingPreferences: {}, videoPublishPreferences: {},
    microphoneController: {
      applyMicrophoneState: async () => {}, prepareParticipantAudioContext() {},
      releaseForRoomChange: () => pause(20),
    },
  }),
  SessionAudio: class {
    constructor(ctx) { this.ctx = ctx; }
    buildMicrophonePreferences() {} buildMicrophonePublishOptions() {} clearMicCodecState() {}
    applyOutputDevice() {} seedRemoteMedia() {}
    async applyMicrophoneState() { log.push("microphone " + this.ctx.room.name); }
  },
  Room: class {
    state = "disconnected"; localParticipant = { trackPublications: new Map() };
    on() { return this; } once() {}
    async connect(_url, name) { this.name = name; await pause(20); this.state = "connected"; log.push("open " + name); }
    // As livekit-client does: closing stops what is published, unless told not to.
    async disconnect(stopTracks = true) {
      if (stopTracks) this.localParticipant.trackPublications.forEach(({ track }) => track.stop());
      await pause(40); if (this.state === "connected") log.push("closed " + this.name); this.state = "disconnected";
    }
  },
  Track: { Source: { Microphone: "microphone", Camera: "camera" } },
};
`;

const load = async () => {
  const { build } = await import("vite");
  const names = new Set();
  const source = fs
    .readFileSync(file, "utf8")
    .replace(/^import (type )?\{([^}]*)\} from "[^"]+";/gm, (_all, onlyTypes, list) => {
      for (const name of onlyTypes ? [] : list.split(",").map((entry) => entry.trim())) {
        if (name && !name.startsWith("type ")) names.add(name);
      }
      return "";
    })
    .replace(/^export (type )?\{[^}]*\} from .*$/gm, "");
  const declared = [...names].map((name) => `const ${name}: any = (fakes as any).${name} ?? any();`).join("\n");
  const cacheRoot = path.join(projectRoot, "node_modules", ".cache");
  fs.mkdirSync(cacheRoot, { recursive: true });
  const outDir = fs.mkdtempSync(path.join(cacheRoot, "ct-room-race-"));
  try {
    const entry = path.join(outDir, "room.ts");
    fs.writeFileSync(entry, `${FAKES}\n${declared}\n${source}`);
    await build({
      root: projectRoot,
      logLevel: "error",
      configFile: false,
      publicDir: false,
      build: {
        outDir,
        emptyOutDir: false,
        ssr: true,
        lib: { entry, formats: ["es"], fileName: () => "room.mjs" },
      },
    });
    return await import(pathToFileURL(path.join(outDir, "room.mjs")).href);
  } finally {
    fs.rmSync(outDir, { recursive: true, force: true });
  }
};

const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

const main = async () => {
  const { LiveKitMediaSession, log } = await load();
  Object.defineProperty(globalThis.navigator, "mediaDevices", {
    value: { addEventListener() {}, removeEventListener() {} },
    configurable: true,
  });

  // In A, and on the way to B. The old room's leave takes 40 ms for the socket
  // and 20 ms for the microphone: overtaken in either half.
  const moving = async (afterMs) => {
    const states = [];
    const session = new LiveKitMediaSession({
      onConnectionStateChanged: (state, detail) => states.push(detail?.expected ? `${state}, expected` : state),
    });
    await session.connect("u", "A", "A");
    log.length = 0;
    states.length = 0;
    const move = session.connect("u", "B", "B");
    await pause(afterMs);
    return { session, move, states };
  };

  for (const afterMs of [0, 15, 50]) {
    {
      const { session, move, states } = await moving(afterMs);
      await session.disconnect();
      await move;
      await pause(80);
      assert.deepEqual(log, ["closed A"], `LEAVE after ${afterMs} ms: the room came back`);
      assert.equal(session.isRoomAliveFor("B"), false);
      assert.deepEqual(states, ["disconnected, expected"], `LEAVE after ${afterMs} ms: what the UI hears`);
    }
    {
      const { session, move, states } = await moving(afterMs);
      await session.standDown("B", true);
      await move;
      await pause(80);
      assert.deepEqual(log, ["closed A"], `STAND DOWN after ${afterMs} ms: a room beside the engine`);
      assert.deepEqual(states, [], `STAND DOWN after ${afterMs} ms`);
    }
    {
      const { session, move } = await moving(afterMs);
      await session.connect("u", "C", "C");
      await move;
      await pause(80);
      assert.deepEqual(log, ["closed A", "open C", "microphone C"], `NEWER after ${afterMs} ms`);
      assert.equal(session.isRoomAliveFor("C"), true);
    }
    {
      const { session, move } = await moving(afterMs);
      const left = session.disconnect();
      await session.connect("u", "B", "B");
      await Promise.all([left, move]);
      await pause(80);
      assert.deepEqual(log, ["closed A", "open B", "microphone B"], `AGAIN after ${afterMs} ms`);
      assert.equal(session.isRoomAliveFor("B"), true);
    }
  }

  for (const [next, kept] of [["A", true], ["B", false]]) {
    const session = new LiveKitMediaSession({});
    await session.connect("u", "A", "A");
    const media = () => ({ live: true, stop() { this.live = false; }, dispatchEvent() {} });
    const track = media();
    const microphone = media();
    Object.assign(session.ctx, {
      desiredCameraEnabled: true,
      desiredCameraStream: { getTracks: () => [track], getVideoTracks: () => [track] },
    });
    session.ctx.room.localParticipant.trackPublications
      .set("1", { source: "camera", track })
      .set("2", { source: "microphone", track: microphone });
    session.ctx.room.state = "disconnected";
    await session.connect("u", next, next);
    assert.equal(track.live, kept, `SAME ROOM: the camera's picture, from A to ${next}`);
    assert.equal(microphone.live, false, "SAME ROOM: the old microphone stays open");
    assert.equal(session.ctx.desiredCameraEnabled, kept, `SAME ROOM: the camera, from A to ${next}`);
    assert.equal(session.isRoomAliveFor(next), true);
  }

  console.log("room-race self-check passed (leave, stand down, newer, again, same room)");
};

// An await nobody answers would end the process as if all was well.
process.exitCode = 1;
main().then(
  () => (process.exitCode = 0),
  (error) => {
    console.error(error);
    process.exit(1);
  },
);
