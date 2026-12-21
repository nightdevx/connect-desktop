#!/usr/bin/env node
// Handler unit tests for the screen engine IPC bridge
// (src/main/ipc/handlers/screen-engine-handlers.ts), run against the built
// handler with a fake manager and a fake electron (no engine, no window).
//
//   - registers exactly the channels listed in IPC_INVOKE_CHANNELS;
//   - refuses a call from a page that is not the app's own;
//   - validation: wrong shapes, unknown fields, bad URLs and out of range
//     numbers are a VALIDATION_ERROR and nothing reaches the engine;
//   - forwarding: a valid payload reaches manager.send with the right `type`
//     and only its known fields;
//   - events and health go to the attached page only, not to other pages;
//     a destroyed page gets nothing;
//   - no engine (off Windows) is a typed error; no payload is logged;
//   - registering twice (a reload) wires a manager once; only attach, a share
//     or a watch makes a page the owner, and a destroyed owner is dropped;
//   - a plain ws: control URL is refused in a packaged build;
//   - a start or a watch goes through only with a ticket main fetched, its
//     ticket, control URL and (for a share) source unchanged;
//   - an unhealthy engine gets no command (no restart behind the user's back),
//     and a crash ends the shares and watches it was running (reason internal);
//   - the owner's page crashing, navigating (a reload) or closing stops its
//     shares and watches, on the engine they run on even if it was replaced
//     after attach; a new owner inherits none, a page with nothing live sends
//     nothing, and a page that is no longer the owner is not watched;
//   - a flag flip with no health change still reaches the owner as a health event.
//
//   node scripts/check-screen-engine-ipc.cjs   (after build:main)
const assert = require("node:assert/strict");
const { EventEmitter } = require("node:events");
const fs = require("node:fs");
const Module = require("node:module");
const path = require("node:path");

const projectRoot = path.join(__dirname, "..");

// --- fake electron -----------------------------------------------------------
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

const { registerScreenEngineHandlers, SCREEN_ENGINE_EVENT_CHANNEL, SCREEN_ENGINE_HEALTH_CHANNEL } = require(
  path.join(projectRoot, "dist/main/ipc/handlers/screen-engine-handlers.js"),
);

// --- fakes -------------------------------------------------------------------
const makeEngine = () => {
  const engine = {
    sent: [],
    health: "ready",
    eventListeners: new Set(),
    healthListeners: new Set(),
    getHealth: () => engine.health,
    send: async (command) => {
      engine.sent.push(command);
    },
    onEvent: (l) => (engine.eventListeners.add(l), () => engine.eventListeners.delete(l)),
    onHealth: (l) => (engine.healthListeners.add(l), () => engine.healthListeners.delete(l)),
    emit: (event) => engine.eventListeners.forEach((l) => l(event)),
    emitHealth: (health) => engine.healthListeners.forEach((l) => l(health)),
  };
  return engine;
};
const makePage = () => {
  const page = Object.assign(new EventEmitter(), { messages: [], destroyed: false });
  page.isDestroyed = () => page.destroyed;
  page.send = (channel, payload) => page.messages.push([channel, payload]);
  return page;
};
const APP_URL = "file:///app/index.html";
const rawInvoke = (channel, payload, page = defaultPage, url = APP_URL) =>
  handlers.get(channel)({ sender: page, senderFrame: { url } }, payload);

// Main takes a start or a watch only with a ticket it fetched itself, so each
// one is preceded by that ticket, fetched through the ticket handler with a
// backend answer and a monitor that match the payload.
let ticketFeature = false;
let nextAnswer = null;
let nextDisplays = [];
const issue = async (channel, payload) => {
  const share = channel.endsWith("start-share");
  if (!payload || typeof payload !== "object" || typeof payload.shareId !== "string" || (share && typeof payload.source !== "object")) {
    return;
  }
  const { source } = payload;
  const request = share
    ? {
        kind: "publish",
        room: { kind: "lobby", id: "l1" },
        source:
          source.kind === "window"
            ? { id: `window:${source.hwnd}:0`, displayId: null }
            : { id: "screen:0:0", displayId: source.displayId },
      }
    : { kind: "watch", room: { kind: "lobby", id: "l1" }, shareId: payload.shareId };
  nextAnswer = { ticket: payload.ticket, controlUrl: payload.controlUrl, expiresAt: "x", shareId: payload.shareId };
  nextDisplays = source?.kind === "display" ? [{ id: source.displayId, rect: source.rect }] : [];
  const saved = [fakeElectron.app.isPackaged, engine.health];
  fakeElectron.app.isPackaged = false;
  engine.health = "ready";
  ticketFeature = true;
  try {
    await rawInvoke("desktop:screen-engine-ticket", request);
  } finally {
    [fakeElectron.app.isPackaged, engine.health] = saved;
    ticketFeature = false;
  }
};
const invoke = async (channel, payload, page = defaultPage, url = APP_URL) => {
  if (url === APP_URL && /screen-engine-(start-share|watch)$/.test(channel)) {
    await issue(channel, payload);
  }
  return rawInvoke(channel, payload, page, url);
};

let engine = makeEngine();
const defaultPage = makePage();
const logged = [];
for (const level of ["log", "info", "warn", "error"]) {
  console[level] = (...args) => logged.push(args.join(" "));
}

const run = async () => {
  // Twice, as after a reload: the manager must still be wired once.
  let featureListener = () => undefined;
  const onFeatureChange = (listener) => ((featureListener = listener), () => (featureListener = () => undefined));
  const deps = {
    getEngine: () => engine,
    onFeatureChange,
    isFeatureEnabled: () => ticketFeature,
    windowsBuild: () => 22631,
    displays: () => nextDisplays,
    requestTicket: async () => ({ ...nextAnswer }),
  };
  registerScreenEngineHandlers(deps);
  registerScreenEngineHandlers(deps);

  // registration matches the list in index.ts
  const indexSource = fs.readFileSync(path.join(projectRoot, "src/main/ipc/index.ts"), "utf8");
  const listed = [...indexSource.match(/IPC_INVOKE_CHANNELS = \[([\s\S]*?)\] as const/)[1].matchAll(/"(desktop:screen-engine-[^"]+)"/g)].map(
    (m) => m[1],
  );
  assert.deepEqual([...handlers.keys()].sort(), listed.sort(), "registered channels equal the listed ones");
  assert.equal(listed.length, 12);
  assert.ok(indexSource.includes("registerScreenEngineHandlers();"), "registerIpcHandlers calls it");

  // untrusted sender
  await assert.rejects(async () => invoke("desktop:screen-engine-probe", {}, defaultPage, "https://evil.example/"), /refused/);
  assert.equal(engine.sent.length, 0);

  // valid payloads
  const viewport = { w: 1280, h: 720, dpr: 1.5, fullscreen: false, pip: false, refreshHz: 60 };
  const startShare = {
    id: "c1",
    shareId: "s1",
    ticket: "SECRET-TICKET",
    controlUrl: "wss://example.invalid/ctl",
    source: { kind: "display", displayId: "d0", rect: { x: 0, y: 0, w: 1920, h: 1080 } },
    preset: { width: 1920, height: 1080, fps: 60, maxBitrateKbps: 8000 },
    audio: true,
    roomKind: "room",
    e2eeKey: null,
  };
  const watch = {
    shareId: "s1",
    ticket: "SECRET-TICKET",
    controlUrl: "ws://example.invalid/ctl",
    decode: [{ codec: "h264", hw: true, maxW: 3840, maxH: 2160, maxFps: 60 }],
    viewport,
  };
  const report = { shareId: "s1", viewport, decodeMsP95: 4.5, droppedFrames: 0, freezes: 1 };
  const KEY = Buffer.alloc(32, 1).toString("base64");
  const cases = [
    ["probe", undefined, "probe"],
    ["probe", { id: "p1" }, "probe"],
    ["start-share", startShare, "startShare"],
    ["start-share", { ...startShare, source: { kind: "window", hwnd: "1234" }, roomKind: "call", e2eeKey: KEY }, "startShare"],
    ["stop-share", { shareId: "s1" }, "stopShare"],
    ["watch", watch, "watch"],
    ["watch", { ...watch, id: "w1", e2eeKey: KEY }, "watch"],
    ["watch", { ...watch, e2eeKey: null }, "watch"],
    ["stop-share", { id: "c2", shareId: "s1" }, "stopShare"],
    ["unwatch", { shareId: "s1" }, "unwatch"],
    ["viewer-report", report, "viewerReport"],
    ["viewer-report", { ...report, id: "r1" }, "viewerReport"],
    ["decode-failed", { shareId: "s1", stream: 3, frameNo: 4_294_967_295, reset: true }, "decodeFailed"],
    ["decode-failed", { id: "f1", shareId: "s1", stream: 0, frameNo: 0, reset: false }, "decodeFailed"],
    ["decode-caps", { shareId: "s1", decode: watch.decode }, "decodeCaps"],
    ["decode-caps", { id: "d1", shareId: "s1", decode: [] }, "decodeCaps"],
    ["self-preview", { shareId: "s1", on: true, maxWidth: 1280, maxHeight: 720 }, "selfPreview"],
    ["self-preview", { id: "v1", shareId: "s1", on: false, maxWidth: 0, maxHeight: 0 }, "selfPreview"],
  ];
  for (const [name, payload, type] of cases) {
    engine.sent.length = 0;
    const result = await invoke(`desktop:screen-engine-${name}`, payload);
    assert.equal(result.ok, true, `${name} accepted: ${JSON.stringify(result)}`);
    assert.equal(engine.sent.length, 1);
    assert.deepEqual(engine.sent[0], { ...(payload ?? {}), type }, `${name} forwarded with its type`);
  }

  // only with a ticket main fetched, carried unchanged: another control URL,
  // another source or another ticket is refused and nothing reaches the engine
  await issue("desktop:screen-engine-start-share", startShare);
  await issue("desktop:screen-engine-watch", watch);
  engine.sent.length = 0;
  for (const [name, payload] of [
    ["start-share", { ...startShare, shareId: "never-issued" }],
    ["start-share", { ...startShare, controlUrl: "wss://elsewhere.invalid/ctl" }],
    ["start-share", { ...startShare, ticket: "OTHER" }],
    ["start-share", { ...startShare, source: { kind: "window", hwnd: "99" } }],
    ["start-share", { ...startShare, source: { ...startShare.source, rect: { ...startShare.source.rect, x: 1 } } }],
    ["watch", { ...watch, controlUrl: "ws://elsewhere.invalid/ctl" }],
    ["watch", { ...watch, shareId: "never-issued" }],
  ]) {
    const refused = await rawInvoke(`desktop:screen-engine-${name}`, payload);
    assert.equal(refused.ok, false, `${name} without its ticket accepted: ${JSON.stringify(payload).slice(0, 80)}`);
    assert.equal(refused.error.code, "SCREEN_ENGINE_TICKET_UNKNOWN");
  }
  assert.equal(engine.sent.length, 0, "a command without its ticket reached the engine");
  assert.equal((await rawInvoke("desktop:screen-engine-start-share", startShare)).ok, true, "the issued ticket was refused");
  await rawInvoke("desktop:screen-engine-stop-share", { shareId: startShare.shareId });

  // a `type` from the renderer cannot choose the command
  engine.sent.length = 0;
  let result = await invoke("desktop:screen-engine-stop-share", { shareId: "s1", type: "startShare" });
  assert.equal(result.ok, false);
  assert.equal(result.error.code, "VALIDATION_ERROR");
  assert.equal(engine.sent.length, 0);

  // rejected shapes: nothing reaches the engine
  const bad = [
    ["start-share", undefined],
    ["start-share", "text"],
    ["start-share", null],
    ["start-share", { ...startShare, extra: 1 }],
    ["start-share", { ...startShare, ticket: "" }],
    ["start-share", { ...startShare, controlUrl: "https://example.invalid" }],
    ["start-share", { ...startShare, controlUrl: "not a url" }],
    ["start-share", { ...startShare, preset: { ...startShare.preset, fps: 120 } }],
    ["start-share", { ...startShare, preset: { ...startShare.preset, width: 1.5 } }],
    ["start-share", { ...startShare, source: { kind: "window", hwnd: "0x10" } }],
    ["start-share", { ...startShare, source: { kind: "display", displayId: "d0", rect: { x: 0, y: 0, w: 0, h: 5 } } }],
    ["start-share", { ...startShare, source: { kind: "window", hwnd: "1", extra: true } }],
    ["start-share", { ...startShare, roomKind: "lobby" }],
    ["start-share", { ...startShare, audio: "yes" }],
    ["start-share", { ...startShare, roomKind: "call" }],
    ["start-share", { ...startShare, roomKind: "call", e2eeKey: Buffer.alloc(16, 1).toString("base64") }],
    ["watch", { ...watch, e2eeKey: "a2V5" }],
    ["stop-share", {}],
    ["stop-share", { shareId: "x".repeat(65) }],
    ["probe", { id: 5 }],
    ["probe", { other: 1 }],
    ["watch", { ...watch, decode: [{ codec: "vp9", hw: true, maxW: 1, maxH: 1, maxFps: 1 }] }],
    ["watch", { ...watch, decode: Array(9).fill(watch.decode[0]) }],
    ["watch", { ...watch, viewport: { ...viewport, dpr: 0 } }],
    ["watch", { ...watch, viewport: { ...viewport, extra: 1 } }],
    ["viewer-report", { ...report, droppedFrames: -1 }],
    ["viewer-report", { ...report, freezes: 1.5 }],
    ["viewer-report", { ...report, decodeMsP95: "fast" }],
    ["unwatch", { shareId: 7 }],
    ["decode-failed", { shareId: "s1", stream: 256, frameNo: 1, reset: true }],
    ["decode-failed", { shareId: "s1", stream: 1, frameNo: -1, reset: true }],
    ["decode-failed", { shareId: "s1", stream: 1, frameNo: 1, reset: true, codec: "h264" }],
    ["decode-failed", { shareId: "s1", frameNo: 1, reset: true }],
    ["decode-failed", { shareId: "s1", stream: 1, frameNo: 1 }],
    ["decode-failed", { shareId: "s1", stream: 1, frameNo: 1, reset: "yes" }],
    ["decode-caps", { shareId: "s1", decode: [{ codec: "opus", hw: false, maxW: 1, maxH: 1, maxFps: 1 }] }],
    ["decode-caps", { shareId: "s1", decode: watch.decode, extra: 1 }],
    ["self-preview", { shareId: "s1", on: "yes", maxWidth: 1, maxHeight: 1 }],
    ["self-preview", { shareId: "s1", on: true, maxWidth: -1, maxHeight: 1 }],
    ["self-preview", { shareId: "s1", on: true, maxWidth: 1.5, maxHeight: 1 }],
    ["self-preview", { shareId: "s1", on: true, maxWidth: 1 }],
  ];
  for (const [name, payload] of bad) {
    const label = `${name} ${JSON.stringify(payload)}`.slice(0, 90);
    const outcome = await invoke(`desktop:screen-engine-${name}`, payload);
    assert.equal(outcome.ok, false, `rejected: ${label}`);
    assert.equal(outcome.error.code, "VALIDATION_ERROR", `typed error: ${label}`);
  }
  assert.equal(engine.sent.length, 0, "no invalid command reached the engine");

  // an engine error comes back as a result, not a throw
  engine.send = async () => {
    throw new Error("screen engine exited");
  };
  result = await invoke("desktop:screen-engine-stop-share", { shareId: "s1" });
  assert.equal(result.ok, false);
  assert.match(result.error.message, /exited/);
  engine.send = async (command) => void engine.sent.push(command);

  // events: only the attached page hears them
  const other = makePage();
  const attached = await invoke("desktop:screen-engine-attach", undefined, defaultPage);
  assert.deepEqual(attached, { ok: true, data: { health: "ready", ekranShare: false } });
  // frame channel: port and token of the running engine, nothing without one
  const frameChannel = { port: 50000, token: "ab".repeat(32) };
  engine.ensureStarted = async () => ({ type: "ready", version: "0", protocol: 1, pid: 1, frameChannel });
  assert.deepEqual(await invoke("desktop:screen-engine-frame-channel"), { ok: true, data: frameChannel });
  engine.ensureStarted = async () => ({ type: "ready", version: "0", protocol: 1, pid: 1 });
  const noChannel = await invoke("desktop:screen-engine-frame-channel");
  assert.equal(noChannel.ok, false);
  assert.equal(noChannel.error.code, "SCREEN_ENGINE_NO_FRAME_CHANNEL");
  assert.ok(!logged.some((line) => line.includes(frameChannel.token)), "the frame channel token was logged");
  const event = { type: "shareState", shareId: "s1", state: "live" };
  engine.emit(event);
  engine.emitHealth("restarting");
  assert.deepEqual(defaultPage.messages.slice(-2), [
    [SCREEN_ENGINE_EVENT_CHANNEL, event],
    [SCREEN_ENGINE_HEALTH_CHANNEL, "restarting"],
  ]);
  assert.equal(other.messages.length, 0, "a page that never attached hears nothing");

  // a second page that attaches takes over; the first one stops hearing
  await invoke("desktop:screen-engine-attach", undefined, other);
  const before = defaultPage.messages.length;
  engine.emit(event);
  assert.equal(defaultPage.messages.length, before);
  assert.deepEqual(other.messages, [[SCREEN_ENGINE_EVENT_CHANNEL, event]]);
  assert.equal(engine.eventListeners.size, 1, "the manager is wired once");

  // a destroyed page is skipped
  other.destroyed = true;
  engine.emit(event);
  assert.equal(other.messages.length, 1);

  // a new manager (after a dispose) is wired too
  const second = makeEngine();
  engine = second;
  const fresh = makePage();
  await invoke("desktop:screen-engine-attach", undefined, fresh);
  second.emit(event);
  assert.deepEqual(fresh.messages, [[SCREEN_ENGINE_EVENT_CHANNEL, event]]);

  // registered twice, wired once: one delivery per event
  {
    const wiredOnce = makeEngine();
    engine = wiredOnce;
    const pageA = makePage();
    await invoke("desktop:screen-engine-attach", undefined, pageA);
    assert.equal(wiredOnce.eventListeners.size, 1, "a re-registration wired the manager twice");
    wiredOnce.emit(event);
    assert.equal(pageA.messages.length, 1, "an event was delivered twice");

    // only attach, a share or a watch takes the session over
    const pageB = makePage();
    await invoke("desktop:screen-engine-probe", {}, pageB);
    await invoke("desktop:screen-engine-stop-share", { shareId: "s1" }, pageB);
    await invoke("desktop:screen-engine-viewer-report", report, pageB);
    wiredOnce.emit(event);
    assert.equal(pageA.messages.length, 2, "a probe, stop or report moved the session to another page");
    assert.equal(pageB.messages.length, 0);
    await invoke("desktop:screen-engine-start-share", startShare, pageB);
    wiredOnce.emit(event);
    assert.equal(pageB.messages.length, 1, "starting a share did not take the session");
    // a destroyed owner is dropped, and a stop from another page does not revive it
    pageB.destroyed = true;
    wiredOnce.emit(event);
    await invoke("desktop:screen-engine-stop-share", { shareId: "s1" }, pageA);
    wiredOnce.emit(event);
    assert.equal(pageA.messages.length, 2);
    assert.equal(pageB.messages.length, 1);

    // a plain ws: control URL only outside a packaged build
    fakeElectron.app.isPackaged = true;
    try {
      wiredOnce.sent.length = 0;
      for (const [name, payload] of [
        ["start-share", { ...startShare, controlUrl: "ws://example.invalid/ctl" }],
        ["watch", watch],
      ]) {
        const refused = await invoke(`desktop:screen-engine-${name}`, payload, pageA);
        assert.equal(refused.ok, false, `${name}: ws: accepted in a packaged build`);
        assert.equal(refused.error.code, "VALIDATION_ERROR");
      }
      assert.equal((await invoke("desktop:screen-engine-start-share", startShare, pageA)).ok, true, "wss: refused");
      assert.equal(wiredOnce.sent.length, 1);
    } finally {
      fakeElectron.app.isPackaged = false;
    }

    // a crash ends what was running, once; something that already ended is not repeated
    await invoke("desktop:screen-engine-watch", { ...watch, shareId: "w1" }, pageA);
    await invoke("desktop:screen-engine-start-share", { ...startShare, shareId: "s2" }, pageA);
    wiredOnce.emit({ type: "shareState", shareId: "s2", state: "ended", reason: "stopped" });
    // a late end of an earlier watch of w1 (another command id) leaves the running one live
    wiredOnce.emit({ type: "watchState", id: "earlier", shareId: "w1", state: "ended", reason: "stopped" });
    pageA.messages.length = 0;
    wiredOnce.emitHealth("restarting");
    assert.deepEqual(pageA.messages, [
      [SCREEN_ENGINE_HEALTH_CHANNEL, "restarting"],
      [SCREEN_ENGINE_EVENT_CHANNEL, { type: "shareState", shareId: "s1", state: "ended", reason: "internal" }],
      [SCREEN_ENGINE_EVENT_CHANNEL, { type: "watchState", shareId: "w1", state: "ended", reason: "internal" }],
    ]);
    pageA.messages.length = 0;
    wiredOnce.emitHealth("unhealthy");
    assert.deepEqual(pageA.messages, [[SCREEN_ENGINE_HEALTH_CHANNEL, "unhealthy"]], "a share was ended twice");

    // unhealthy: no command reaches (and so restarts) the engine
    wiredOnce.health = "unhealthy";
    wiredOnce.sent.length = 0;
    for (const [name, payload] of [["start-share", startShare], ["watch", watch], ["probe", {}], ["stop-share", { shareId: "s1" }]]) {
      const refused = await invoke(`desktop:screen-engine-${name}`, payload, pageA);
      assert.equal(refused.ok, false, `${name} went to an unhealthy engine`);
      assert.equal(refused.error.code, "SCREEN_ENGINE_UNHEALTHY");
    }
    assert.equal(wiredOnce.sent.length, 0);
  }

  // a flag flip with no health change: the owner hears the current health
  {
    const flagEngine = makeEngine();
    engine = flagEngine;
    const flagPage = makePage();
    await invoke("desktop:screen-engine-attach", undefined, flagPage);
    flagPage.messages.length = 0;
    featureListener();
    assert.deepEqual(flagPage.messages, [[SCREEN_ENGINE_HEALTH_CHANNEL, "ready"]], "a flag flip did not reach the owner");
  }

  // the owner's page goes away: its shares and watches stop with it
  const pageEvents = {
    "render-process-gone": (page) => page.emit("render-process-gone", {}, { reason: "crashed" }),
    "did-start-navigation": (page) => page.emit("did-start-navigation", { isMainFrame: true, isSameDocument: false }),
    destroyed: (page) => page.emit("destroyed"),
  };
  for (const [name, fire] of Object.entries(pageEvents)) {
    const gone = makeEngine();
    engine = gone;
    const crashed = makePage();
    await invoke("desktop:screen-engine-attach", undefined, crashed);
    await invoke("desktop:screen-engine-start-share", { ...startShare, shareId: "sx" }, crashed);
    await invoke("desktop:screen-engine-watch", { ...watch, shareId: "wx" }, crashed);
    // not a page change: an in-page navigation or a subframe
    crashed.emit("did-start-navigation", { isMainFrame: true, isSameDocument: true });
    crashed.emit("did-start-navigation", { isMainFrame: false, isSameDocument: false });
    assert.equal(gone.sent.filter((c) => c.type === "stopShare").length, 0, "an in-page navigation stopped the share");
    fire(crashed);
    await new Promise((resolve) => setImmediate(resolve));
    assert.deepEqual(
      gone.sent.filter((c) => c.type === "stopShare" || c.type === "unwatch"),
      [{ type: "stopShare", shareId: "sx" }, { type: "unwatch", shareId: "wx" }],
      `${name}: the share outlived its page`,
    );
    for (const event of Object.keys(pageEvents)) {
      assert.equal(crashed.listenerCount(event), 0, `${name}: still listening for ${event}`);
    }
    // the reloaded page owns nothing: a later crash ends nothing in its name
    const reloaded = makePage();
    await invoke("desktop:screen-engine-attach", undefined, reloaded);
    gone.emitHealth("restarting");
    assert.deepEqual(reloaded.messages, [[SCREEN_ENGINE_HEALTH_CHANNEL, "restarting"]], `${name}: the new owner inherited stale shares`);
  }
  // the engine was swapped after attach (the probe closed A, the share runs on
  // B): the page going away stops the share on B
  for (const [name, fire] of Object.entries(pageEvents)) {
    const first = makeEngine();
    engine = first;
    const swapped = makePage();
    await invoke("desktop:screen-engine-attach", undefined, swapped);
    first.send = async () => {
      throw new Error("screen engine disposed");
    };
    const second = makeEngine();
    engine = second;
    await invoke("desktop:screen-engine-start-share", { ...startShare, shareId: "sb" }, swapped);
    fire(swapped);
    await new Promise((resolve) => setImmediate(resolve));
    assert.deepEqual(
      second.sent.filter((c) => c.type === "stopShare"),
      [{ type: "stopShare", shareId: "sb" }],
      `${name}: the stop went to the closed engine, the share on the new one kept running`,
    );
  }
  // nothing live: a page going away touches no engine
  {
    const idle = makeEngine();
    engine = idle;
    const idlePage = makePage();
    await invoke("desktop:screen-engine-attach", undefined, idlePage);
    idlePage.emit("did-start-navigation", { isMainFrame: true, isSameDocument: false });
    await new Promise((resolve) => setImmediate(resolve));
    assert.equal(idle.sent.length, 0, "a page without shares sent commands on its way out");
  }

  // a page that is no longer the owner is unhooked
  {
    const handover = makeEngine();
    engine = handover;
    const first = makePage();
    const second = makePage();
    await invoke("desktop:screen-engine-attach", undefined, first);
    await invoke("desktop:screen-engine-attach", undefined, second);
    await invoke("desktop:screen-engine-start-share", { ...startShare, shareId: "sy" }, second);
    assert.equal(first.listenerCount("did-start-navigation"), 0, "the old owner is still watched");
    first.emit("did-start-navigation", { isMainFrame: true, isSameDocument: false });
    assert.equal(handover.sent.filter((c) => c.type === "stopShare").length, 0, "the old owner's reload stopped the new owner's share");
    second.emit("destroyed");
  }

  // no engine on this system
  registerScreenEngineHandlers({ getEngine: () => null });
  result = await invoke("desktop:screen-engine-probe", {});
  assert.equal(result.ok, false);
  assert.equal(result.error.code, "SCREEN_ENGINE_UNAVAILABLE");
  result = await invoke("desktop:screen-engine-attach");
  assert.equal(result.error.code, "SCREEN_ENGINE_UNAVAILABLE");

  assert.ok(!logged.some((line) => line.includes("SECRET-TICKET")), "a ticket never reaches a log line");
  process.stdout.write("screen-engine-ipc self-check passed\n");
};

run().then(
  () => process.exit(0),
  (error) => {
    console.error = () => undefined;
    process.stderr.write(`${error.stack || error}\n`);
    process.exit(1);
  },
);
