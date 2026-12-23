#!/usr/bin/env node
// Self-check for the voice engine's supervisor (src/main/ses-engine/voice-engine.ts)
// with a fake engine, a node script that knows `ready` and leaves on stdin EOF.
//
//   - a killed engine is replaced and put back into its room, with a new ticket;
//   - the third crash in ten minutes is the last: `ses-1` is withdrawn before
//     the app is told to rejoin, and nothing is started again;
//   - entering a room waits for a starting engine, 2 s at most;
//   - quitting closes the engine and restarts nothing;
//   - leaving during a restart does not bring the room back;
//   - with no engine nothing is announced and nothing waits.
//
//   node scripts/check-voice-engine.cjs   (after build:main)
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");

const dist = path.join(__dirname, "..", "dist/main");
const { VoiceEngine, JOIN_WAIT_MS, setVoiceEngine, waitForVoiceEngine } = require(path.join(dist, "ses-engine/voice-engine.js"));
const { voiceEngineLink } = require(path.join(dist, "ses-engine/link.js"));
const { getClientFeatures } = require(path.join(dist, "clients/base-client.js"));
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

// argv: log file, ms before ready (-1: never), ms until it crashes by itself (0: never)
const FAKE_ENGINE = `
const fs = require("node:fs");
const [log, readyAfter, crashAfter] = [process.argv[2], Number(process.argv[3]), Number(process.argv[4])];
const note = (entry) => fs.appendFileSync(log, JSON.stringify({ pid: process.pid, ...entry }) + "\\n");
note({ start: true });
const ready = () => process.stdout.write(JSON.stringify({ type: "ready", protocol: 1 }) + "\\n");
if (readyAfter === 0) ready(); else if (readyAfter > 0) setTimeout(ready, readyAfter);
if (crashAfter > 0) setTimeout(() => process.exit(101), crashAfter);
require("node:readline").createInterface({ input: process.stdin })
  .on("line", (line) => note({ command: JSON.parse(line) }))
  .on("close", () => { note({ eof: true }); process.exit(0); });
`;
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "ct-voice-engine-"));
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

const engines = [];
const make = (name, { readyAfter = 0, crashAfter = 0, ...options } = {}) => {
  const file = path.join(tmp, `${name}.log`);
  const read = () => (fs.existsSync(file) ? fs.readFileSync(file, "utf8").split("\n").filter(Boolean).map(JSON.parse) : []);
  let tickets = 0;
  const link = {
    failing: false,
    joinCommand: async (roomId) => {
      if (link.failing) throw new Error("no ticket");
      return { type: "fakeJoin", roomId, ticket: `t${++tickets}` };
    },
    leaveCommand: (roomId) => ({ type: "fakeLeave", roomId }),
  };
  const engine = new VoiceEngine(link, {
    command: process.execPath,
    args: [fake, file, String(readyAfter), String(crashAfter)],
    logger: { info() {}, warn() {}, error() {} },
    readyTimeoutMs: WAIT_MS,
    ...options,
  });
  engines.push(engine);
  return {
    engine,
    link,
    starts: () => read().filter((entry) => entry.start),
    commands: () => read().filter((entry) => entry.command),
    entries: read,
  };
};

const cases = {
  "a killed engine goes back into its room": async () => {
    const { engine, starts, commands } = make("killed");
    engine.start();
    await engine.joinRoom("r1");
    await waitFor(() => commands().length === 1, "the first join");
    const first = commands()[0];
    const killedAt = Date.now();
    process.kill(first.pid);
    await waitFor(() => commands().length === 2, "the second join");
    const tookMs = Date.now() - killedAt;
    const second = commands()[1];
    assert.notEqual(second.pid, first.pid);
    assert.deepEqual([first, second].map((entry) => entry.command.ticket), ["t1", "t2"], "a used ticket was sent again");
    assert.equal(second.command.roomId, "r1");
    assert.equal(engine.isAvailable(), true, "one crash withdrew ses-1");
    assert.equal(starts().length, 2);
    await engine.leaveRoom();
    await waitFor(() => commands().length === 3, "the leave");
    process.kill(second.pid);
    await waitFor(() => starts().length === 3, "the third start");
    await sleep(300);
    assert.equal(commands().length, 3, "a room that was left came back after a crash");
    return `back in its room after ${tookMs} ms`;
  },

  "gives up on the third crash": async () => {
    const { engine, starts } = make("crashing", { crashAfter: 250 });
    setVoiceEngine(engine);
    const told = [];
    engine.onAvailabilityChange(() => told.push(`available ${engine.isAvailable()}`));
    engine.onRoomLost((roomId) => told.push(`lost ${roomId}, features ${getClientFeatures()}`));
    engine.start();
    assert.equal(getClientFeatures(), "guilds,staff-view,ses-1");
    await engine.joinRoom("r1");
    await waitFor(() => told.length >= 3, "giving up");
    assert.deepEqual(told, ["available true", "available false", "lost r1, features guilds,staff-view"]);
    assert.equal(starts().length, 3);
    engine.start();
    await assert.rejects(engine.joinRoom("r1"), /not available/);
    await sleep(300);
    assert.equal(starts().length, 3, "an engine that was given up started again");
    setVoiceEngine(null);
  },

  "a room it cannot re-enter is reported": async () => {
    const { engine, link, commands } = make("no-ticket");
    const lost = [];
    engine.onRoomLost((roomId) => lost.push(roomId));
    engine.start();
    await engine.joinRoom("r1");
    await waitFor(() => commands().length === 1, "the join");
    link.failing = true;
    process.kill(commands()[0].pid);
    await waitFor(() => lost.length === 1, "the lost room");
    assert.equal(engine.isAvailable(), true, "a refused ticket is not an engine failure");
    await assert.rejects(engine.joinRoom("r2"), /no ticket/);
    assert.deepEqual(lost, ["r1"], "a join that failed is the caller's to handle");
  },

  "a crash on the way in is not a failed join": async () => {
    const { engine, starts, commands } = make("early-crash", { readyAfter: 300 });
    engine.start();
    const joining = engine.joinRoom("r1");
    await waitFor(() => starts().length === 1, "the start");
    process.kill(starts()[0].pid);
    await joining;
    await waitFor(() => commands().length === 1, "the join by the second engine");
  },

  "entering waits for a slow start, but not for long": async () => {
    const slow = make("slow", { readyAfter: 400 });
    slow.engine.start();
    let settled = false;
    const waiting = slow.engine.waitUntilSettled(WAIT_MS).then(() => (settled = true));
    await waitFor(() => slow.starts().length === 1, "the slow start");
    assert.equal(settled, false, "did not wait for an engine that is still starting");
    const from = Date.now();
    await waiting;
    assert.ok(Date.now() - from < WAIT_MS / 2, "went on waiting after the engine was ready");

    const stuck = make("stuck", { readyAfter: -1, readyTimeoutMs: 60_000 });
    stuck.engine.start();
    const since = Date.now();
    await stuck.engine.waitUntilSettled();
    const gaveUpWaiting = Date.now() - since;
    assert.ok(gaveUpWaiting >= JOIN_WAIT_MS - 50 && gaveUpWaiting < JOIN_WAIT_MS + 2_000, `waited ${gaveUpWaiting} ms`);
    assert.equal(stuck.engine.isAvailable(), true, "a slow engine is not a failed one");
  },

  "quitting closes it": async () => {
    const { engine, starts, commands, entries } = make("quit");
    const told = [];
    engine.start();
    await engine.joinRoom("r1");
    await waitFor(() => commands().length === 1, "the join");
    engine.onAvailabilityChange(() => told.push("availability"));
    engine.onRoomLost(() => told.push("lost"));
    await engine.dispose();
    assert.ok(entries().some((entry) => entry.eof), "the engine was killed instead of closed");
    assert.equal(isAlive(starts()[0].pid), false);
    await sleep(300);
    engine.start();
    assert.equal(starts().length, 1, "it started again after quit");
    assert.deepEqual(told, [], "quitting looked like a failure");
  },

  "off, it changes nothing": async () => {
    const { engine, starts } = make("off");
    setVoiceEngine(null);
    assert.equal(getClientFeatures(), "guilds,staff-view");
    await waitForVoiceEngine();
    setVoiceEngine(engine); // made but never started
    assert.equal(getClientFeatures(), "guilds,staff-view");
    await waitForVoiceEngine();
    setVoiceEngine(null);
    assert.equal(starts().length, 0);
    // Goes away with the change that gives the engine its room commands.
    assert.equal(voiceEngineLink, null);
  },
};

const run = async () => {
  try {
    for (const [name, body] of Object.entries(cases)) {
      const note = await body();
      console.log(`  ok  ${name}${note ? ` (${note})` : ""}`);
    }
    console.log("voice-engine self-check passed");
  } finally {
    await Promise.all(engines.map((engine) => engine.dispose()));
    fs.rmSync(tmp, { recursive: true, force: true });
  }
};

run().then(
  () => process.exit(0),
  (error) => {
    console.error(error);
    process.exit(1);
  },
);
