#!/usr/bin/env node

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { pathToFileURL } = require("node:url");

const projectRoot = path.join(__dirname, "..");

async function main() {
  const { build } = await import("vite");

  const cacheRoot = path.join(projectRoot, "node_modules", ".cache");
  fs.mkdirSync(cacheRoot, { recursive: true });
  const outDir = fs.mkdtempSync(path.join(cacheRoot, "ct-backend-recovery-"));

  await build({
    root: projectRoot,
    logLevel: "error",
    configFile: false,
    build: {
      outDir,
      emptyOutDir: true,
      ssr: true,
      lib: {
        entry: path.join(
          projectRoot,
          "src/renderer/src/features/workspace/hooks/core/backend-recovery.ts",
        ),
        formats: ["es"],
        fileName: () => "backend-recovery.mjs",
      },
    },
  });

  const { createRecoveryTracker, RECOVERY_COOLDOWN_MS, isRecoveredBy } = await import(
    pathToFileURL(path.join(outDir, "backend-recovery.mjs")).href
  );

  {
    const tracker = createRecoveryTracker();
    assert.equal(
      tracker.observe("connected", 1_000),
      false,
      "a first connect refetched everything -- the data had just been fetched",
    );
  }

  {
    const tracker = createRecoveryTracker();
    assert.equal(tracker.observe("connected", 0), false);
    assert.equal(tracker.observe("closed", 1_000), false, "a drop refetches nothing on its own");
    assert.equal(
      tracker.observe("connected", 2_000),
      true,
      "a socket that came back after dropping did not refresh anything",
    );
  }

  {
    const tracker = createRecoveryTracker();
    tracker.observe("closed", 0);
    assert.equal(tracker.observe("connected", 100), true);

    tracker.observe("closed", 200);
    assert.equal(
      tracker.observe("connected", 300),
      false,
      "three sockets coming back together refetched everything three times",
    );

    tracker.observe("closed", 10_000);
    assert.equal(
      tracker.observe("connected", 10_100),
      true,
      "a later outage was swallowed by the cooldown of the one before it",
    );
  }

  {
    const tracker = createRecoveryTracker();
    tracker.observe("closed", 0);
    assert.equal(tracker.observe("connected", 100), true);
    assert.equal(
      tracker.observe("connected", 20_000),
      false,
      "a reconnect with no drop before it refetched everything",
    );
  }

  {
    const tracker = createRecoveryTracker();
    tracker.observe("closed", 0);
    tracker.observe("closed", 10);
    tracker.observe("closed", 20);
    assert.equal(
      tracker.observe("connected", 30),
      true,
      "several sockets dropping is still one outage",
    );
  }

  // A reconnect refreshes what its own stream feeds, and nothing else.
  assert.equal(isRecoveredBy("lobby", ["lobby-state", "main-lobby"]), true);
  assert.equal(isRecoveredBy("users", ["friends"]), true);
  assert.equal(isRecoveredBy("dm", ["direct-message-preview", "u1"]), true);
  assert.equal(isRecoveredBy("lobby", ["direct-messages", "u1"]), false, "the lobby stream refreshed the DMs");
  for (const stream of ["lobby", "users", "dm"]) {
    assert.equal(isRecoveredBy(stream, ["auth-session"]), false, `${stream} refetched the session`);
    assert.equal(isRecoveredBy(stream, ["free-games"]), false, `${stream} refetched an unrelated list`);
  }

  assert.ok(
    RECOVERY_COOLDOWN_MS >= 1_000,
    "the cooldown has to outlast a reconnect storm, not a single frame",
  );

  // The one reconnect schedule the three stream hooks share (stream-reconnect.ts).
  await build({
    root: projectRoot,
    logLevel: "error",
    configFile: false,
    build: {
      outDir,
      emptyOutDir: false,
      ssr: true,
      lib: {
        entry: path.join(
          projectRoot,
          "src/renderer/src/features/workspace/hooks/core/stream-reconnect.ts",
        ),
        formats: ["es"],
        fileName: () => "stream-reconnect.mjs",
      },
    },
  });

  const { createStreamReconnect, reconnectDelayMs, RECONNECT_JITTER_MAX_MS } = await import(
    pathToFileURL(path.join(outDir, "stream-reconnect.mjs")).href
  );

  // The backoff each hook used to compute for itself: 1 s doubling to a 10 s
  // cap (exponent 5), plus the jitter; a server restart waits the jitter only.
  assert.equal(reconnectDelayMs(0, () => 0), 1_000);
  assert.equal(reconnectDelayMs(1, () => 0), 2_000);
  assert.equal(reconnectDelayMs(3, () => 0), 8_000);
  assert.equal(reconnectDelayMs(9, () => 0), 10_000);
  assert.equal(reconnectDelayMs(4, () => 0, true), 0, "1012 waited out the backoff");
  assert.ok(reconnectDelayMs(0, () => 0.999) < 1_000 + RECONNECT_JITTER_MAX_MS);

  const flush = () => new Promise((resolve) => setImmediate(resolve));
  const harness = () => {
    const timers = new Map();
    let nextTimer = 1;
    const state = { online: true, handlers: null, watching: false };
    const hub = createStreamReconnect({
      setTimeout: (callback, delayMs) => {
        const id = nextTimer++;
        timers.set(id, { callback, delayMs });
        return id;
      },
      clearTimeout: (id) => timers.delete(id),
      isOnline: () => state.online,
      random: () => 0,
      watch: (handlers) => {
        state.handlers = handlers;
        state.watching = true;
        return () => {
          state.watching = false;
        };
      },
    });
    const fire = async () => {
      assert.equal(timers.size, 1, `expected one pending reconnect, found ${timers.size}`);
      const [[id, timer]] = [...timers];
      timers.delete(id);
      timer.callback();
      await flush();
      return timer.delayMs;
    };
    return { hub, timers, state, fire };
  };

  {
    const { hub, timers, state, fire } = harness();
    const calls = { lobby: 0, users: 0, dm: 0 };
    let result = true;
    const start = (stream) => async () => {
      calls[stream] += 1;
      return result;
    };
    const statuses = [];
    hub.onStatus((status) => statuses.push(status));
    const off = ["lobby", "users", "dm"].map((stream) => hub.register(stream, start(stream)));
    assert.ok(state.watching, "nothing listens for the network coming back");
    assert.equal(await fire(), 0, "the first start waited");
    assert.deepEqual(calls, { lobby: 1, users: 1, dm: 1 }, "the first round did not start every stream once");
    hub.connected();
    hub.connected();
    assert.deepEqual(statuses, ["connected"]);

    // A drop reaches all three streams; it is one reconnect, not three.
    hub.dropped(1006);
    hub.dropped(1006);
    hub.dropped(1006);
    assert.deepEqual(statuses, ["connected", "closed"], "three streams dropping was announced three times");
    result = false;
    assert.equal(await fire(), 1_000);
    assert.deepEqual(calls, { lobby: 2, users: 2, dm: 2 }, "a drop did not start each stream exactly once");
    assert.equal(await fire(), 2_000, "a failed round did not back off");
    assert.equal(await fire(), 4_000);

    // Offline: wait again without trying.
    state.online = false;
    assert.equal(await fire(), 8_000);
    assert.deepEqual(calls, { lobby: 4, users: 4, dm: 4 }, "a start went out while offline");
    state.online = true;

    // The network coming back retries at once, from the first step.
    state.handlers.networkBack();
    assert.equal(await fire(), 0, "network back waited out the backoff");
    result = true;
    hub.dropped(1006);
    assert.equal(await fire(), 2_000);
    assert.equal(timers.size, 0);
    hub.connected();
    assert.deepEqual(statuses, ["connected", "closed", "connected"]);

    // A deploy (1012) reconnects at once, jitter only, and resets the backoff.
    hub.dropped(1012);
    assert.equal(await fire(), 0, "a server restart waited out the backoff");
    hub.connected();
    hub.dropped(1006);
    assert.equal(timers.size, 1);
    hub.connected();
    assert.equal(timers.size, 0, "connected left a reconnect pending");

    // Waking from sleep redials only a socket that is not up.
    state.handlers.resumed();
    assert.equal(timers.size, 0, "resume redialled a live socket");

    for (const unregister of off) unregister();
    assert.equal(state.watching, false, "the network listener outlived the streams");
    hub.dropped(1006);
    assert.equal(timers.size, 0, "a reconnect was scheduled with no stream left");
  }

  {
    // A start that is out holds further requests; the round reschedules itself.
    const { hub, timers, fire } = harness();
    let release;
    hub.register("lobby", () => new Promise((resolve) => { release = resolve; }));
    await fire();
    hub.dropped(1006);
    hub.retry();
    assert.equal(timers.size, 0, "a reconnect was scheduled on top of a start in flight");
    release(false);
    await flush();
    assert.equal(timers.size, 1, "a failed round did not reschedule");
  }

  fs.rmSync(outDir, { recursive: true, force: true });
  console.log("backend-recovery self-check passed (first connect, drop, storm, later outage, per-stream refresh, one reconnect schedule)");
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
