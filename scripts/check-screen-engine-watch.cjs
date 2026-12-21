#!/usr/bin/env node
// Self-check for one watched engine share (src/renderer/src/features/
// screen-engine/ekran-watch.ts), with the engine, the decoder, the sound and
// the DOM faked:
//
//   - watches with ticket, caps and key: the frame subscriber starts first, then
//     a watch ticket for the room and the share, then `watch` with the decode
//     caps and the call's frame key;
//   - unwatches only what it watched: stop after `watch` sends `unwatch`, stop
//     before the ticket came back sends neither `watch` nor `unwatch`;
//   - ends on refusal and engine end: a refused ticket and the engine's
//     watchState ended each end the watch once, with the reason, and no
//     `unwatch` follows an engine end;
//   - sound follows the controls: per-share volume, mute and the output volume
//     reach the share's sound, the device reaches the loop;
//   - the PiP copy: drawn with the cursor, released when the window lets go, and
//     a watch ending under an open window ends its track;
//   - pip reports pip size: while the PiP window shows the copy the reports say
//     pip with the window's size and follow its resize, also with no tile; when
//     it closes they go back to the tile's;
//   - quick re-watch survives late ended: a new watch of a share just unwatched
//     waits for the old watch's end, which does not end the new one;
//   - hidden share reports smallest viewport: parked with a picture, or the
//     window hidden, reports 0×0 at the lowest rate; a tile brings the real size
//     back.
//
//   node scripts/check-screen-engine-watch.cjs
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { pathToFileURL } = require("node:url");

const projectRoot = path.join(__dirname, "..");
const engineDir = path.join(projectRoot, "src/renderer/src/features/screen-engine");

// Each faked import is a module that hands over to globalThis.__fake.
const FAKES = {
  "@/features/screen-share": "export const screenEngineService = new Proxy({}, { get: (_t, k) => globalThis.__fake.service[k] });",
  "./frame-source": "export const subscribe = (...a) => globalThis.__fake.subscribe(...a);",
  "./viewer/audio-loop": "export const openAudioLoop = () => globalThis.__fake.loop;",
  "./viewer/codecs": "export const decodeCaps = () => globalThis.__fake.decodeCaps();",
  "./viewer/cursor-overlay": "export const startCursorOverlay = (...a) => globalThis.__fake.cursor(...a);",
  "./viewer/screen-audio": "export class ScreenAudio { constructor() { return globalThis.__fake.audio; } }",
  "./viewer/viewer-session": "export const startViewerSession = (...a) => globalThis.__fake.session(...a);",
  "./viewer/viewer-viewport": "export const watchViewport = (...a) => globalThis.__fake.viewport(...a);",
};

const buildWatch = async () => {
  const { build } = await import("vite");
  const cacheRoot = path.join(projectRoot, "node_modules", ".cache");
  fs.mkdirSync(cacheRoot, { recursive: true });
  const outDir = fs.mkdtempSync(path.join(cacheRoot, "ct-screen-engine-watch-"));
  try {
    await build({
      root: projectRoot,
      logLevel: "error",
      configFile: false,
      resolve: { alias: { "@shared": path.join(projectRoot, "src/shared") } },
      plugins: [
        {
          name: "fakes",
          enforce: "pre",
          resolveId: (id) => (Object.hasOwn(FAKES, id) ? `\0fake:${id}` : null),
          load: (id) => (id.startsWith("\0fake:") ? FAKES[id.slice("\0fake:".length)] : null),
        },
      ],
      build: {
        outDir,
        emptyOutDir: true,
        ssr: true,
        lib: {
          entry: { watch: path.join(engineDir, "ekran-watch.ts") },
          formats: ["es"],
          fileName: (_format, name) => `${name}.mjs`,
        },
      },
    });
    return await import(pathToFileURL(path.join(outDir, "watch.mjs")).href);
  } finally {
    fs.rmSync(outDir, { recursive: true, force: true });
  }
};

// --- a minimal DOM ---------------------------------------------------------
class FakeNode {
  constructor(tag) {
    this.tag = tag;
    this.style = {};
    this.children = [];
    this.parent = null;
    this.listeners = {};
    this.attributes = {};
  }
  set cssText(_v) {}
  setAttribute(k, v) {
    this.attributes[k] = v;
  }
  addEventListener(type, fn) {
    (this.listeners[type] ??= []).push(fn);
  }
  removeEventListener(type, fn) {
    this.listeners[type] = (this.listeners[type] ?? []).filter((f) => f !== fn);
  }
  dispatch(type) {
    for (const fn of this.listeners[type] ?? []) fn();
  }
  appendChild(child) {
    child.remove();
    child.parent = this;
    this.children.push(child);
    return child;
  }
  append(...children) {
    for (const child of children) this.appendChild(child);
  }
  remove() {
    if (this.parent) {
      this.parent.children = this.parent.children.filter((c) => c !== this);
      this.parent = null;
    }
  }
}
class FakeVideo extends FakeNode {
  constructor() {
    super("video");
    this.videoWidth = 0;
    this.videoHeight = 0;
    this.plays = 0;
  }
  play() {
    this.plays += 1;
    return Promise.resolve();
  }
}
class FakeTrack {
  constructor() {
    this.stopped = false;
    this.ended = 0;
  }
  stop() {
    this.stopped = true;
  }
  dispatchEvent(event) {
    if (event.type === "ended") this.ended += 1;
  }
}
class FakeCanvas extends FakeNode {
  constructor() {
    super("canvas");
    this.width = 0;
    this.height = 0;
    this.draws = [];
    this.track = new FakeTrack();
  }
  getContext() {
    return { drawImage: (source, x, y, w, h) => this.draws.push({ source, x, y, w, h }) };
  }
  captureStream() {
    return { getTracks: () => [this.track] };
  }
}
globalThis.Event = class {
  constructor(type) {
    this.type = type;
  }
};
const canvases = [];
globalThis.window = { devicePixelRatio: 1 };
const docListeners = {};
globalThis.document = {
  visibilityState: "visible",
  addEventListener: (type, fn) => (docListeners[type] ??= new Set()).add(fn),
  removeEventListener: (type, fn) => docListeners[type]?.delete(fn),
  dispatch: (type, event) => {
    for (const fn of [...(docListeners[type] ?? [])]) fn(event);
  },
  body: new FakeNode("body"),
  createElement: (tag) => {
    if (tag === "video") return new FakeVideo();
    if (tag === "canvas") {
      const canvas = new FakeCanvas();
      canvases.push(canvas);
      return canvas;
    }
    return new FakeNode(tag);
  },
};

const flush = () => new Promise((resolve) => setTimeout(resolve, 0));

const setup = ({ ticketOk = true } = {}) => {
  const log = [];
  const events = new Set();
  let releaseTicket;
  const ticketGate = new Promise((resolve) => {
    releaseTicket = resolve;
  });
  const fake = {
    log,
    events,
    releaseTicket,
    volume: null,
    sink: null,
    session: null,
    cursorChanged: null,
    current: null,
  };
  fake.service = {
    ticket: async (payload) => {
      log.push(["ticket", payload]);
      await ticketGate;
      return ticketOk
        ? { ok: true, data: { ticket: "t1", controlUrl: "wss://control", expiresAt: "", shareId: payload.shareId, source: null } }
        : { ok: false, error: { code: "FORBIDDEN", message: "", statusCode: 403 } };
    },
    watch: async (payload) => (log.push(["watch", payload]), { ok: true, data: { sent: true } }),
    unwatch: async (payload) => (log.push(["unwatch", payload]), { ok: true, data: { sent: true } }),
    decodeFailed: () => undefined,
    decodeCaps: () => undefined,
    viewerReport: () => undefined,
    onEvent: (listener) => {
      events.add(listener);
      return () => events.delete(listener);
    },
  };
  fake.subscribe = () => () => undefined;
  fake.decodeCaps = async () => [{ codec: "h264", hw: true, maxW: 3840, maxH: 2160 }];
  fake.loop = {
    write: () => undefined,
    latencyMs: () => 40,
    setSinkId: (id) => (fake.sink = id),
    close: () => log.push(["loopClosed"]),
  };
  fake.audio = {
    stats: { silenceFilled: 4 },
    setVolume: (...args) => (fake.volume = args),
    close: () => log.push(["audioClosed"]),
  };
  fake.session = (shareId, video, deps) => {
    log.push(["session", shareId]);
    fake.sessionDeps = deps;
    return () => log.push(["sessionStopped"]);
  };
  fake.viewport = () => ({
    read: () => ({ w: 640, h: 360, dpr: 1.25, fullscreen: false, pip: false, refreshHz: 144 }),
    stop: () => undefined,
  });
  fake.cursor = (_shareId, _video, _canvas, _subscribe, onCursor) => {
    log.push(["cursor"]);
    fake.cursorChanged = onCursor;
    return { stop: () => log.push(["cursorStopped"]), current: () => fake.current };
  };
  globalThis.__fake = fake;
  return fake;
};

const cases = [];
const test = (name, run) => cases.push({ name, run });

test("watches with ticket, caps and key", async ({ startEkranWatch }) => {
  const fake = setup();
  const watch = startEkranWatch({ shareId: "s_1", room: { kind: "call", id: "c9" }, e2eeKey: "k".repeat(44), onEnded: () => assert.fail("ended") });
  assert.deepEqual(fake.log.slice(0, 3).map(([k]) => k), ["session", "cursor", "ticket"], "the frame subscriber must be there before the ticket");
  assert.deepEqual(fake.log[2][1], { kind: "watch", room: { kind: "call", id: "c9" }, shareId: "s_1" });
  fake.releaseTicket();
  await flush();
  const sent = fake.log.find(([k]) => k === "watch")?.[1];
  assert.ok(sent, "no watch command");
  assert.equal(sent.shareId, "s_1");
  assert.equal(sent.ticket, "t1");
  assert.equal(sent.controlUrl, "wss://control");
  assert.equal(sent.e2eeKey, "k".repeat(44), "a call watch must carry the frame key");
  assert.deepEqual(sent.decode, [{ codec: "h264", hw: true, maxW: 3840, maxH: 2160 }], "the decode caps must go with the watch");
  assert.ok(sent.viewport.w > 0 && sent.viewport.h > 0);
  watch.stop();
});

test("unwatches only what it watched", async ({ startEkranWatch }) => {
  let fake = setup();
  let watch = startEkranWatch({ shareId: "s_2", room: { kind: "lobby", id: "l1" }, e2eeKey: null, onEnded: () => assert.fail("ended") });
  fake.releaseTicket();
  await flush();
  watch.stop();
  watch.stop();
  assert.equal(fake.log.filter(([k]) => k === "unwatch").length, 1, "stop after watch must unwatch once");
  for (const step of ["sessionStopped", "cursorStopped", "audioClosed", "loopClosed"]) {
    assert.ok(fake.log.some(([k]) => k === step), `stop left ${step} out`);
  }

  fake = setup();
  watch = startEkranWatch({ shareId: "s_3", room: { kind: "lobby", id: "l1" }, e2eeKey: null, onEnded: () => assert.fail("ended") });
  watch.stop();
  fake.releaseTicket();
  await flush();
  assert.ok(!fake.log.some(([k]) => k === "watch" || k === "unwatch"), "a watch stopped before its ticket must send nothing");
});

test("ends on refusal and engine end", async ({ startEkranWatch }) => {
  let fake = setup({ ticketOk: false });
  const reasons = [];
  startEkranWatch({ shareId: "s_4", room: { kind: "lobby", id: "l1" }, e2eeKey: null, onEnded: (r) => reasons.push(r) });
  fake.releaseTicket();
  await flush();
  assert.deepEqual(reasons, ["refused"]);
  assert.ok(!fake.log.some(([k]) => k === "watch" || k === "unwatch"));

  fake = setup();
  reasons.length = 0;
  startEkranWatch({ shareId: "s_5", room: { kind: "lobby", id: "l1" }, e2eeKey: null, onEnded: (r) => reasons.push(r) });
  fake.releaseTicket();
  await flush();
  for (const listener of [...fake.events]) listener({ type: "watchState", shareId: "other", state: "ended", reason: "network" });
  assert.deepEqual(reasons, [], "another share's end must not end this watch");
  for (const listener of [...fake.events]) listener({ type: "watchState", shareId: "s_5", state: "ended", reason: "serverEnded" });
  for (const listener of [...fake.events]) listener({ type: "watchState", shareId: "s_5", state: "ended", reason: "serverEnded" });
  assert.deepEqual(reasons, ["serverEnded"], "the engine's end must end the watch once, with its reason");
  assert.ok(!fake.log.some(([k]) => k === "unwatch"), "an ended watch is not unwatched");
});

test("sound follows the controls", async ({ startEkranWatch }) => {
  const fake = setup();
  const watch = startEkranWatch({ shareId: "s_6", room: { kind: "lobby", id: "l1" }, e2eeKey: null, onEnded: () => undefined });
  watch.setAudio({ volumePercent: 150, muted: true, masterPercent: 80, sinkId: "dev-2" });
  assert.deepEqual(fake.volume, [150, true, 80]);
  assert.equal(fake.sink, "dev-2");
  assert.equal(watch.silenceFilled(), 4);
  watch.stop();
});

test("the PiP copy", async ({ startEkranWatch }) => {
  const fake = setup();
  const watch = startEkranWatch({ shareId: "s_7", room: { kind: "lobby", id: "l1" }, e2eeKey: null, onEnded: () => undefined });
  const video = document.body.children.at(-1).children.at(-1).children[0];
  assert.equal(video.tag, "video");
  video.videoWidth = 1920;
  video.videoHeight = 1080;
  const shapeImage = { tag: "shape" };
  fake.current = {
    position: { shapeId: 1, x: 100, y: 50, visible: true },
    shape: { width: 32, height: 32, hotspotX: 0, hotspotY: 0 },
    image: shapeImage,
  };
  const copy = watch.pipStream();
  const canvas = canvases.at(-1);
  assert.equal(canvas.width, 1920, "the copy must be the picture's size");
  assert.equal(canvas.draws[0].source, video, "the copy starts with the picture shown");
  assert.deepEqual(canvas.draws[1], { source: shapeImage, x: 100, y: 50, w: 32, h: 32 }, "the cursor must be drawn into the copy");
  const picture = { displayWidth: 1280, displayHeight: 720 };
  fake.sessionDeps.onPicture(picture);
  assert.equal(canvas.draws[2].source, picture, "each new picture must be drawn into the copy");
  assert.equal(canvas.width, 1280);
  copy.release();
  assert.ok(canvas.track.stopped, "releasing the copy must stop its track");
  assert.equal(canvas.track.ended, 0, "a release by the window must not ask it to close again");
  const drawn = canvas.draws.length;
  fake.sessionDeps.onPicture(picture);
  fake.cursorChanged();
  assert.equal(canvas.draws.length, drawn, "a released copy must not draw");

  watch.pipStream();
  const open = canvases.at(-1);
  watch.stop();
  assert.equal(open.track.ended, 1, "a watch ending under an open window must end its track");
});

// The session's viewport reader as the watch wraps it, and its change count.
const readerOf = (fake) => {
  const changes = { n: 0 };
  const reader = fake.sessionDeps.watchViewport({}, () => (changes.n += 1));
  return { reader, changes };
};
const videoOf = () => document.body.children.at(-1).children.at(-1).children[0];

test("pip reports pip size", async ({ startEkranWatch }) => {
  const fake = setup();
  const watch = startEkranWatch({ shareId: "s_8", room: { kind: "lobby", id: "l1" }, e2eeKey: null, onEnded: () => undefined });
  const { reader, changes } = readerOf(fake);
  const video = videoOf();
  video.videoWidth = 1920;
  video.videoHeight = 1080;
  const host = new FakeNode("div");
  const unmount = watch.mount(host, "tile");
  assert.deepEqual(reader.read(), { w: 640, h: 360, dpr: 1.25, fullscreen: false, pip: false, refreshHz: 144 }, "a tile reports its own size");

  const copy = watch.pipStream();
  const pipElement = { srcObject: copy.stream };
  const pipWindow = new FakeNode("pip-window");
  pipWindow.width = 1280;
  pipWindow.height = 720;
  const before = changes.n;
  document.dispatch("enterpictureinpicture", { target: { srcObject: {} }, pictureInPictureWindow: pipWindow });
  assert.equal(reader.read().pip, false, "another stream's PiP window is not this share's");
  document.dispatch("enterpictureinpicture", { target: pipElement, pictureInPictureWindow: pipWindow });
  assert.ok(changes.n > before, "opening PiP must send a report");
  assert.deepEqual(reader.read(), { w: 1280, h: 720, dpr: 1.25, fullscreen: false, pip: true, refreshHz: 144 });
  pipWindow.width = 400;
  pipWindow.height = 225;
  const resized = changes.n;
  pipWindow.dispatch("resize");
  assert.ok(changes.n > resized, "a PiP resize must send a report");
  assert.equal(reader.read().w, 400);
  unmount();
  assert.deepEqual([reader.read().w, reader.read().pip], [400, true], "PiP with no tile still reports the window");
  watch.mount(host, "tile");
  copy.release();
  assert.deepEqual(reader.read(), { w: 640, h: 360, dpr: 1.25, fullscreen: false, pip: false, refreshHz: 144 }, "closing PiP goes back to the tile");
  watch.stop();
});

test("quick re-watch survives late ended", async ({ startEkranWatch }) => {
  const fake = setup();
  fake.releaseTicket();
  const first = startEkranWatch({ shareId: "s_9", room: { kind: "lobby", id: "l1" }, e2eeKey: null, onEnded: () => assert.fail("first ended") });
  await flush();
  first.stop();
  const ended = [];
  const second = startEkranWatch({ shareId: "s_9", room: { kind: "lobby", id: "l1" }, e2eeKey: null, onEnded: (r) => ended.push(r) });
  await flush();
  await flush();
  assert.equal(fake.log.filter(([k]) => k === "watch").length, 1, "the new watch must wait for the old one's end");
  for (const listener of [...fake.events]) listener({ type: "watchState", shareId: "s_9", state: "ended", reason: "stopped" });
  await flush();
  await flush();
  assert.equal(fake.log.filter(([k]) => k === "watch").length, 2, "the old watch's end must let the new watch go");
  assert.deepEqual(ended, [], "the old watch's end must not end the new watch");
  for (const listener of [...fake.events]) listener({ type: "watchState", shareId: "s_9", state: "ended", reason: "network" });
  assert.deepEqual(ended, ["network"], "the new watch's own end still ends it");
  second.stop();
});

test("hidden share reports smallest viewport", async ({ startEkranWatch }) => {
  const fake = setup();
  const watch = startEkranWatch({ shareId: "s_10", room: { kind: "lobby", id: "l1" }, e2eeKey: null, onEnded: () => undefined });
  const { reader, changes } = readerOf(fake);
  const video = videoOf();
  assert.equal(reader.read().w, 640, "a tile waiting for the first picture is a viewer");
  video.videoWidth = 1920;
  video.videoHeight = 1080;
  const unseen = { w: 0, h: 0, dpr: 1.25, fullscreen: false, pip: false, refreshHz: 1 };
  assert.deepEqual(reader.read(), unseen, "a picture no tile shows reports the smallest viewport");
  const host = new FakeNode("div");
  const before = changes.n;
  const unmount = watch.mount(host, "tile");
  assert.ok(changes.n > before, "a tile showing it must send a report");
  assert.equal(reader.read().w, 640);
  document.visibilityState = "hidden";
  const hidden = changes.n;
  document.dispatch("visibilitychange");
  assert.ok(changes.n > hidden, "hiding the window must send a report");
  assert.deepEqual(reader.read(), unseen, "a hidden window reports the smallest viewport");
  document.visibilityState = "visible";
  document.dispatch("visibilitychange");
  assert.equal(reader.read().w, 640, "showing the window again reports the tile");
  const parked = changes.n;
  unmount();
  assert.ok(changes.n > parked, "parking must send a report");
  assert.deepEqual(reader.read(), unseen);
  watch.stop();
});

const run = async () => {
  const modules = await buildWatch();
  for (const { name, run: body } of cases) {
    await body(modules);
    console.log(`  ok  ${name}`);
  }
  process.stdout.write("screen-engine-watch self-check passed\n");
};

run().then(
  () => process.exit(0),
  (error) => {
    process.stderr.write(`${error.stack || error}\n`);
    process.exit(1);
  },
);
