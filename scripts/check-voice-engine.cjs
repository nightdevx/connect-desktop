#!/usr/bin/env node
// Self-check for main's half of the voice engine (src/main/ses-engine and
// src/main/ipc/handlers/voice-engine-handlers.ts) with a fake engine, a node
// script that speaks the engine's protocol.
//
//   - a killed engine is replaced, given the latest settings and then put back
//     into its room with a new ticket; the app's sounds go to the new one;
//   - the third crash in ten minutes is the last: `ses-1` is withdrawn before
//     the page is told to rejoin, and nothing is started again;
//   - tickets: the kept one is used once, for its room and while it is young;
//     a move goes over the connection there is, and is tried again when refused;
//   - needTicket gets a new ticket; the other voice system, a voice server that
//     does not answer and a network that is down end differently;
//   - without a page the room goes on, and after 10 s with a closed microphone;
//   - entering waits for a starting engine, 2 s at most; quitting closes it;
//   - no ticket in a log or an answer; page commands are checked strictly;
//   - off, nothing is announced, nothing waits, and media-session is LiveKit;
//   - an installed app starts the engine it came with, and nobody has to say so:
//     which rooms use it is the server's choice;
//   - the protocol types match voice-engine-ipc.schema.json.
//
//   node scripts/check-voice-engine.cjs   (after build:main)
const assert = require("node:assert/strict");
const { EventEmitter } = require("node:events");
const fs = require("node:fs");
const Module = require("node:module");
const os = require("node:os");
const path = require("node:path");
const { compareProtocol } = require("./engine-protocol-schema.cjs");

process.env.CT_BACKEND_URL ??= "http://backend.invalid";
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "ct-voice-engine-"));
const ipc = new Map();
let respond = null; // answers the backend requests
const electron = {
  ipcMain: { handle: (channel, listener) => ipc.set(channel, listener), removeHandler: (channel) => ipc.delete(channel) },
  app: { isPackaged: false, getAppPath: () => tmp, getPath: () => tmp, getVersion: () => "0.0.0" },
  BrowserWindow: { getAllWindows: () => [], fromWebContents: () => null },
  net: { fetch: async (url, init) => respond(url, init) },
};
const load = Module._load;
Module._load = function (request, ...rest) {
  return request === "electron" ? electron : load.call(this, request, ...rest);
};

const dist = path.join(__dirname, "..", "dist/main");
const { JOIN_WAIT_MS, VoiceEngine, setVoiceEngine, waitForVoiceEngine } = require(path.join(dist, "ses-engine/voice-engine.js"));
const { VoiceControl } = require(path.join(dist, "ses-engine/voice-control.js"));
const { BaseClient, CLIENT_FEATURES, DesktopApiError, getClientFeatures } = require(path.join(dist, "clients/base-client.js"));
const { MediaClient } = require(path.join(dist, "clients/media-client.js"));
const { registerVoiceEngineHandlers } = require(path.join(dist, "ipc/handlers/voice-engine-handlers.js"));
const { requestMediaSession } = require(path.join(dist, "ses-engine/request-session.js"));
const context = require(path.join(dist, "ipc/context.js"));
context.withAccessToken = (operation) => operation("access"); // no account here
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

const logged = [];
const print = console.log;
for (const level of ["log", "info", "warn", "error"]) {
  console[level] = (...args) => logged.push(args.map((arg) => (arg instanceof Error ? arg.stack : JSON.stringify(arg))).join(" "));
}

// argv: log file, ms before ready (-1: never), ms until it crashes by itself (0: never).
// A ticket reads SECRET/<room>/<number>/<ok, refuse or silent>. A room message
// with the topic "emit" makes the fake say what is in it.
const FAKE_ENGINE = `
const fs = require("node:fs");
const [log, readyAfter, crashAfter] = [process.argv[2], Number(process.argv[3]), Number(process.argv[4])];
const note = (entry) => fs.appendFileSync(log, JSON.stringify({ pid: process.pid, ...entry }) + "\\n");
const say = (event) => process.stdout.write(JSON.stringify(event) + "\\n");
const state = (state) => say({ type: "connection", state });
const enter = (roomId) => { state("joined"); say({ type: "room", roomId, epoch: 1, you: "me", members: [] }); };
note({ start: true });
const ready = () => say({ type: "ready", version: "0", protocol: 1, pid: process.pid, soundPipe: "pipe-" + process.pid });
if (readyAfter === 0) ready(); else if (readyAfter > 0) setTimeout(ready, readyAfter);
if (crashAfter > 0) setTimeout(() => process.exit(101), crashAfter);
require("node:readline").createInterface({ input: process.stdin })
  .on("line", (line) => {
    const command = JSON.parse(line);
    note({ command });
    const [, room, , mode] = (command.ticket ?? "").split("/");
    if (command.type === "join") {
      state("connecting");
      if (mode === "ok") enter(room);
      if (mode === "refuse") { state("waiting"); setTimeout(() => { state("connecting"); say({ type: "needTicket" }); }, 50); }
    } else if (command.type === "switchRoom") {
      state("switching");
      if (mode === "ok") enter(room);
      if (mode === "refuse") { state("joined"); say({ type: "serverError", code: "bad_ticket", message: "" }); }
    } else if (command.type === "leave") state("idle");
    else if (command.topic === "emit") JSON.parse(command.data).forEach(say);
  })
  .on("close", () => { note({ eof: true }); process.exit(0); });
`;
const fake = path.join(tmp, "fake-engine.cjs");
fs.writeFileSync(fake, FAKE_ENGINE);

// Generous: the fake is a node process, which takes seconds to start on a busy
// machine. That is not the supervisor's time, nor the real engine's.
const WAIT_MS = 20_000;
const waitFor = async (predicate, what) => {
  const until = Date.now() + WAIT_MS;
  while (Date.now() < until) {
    if (predicate()) return;
    await sleep(10);
  }
  assert.fail(`timed out waiting for ${what}`);
};
const isAlive = (pid) => {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
};

const controls = [];
const room = (id, kind = "room") => ({ kind, id });
const offline = () => new DesktopApiError("BACKEND_UNREACHABLE", 503, "no answer");
// Short, but not so short that a busy machine is taken for a dead server.
const TIMING = { joinTimeoutMs: 1_500, switchRetryMs: 100, pagelessMs: 400 };

const make = (name, { readyAfter = 0, crashAfter = 0, timing, echoFile = path.join(tmp, `${name}.json`), ...options } = {}) => {
  const file = path.join(tmp, `${name}.log`);
  const read = () => (fs.existsSync(file) ? fs.readFileSync(file, "utf8").split("\n").filter(Boolean).map(JSON.parse) : []);
  const made = {
    mode: "ok", // of the next tickets
    answer: null, // instead of a ticket: a function
    tickets: 0,
    events: [],
    starts: () => read().filter((entry) => entry.start),
    entries: read,
    commands: (...types) =>
      read()
        .filter((entry) => entry.command && (types.length === 0 || types.includes(entry.command.type)))
        .map((entry) => entry.command),
    ticket: (id, mode = made.mode) => ({
      voiceProvider: "ses",
      ticket: `SECRET/${id}/${++made.tickets}/${mode}`,
      serverUrl: "wss://ses.invalid/v1",
      canSpeak: true,
      roomId: id,
    }),
    emit: (...events) => made.control.command({ type: "roomMessage", topic: "emit", data: JSON.stringify(events) }),
    entered: (id) => {
      const { connection, members } = made.control.snapshot();
      return connection?.state === "joined" && members?.roomId === id;
    },
    enter: async (ref) => {
      const before = made.events.length;
      await made.control.join(ref);
      const isEntry = (event) => event.type === "room" && event.roomId === ref.id;
      await waitFor(() => made.events.slice(before).some(isEntry), `the room ${ref.id}`);
    },
    kill: () => process.kill(made.starts().at(-1).pid),
    lost: () => made.events.filter((event) => event.type === "roomLost"),
  };
  made.control = new VoiceControl({
    engine: {
      command: process.execPath,
      args: [fake, file, String(readyAfter), String(crashAfter)],
      logger: console,
      readyTimeoutMs: WAIT_MS,
      ...options,
    },
    requestTicket: async (ref) => (made.answer ? made.answer(ref) : made.ticket(ref.id ?? "test")),
    emit: (event) => made.events.push(event),
    echoFile,
    timing: { ...TIMING, ...timing },
  });
  made.engine = made.control.engine;
  controls.push(made.control);
  return made;
};
const started = (name, options) => {
  const made = make(name, options);
  made.engine.start();
  return made;
};

const cases = {
  "a killed engine goes back into its room, with the settings first": async () => {
    const t = started("killed");
    const pipes = [];
    t.engine.onSoundPipe((pipe) => pipe !== pipes.at(-1) && pipes.push(pipe));
    const say = (command) => t.control.command(command);
    await say({ type: "setVolume", userId: "a", percent: 10 });
    await say({ type: "setVolume", userId: "b", percent: 20 });
    await say({ type: "setVolume", userId: "a", percent: 30 });
    await say({ type: "setMuted", on: true });
    const processing = { type: "setProcessing", noise: "balanced", echo: "auto", gain: true, microphonePercent: 120 };
    const devices = { type: "setDevices", input: "mic", output: null, windowsProcessing: [] };
    await say(processing);
    await say(devices);
    await say({ type: "setAttributes", set: { "ct.camera": "1", x: "1" } });
    await say({ type: "setAttributes", set: { x: "" } });
    await t.enter(room("r1"));
    await t.emit({ type: "echoDecision", device: "speaker", path: "bypass" });
    await waitFor(() => fs.existsSync(path.join(tmp, "killed.json")), "the stored echo decision");
    const before = t.commands().length;
    const killedAt = Date.now();
    t.kill();
    await waitFor(() => t.commands("join").length === 2, "the second join");
    const tookMs = Date.now() - killedAt;
    const again = t.commands().slice(before);
    assert.deepEqual(again.slice(0, -1), [
      { type: "setEchoMemory", devices: { speaker: "bypass" } },
      { type: "setVolume", userId: "a", percent: 30 },
      { type: "setVolume", userId: "b", percent: 20 },
      { type: "setMuted", on: true },
      processing,
      devices,
      { type: "setAttributes", set: { muted: "1", "ct.camera": "1" } },
    ]);
    assert.deepEqual(again.at(-1), { type: "join", url: "wss://ses.invalid/v1", ticket: "SECRET/r1/2/ok" });
    await waitFor(() => t.entered("r1"), "the room");
    assert.equal(t.engine.isAvailable(), true, "one crash withdrew ses-1");
    assert.deepEqual(t.lost(), []);

    t.control.leave();
    await waitFor(() => t.commands().at(-1).type === "setAttributes", "the leave");
    assert.deepEqual(t.commands().slice(-2), [{ type: "leave" }, { type: "setAttributes", set: { muted: "1" } }]);
    t.kill();
    await waitFor(() => t.starts().length === 3 && t.commands("setEchoMemory").length === 3, "the third engine");
    await sleep(200);
    assert.equal(t.commands("join").length, 2, "a room that was left came back after a crash");
    assert.deepEqual(t.commands("setAttributes").at(-1).set, { muted: "1" }, "attributes outlived the room");
    const [first, second, third] = t.starts().map(({ pid }) => `pipe-${pid}`);
    assert.deepEqual(pipes, [first, null, second, null, third], "the app's sounds go to an engine that is gone");
    return `back in its room after ${tookMs} ms`;
  },

  "gives up on the third crash": async () => {
    const t = make("crashing", { crashAfter: 250 });
    setVoiceEngine(t.engine);
    const features = [];
    t.engine.onRoomLost(() => features.push(getClientFeatures()));
    t.engine.start();
    assert.equal(getClientFeatures(), `${CLIENT_FEATURES},ses-1`);
    await t.control.join(room("r1"));
    await waitFor(() => features.length === 1, "giving up");
    const own = t.events.filter((event) => event.type === "available" || event.type === "roomLost");
    assert.deepEqual(own, [
      { type: "available", available: true },
      { type: "available", available: false },
      { type: "roomLost", room: room("r1"), reason: "engine" },
    ]);
    assert.deepEqual(features, [CLIENT_FEATURES]);
    assert.equal(t.starts().length, 3);
    t.engine.start();
    await assert.rejects(t.control.join(room("r1")), { code: "VOICE_ENGINE_UNAVAILABLE" });
    await assert.rejects(t.control.command({ type: "micTest", on: true }), { code: "VOICE_ENGINE_UNAVAILABLE" });
    await sleep(300);
    assert.equal(t.starts().length, 3, "an engine that was given up started again");
    setVoiceEngine(null);
  },

  "a room it cannot re-enter is reported": async () => {
    const t = started("no-ticket");
    await t.enter(room("r1"));
    t.answer = () => Promise.reject(new DesktopApiError("FORBIDDEN", 403, "no"));
    t.kill();
    await waitFor(() => t.lost().length === 1, "the lost room");
    assert.equal(t.lost()[0].reason, "engine");
    assert.equal(t.engine.isAvailable(), true, "a refused ticket is not an engine failure");
    await assert.rejects(t.control.join(room("r2")), { code: "FORBIDDEN" });
    assert.equal(t.lost().length, 1, "a join that failed is the caller's to handle");
    assert.equal(t.control.snapshot().room, null);
  },

  "a crash on the way in is not a failed join": async () => {
    const t = started("early-crash", { readyAfter: 300 });
    const joining = t.control.join(room("r1"));
    await waitFor(() => t.starts().length === 1, "the start");
    t.kill();
    await joining;
    await waitFor(() => t.entered("r1"), "the join by the second engine");
  },

  "a kept ticket is used once, for its room, while it is young": async () => {
    const t = started("kept", { timing: { ticketMaxAgeMs: 300 } });
    const used = () => t.commands("join", "switchRoom").map((command) => command.ticket);
    t.control.keepTicket(room("r1"), t.ticket("r1"));
    await t.enter(room("r1"));
    assert.deepEqual(used(), ["SECRET/r1/1/ok"], "the kept ticket was not used");
    await t.enter(room("r1"));
    assert.equal(used()[1], "SECRET/r1/2/ok", "a used ticket was sent again");
    t.control.keepTicket(room("r1"), t.ticket("r1"));
    await t.enter(room("r2"));
    assert.equal(used()[2], "SECRET/r2/4/ok", "a ticket for another room was used");
    t.control.keepTicket(room("r3"), t.ticket("r3"));
    await sleep(350);
    await t.enter(room("r3"));
    assert.equal(used()[3], "SECRET/r3/6/ok", "a stale ticket was used");
    // A call says so, which switchRoom cannot.
    await t.enter(room("c1", "call"));
    await t.enter(room("r1"));
    assert.deepEqual(
      t.commands("join", "switchRoom").map(({ type, e2ee }) => (e2ee ? `${type} e2ee` : type)),
      ["join", "join", "switchRoom", "switchRoom", "join e2ee", "join"],
    );
    // The backend names the other system: the old room is left as well.
    t.answer = () => null;
    await assert.rejects(t.control.join(room("r2")), { code: "VOICE_PROVIDER_CHANGED" });
    await waitFor(() => t.commands().at(-1).type === "leave", "the leave");
    assert.equal(t.control.snapshot().room, null);
  },

  "a refused move is tried again, and the old room's end does not stop it": async () => {
    const t = started("move");
    await t.enter(room("r1"));
    t.mode = "refuse";
    await t.control.join(room("r2"));
    await waitFor(() => t.commands("switchRoom").length >= 3, "further tries");
    t.mode = "ok";
    await waitFor(() => t.entered("r2"), "the new room");
    assert.deepEqual(t.lost(), []);

    t.mode = "silent";
    await t.control.command({ type: "setAttributes", set: { x: "1" } });
    await t.control.join(room("r3"));
    t.mode = "ok";
    await t.emit({ type: "connection", state: "idle" }, { type: "ended", reason: "moved", next: "newSession" });
    await waitFor(() => t.entered("r3"), "the room after the old one ended");
    assert.ok(!t.events.some((event) => event.type === "ended"), "the page was told the new room ended");
    assert.deepEqual(t.commands().slice(-2).map((command) => command.type), ["setAttributes", "join"]);
  },

  "needTicket gets a new ticket": async () => {
    const t = started("need");
    t.mode = "refuse";
    await t.control.join(room("r1"));
    await waitFor(() => t.commands("join").length >= 3, "further tickets");
    t.mode = "ok";
    await waitFor(() => t.entered("r1"), "the room");
    const used = t.commands("join").map((command) => command.ticket);
    assert.equal(new Set(used).size, used.length, "a ticket was sent twice");
    assert.ok(!t.events.some((event) => event.type === "needTicket"), "needTicket reached the page");
    await sleep(TIMING.joinTimeoutMs + 200);
    assert.deepEqual(t.lost(), [], "the wait for joined went on in the room");

    t.answer = () => null;
    await t.emit({ type: "connection", state: "connecting" }, { type: "needTicket" });
    await waitFor(() => t.lost().length === 1, "the lost room");
    assert.deepEqual(t.lost()[0], { type: "roomLost", room: room("r1"), reason: "providerChanged" });
    await waitFor(() => t.commands().at(-1).type === "leave", "the leave");
  },

  "a voice server that does not answer is given up, a network that is down is not": async () => {
    const t = started("unreachable");
    t.mode = "silent";
    const from = Date.now();
    await t.control.join(room("r1"));
    await waitFor(() => t.lost().length === 1, "the lost room");
    assert.ok(Date.now() - from >= TIMING.joinTimeoutMs - 50, "given up too early");
    assert.equal(t.lost()[0].reason, "unreachable");
    await waitFor(() => t.commands().at(-1).type === "leave", "the leave");

    t.mode = "ok";
    await t.enter(room("r2"));
    t.answer = () => Promise.reject(offline());
    await t.emit({ type: "connection", state: "waiting" }, { type: "needTicket" });
    await sleep(TIMING.joinTimeoutMs * 2.5);
    assert.equal(t.lost().length, 1, "the room was given up while the network was down");
    // Back: the engine has the full time again, and then uses it up.
    t.answer = null;
    t.mode = "silent";
    const joins = t.commands("join").length;
    await t.emit({ type: "needTicket" });
    await waitFor(() => t.commands("join").length === joins + 1, "a ticket after the outage");
    await waitFor(() => t.lost().length === 2, "the second lost room");
    assert.equal(t.lost()[1].reason, "unreachable");
  },

  "ended empties the room": async () => {
    const t = started("ended");
    await t.enter(room("r1"));
    await t.control.command({ type: "setAttributes", set: { x: "1" } });
    const ended = { type: "ended", reason: "kicked", next: "stop" };
    await t.emit({ type: "speakers", userIds: ["a"] }, { type: "connection", state: "idle" }, ended);
    await waitFor(() => t.events.some((event) => event.type === "ended"), "the end");
    assert.deepEqual(t.events.at(-1), ended);
    const { room: now, connection, members, speakers } = t.control.snapshot();
    assert.deepEqual([now, connection, members, speakers], [null, null, null, null]);
    t.kill();
    await waitFor(() => t.commands("setEchoMemory").length === 2, "the second engine");
    await sleep(200);
    assert.equal(t.commands("join").length, 1, "the ended room came back");
    assert.equal(t.commands("setAttributes").length, 1, "attributes outlived the room");
  },

  "echo decisions are kept for 32 devices": async () => {
    const echoFile = path.join(tmp, "echo.json");
    const t = started("echo", { echoFile });
    await t.enter(room("r1"));
    await t.emit(...Array.from({ length: 40 }, (_, i) => ({ type: "echoDecision", device: `d${i}`, path: "cancel" })));
    const stored = () => (fs.existsSync(echoFile) ? Object.keys(JSON.parse(fs.readFileSync(echoFile, "utf8"))) : []);
    await waitFor(() => stored().at(-1) === "d39", "the file");
    assert.equal(stored().length, 32);
    const next = started("echo-next", { echoFile });
    await waitFor(() => next.commands("setEchoMemory").length === 1, "the memory");
    assert.deepEqual(Object.keys(next.commands()[0].devices), stored());
    assert.ok(!t.events.some((event) => event.type === "echoDecision"));
  },

  "entering waits for a slow start, but not for long": async () => {
    const slow = started("slow", { readyAfter: 400 });
    let settled = false;
    const waiting = slow.engine.waitUntilSettled(WAIT_MS).then(() => (settled = true));
    await waitFor(() => slow.starts().length === 1, "the slow start");
    assert.equal(settled, false, "did not wait for an engine that is still starting");
    const from = Date.now();
    await waiting;
    assert.ok(Date.now() - from < WAIT_MS / 2, "went on waiting after the engine was ready");

    const stuck = started("stuck", { readyAfter: -1, readyTimeoutMs: 60_000 });
    const since = Date.now();
    await stuck.engine.waitUntilSettled();
    const gaveUpWaiting = Date.now() - since;
    assert.ok(gaveUpWaiting >= JOIN_WAIT_MS - 50 && gaveUpWaiting < JOIN_WAIT_MS + 2_000, `waited ${gaveUpWaiting} ms`);
    assert.equal(stuck.engine.isAvailable(), true, "a slow engine is not a failed one");
  },

  "quitting closes it": async () => {
    const t = started("quit");
    await t.enter(room("r1"));
    const before = t.events.length;
    await t.control.dispose();
    assert.ok(t.entries().some((entry) => entry.eof), "the engine was killed instead of closed");
    assert.equal(isAlive(t.starts()[0].pid), false);
    await sleep(300);
    t.engine.start();
    assert.equal(t.starts().length, 1, "it started again after quit");
    assert.equal(t.events.length, before, "quitting looked like a failure");
  },

  "the page's channels": async () => {
    const t = started("page");
    let control = t.control;
    let listener = null;
    const requests = [];
    const call = (name, payload, page = first) =>
      ipc.get(`desktop:${name}`)({ sender: page, senderFrame: { url: "file:///app/index.html" } }, payload);
    const makePage = () =>
      Object.assign(new EventEmitter(), { got: [], isDestroyed: () => false, send(_channel, event) { this.got.push(event); } });
    const first = makePage();
    const register = () => {
      ipc.clear();
      registerVoiceEngineHandlers({
        getControl: () => control,
        setEventListener: (next) => (listener = next),
        requestSession: requestMediaSession,
      });
    };
    register();
    register();
    setVoiceEngine(t.engine);
    const answers = [];
    const ask = async (...args) => {
      const answer = await call(...args);
      answers.push(answer);
      return answer;
    };
    const json = (body, status = 200) => new Response(JSON.stringify(body), { status });
    const ses = (id, serverUrl = "wss://ses.invalid/v1") =>
      json({ ...t.ticket(id), serverUrl, voiceEpoch: 1, expiresAt: "x", room: { kind: "room", id } });
    respond = (url, init) => {
      requests.push({ path: new URL(url).pathname, features: init.headers["X-Connect-Features"], body: JSON.parse(init.body) });
      return ses("r1");
    };

    // which system
    assert.deepEqual(await ask("media-session", { room: room("r1") }), { ok: true, data: { provider: "ses", canSpeak: true } });
    assert.deepEqual(requests[0], { path: "/media/session", features: `${CLIENT_FEATURES},ses-1`, body: { room: room("r1") } });
    const kept = t.tickets;
    assert.equal((await ask("voice-engine-join", room("r1"))).ok, true);
    await waitFor(() => t.entered("r1"), "the room");
    assert.equal(t.commands("join")[0].ticket, `SECRET/r1/${kept}/ok`);
    const livekit = { serverUrl: "wss://lk.invalid", token: "lk", extra: 1 };
    respond = (url, init) => {
      requests.push({ path: new URL(url).pathname, features: init.headers["X-Connect-Features"], body: JSON.parse(init.body) });
      return json({ voiceProvider: "livekit", voiceEpoch: 2, livekit });
    };
    const viaLiveKit = { ok: true, data: { provider: "livekit", livekit } };
    assert.deepEqual(await ask("media-session", { room: room("r1"), withoutVoiceEngine: true }), viaLiveKit);
    assert.equal(requests.at(-1).features, CLIENT_FEATURES, "ses-1 was said without the voice engine");
    for (const [url, packaged, fine] of [
      ["ws://127.0.0.1:1/v1", false, true],
      ["ws://127.0.0.1:1/v1", true, false],
      ["ws://ses.invalid/v1", false, false],
      ["https://ses.invalid/v1", false, false],
    ]) {
      electron.app.isPackaged = packaged;
      respond = () => ses("r1", url);
      assert.equal((await ask("media-session", { room: room("r1") })).ok, fine, `${url}, packaged ${packaged}`);
    }
    electron.app.isPackaged = false;

    // attach, and one page at a time
    const attached = (await ask("voice-engine-attach")).data;
    assert.deepEqual(Object.keys(attached).sort(), [
      "available", "connection", "deafened", "devices", "input", "members", "muted", "output", "room", "speakers",
    ]);
    assert.deepEqual([attached.available, attached.room, attached.muted], [true, room("r1"), false]);
    const second = makePage();
    await ask("voice-engine-attach", undefined, second);
    listener({ type: "speakers", userIds: [] });
    assert.deepEqual([first.got.length, second.got.length], [0, 1]);

    // commands
    const sent = t.commands().length;
    for (const bad of [
      { type: "leave" },
      { type: "join", url: "wss://x", ticket: "t" },
      { type: "netTest", url: "wss://x", ticket: "t" },
      { type: "setMuted" },
      { type: "setMuted", on: true, extra: 1 },
      { type: "setVolume", userId: "a", percent: 201 },
      { type: "setE2eeKey", key: "short" },
      { type: "setProcessing", noise: "loud", echo: "auto", gain: true, microphonePercent: 100 },
      { type: "setAttributes", set: { a: 1 } },
      null,
    ]) {
      assert.equal((await ask("voice-engine-command", bad)).error?.code, "VALIDATION_ERROR", JSON.stringify(bad));
    }
    assert.equal((await ask("voice-engine-join", { kind: "test", id: "a" })).error?.code, "VALIDATION_ERROR");
    const processing = { type: "setProcessing", noise: "off", echo: "auto", gain: true, microphonePercent: 100 };
    assert.deepEqual(await ask("voice-engine-command", processing), { ok: true, data: { sent: true } });
    await waitFor(() => t.commands().length > sent, "the command");
    assert.deepEqual(t.commands().slice(sent), [processing], "a refused command reached the engine");

    // the network test
    assert.equal((await ask("voice-engine-net-test")).ok, true);
    await waitFor(() => t.commands("netTest").length === 1, "the network test");
    assert.match(t.commands("netTest")[0].ticket, /^SECRET\/test\//);

    // a reload: the room goes on; without a page the microphone closes
    await ask("voice-engine-command", { type: "micTest", on: true });
    second.emit("did-start-navigation", { isMainFrame: true, isSameDocument: false });
    await waitFor(() => t.commands("micTest").length === 2, "the end of the microphone test");
    assert.equal((await ask("voice-engine-attach", undefined, second)).data.room.id, "r1");
    await sleep(TIMING.pagelessMs + 200);
    assert.equal(t.control.snapshot().muted, false, "muted although a page came back");
    second.emit("render-process-gone");
    await waitFor(() => t.commands("setAttributes").length === 1, "the closed microphone");
    assert.deepEqual(t.commands().slice(-2), [
      { type: "setMuted", on: true },
      { type: "setAttributes", set: { muted: "1" } },
    ]);
    const back = (await ask("voice-engine-attach", undefined, second)).data;
    assert.deepEqual([back.room, back.muted, back.connection.state], [room("r1"), true, "joined"]);
    // a call is over with its page, as on LiveKit, and its key is not used again
    await t.enter(room("c1", "call"));
    await ask("voice-engine-command", { type: "setE2eeKey", key: `${"A".repeat(43)}=` });
    second.emit("did-start-navigation", { isMainFrame: true, isSameDocument: false });
    await waitFor(() => t.commands("leave").length === 1, "the leave when the call's page reloaded");
    assert.equal((await ask("voice-engine-attach", undefined, second)).data.room, null);
    await t.enter(room("r1"));
    second.emit("destroyed");
    await waitFor(() => t.commands("leave").length === 2, "the leave when the window closed");

    // the backend decides a call's system by what its two requests say
    respond = (url, init) => {
      requests.push({ path: new URL(url).pathname, features: init.headers["X-Connect-Features"] });
      return json({});
    };
    const media = new MediaClient(new BaseClient("http://backend.invalid"));
    await media.initiateCall("token", "u2");
    await media.acceptCall("token", "c1", "u1");
    assert.deepEqual(requests.slice(-2), ["initiate", "accept"].map((name) => (
      { path: `/media/livekit/call/${name}`, features: `${CLIENT_FEATURES},ses-1` }
    )));

    const said = JSON.stringify([answers, first.got, second.got, t.events]);
    assert.ok(!said.includes("SECRET"), "a ticket reached the page");

    // off, and an older backend
    control = null;
    setVoiceEngine(null);
    requests.length = 0;
    respond = (url, init) => {
      const { pathname } = new URL(url);
      requests.push({ path: pathname, features: init.headers["X-Connect-Features"], body: JSON.parse(init.body) });
      return pathname === "/media/session" ? json({}, 404) : json(livekit);
    };
    assert.deepEqual(await ask("media-session", { room: room("r1") }), viaLiveKit);
    assert.deepEqual(await ask("media-session", { room: room("c1", "call") }), viaLiveKit);
    assert.deepEqual(requests.filter(({ path: at }) => at !== "/media/session").map(({ path: at, body }) => [at, body]), [
      ["/media/livekit/token", { room: "r1" }],
      ["/media/livekit/token", { room: "call_c1" }],
    ]);
    assert.ok(requests.every(({ features }) => features === CLIENT_FEATURES));
    const off = (await ask("voice-engine-attach")).data;
    assert.deepEqual([off.available, off.room], [false, null]);
    assert.equal((await ask("voice-engine-join", room("r1"))).error.code, "VOICE_ENGINE_UNAVAILABLE");
    assert.equal((await ask("voice-engine-leave")).ok, true);
  },

  "off, it changes nothing": async () => {
    const t = make("off");
    setVoiceEngine(null);
    assert.equal(getClientFeatures(), CLIENT_FEATURES);
    await waitForVoiceEngine();
    setVoiceEngine(t.engine); // made but never started
    assert.equal(getClientFeatures(), CLIENT_FEATURES);
    await waitForVoiceEngine();
    setVoiceEngine(null);
    assert.equal(t.starts().length, 0);
  },

  "an installed app starts the engine it came with": async () => {
    const { getVoiceControl, startVoiceEngine } = require(path.join(dist, "ses-engine/instance.js"));
    const platform = Object.getOwnPropertyDescriptor(process, "platform");
    const start = VoiceEngine.prototype.start;
    let started = 0;
    VoiceEngine.prototype.start = () => {
      started += 1;
    };
    Object.defineProperty(process, "platform", { ...platform, value: "win32" });
    process.resourcesPath = tmp;
    electron.app.isPackaged = true;
    try {
      startVoiceEngine(() => {});
      assert.equal(getVoiceControl(), null, "a build without an engine has nothing to start");
      fs.mkdirSync(path.join(tmp, "ses"));
      fs.writeFileSync(path.join(tmp, "ses", "ses-engine.exe"), "");
      startVoiceEngine(() => {});
      assert.ok(getVoiceControl(), "the engine is there and was left off");
      assert.equal(started, 1);
    } finally {
      VoiceEngine.prototype.start = start;
      Object.defineProperty(process, "platform", platform);
      electron.app.isPackaged = false;
      setVoiceEngine(null);
    }
  },

  "the protocol types match the engine's schema": async () => {
    compareProtocol({
      types: "src/shared/voice-engine-protocol.ts",
      schema: "src/shared/voice-engine-ipc.schema.json",
      command: "VoiceEngineCommand",
      event: "VoiceEngineEvent",
      version: "VOICE_ENGINE_PROTOCOL_VERSION",
    });
  },

  "no ticket was logged": async () => {
    assert.ok(logged.length > 0, "nothing was logged at all");
    assert.ok(!logged.some((line) => line.includes("SECRET")));
  },
};

const run = async () => {
  try {
    for (const [name, body] of Object.entries(cases)) {
      try {
        const note = await body();
        print(`  ok  ${name}${note ? ` (${note})` : ""}`);
      } catch (error) {
        print(`  FAIL  ${name}`);
        throw error;
      }
    }
    print("voice-engine self-check passed");
  } finally {
    await Promise.all(controls.map((control) => control.dispose()));
    fs.rmSync(tmp, { recursive: true, force: true });
  }
};

run().then(
  () => process.exit(0),
  (error) => {
    process.stderr.write(`${error.stack}\n`);
    process.exit(1);
  },
);
