#!/usr/bin/env node
// Self-check for the `ekran-share` client feature (src/main/ekran-engine/feature.ts).
//
//   - adds ekran-share only when engine healthy and windows ok: the token is
//     missing before the probe, after a failed, timed-out or error-carrying
//     probe, on Windows older than build 19041 (the engine is not even
//     started there), and while the engine is unhealthy; it is present after
//     a clean probe on a new enough build, comes back when the engine
//     recovers, and onChange fires for each flip. The probe closes an engine
//     it started and leaves one that was already running;
//   - probe result attached to diagnostics: the media diagnostics get the
//     probe's adapters without LUID and name, and the reason when it failed;
//   - media diagnostics context carries ekranCaps: the built
//     desktop:media-diagnostics-context handler (fake electron) answers with
//     the registered feature's caps, a null before the probe, never undefined.
//
// A fake engine stands in for the manager: nothing is spawned or captured.
//
//   node scripts/check-screen-engine-flag.cjs   (after build:main)
const assert = require("node:assert/strict");
const Module = require("node:module");
const path = require("node:path");

const {
  EKRAN_FEATURE,
  MIN_WINDOWS_BUILD,
  ScreenFeature,
  parseWindowsBuild,
  screenDiagnosticsCaps,
  setScreenFeature,
  withScreenFeature,
} = require(path.join(__dirname, "..", "dist/main/ekran-engine/feature.js"));

const BASE = "guilds,staff-view";
const quiet = { info: () => undefined, warn: () => undefined, error: () => undefined };
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

const PROBE_CAPS = {
  adapters: [
    {
      luid: "00000000000a1b2c",
      vendor: "nvidia",
      vendorId: 0x10de,
      deviceId: 0x2520,
      name: "NVIDIA GeForce RTX 3060 Laptop GPU",
      driverVersion: "570.1",
      isSoftware: false,
      backends: [{ backend: "nvenc", available: true, caps: { av1: false }, reason: null }],
    },
  ],
  software: { backend: "software", available: true, caps: null, reason: null },
  error: null,
};

// mode: "ok" | "error" | "silent" | "start-fails" | "send-fails"
const fakeEngine = (mode, initialHealth = "stopped") => {
  const eventListeners = new Set();
  const healthListeners = new Set();
  const engine = {
    health: initialHealth,
    sent: [],
    getHealth: () => engine.health,
    ensureStarted: async () => {
      if (mode === "start-fails") throw new Error("screen engine exited before ready");
      if (engine.health === "stopped") engine.setHealth("ready");
      return { type: "ready", version: "0", protocol: 1, pid: 1 };
    },
    send: async (command) => {
      engine.sent.push(command);
      if (mode === "send-fails") throw new Error("screen engine exited");
      if (command.type === "probe" && mode !== "silent") {
        const caps = mode === "error" ? { ...PROBE_CAPS, error: "no d3d11 device" } : PROBE_CAPS;
        queueMicrotask(() => {
          for (const listener of [...eventListeners]) listener({ type: "probeResult", id: command.id, caps });
        });
      }
    },
    onEvent: (listener) => (eventListeners.add(listener), () => eventListeners.delete(listener)),
    onHealth: (listener) => (healthListeners.add(listener), () => healthListeners.delete(listener)),
    setHealth: (health) => {
      engine.health = health;
      for (const listener of [...healthListeners]) listener(health);
    },
    listenerCount: () => eventListeners.size,
  };
  return engine;
};

const makeFeature = (engine, build, extra = {}) => {
  const state = { disposed: 0 };
  const feature = new ScreenFeature({
    getEngine: () => engine,
    disposeEngine: async () => {
      state.disposed += 1;
      engine?.setHealth("stopped");
    },
    windowsBuild: () => build,
    logger: quiet,
    probeTimeoutMs: 50,
    ...extra,
  });
  return { feature, state };
};

const tests = {
  "adds ekran-share only when engine healthy and windows ok": async () => {
    assert.equal(parseWindowsBuild("10.0.19045"), 19045);
    assert.equal(parseWindowsBuild("10.0.26300"), 26300);
    assert.equal(parseWindowsBuild("garbage"), 0);
    assert.equal(MIN_WINDOWS_BUILD, 19041);

    // Before the probe: not there.
    {
      const { feature } = makeFeature(fakeEngine("ok"), 22631);
      assert.equal(feature.features(BASE), BASE);
    }

    // Clean probe on a new enough build: there, and the engine we started is closed.
    {
      const engine = fakeEngine("ok");
      const { feature, state } = makeFeature(engine, 19041);
      let flips = 0;
      feature.onChange(() => (flips += 1));
      await feature.probe();
      assert.equal(feature.features(BASE), `${BASE},${EKRAN_FEATURE}`);
      assert.deepEqual(engine.sent.map((c) => c.type), ["probe"]);
      assert.equal(state.disposed, 1, "the engine the probe started was not closed");
      assert.equal(engine.listenerCount(), 0, "the probe left an event listener behind");
      assert.equal(flips, 1);
      await feature.probe();
      assert.equal(engine.sent.length, 1, "a second probe() asked the engine again");

      // Later unhealthy: dropped; recovered: back. Closing it (stopped) changes nothing.
      engine.setHealth("unhealthy");
      assert.equal(feature.features(BASE), BASE);
      engine.setHealth("restarting");
      assert.equal(feature.features(BASE), BASE);
      engine.setHealth("ready");
      assert.equal(feature.features(BASE), `${BASE},${EKRAN_FEATURE}`);
      engine.setHealth("stopped");
      assert.equal(feature.features(BASE), `${BASE},${EKRAN_FEATURE}`);
      assert.equal(flips, 3, "onChange did not fire once per flip");
    }

    // Windows older than 19041: no token, and the engine is never started.
    {
      const engine = fakeEngine("ok");
      const { feature } = makeFeature(engine, 19040);
      await feature.probe();
      assert.equal(feature.features(BASE), BASE);
      assert.equal(engine.sent.length, 0);
    }

    // A probe that failed in any way: no token.
    for (const mode of ["error", "silent", "start-fails", "send-fails"]) {
      const engine = fakeEngine(mode);
      const { feature, state } = makeFeature(engine, 22631);
      let flips = 0;
      feature.onChange(() => (flips += 1));
      await feature.probe();
      assert.equal(flips, 0, `${mode}: a failed probe told the sockets to reconnect`);
      assert.equal(feature.features(BASE), BASE, `${mode}: token present after a failed probe`);
      assert.equal(state.disposed, 1, `${mode}: engine left running`);
      assert.equal(engine.listenerCount(), 0, `${mode}: listener left behind`);
    }

    // No engine on this system.
    {
      const { feature } = makeFeature(null, 22631);
      await feature.probe();
      assert.equal(feature.features(BASE), BASE);
    }

    // An engine somebody else already runs is not closed by the probe.
    {
      const engine = fakeEngine("ok", "ready");
      const { feature, state } = makeFeature(engine, 22631);
      await feature.probe();
      assert.equal(feature.features(BASE), `${BASE},${EKRAN_FEATURE}`);
      assert.equal(state.disposed, 0);
    }

    // The registered feature is what the request code reads.
    {
      assert.equal(withScreenFeature(BASE), BASE, "nothing registered yet must add nothing");
      const { feature } = makeFeature(fakeEngine("ok"), 22631);
      setScreenFeature(feature);
      await feature.probe();
      assert.equal(withScreenFeature(BASE), `${BASE},${EKRAN_FEATURE}`);
      setScreenFeature(null);
    }
  },

  "probe result attached to diagnostics": async () => {
    {
      const { feature } = makeFeature(fakeEngine("ok"), 22631);
      assert.equal(feature.diagnosticsCaps(), null, "caps before the probe ran");
      await feature.probe();
      const caps = feature.diagnosticsCaps();
      assert.equal(caps.enabled, true);
      assert.equal(caps.error, null);
      assert.equal(caps.windowsBuild, 22631);
      assert.equal(caps.adapters.length, 1);
      assert.equal(caps.adapters[0].vendorId, 0x10de);
      assert.equal(caps.adapters[0].backends[0].backend, "nvenc");
      assert.equal(caps.software.backend, "software");
      const wire = JSON.stringify(caps);
      assert.ok(!wire.includes("luid") && !wire.includes("RTX 3060"), "adapter LUID or name reached the diagnostics");
      setScreenFeature(feature);
      assert.deepEqual(screenDiagnosticsCaps(), caps);
      setScreenFeature(null);
      assert.equal(screenDiagnosticsCaps(), null);
    }
    {
      const { feature } = makeFeature(fakeEngine("error"), 22631);
      await feature.probe();
      const caps = feature.diagnosticsCaps();
      assert.equal(caps.enabled, false);
      assert.match(caps.error, /no d3d11 device/);
      assert.deepEqual(caps.adapters, []);
    }
    {
      const { feature } = makeFeature(fakeEngine("ok"), 18363);
      await feature.probe();
      const caps = feature.diagnosticsCaps();
      assert.equal(caps.enabled, false);
      assert.match(caps.error, /19041/);
    }
  },
};

// The built handler, with an electron that answers every call with nothing.
const loadDiagnosticsContextHandler = () => {
  const handlers = new Map();
  const fakeElectron = {
    ipcMain: { handle: (channel, listener) => handlers.set(channel, listener), on: () => undefined },
    app: {
      getVersion: () => "0.0.0",
      getGPUFeatureStatus: () => ({}),
      getGPUInfo: async () => ({ gpuDevice: [] }),
      getPath: () => process.cwd(),
      isPackaged: false,
      getAppPath: () => process.cwd(),
      on: () => undefined,
      whenReady: () => new Promise(() => undefined),
    },
    BrowserWindow: { getAllWindows: () => [], fromWebContents: () => null },
    dialog: {},
    net: {},
  };
  const originalLoad = Module._load;
  Module._load = function (request, ...rest) {
    return request === "electron" ? fakeElectron : originalLoad.call(this, request, ...rest);
  };
  try {
    const { registerMediaDiagnosticsHandlers } = require(
      path.join(__dirname, "..", "dist/main/ipc/handlers/media-diagnostics-handlers.js"),
    );
    registerMediaDiagnosticsHandlers();
  } finally {
    Module._load = originalLoad;
  }
  const listener = handlers.get("desktop:media-diagnostics-context");
  assert.ok(listener, "the context handler was not registered");
  return () => listener({ senderFrame: { url: "file:///app/index.html" } });
};

tests["media diagnostics context carries ekranCaps"] = async () => {
  const ask = loadDiagnosticsContextHandler();
  setScreenFeature(null);
  let answer = await ask();
  assert.equal(answer.ok, true, JSON.stringify(answer));
  assert.ok("ekranCaps" in answer.data && answer.data.ekranCaps === null, "ekranCaps is not null before the probe");

  const { feature } = makeFeature(fakeEngine("ok"), 22631);
  setScreenFeature(feature);
  await feature.probe();
  answer = await ask();
  assert.notEqual(answer.data.ekranCaps, undefined, "ekranCaps missing from the context answer");
  assert.equal(answer.data.ekranCaps.enabled, true);
  assert.equal(answer.data.ekranCaps.adapters[0].vendorId, 0x10de);
  setScreenFeature(null);
};

(async () => {
  for (const [name, run] of Object.entries(tests)) {
    await run();
    console.log(`  ok  ${name}`);
  }
  await sleep(0);
  console.log("screen-engine-flag self-check passed");
})().catch((error) => {
  console.error(error);
  process.exit(1);
});
