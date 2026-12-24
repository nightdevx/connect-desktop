#!/usr/bin/env node
// Self-check for the app's own sound on its way to the voice engine:
// src/main/ses-engine/page-sound.ts against a fake sound pipe and a fake
// electron, and the page's resampler.
//
//   REQUEST  only the page that asked, only its main frame, only sound, once;
//            before and after that there is no display-media handler at all, so
//            every other getDisplayMedia is refused as it always was;
//   FRAMING  the samples arrive byte for byte, half frames and foreign data not;
//   DROPPING a pipe that does not read costs the oldest sound, 100 ms wait at most;
//   ENDING   port closed, pipe closed, page reloaded, engine gone: the other side ends too;
//   RATE     a capture at another rate becomes 48 kHz, clean and as long as it was.
//
//   node scripts/check-page-sound.cjs   (after build:main)
const assert = require("node:assert/strict");
const { EventEmitter } = require("node:events");
const fs = require("node:fs");
const Module = require("node:module");
const net = require("node:net");
const os = require("node:os");
const path = require("node:path");
const ts = require("typescript");

const projectRoot = path.join(__dirname, "..");
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const waitFor = async (predicate, what) => {
  for (let i = 0; i < 500; i += 1) {
    if (predicate()) return;
    await sleep(10);
  }
  assert.fail(`timed out waiting for: ${what}`);
};

// Two ends; a close on one is heard on the other, as with MessageChannelMain.
class FakePort extends EventEmitter {
  start() {}
  postMessage(data) {
    this.other.emit("message", { data });
  }
  close() {
    if (this.closed) return;
    this.closed = this.other.closed = true;
    this.emit("close");
    this.other.emit("close");
  }
}
const ipcMain = new EventEmitter();
const fakeElectron = {
  app: { isPackaged: true },
  ipcMain,
  MessageChannelMain: class {
    constructor() {
      this.port1 = new FakePort();
      this.port2 = new FakePort();
      this.port1.other = this.port2;
      this.port2.other = this.port1;
    }
  },
};
const originalLoad = Module._load;
Module._load = function (request, ...rest) {
  return request === "electron" ? fakeElectron : originalLoad.call(this, request, ...rest);
};
const { installPageSound, setPageSoundPipe, MAX_QUEUED_BYTES, MAX_SOUNDS } = require(
  path.join(projectRoot, "dist/main/ses-engine/page-sound.js"),
);
console.warn = () => undefined;

const CHANNEL = "desktop:sound-port";
const makePage = () => {
  const answers = new Map();
  const page = Object.assign(new EventEmitter(), {
    answers,
    handler: null,
    gestures: 0,
    session: { setDisplayMediaRequestHandler: (handler) => (page.handler = handler) },
    mainFrame: {
      url: "file:///app/index.html",
      executeJavaScript: async (_code, gesture) => void (page.gestures += gesture ? 1 : 0),
    },
    isDestroyed: () => false,
    postMessage: (channel, id, ports = []) => {
      assert.equal(channel, CHANNEL);
      answers.set(id, ports[0] ?? null);
    },
  });
  return page;
};
const ask = async (page, id, capture = false) => {
  ipcMain.emit(CHANNEL, { sender: page, senderFrame: page.mainFrame }, id, capture);
  await waitFor(() => page.answers.has(id), `an answer to ${id}`);
  return page.answers.get(id);
};

let pipes = 0;
const openPipe = async ({ paused = false } = {}) => {
  const name = `ct-page-sound-${process.pid}-${(pipes += 1)}`;
  const pipe = {
    path: process.platform === "win32" ? `\\\\.\\pipe\\${name}` : path.join(os.tmpdir(), name),
    sounds: [],
  };
  const server = net.createServer({ pauseOnConnect: paused }, (socket) => {
    const sound = { socket, chunks: [], ended: false };
    sound.bytes = () => Buffer.concat(sound.chunks);
    pipe.sounds.push(sound);
    socket.on("error", () => undefined);
    socket.on("close", () => (sound.ended = true));
    if (!paused) socket.on("data", (data) => sound.chunks.push(data));
  });
  pipe.close = () => {
    for (const { socket } of pipe.sounds) socket.destroy();
    server.close();
  };
  await new Promise((resolve) => server.listen(pipe.path, resolve));
  return pipe;
};

const request = (handler, frame, wants = {}) => {
  let answer;
  handler(
    { frame, audioRequested: true, videoRequested: false, userGesture: true, ...wants },
    (streams) => (answer = streams),
  );
  return answer;
};

const checkRequests = async () => {
  const pipe = await openPipe();
  const page = makePage();

  assert.equal(await ask(page, 1, true), null, "no engine: no port");
  assert.equal(page.handler, null, "no engine: nobody may capture");

  setPageSoundPipe(pipe.path);
  assert.ok(await ask(page, 2), "a sound of its own gets a port");
  assert.equal(page.handler, null, "and no permission to capture");

  assert.ok(await ask(page, 3, true));
  assert.equal(page.gestures, 1, "the page gets the user gesture getDisplayMedia wants");
  const own = page.mainFrame;
  const inner = { url: "file:///app/index.html" };
  assert.equal(request(page.handler, inner), null, "an inner frame is refused");
  assert.equal(request(page.handler, null), null, "a frame that is gone is refused");
  assert.equal(request(page.handler, own, { videoRequested: true }), null, "the old screen share is refused");
  assert.equal(request(page.handler, own, { audioRequested: false }), null, "a request without sound is refused");
  const granted = request(page.handler, own);
  assert.equal(granted.audio, own);
  assert.equal(granted.video, undefined);
  assert.equal(granted.enableLocalEcho, false, "the page falls silent on this machine");
  await waitFor(() => page.handler === null, "the handler to go after one use");

  // Not from the page's main frame.
  ipcMain.emit(CHANNEL, { sender: page, senderFrame: inner }, 9, true);
  ipcMain.emit(CHANNEL, { sender: page, senderFrame: { url: "https://example.com/" } }, 9, true);
  await sleep(100);
  assert.equal(page.answers.has(9), false);
  assert.equal(page.handler, null);

  for (let id = 10; id < 10 + MAX_SOUNDS - 2; id += 1) assert.ok(await ask(page, id));
  assert.equal(await ask(page, 50), null, "the engine takes 8 at a time");

  setPageSoundPipe(null);
  pipe.close();
  setPageSoundPipe(`${pipe.path}-missing`);
  assert.equal(await ask(page, 51, true), null, "a pipe that is not there: no port");
  assert.equal(page.handler, null);
};

const checkFraming = async () => {
  const pipe = await openPipe();
  setPageSoundPipe(pipe.path);
  const port = await ask(makePage(), 1);
  const sent = [];
  for (let i = 0; i < 50; i += 1) {
    const chunk = Float32Array.from({ length: 960 }, (_, n) => (n % 2 ? -1 : 1) * (i + n / 1000));
    sent.push(Buffer.from(chunk.buffer));
    port.postMessage(chunk);
    // None of these may shift the stream.
    port.postMessage(new Float32Array(3));
    port.postMessage(new Float32Array(MAX_QUEUED_BYTES));
    port.postMessage(new Uint8Array(8));
    port.postMessage("sound");
    port.postMessage(null);
    await sleep(2);
  }
  const all = Buffer.concat(sent);
  await waitFor(() => pipe.sounds[0].bytes().length >= all.length, "the whole sound");
  assert.ok(pipe.sounds[0].bytes().equals(all), "byte for byte");
  pipe.close();
};

const checkDropping = async () => {
  const pipe = await openPipe({ paused: true });
  setPageSoundPipe(pipe.path);
  const port = await ask(makePage(), 1);
  await waitFor(() => pipe.sounds.length === 1, "the connection");
  const SENT = 500;
  for (let i = 1; i <= SENT; i += 1) {
    port.postMessage(new Float32Array(960).fill(i));
    if (i % 10 === 0) await sleep(1);
  }
  await sleep(50);
  const [sound] = pipe.sounds;
  sound.socket.on("data", (data) => sound.chunks.push(data));
  sound.socket.resume();
  const last = () => {
    const bytes = sound.bytes();
    return bytes.length >= 4 ? bytes.readFloatLE(bytes.length - 4) : 0;
  };
  await waitFor(() => last() === SENT, "the newest sound");
  const bytes = sound.bytes();
  const got = [];
  assert.equal(bytes.length % 3840, 0, "whole chunks only");
  for (let at = 0; at < bytes.length; at += 3840) {
    got.push(bytes.readFloatLE(at));
    assert.equal(bytes.readFloatLE(at + 3836), got.at(-1), "a chunk is never cut");
  }
  assert.ok(got.every((value, i) => i === 0 || value > got[i - 1]), "in order");
  const hole = got.findLastIndex((value, i) => i > 0 && value !== got[i - 1] + 1);
  assert.ok(hole > 0, "the oldest went");
  const tail = got.length - hole;
  assert.ok(tail * 3840 <= MAX_QUEUED_BYTES, `at most 100 ms waited, got ${tail * 10} ms`);
  pipe.close();
};

const checkEnding = async () => {
  const pipe = await openPipe();
  setPageSoundPipe(pipe.path);
  const page = makePage();

  const first = await ask(page, 1);
  await waitFor(() => pipe.sounds.length === 1, "the first sound");
  first.close();
  await waitFor(() => pipe.sounds[0].ended, "the connection to end with the port");

  const second = await ask(page, 2);
  await waitFor(() => pipe.sounds.length === 2, "the second sound");
  pipe.sounds[1].socket.destroy();
  await waitFor(() => second.closed, "the port to end with the connection");

  const reloaded = await ask(page, 5);
  page.emit("did-navigate");
  await waitFor(() => reloaded.closed, "the port to end with its page");
  assert.equal(page.listenerCount("did-navigate"), 0, "nothing stays on the page");

  const third = await ask(page, 3);
  setPageSoundPipe(null);
  await waitFor(() => third.closed, "the port to end with the engine");
  assert.equal(await ask(page, 4), null);
  pipe.close();
};

const checkResampler = () => {
  const source = fs.readFileSync(path.join(projectRoot, "src/renderer/src/services/page-sound-resampler.ts"), "utf8");
  const { outputText } = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  });
  const module = { exports: {} };
  new Function("module", "exports", outputText)(module, module.exports);
  const { createResampler } = module.exports;

  const convert = (rate, hz) => {
    const resample = createResampler(rate);
    const out = [];
    let at = 0;
    // A second in pieces of uneven length, as nothing promises 10 ms.
    while (at < rate) {
      const length = Math.min(rate - at, 100 + ((at * 7) % 400));
      out.push(...resample(Float32Array.from({ length }, (_, i) => Math.sin((2 * Math.PI * hz * (at + i)) / rate))));
      at += length;
    }
    return out;
  };
  for (const rate of [32_000, 44_100, 96_000, 192_000]) {
    for (const hz of [440, 10_000]) {
      const out = convert(rate, hz);
      assert.ok(Math.abs(out.length - 48_000) < 100, `${rate}: a second stays a second, got ${out.length}`);
      // Whatever is not the sine it should be (least squares on sine and cosine).
      const w = (2 * Math.PI * hz) / 48_000;
      const part = out.slice(480, 480 + 43_200);
      let s = 0;
      let c = 0;
      part.forEach((value, i) => {
        s += (2 * value * Math.sin(w * i)) / part.length;
        c += (2 * value * Math.cos(w * i)) / part.length;
      });
      const rest = Math.sqrt(
        part.reduce((sum, value, i) => sum + (value - s * Math.sin(w * i) - c * Math.cos(w * i)) ** 2, 0) / part.length,
      );
      assert.ok(Math.abs(Math.hypot(s, c) - 1) < 0.02, `${rate}, ${hz} Hz: level ${Math.hypot(s, c)}`);
      assert.ok(rest < 0.001, `${rate}, ${hz} Hz: noise ${rest}`);
    }
  }
  // What 48 kHz cannot carry does not fold back.
  assert.ok(Math.max(...convert(96_000, 30_000).slice(480).map(Math.abs)) < 0.01, "no aliasing");
};

const main = async () => {
  installPageSound();
  await checkRequests();
  await checkFraming();
  await checkDropping();
  await checkEnding();
  checkResampler();
  console.log("page sound: ok");
};

main().then(
  () => process.exit(0),
  (error) => {
    console.error(error);
    process.exit(1);
  },
);
