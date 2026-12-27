#!/usr/bin/env node
// Self-check for the share routing: whether a share goes over the own screen
// system (ekran, the bundled engine) or over LiveKit as before.
//
//   - routes to ekran when all conditions hold: the engine is not unhealthy,
//     this client says ekran-share, the ticket came back; the share then uses
//     the backend's shareId and the source main mapped. Main's ticket handler
//     adds osBuild, never sends a shareId for a publish and checks the answer;
//   - falls back on 403: a refused ticket (and a flag that is off, an unhealthy
//     engine, an answer with a plain ws: control URL in a packaged build) is
//     LiveKit, silently;
//   - sends os build: the ticket request carries the OS build main read
//     (Windows 10 and 11 alike; the backend decides allowWindows10 and the
//     user list), never one the page made;
//   - below 19041 uses livekit: main refuses without asking the backend;
//   - dm falls back when peer lacks feature: in a 1:1 call the other side has
//     to advertise it, and without the frame key the share stays on LiveKit;
//   - maps source id to monitor and window: Electron's picker ids become the
//     engine's source (display_id to the monitor's physical rect, window to
//     its HWND);
//   - falls back when the engine share never goes live: an ended state, a
//     refused command or a timeout before `live` is false, and a timed-out
//     share is stopped;
//   - own share comes back after engine crash: health restarting then an
//     internal end starts it again once with the same source and settings
//     under the new ticket's id; a failed restart ends it;
//   - menu change restarts the own share live first: the new share goes live
//     before the old one stops; one that does not go live keeps the old;
//   - engine service calls never throw: a rejected invoke is a typed failure;
//   - call attributes: with the flag off no setAttributes is ever sent; a
//     re-created session's call room still gets ct.ekran at connect; a flag
//     flip reaches a call room that is up, with no health event, and a key is
//     withdrawn only where it was sent;
//   - preview uses existing endpoint: the engine's preview JPEG of the own
//     room share goes out through the LiveKit share's preview call, in the
//     shape main's stream-preview validator takes, with the same
//     unchanged-frame rule; other shares and call rooms post nothing;
//   - dm share key never leaves client: the call's frame key reaches the
//     engine's startShare, but no ticket request, backend request, log line
//     or error answer carries it.
//
// Main's half runs from the tsc build with a fake electron; the renderer's
// half is built with Vite, as the other renderer checks do.
//
//   node scripts/check-screen-share-route.cjs   (after build:main)
const assert = require("node:assert/strict");
const fs = require("node:fs");
const Module = require("node:module");
const os = require("node:os");
const path = require("node:path");
const { pathToFileURL } = require("node:url");

const projectRoot = path.join(__dirname, "..");

// --- main: the ticket handler over a fake electron ---------------------------
const handlers = new Map();
const fakeElectron = {
  ipcMain: {
    handle: (channel, listener) => handlers.set(channel, listener),
    removeHandler: (channel) => handlers.delete(channel),
    on: () => undefined,
    removeAllListeners: () => undefined,
  },
  app: { isPackaged: false, getAppPath: () => projectRoot, getPath: () => projectRoot, getVersion: () => "0.0.0" },
  BrowserWindow: { getAllWindows: () => [], fromWebContents: () => null },
};
const originalLoad = Module._load;
Module._load = function (request, ...rest) {
  return request === "electron" ? fakeElectron : originalLoad.call(this, request, ...rest);
};
const { registerScreenEngineHandlers } = require(path.join(projectRoot, "dist/main/ipc/handlers/screen-engine-handlers.js"));
const { parseWindowsBuild } = require(path.join(projectRoot, "dist/main/ekran-engine/feature.js"));
const { toShareSource } = require(path.join(projectRoot, "dist/shared/screen-engine-source.js"));
const { DesktopApiError } = require(path.join(projectRoot, "dist/main/clients/base-client.js"));
const { streamPreviewPutSchema } = require(path.join(projectRoot, "dist/main/ipc/validators.js"));

const page = { isDestroyed: () => false, send: () => undefined, on: () => undefined, off: () => undefined };
const invoke = (channel, payload) => handlers.get(channel)({ sender: page, senderFrame: { url: "file:///app/index.html" } }, payload);

const DISPLAYS = [
  { id: "2528732444", rect: { x: 0, y: 0, w: 2560, h: 1440 } },
  { id: "2779098405", rect: { x: 2560, y: -200, w: 3840, h: 2160 } },
];
const ANSWER = {
  ticket: "SECRET-TICKET",
  controlUrl: "wss://example.invalid/ctl",
  expiresAt: "2026-12-19T12:00:00Z",
  shareId: "s_backend",
};

const mainHarness = (overrides = {}) => {
  const state = { requests: [], health: "stopped", enabled: true };
  const engine = {
    getHealth: () => state.health,
    send: async () => undefined,
    onEvent: () => () => undefined,
    onHealth: () => () => undefined,
  };
  registerScreenEngineHandlers({
    getEngine: () => engine,
    isFeatureEnabled: () => state.enabled,
    windowsBuild: () => 22631,
    displays: () => DISPLAYS,
    requestTicket: async (body) => {
      state.requests.push(body);
      return { ...ANSWER };
    },
    ...overrides,
  });
  return state;
};

const PUBLISH = { kind: "publish", room: { kind: "lobby", id: "night" }, source: { id: "screen:1:0", displayId: "2779098405" } };

// --- renderer: routing and engine service, built with Vite -------------------
const buildRenderer = async () => {
  const { build } = await import("vite");
  const cacheRoot = path.join(projectRoot, "node_modules", ".cache");
  fs.mkdirSync(cacheRoot, { recursive: true });
  const outDir = fs.mkdtempSync(path.join(cacheRoot, "ct-screen-share-route-"));
  const featureDir = path.join(projectRoot, "src/renderer/src/features/screen-share");
  const streamDir = path.join(projectRoot, "src/renderer/src/features/livekit/services/stream");
  const mediaHooksDir = path.join(projectRoot, "src/renderer/src/features/workspace/hooks/media");
  try {
    await build({
      root: projectRoot,
      logLevel: "error",
      configFile: false,
      resolve: { alias: { "@shared": path.join(projectRoot, "src/shared") } },
      build: {
        outDir,
        emptyOutDir: true,
        ssr: true,
        lib: {
          entry: {
            routing: path.join(featureDir, "provider-routing.ts"),
            service: path.join(featureDir, "engine-service.ts"),
            attributes: path.join(streamDir, "call-attributes.ts"),
            preview: path.join(mediaHooksDir, "stream-preview-poll.ts"),
          },
          formats: ["es"],
          fileName: (_format, name) => `${name}.mjs`,
        },
      },
    });
    const load = (name) => import(pathToFileURL(path.join(outDir, `${name}.mjs`)).href);
    return {
      routing: await load("routing"),
      service: await load("service"),
      attributes: await load("attributes"),
      preview: await load("preview"),
    };
  } finally {
    // Loaded by now; node_modules is shared with the main checkout, so nothing stays behind.
    fs.rmSync(outDir, { recursive: true, force: true });
  }
};

const okTicket = (source = { kind: "display", displayId: "2779098405", rect: DISPLAYS[1].rect }) => ({
  ok: true,
  data: { ...ANSWER, source },
});
const routeDeps = (overrides = {}) => {
  const calls = { attach: 0, tickets: [] };
  const deps = {
    attach: async () => (calls.attach++, { ok: true, data: { health: "stopped", ekranShare: true } }),
    ticket: async (payload) => (calls.tickets.push(payload), okTicket()),
    peerSupportsEkran: () => true,
    callFrameKey: async () => "a2V5",
    ...overrides,
  };
  return { deps, calls };
};
const SHARE = { lobbyId: "night", sourceId: "screen:1:0", displayId: "2779098405" };

const run = async () => {
  const { routing, service, attributes, preview } = await buildRenderer();
  const { followEnginePreviews } = preview;
  const { setCallAttribute, followCallAttributes } = attributes;
  const { chooseShareProvider, startEkranShare, startOwnEkranShare, EKRAN_CALL_ATTRIBUTE } = routing;
  // An own share over a fake engine: every ticket a new shareId, every start
  // live at once unless refused, health and events driven by the test.
  const ownHarness = () => {
    const engine = fakeEngineService();
    const health = new Set();
    let n = 0;
    const refuse = { next: false };
    const startShare = engine.startShare;
    engine.startShare = async (payload) => {
      const answer = await startShare(payload);
      setTimeout(() =>
        engine.emit(
          refuse.next
            ? { type: "shareState", shareId: payload.shareId, state: "ended", reason: "internal" }
            : { type: "shareState", shareId: payload.shareId, state: "live" },
        ),
      );
      return answer;
    };
    const { deps } = routeDeps({ ticket: async () => ({ ok: true, data: { ...okTicket().data, shareId: `s_${++n}` } }) });
    const hooks = { ids: [], ended: 0, onShareId: (id) => hooks.ids.push(id), onEnded: () => (hooks.ended += 1) };
    const own = {
      engine,
      hooks,
      refuse,
      deps: { ...deps, ...engine, onHealth: (l) => (health.add(l), () => health.delete(l)) },
      health: (h) => [...health].forEach((l) => l(h)),
    };
    return own;
  };
  const SPEC = { ...SHARE, preset: { width: 1920, height: 1080, fps: 60, maxBitrateKbps: 8000 }, audio: true };
  assert.equal(EKRAN_CALL_ATTRIBUTE, "ct.ekran");

  const tests = {
    "routes to ekran when all conditions hold": async () => {
      const { deps, calls } = routeDeps();
      const route = await chooseShareProvider(SHARE, deps);
      assert.equal(route.provider, "ekran", JSON.stringify(route));
      assert.equal(route.ticket.shareId, "s_backend", "the share must use the backend's shareId");
      assert.equal(route.roomKind, "room");
      assert.equal(route.e2eeKey, null, "a room share carries no frame key");
      assert.deepEqual(route.ticket.source, { kind: "display", displayId: "2779098405", rect: DISPLAYS[1].rect });
      assert.deepEqual(calls.tickets, [
        { kind: "publish", room: { kind: "lobby", id: "night" }, source: { id: "screen:1:0", displayId: "2779098405" } },
      ]);

      // main: osBuild added, no shareId sent, the answer checked and the source mapped
      const state = mainHarness();
      const answer = await invoke("desktop:screen-engine-ticket", PUBLISH);
      assert.equal(answer.ok, true, JSON.stringify(answer));
      assert.deepEqual(state.requests, [{ kind: "publish", room: { kind: "lobby", id: "night" }, osBuild: 22631 }]);
      assert.equal(answer.data.shareId, "s_backend");
      assert.deepEqual(answer.data.source, { kind: "display", displayId: "2779098405", rect: DISPLAYS[1].rect });

      // a watch ticket names its share and maps nothing
      state.requests.length = 0;
      const watch = await invoke("desktop:screen-engine-ticket", { kind: "watch", room: { kind: "lobby", id: "night" }, shareId: "s_backend" });
      assert.equal(watch.ok, true, JSON.stringify(watch));
      assert.equal(watch.data.source, null);
      assert.deepEqual(state.requests, [{ kind: "watch", room: { kind: "lobby", id: "night" }, shareId: "s_backend", osBuild: 22631 }]);

      // a publish may not choose its shareId; a watch needs one
      for (const bad of [{ ...PUBLISH, shareId: "mine" }, { kind: "publish", room: PUBLISH.room }, { kind: "watch", room: PUBLISH.room }, { ...PUBLISH, extra: 1 }]) {
        const refused = await invoke("desktop:screen-engine-ticket", bad);
        assert.equal(refused.ok, false, JSON.stringify(bad));
        assert.equal(refused.error.code, "VALIDATION_ERROR");
      }

      // the engine share goes live
      const engine = fakeEngineService();
      const live = startEkranShare(engine, startPayload());
      await tick();
      engine.emit({ type: "shareState", shareId: "s_backend", state: "starting" });
      engine.emit({ type: "shareState", shareId: "other", state: "live" });
      engine.emit({ type: "shareState", shareId: "s_backend", state: "live" });
      assert.equal(await live, true);
      assert.deepEqual(engine.stopped, []);
      assert.equal(engine.listeners.size, 0, "the start left a listener behind");
    },

    "falls back on 403": async () => {
      for (const statusCode of [403, 500]) {
        const { deps } = routeDeps({
          ticket: async () => ({ ok: false, error: { code: "ekran_disabled", message: "x", statusCode } }),
        });
        const route = await chooseShareProvider(SHARE, deps);
        assert.deepEqual(route, { provider: "livekit", reason: "ticket", code: "ekran_disabled" }, `status ${statusCode}`);
      }
      // an unhealthy engine, an off flag or no engine at all never asks for a ticket
      for (const [attach, reason] of [
        [{ ok: true, data: { health: "unhealthy", ekranShare: true } }, "engine"],
        [{ ok: true, data: { health: "ready", ekranShare: false } }, "flag"],
        [{ ok: false, error: { code: "SCREEN_ENGINE_UNAVAILABLE", message: "x", statusCode: 503 } }, "flag"],
      ]) {
        for (const lobbyId of ["night", "call_abc"]) {
          const { deps, calls } = routeDeps({ attach: async () => attach, peerSupportsEkran: () => false });
          const route = await chooseShareProvider({ ...SHARE, lobbyId }, deps);
          assert.deepEqual(route, { provider: "livekit", reason }, `${lobbyId} ${JSON.stringify(attach)}`);
          assert.equal(calls.tickets.length, 0);
        }
      }
      // a ticket without a mapped source is no use for a publish
      {
        const { deps } = routeDeps({ ticket: async () => okTicket(null) });
        assert.deepEqual(await chooseShareProvider(SHARE, deps), { provider: "livekit", reason: "ticket", code: "no-source" });
      }

      // main: the backend's 403 comes back as a failure with its status
      let state = mainHarness({
        requestTicket: async () => {
          throw new DesktopApiError("ekran_disabled", 403, "Ekran paylaşımı kapalı.");
        },
      });
      let answer = await invoke("desktop:screen-engine-ticket", PUBLISH);
      assert.equal(answer.ok, false);
      assert.equal(answer.error.statusCode, 403);

      // flag off or engine unhealthy: the backend is never asked
      state = mainHarness();
      state.enabled = false;
      answer = await invoke("desktop:screen-engine-ticket", PUBLISH);
      assert.equal(answer.ok, false);
      assert.equal(answer.error.code, "EKRAN_DISABLED");
      state.enabled = true;
      state.health = "unhealthy";
      answer = await invoke("desktop:screen-engine-ticket", PUBLISH);
      assert.equal(answer.ok, false);
      assert.equal(answer.error.code, "SCREEN_ENGINE_UNHEALTHY");
      assert.equal(state.requests.length, 0, "the backend was asked although the answer could not be used");

      // a plain ws: control URL is refused in a packaged build, allowed in development
      mainHarness({ requestTicket: async () => ({ ...ANSWER, controlUrl: "ws://example.invalid/ctl" }) });
      answer = await invoke("desktop:screen-engine-ticket", PUBLISH);
      assert.equal(answer.ok, true, "ws: is fine in development");
      fakeElectron.app.isPackaged = true;
      try {
        answer = await invoke("desktop:screen-engine-ticket", PUBLISH);
        assert.equal(answer.ok, false, "ws: accepted in a packaged build");
      } finally {
        fakeElectron.app.isPackaged = false;
      }
      // an answer that is not a ticket
      mainHarness({ requestTicket: async () => ({ ...ANSWER, shareId: "" }) });
      answer = await invoke("desktop:screen-engine-ticket", PUBLISH);
      assert.equal(answer.ok, false);
    },

    "sends os build": async () => {
      // Windows 10 and 11 builds go to the backend as they are; it alone decides
      // allowWindows10 and the user list (a 403, which is LiveKit above).
      for (const build of [19041, 19045, 21999, 22000, 26300]) {
        const state = mainHarness({ windowsBuild: () => build });
        const answer = await invoke("desktop:screen-engine-ticket", PUBLISH);
        assert.equal(answer.ok, true, `build ${build}: ${JSON.stringify(answer)}`);
        assert.equal(state.requests.length, 1);
        assert.equal(state.requests[0].osBuild, build);
      }
      // the default reads the OS, never the page: a page-made osBuild is refused
      const state = mainHarness({ windowsBuild: undefined });
      const answer = await invoke("desktop:screen-engine-ticket", PUBLISH);
      assert.equal(answer.ok, true, JSON.stringify(answer));
      assert.equal(state.requests[0].osBuild, parseWindowsBuild(os.release()));
      assert.equal(Number.isInteger(state.requests[0].osBuild), true);
      state.requests.length = 0;
      for (const osBuild of [26300, "26300", 0]) {
        const refused = await invoke("desktop:screen-engine-ticket", { ...PUBLISH, osBuild });
        assert.equal(refused.ok, false, `osBuild ${osBuild} from the page was accepted`);
        assert.equal(refused.error.code, "VALIDATION_ERROR");
      }
      assert.equal(state.requests.length, 0);
    },

    "below 19041 uses livekit": async () => {
      // main: the backend is never asked, whatever the flag says
      for (const build of [0, 18362, 19040]) {
        const state = mainHarness({ windowsBuild: () => build });
        const answer = await invoke("desktop:screen-engine-ticket", PUBLISH);
        assert.equal(answer.ok, false, `build ${build}`);
        assert.equal(answer.error.code, "EKRAN_DISABLED");
        assert.equal(answer.error.statusCode, 403);
        assert.equal(state.requests.length, 0, `build ${build} reached the backend`);
      }
      // renderer: that refusal is a silent LiveKit share
      const { deps } = routeDeps({
        ticket: async () => ({ ok: false, error: { code: "EKRAN_DISABLED", message: "x", statusCode: 403 } }),
      });
      assert.deepEqual(await chooseShareProvider(SHARE, deps), { provider: "livekit", reason: "ticket", code: "EKRAN_DISABLED" });
    },

    "dm falls back when peer lacks feature": async () => {
      const call = { ...SHARE, lobbyId: "call_abc" };
      {
        const { deps, calls } = routeDeps({ peerSupportsEkran: () => false });
        assert.deepEqual(await chooseShareProvider(call, deps), { provider: "livekit", reason: "peer" });
        assert.equal(calls.tickets.length, 0, "a peer without the feature still reached the backend");
      }
      {
        const { deps, calls } = routeDeps({ callFrameKey: async () => null });
        assert.deepEqual(await chooseShareProvider(call, deps), { provider: "livekit", reason: "e2ee" });
        assert.equal(calls.tickets.length, 0);
      }
      {
        const { deps, calls } = routeDeps();
        const route = await chooseShareProvider(call, deps);
        assert.equal(route.provider, "ekran");
        assert.equal(route.roomKind, "call");
        assert.equal(route.e2eeKey, "a2V5");
        assert.deepEqual(calls.tickets[0].room, { kind: "call", id: "abc" });
      }
      // main: a call ticket goes to the backend as a call
      const state = mainHarness();
      const answer = await invoke("desktop:screen-engine-ticket", { ...PUBLISH, room: { kind: "call", id: "abc" } });
      assert.equal(answer.ok, true, JSON.stringify(answer));
      assert.deepEqual(state.requests[0].room, { kind: "call", id: "abc" });
    },

    "maps source id to monitor and window": async () => {
      assert.deepEqual(toShareSource("screen:1:0", "2779098405", DISPLAYS), {
        kind: "display",
        displayId: "2779098405",
        rect: { x: 2560, y: -200, w: 3840, h: 2160 },
      });
      assert.deepEqual(toShareSource("window:132456:0", null, DISPLAYS), { kind: "window", hwnd: "132456" });
      assert.deepEqual(toShareSource("window:132456:1", "", DISPLAYS), { kind: "window", hwnd: "132456" });
      // Electron leaves display_id empty without the DirectX capturer: the engine finds the monitor by its number
      for (const displayId of [null, "", "404"]) {
        assert.deepEqual(toShareSource("screen:1:0", displayId, DISPLAYS), { kind: "screen", index: 1 }, `display_id ${displayId}`);
      }
      assert.equal(toShareSource("screen:x:0", null, DISPLAYS), null);
      assert.equal(toShareSource("screen:-1:0", null, DISPLAYS), null);
      assert.equal(toShareSource("window:0x10:0", null, DISPLAYS), null);
      assert.equal(toShareSource("tab:1", null, DISPLAYS), null);

      // main maps with the live displays; an unknown monitor is a failure, not a ticket
      mainHarness();
      let answer = await invoke("desktop:screen-engine-ticket", { ...PUBLISH, source: { id: "window:132456:0", displayId: null } });
      assert.deepEqual(answer.data.source, { kind: "window", hwnd: "132456" });
      mainHarness();
      answer = await invoke("desktop:screen-engine-ticket", { ...PUBLISH, source: { id: "screen:0:0", displayId: null } });
      assert.deepEqual(answer.data.source, { kind: "screen", index: 0 });
      const state = mainHarness();
      answer = await invoke("desktop:screen-engine-ticket", { ...PUBLISH, source: { id: "tab:9", displayId: "404" } });
      assert.equal(answer.ok, false);
      assert.equal(answer.error.code, "SCREEN_SOURCE_UNKNOWN");
      assert.equal(state.requests.length, 0);
    },

    "falls back when the engine share never goes live": async () => {
      {
        const engine = fakeEngineService();
        const live = startEkranShare(engine, startPayload());
        await tick();
        engine.emit({ type: "shareState", shareId: "s_backend", state: "ended", reason: "ticketRejected" });
        assert.equal(await live, false);
        assert.equal(engine.listeners.size, 0);
      }
      {
        // the reason reaches the route log
        const engine = fakeEngineService();
        const failures = [];
        const live = startEkranShare(engine, startPayload(), undefined, (code) => failures.push(code));
        await tick();
        engine.emit({ type: "shareState", shareId: "s_backend", state: "ended", reason: "ticketRejected" });
        await live;
        assert.deepEqual(failures, ["ticketRejected"]);
      }
      {
        const engine = fakeEngineService({ ok: false, error: { code: "SCREEN_ENGINE_UNHEALTHY", message: "x", statusCode: 503 } });
        assert.equal(await startEkranShare(engine, startPayload()), false);
        assert.equal(engine.listeners.size, 0);
      }
      {
        const engine = fakeEngineService();
        assert.equal(await startEkranShare(engine, startPayload(), 20), false);
        assert.deepEqual(engine.stopped, [{ shareId: "s_backend" }], "a share that timed out was left to the engine");
        assert.equal(engine.listeners.size, 0);
      }
    },

    "own share comes back after engine crash": async () => {
      const own = ownHarness();
      const share = await startOwnEkranShare(SPEC, own.deps, own.hooks);
      assert.ok(share, "the share did not go live");
      assert.equal(share.shareId(), "s_1");
      // Main's order on a crash: health restarting, then ended (internal).
      own.health("restarting");
      own.engine.emit({ type: "shareState", shareId: "s_1", state: "ended", reason: "internal" });
      for (let i = 0; i < 5; i += 1) await tick();
      assert.equal(own.hooks.ended, 0, "a crash must not end the share");
      assert.deepEqual(own.hooks.ids, ["s_2"], "the share must come back under the new ticket's id");
      const again = own.engine.started.at(-1);
      assert.deepEqual(again.source, own.engine.started[0].source, "same source");
      assert.deepEqual(again.preset, SPEC.preset, "same settings");
      assert.equal(again.audio, true);
      assert.notEqual(again.ticket, undefined);
      // the old id's late end changes nothing; a plain internal end (no crash) ends it
      own.engine.emit({ type: "shareState", shareId: "s_1", state: "ended", reason: "stopped" });
      own.health("ready");
      own.engine.emit({ type: "shareState", shareId: "s_2", state: "ended", reason: "internal" });
      assert.equal(own.hooks.ended, 1);
      assert.equal(own.engine.listeners.size, 0, "an ended share stops listening");
    },

    "own share ends when the restart fails": async () => {
      const own = ownHarness();
      const share = await startOwnEkranShare(SPEC, own.deps, own.hooks);
      own.refuse.next = true;
      own.health("restarting");
      own.engine.emit({ type: "shareState", shareId: share.shareId(), state: "ended", reason: "internal" });
      for (let i = 0; i < 5; i += 1) await tick();
      assert.equal(own.hooks.ended, 1, "one try, then the share ends");
      assert.deepEqual(own.hooks.ids, []);
    },

    "menu change restarts the own share live first": async () => {
      const own = ownHarness();
      const share = await startOwnEkranShare(SPEC, own.deps, own.hooks);
      const next = { ...SPEC, preset: { ...SPEC.preset, fps: 30 }, audio: false };
      assert.equal(await share.change(next), true);
      assert.equal(share.shareId(), "s_2");
      assert.deepEqual(share.spec(), next);
      assert.deepEqual(own.engine.stopped, [{ shareId: "s_1" }], "the old share stops after the new one is live");
      assert.equal(own.engine.started.at(-1).preset.fps, 30);
      assert.equal(own.engine.started.at(-1).audio, false);
      // a change that does not go live keeps the running share
      own.refuse.next = true;
      assert.equal(await share.change(SPEC), false);
      assert.equal(share.shareId(), "s_2");
      assert.deepEqual(share.spec(), next);
      // stop during a change: the new share is stopped too
      own.refuse.next = false;
      const pending = share.change(SPEC);
      share.stop();
      assert.equal(await pending, false);
      assert.equal(own.hooks.ended, 0, "stop() is not an end");
      assert.deepEqual(own.engine.stopped.slice(-2).map((p) => p.shareId).sort(), ["s_2", "s_4"]);
    },

    "engine refusal falls back at once": async () => {
      const engine = fakeEngineService();
      const started = Date.now();
      const live = startEkranShare(engine, startPayload(), 5_000);
      await tick();
      const id = engine.started[0]?.id;
      assert.ok(id, "startShare goes out with an id");
      // Another command's error is not this start's.
      engine.emit({ type: "error", id: "other", code: "invalid_command", message: "x" });
      assert.equal(await Promise.race([live, tick().then(() => "pending")]), "pending");
      engine.emit({ type: "error", id, code: "invalid_command", message: "roomKind call needs e2eeKey" });
      assert.equal(await live, false);
      assert.ok(Date.now() - started < 1_000, "fell back before the go-live timeout");
      assert.deepEqual(engine.stopped, []);
      assert.equal(engine.listeners.size, 0);
    },

    "call attributes: nothing sent with the flag off": async () => {
      setCallAttribute("ct.ekran", null);
      const room = fakeRoom();
      const stop = followCallAttributes(room);
      setCallAttribute("ct.ekran", null); // what the hook writes when not capable
      stop();
      assert.deepEqual(room.sent, [], "a call room connect sent attributes with the flag off");
    },

    "call attributes: a re-created session still advertises": async () => {
      setCallAttribute("ct.ekran", "1");
      const before = fakeRoom();
      followCallAttributes(before)();
      // a new session object, a new call room: it reads the store at connect
      const after = fakeRoom();
      const stop = followCallAttributes(after);
      assert.deepEqual(before.sent, [{ "ct.ekran": "1" }]);
      assert.deepEqual(after.sent, [{ "ct.ekran": "1" }]);
      stop();
      setCallAttribute("ct.ekran", null);
      assert.deepEqual(after.sent, [{ "ct.ekran": "1" }], "a room that was left still heard the store");
    },

    "call attributes: a flag flip reaches the room without a health event": async () => {
      setCallAttribute("ct.ekran", null);
      const room = fakeRoom();
      const stop = followCallAttributes(room);
      setCallAttribute("ct.ekran", "1");
      setCallAttribute("ct.ekran", "1"); // no change, nothing sent
      setCallAttribute("ct.ekran", null);
      assert.deepEqual(room.sent, [{ "ct.ekran": "1" }, { "ct.ekran": "" }]);
      stop();
    },

    "preview uses existing endpoint": async () => {
      const engine = fakeEngineService();
      const posts = [];
      let target = { shareId: "s_backend", lobbyId: "night" };
      let nowMs = 0;
      const stop = followEnginePreviews(
        engine.onEvent,
        () => target,
        async (payload) => (posts.push(payload), { ok: true }),
        () => nowMs,
      );
      engine.emit({ type: "preview", shareId: "s_backend", jpeg: "/9j/AAAA" });
      await tick();
      assert.deepEqual(posts, [{ lobbyId: "night", image: "data:image/jpeg;base64,/9j/AAAA" }]);
      // the same validator main runs before the existing preview endpoint
      assert.ok(streamPreviewPutSchema.safeParse(posts[0]).success, "main would refuse the engine's preview");
      engine.emit({ type: "preview", shareId: "someone-else", jpeg: "/9j/BBBB" });
      engine.emit({ type: "stats", shares: [], watches: [] });
      nowMs = 20_000;
      engine.emit({ type: "preview", shareId: "s_backend", jpeg: "/9j/AAAA" }); // unchanged frame
      await tick();
      assert.equal(posts.length, 1, "an unchanged or foreign preview was posted");
      nowMs = 40_000;
      engine.emit({ type: "preview", shareId: "s_backend", jpeg: "/9j/CCCC" });
      await tick();
      assert.equal(posts.length, 2);
      target = null; // the share ended, or a call room
      engine.emit({ type: "preview", shareId: "s_backend", jpeg: "/9j/DDDD" });
      await tick();
      assert.equal(posts.length, 2, "a preview was posted without an own room share");
      stop();
      assert.equal(engine.listeners.size, 0);
      // the hook wires it to the LiveKit share's preview call
      const hook = fs.readFileSync(
        path.join(projectRoot, "src/renderer/src/features/workspace/hooks/media/use-screen-share-controls.ts"),
        "utf8",
      );
      assert.match(hook, /followEnginePreviews\([\s\S]*?workspaceService\.postStreamPreview,/);
    },

    "dm share key never leaves client": async () => {
      const KEY = Buffer.alloc(32, 7).toString("base64");
      const captured = [];
      const methods = ["log", "info", "warn", "error", "debug"];
      const originals = methods.map((name) => console[name]);
      methods.forEach((name) => {
        console[name] = (...args) => void captured.push(args.map((arg) => (typeof arg === "string" ? arg : JSON.stringify(arg))).join(" "));
      });
      try {
        // renderer: the route carries the key, the ticket request does not
        const { deps, calls } = routeDeps({ callFrameKey: async () => KEY });
        const route = await chooseShareProvider({ ...SHARE, lobbyId: "call_abc" }, deps);
        assert.equal(route.provider, "ekran");
        assert.equal(route.e2eeKey, KEY);
        assert.ok(!JSON.stringify(calls.tickets).includes(KEY), "the frame key went into a ticket request");

        // main: ticket to the backend, then startShare to the engine
        const sent = [];
        const engine = {
          getHealth: () => "stopped",
          send: async (command) => void sent.push(command),
          onEvent: () => () => undefined,
          onHealth: () => () => undefined,
        };
        const state = mainHarness({ getEngine: () => engine });
        const ticket = await invoke("desktop:screen-engine-ticket", { ...PUBLISH, room: { kind: "call", id: "abc" } });
        assert.equal(ticket.ok, true);
        const { ticket: issuedTicket, controlUrl, shareId, source } = ticket.data;
        const payload = { ...startPayload(), shareId, ticket: issuedTicket, controlUrl, source, roomKind: "call", e2eeKey: KEY };
        assert.equal((await invoke("desktop:screen-engine-start-share", payload)).ok, true);
        assert.equal(sent.length, 1);
        assert.equal(sent[0].e2eeKey, KEY, "the engine did not get the frame key");
        // a refused command answers without echoing it
        const refused = await invoke("desktop:screen-engine-start-share", { ...payload, extra: KEY });
        assert.equal(refused.ok, false);
        assert.ok(!JSON.stringify(refused).includes(KEY), "an error answer quoted the frame key");
        const LONG = Buffer.alloc(600, 9).toString("base64");
        const tooLong = await invoke("desktop:screen-engine-start-share", { ...payload, e2eeKey: LONG });
        assert.equal(tooLong.ok, false);
        assert.ok(!JSON.stringify(tooLong).includes(LONG.slice(0, 40)), "an error answer quoted an over-long key");
        // a call share without its key never reaches the engine
        assert.equal((await invoke("desktop:screen-engine-start-share", { ...payload, e2eeKey: null })).ok, false);
        assert.equal(sent.length, 1, "a refused start reached the engine");
        assert.ok(!JSON.stringify(state.requests).includes(KEY), "the frame key went to the backend");
        assert.ok(!captured.some((line) => line.includes(KEY)), "the frame key was logged");
      } finally {
        methods.forEach((name, index) => {
          console[name] = originals[index];
        });
      }
      // the share path's debug log lines (they reach diagnostics uploads) name no key
      const hook = fs.readFileSync(
        path.join(projectRoot, "src/renderer/src/features/workspace/hooks/media/use-screen-share-controls.ts"),
        "utf8",
      );
      const logLines = hook.split("\n").filter((line) => line.includes("logLiveKitDebug("));
      assert.ok(logLines.length > 0);
      assert.ok(!logLines.some((line) => /e2ee|FrameKey/i.test(line)), "a debug log line in the share path names the frame key");
    },

    "engine service calls never throw": async () => {
      const rejecting = async () => {
        throw new Error("No handler registered for 'desktop:screen-engine-stop-share'");
      };
      globalThis.window = {
        desktopApi: {
          screenEngineAttach: rejecting,
          screenEngineTicket: rejecting,
          screenEngineStopShare: rejecting,
          screenEngineProbe: rejecting,
          onScreenEngineEvent: () => () => undefined,
        },
      };
      try {
        const { screenEngineService } = service;
        for (const [name, call] of [
          ["attach", () => screenEngineService.attach()],
          ["ticket", () => screenEngineService.ticket({ kind: "watch", room: PUBLISH.room, shareId: "s" })],
          ["stopShare", () => screenEngineService.stopShare({ shareId: "s" })],
          ["probe", () => screenEngineService.probe()],
        ]) {
          const result = await call();
          assert.equal(result.ok, false, `${name} resolved ok`);
          assert.equal(typeof result.error.code, "string", `${name}: no typed failure`);
        }
        // an older preload without the bridge
        globalThis.window = { desktopApi: {} };
        assert.equal((await screenEngineService.ticket({ kind: "watch", room: PUBLISH.room, shareId: "s" })).error.code, "DESKTOP_BRIDGE_OUTDATED");
      } finally {
        delete globalThis.window;
      }
    },
  };

  for (const [name, test] of Object.entries(tests)) {
    await test();
    console.log(`  ok  ${name}`);
  }
  process.stdout.write("screen-share-route self-check passed\n");
};

const tick = () => new Promise((resolve) => setTimeout(resolve, 0));
const startPayload = () => ({
  shareId: "s_backend",
  ticket: "t",
  controlUrl: "wss://example.invalid/ctl",
  source: { kind: "window", hwnd: "132456" },
  preset: { width: 1920, height: 1080, fps: 60, maxBitrateKbps: 6500 },
  audio: false,
  roomKind: "room",
  e2eeKey: null,
});
function fakeRoom() {
  const room = { sent: [] };
  room.localParticipant = { setAttributes: async (attributes) => void room.sent.push({ ...attributes }) };
  return room;
}
function fakeEngineService(startAnswer = { ok: true, data: { sent: true } }) {
  const engine = {
    listeners: new Set(),
    started: [],
    stopped: [],
    startShare: async (payload) => (engine.started.push(payload), startAnswer),
    stopShare: async (payload) => (engine.stopped.push(payload), { ok: true, data: { sent: true } }),
    onEvent: (listener) => (engine.listeners.add(listener), () => engine.listeners.delete(listener)),
    emit: (event) => [...engine.listeners].forEach((listener) => listener(event)),
  };
  return engine;
}

run().then(
  () => process.exit(0),
  (error) => {
    process.stderr.write(`${error.stack || error}\n`);
    process.exit(1);
  },
);
