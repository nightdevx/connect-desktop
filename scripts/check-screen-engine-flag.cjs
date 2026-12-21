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
//     a backend's free-text reason becomes a fixed code, and a build without
//     the engine's exe says engine-missing;
//   - the probe's own command is not counted as engine use, anybody else's
//     (a renderer probe included) is;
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
      backends: [
        { backend: "nvenc", available: true, caps: { av1: false }, reason: null },
        { backend: "vpl", available: false, caps: null, reason: "not implemented yet" },
        { backend: "mf", available: false, caps: null, reason: "0x887A0005 at C:\\Users\\alice\\driver.dll" },
      ],
    },
  ],
  software: { backend: "software", available: true, caps: null, reason: null },
  error: null,
};

// mode: "ok" | "error" | "silent" | "start-fails" | "start-fails-path" |
// "start-unhealthy" | "send-fails" | "gated" (the probe answers on release()).
const SPAWN_ERROR = "spawn C:\\Users\\alice\\AppData\\Local\\Programs\\Connect\\ekran-engine.exe ENOENT";
const fakeEngine = (mode, initialHealth = "stopped") => {
  const eventListeners = new Set();
  const healthListeners = new Set();
  const engine = {
    health: initialHealth,
    sent: [],
    counted: 0,
    get commandsSent() {
      return engine.counted;
    },
    getHealth: () => engine.health,
    ensureStarted: async () => {
      if (mode === "start-fails") throw new Error("screen engine exited before ready");
      if (mode === "start-fails-path") throw new Error(SPAWN_ERROR);
      if (mode === "start-unhealthy") {
        engine.setHealth("unhealthy");
        throw new Error("cannot run, not restarting");
      }
      if (engine.health === "stopped") engine.setHealth("ready");
      return { type: "ready", version: "0", protocol: 1, pid: 1 };
    },
    send: async (command, options = {}) => {
      engine.sent.push(command);
      if (options.counted !== false) engine.counted += 1;
      if (mode === "send-fails") throw new Error("screen engine exited");
      if (command.type === "probe" && mode !== "silent") {
        const caps = mode === "error" ? { ...PROBE_CAPS, error: "no d3d11 device C:\\Users\\alice" } : PROBE_CAPS;
        const answer = () => {
          for (const listener of [...eventListeners]) listener({ type: "probeResult", id: command.id, caps });
        };
        if (mode === "gated") engine.release = answer;
        else queueMicrotask(answer);
      }
    },
    release: () => undefined,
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
    platform: () => "win32",
    logger: quiet,
    probeTimeoutMs: 50,
    ...extra,
  });
  return { feature, state };
};

const until = async (condition, what, timeoutMs = 2000) => {
  const deadline = Date.now() + timeoutMs;
  while (!condition()) {
    if (Date.now() > deadline) assert.fail(`timed out waiting for ${what}`);
    await sleep(5);
  }
};

const WATCH_PAYLOAD = {
  shareId: "s1",
  ticket: "t",
  controlUrl: "ws://example.invalid/ctl",
  decode: [{ codec: "h264", hw: true, maxW: 3840, maxH: 2160, maxFps: 60 }],
  viewport: { w: 1280, h: 720, dpr: 1.5, fullscreen: false, pip: false, refreshHz: 60 },
};

// The screen engine IPC handlers over this fake engine.
const loadHandlers = (_channel, engine) => {
  const invoke = loadBuilt("dist/main/ipc/handlers/screen-engine-handlers.js", "registerScreenEngineHandlers", {
    getEngine: () => engine,
    isFeatureEnabled: () => true,
    windowsBuild: () => 22631,
    requestTicket: async () => ({ ticket: WATCH_PAYLOAD.ticket, controlUrl: WATCH_PAYLOAD.controlUrl, expiresAt: "x", shareId: WATCH_PAYLOAD.shareId }),
  });
  return { invoke };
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
      assert.equal(engine.commandsSent, 0, "the feature's own probe counted as engine use");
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
    const REASONS = {
      error: "engine-error",
      silent: "timeout",
      "start-fails": "start-failed",
      "start-fails-path": "start-failed",
      "start-unhealthy": "unhealthy",
      "send-fails": "send-failed",
    };
    for (const [mode, reason] of Object.entries(REASONS)) {
      const engine = fakeEngine(mode);
      const lines = [];
      const { feature, state } = makeFeature(engine, 22631, {
        logger: { ...quiet, warn: (...args) => lines.push(args.join(" ")) },
      });
      let flips = 0;
      feature.onChange(() => (flips += 1));
      await feature.probe();
      assert.equal(flips, 0, `${mode}: a failed probe told the sockets to reconnect`);
      const caps = feature.diagnosticsCaps();
      assert.equal(caps.error, reason, `${mode}: wrong reason code`);
      // Only the fixed code is uploaded; the full message stays in the local log.
      assert.ok(!/alice|Users|AppData|ENOENT|d3d11/.test(JSON.stringify(caps)), `${mode}: a path or message reached the caps`);
      assert.ok(lines.some((line) => line.includes(reason)), `${mode}: nothing logged locally`);
      if (mode === "start-fails-path") {
        assert.ok(lines.some((line) => line.includes("alice")), "the local log lost the full spawn message");
      }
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

    // Off Windows: no engine start, and the reason is the OS, not "build 0".
    {
      const engine = fakeEngine("ok");
      const lines = [];
      const { feature } = makeFeature(engine, 0, {
        platform: () => "darwin",
        logger: { ...quiet, warn: (...args) => lines.push(args.join(" ")) },
      });
      await feature.probe();
      assert.equal(feature.features(BASE), BASE);
      assert.equal(engine.sent.length, 0);
      assert.equal(feature.diagnosticsCaps().error, "unsupported-os");
      assert.ok(!lines.some((line) => /build 0/.test(line)), "off Windows the log blames build 0");
    }

    // A share or watch started during the probe keeps the engine alive: the probe
    // does not close it. Driven through the real IPC handler with this fake engine.
    {
      const engine = fakeEngine("gated");
      const { feature, state } = makeFeature(engine, 22631);
      const { invoke } = loadHandlers("desktop:screen-engine-watch", engine);
      const probing = feature.probe();
      await until(() => engine.release !== undefined && engine.sent.some((c) => c.type === "probe"), "the probe command");
      // Main takes only a watch whose ticket it fetched.
      const ticket = await invoke("desktop:screen-engine-ticket", { kind: "watch", room: { kind: "lobby", id: "l1" }, shareId: "s1" });
      assert.equal(ticket.ok, true, JSON.stringify(ticket));
      const answer = await invoke("desktop:screen-engine-watch", WATCH_PAYLOAD);
      assert.equal(answer.ok, true, JSON.stringify(answer));
      assert.ok(engine.sent.some((c) => c.type === "watch"), "the watch did not reach the engine");
      engine.release();
      await probing;
      assert.equal(feature.features(BASE), `${BASE},${EKRAN_FEATURE}`, "the probe result was lost");
      assert.equal(state.disposed, 0, "the probe closed an engine a watch was using");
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
      // free-text backend reasons are fixed codes on the wire
      assert.deepEqual(
        caps.adapters[0].backends.map((b) => b.reason),
        [null, "not-implemented", "unavailable"],
      );
      assert.equal(caps.software.reason, null);
      const wire = JSON.stringify(caps);
      assert.ok(!/alice|0x887A|driver\.dll|implemented yet/.test(wire), "an engine reason text reached the diagnostics");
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
      assert.equal(caps.error, "engine-error");
      assert.deepEqual(caps.adapters, []);
    }
    // a build without the engine's exe: its own code, and nothing is started
    {
      const engine = fakeEngine("ok");
      const { feature } = makeFeature(engine, 22631, { engineInstalled: () => false });
      await feature.probe();
      assert.equal(feature.diagnosticsCaps().error, "engine-missing");
      assert.equal(engine.sent.length, 0);
    }
    {
      const { feature } = makeFeature(fakeEngine("ok"), 18363);
      await feature.probe();
      const caps = feature.diagnosticsCaps();
      assert.equal(caps.enabled, false);
      assert.equal(caps.error, "unsupported-os");
    }
  },
};

// A built handler module, loaded with an electron that answers every call with
// nothing; `register` is the name of its export that registers the channels.
// One fake electron for every load: modules are cached, and the handle() helper
// keeps the ipcMain of the first load it saw. Registering the same channel again
// replaces the listener, so each test registers its own engine.
const handlers = new Map();
const loadBuilt = (relativePath, registerName, ...registerArgs) => {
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
    require(path.join(__dirname, "..", relativePath))[registerName](...registerArgs);
  } finally {
    Module._load = originalLoad;
  }
  return (channel, payload) => {
    const listener = handlers.get(channel);
    assert.ok(listener, `${channel} was not registered`);
    const page = { isDestroyed: () => false, send: () => undefined, on: () => undefined, off: () => undefined };
    return listener({ sender: page, senderFrame: { url: "file:///app/index.html" } }, payload);
  };
};

const loadDiagnosticsContextHandler = () => {
  const invoke = loadBuilt("dist/main/ipc/handlers/media-diagnostics-handlers.js", "registerMediaDiagnosticsHandlers");
  return () => invoke("desktop:media-diagnostics-context");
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
