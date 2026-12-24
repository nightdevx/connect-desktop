#!/usr/bin/env node
// Self-check for what the settings screen knows of the voice engine
// (voice-engine-preferences.ts, voice-engine-devices.ts, voice-engine-net-test.ts).
//
//   MIGRATION  the browser's devices are found by name once; one that is not
//              there is the system's, and said so
//   DEVICES    a pick reaches the browser's choice too; an unplugged one is kept
//   STATE      the snapshot and the events give the state the screen shows
//   NET TEST   blocked UDP with a working tunnel is a warning, not a failure
//
//   node scripts/check-voice-engine-settings.cjs

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { pathToFileURL } = require("node:url");

const projectRoot = path.join(__dirname, "..");
const features = path.join(projectRoot, "src/renderer/src/features").replace(/\\/g, "/");

const load = async () => {
  const { build } = await import("vite");
  const cacheRoot = path.join(projectRoot, "node_modules", ".cache");
  fs.mkdirSync(cacheRoot, { recursive: true });
  const outDir = fs.mkdtempSync(path.join(cacheRoot, "ct-voice-engine-settings-"));
  try {
    await build({
      root: projectRoot,
      logLevel: "error",
      configFile: false,
      publicDir: false,
      resolve: { alias: { "@shared": path.join(projectRoot, "src/shared") } },
      plugins: [
        {
          name: "entry",
          enforce: "pre",
          resolveId: (id) =>
            id === "entry" ? "\0entry" : id === "@/features/livekit" ? "\0livekit" : null,
          load: (id) =>
            id === "\0entry"
              ? `export * from "${features}/workspace/voice-engine-preferences.ts";
                 export * from "${features}/voice/store/voice-engine-devices.ts";
                 export * from "${features}/voice/store/voice-engine-net-test.ts";`
              : id === "\0livekit"
                ? "export const AUDIO_LOSS_WARN_PCT = 2; export const AUDIO_RTT_WARN_MS = 200;"
                : null,
        },
      ],
      build: {
        outDir,
        emptyOutDir: true,
        ssr: true,
        rollupOptions: { input: "entry", output: { format: "es", entryFileNames: "out.mjs" } },
      },
    });
    return await import(pathToFileURL(path.join(outDir, "out.mjs")).href);
  } finally {
    fs.rmSync(outDir, { recursive: true, force: true });
  }
};

const device = (id, name, more = {}) => ({
  id,
  name,
  default: false,
  communications: false,
  handsFree: false,
  ...more,
});

const main = async () => {
  const m = await load();

  const devices = {
    inputs: [
      device("in-usb", "Mikrofon (USB Audio)"),
      device("in-sys", "Mikrofon (Realtek)", { communications: true }),
      device("twin-1", "Mikrofon (Twin)"),
      device("twin-2", "Mikrofon (Twin)"),
    ],
    outputs: [device("out-bt", "Kulaklık (WH-1000XM4)", { default: true })],
  };
  const browserInputs = [
    { deviceId: "default", label: "Varsayılan - Mikrofon (Realtek)" },
    { deviceId: "b-usb", label: "Mikrofon (USB Audio) (046d:0a4d)" },
    { deviceId: "b-twin", label: "Mikrofon (Twin)" },
  ];
  const browserOutputs = [{ deviceId: "b-bt", label: "Kulaklık (WH-1000XM4) (Bluetooth)" }];
  const preferences = {
    selectedAudioInputDeviceId: "b-usb",
    selectedAudioOutputDeviceId: "b-bt",
    echoCancellationEnabled: true,
    enhancedNoiseSuppressionEnabled: true,
    noiseSuppressionPreset: "balanced",
    microphoneVolume: 120,
  };
  const migrate = (patch) =>
    m.migrateToVoiceEngine({ ...preferences, ...patch }, browserInputs, browserOutputs, devices);

  assert.deepEqual(
    migrate({}),
    {
      engine: {
        inputDeviceId: "in-usb",
        outputDeviceId: "out-bt",
        echo: "auto",
        windowsProcessing: [],
      },
      lost: false,
    },
    "MIGRATION: Chromium's USB and Bluetooth endings are not part of the name",
  );
  assert.equal(migrate({ echoCancellationEnabled: false }).engine.echo, "off", "MIGRATION: echo");
  for (const id of ["b-gone", "b-twin"]) {
    const { engine, lost } = migrate({ selectedAudioInputDeviceId: id });
    assert.deepEqual([engine.inputDeviceId, lost], [null, true], `MIGRATION: ${id} is not certain`);
  }
  for (const id of [null, "default", "communications"]) {
    const { engine, lost } = migrate({ selectedAudioInputDeviceId: id });
    assert.deepEqual([engine.inputDeviceId, lost], [null, false], `MIGRATION: ${id} is the system's`);
  }

  assert.equal(m.readVoiceEnginePreferences(undefined), undefined, "not migrated yet");
  assert.deepEqual(
    m.readVoiceEnginePreferences({ inputDeviceId: 5, echo: "loud", windowsProcessing: ["a", 1] }),
    { inputDeviceId: null, outputDeviceId: null, echo: "auto", windowsProcessing: ["a"] },
    "stored preferences are not trusted",
  );

  const pick = (id) => m.withEngineDevice(preferences, "input", id, devices, browserInputs);
  assert.equal(pick("in-usb").selectedAudioInputDeviceId, "b-usb", "DEVICES: the browser's too");
  assert.equal(pick("in-usb").engine.inputDeviceId, "in-usb", "DEVICES");
  assert.equal(pick("in-sys").selectedAudioInputDeviceId, null, "DEVICES: never a virtual entry");
  assert.equal(pick(null).selectedAudioInputDeviceId, null, "DEVICES: the system's");

  const twins = [...browserInputs, { deviceId: "b-twin-2", label: "Mikrofon (Twin)" }];
  const pickTwin = (selectedAudioInputDeviceId) =>
    m.withEngineDevice({ ...preferences, selectedAudioInputDeviceId }, "input", "twin-2", devices, twins)
      .selectedAudioInputDeviceId;
  assert.equal(pickTwin("b-twin-2"), "b-twin-2", "DEVICES: of two by that name the one in use stays");
  assert.equal(pickTwin("b-usb"), "b-twin", "DEVICES: else the first by that name, never the one before");

  // The browser's half, brought back in line with the menu, which shows the engine's.
  const follow = (inputDeviceId, selectedAudioInputDeviceId, inputs = browserInputs) => {
    const { preferences: next, unmatched } = m.followEngineDevices(
      { ...preferences, selectedAudioInputDeviceId, engine: { ...m.DEFAULT_VOICE_ENGINE_PREFERENCES, inputDeviceId } },
      devices,
      inputs,
      browserOutputs,
    );
    return [next.selectedAudioInputDeviceId, unmatched];
  };
  assert.deepEqual(follow("in-usb", null), ["b-usb", []], "FOLLOW: plugged in again");
  assert.deepEqual(follow("in-usb", "b-twin"), ["b-usb", []], "FOLLOW: not the one the menu does not show");
  assert.deepEqual(follow("in-sys", null), [null, ["input"]], "FOLLOW: the browser has none by that name");
  assert.deepEqual(follow("gone", null), [null, []], "FOLLOW: an unplugged one is told elsewhere");
  assert.deepEqual(follow("in-usb", null, [{ deviceId: "", label: "" }]), [null, []], "FOLLOW: no permission yet");
  assert.deepEqual(follow(null, "b-usb"), ["b-usb", []], "FOLLOW: nothing picked, nothing changed");

  const shell = fs.readFileSync(path.join(projectRoot, "src/renderer/src/app/WorkspaceShell.tsx"), "utf8");
  assert.match(
    shell.slice(shell.indexOf("// An unplugged device must not stay selected")),
    /^[\s\S]{0,600}?if \(voiceCarrier === "ses"\) \{\s*return;/,
    "UNPLUGGED: only a room the engine carries keeps the browser's device",
  );

  const engine = { ...m.DEFAULT_VOICE_ENGINE_PREFERENCES, inputDeviceId: "gone" };
  assert.deepEqual(m.missingEngineDevices(engine, devices), ["input"], "DEVICES: unplugged");
  assert.equal(m.currentMicrophone(engine, devices.inputs).id, "in-sys", "DEVICES: stands in");

  const [setDevices, setProcessing] = m.microphoneCommands({ ...preferences, engine });
  assert.equal(setDevices.input, "gone", "DEVICES: the engine is asked for the picked one");
  assert.deepEqual(
    setProcessing,
    { type: "setProcessing", noise: "balanced", echo: "auto", gain: true, microphonePercent: 120 },
    "processing as set",
  );
  assert.equal(
    m.microphoneCommands({ ...preferences, enhancedNoiseSuppressionEnabled: false })[1].noise,
    "off",
  );

  assert.deepEqual([-100, -60, -30, 0, 3].map(m.meterPercent), [0, 0, 50, 100, 100], "meter");
  assert.equal(
    m.describeEffects(["noise-suppression", "deep-noise-suppression", "{guid}"]),
    "gürültü bastırma ve başka bir ses efekti",
    "effects in plain words, each once",
  );

  const open = { type: "deviceState", direction: "input", state: "open", device: "in-usb", effects: [], error: null };
  assert.deepEqual(
    m.fromVoiceEngineSnapshot({ available: true, room: { kind: "room", id: "r" }, devices, input: open, output: null }),
    { available: true, inRoom: true, devices, input: open, output: null },
    "STATE: the snapshot",
  );
  assert.deepEqual(m.applyVoiceEngineEvent(open), { input: open }, "STATE: device");
  assert.deepEqual(m.applyVoiceEngineEvent({ type: "connection", state: "waiting" }), { inRoom: true });
  assert.deepEqual(m.applyVoiceEngineEvent({ type: "connection", state: "idle" }), { inRoom: false });
  assert.deepEqual(m.applyVoiceEngineEvent({ type: "roomLost" }), { inRoom: false });
  assert.equal(m.applyVoiceEngineEvent({ type: "levels" }), null, "STATE: levels change nothing");

  const step = (name, state, more = {}) => ({
    type: "netTestStep",
    step: name,
    state,
    rttMs: null,
    lossPct: null,
    jitterMs: null,
    ...more,
  });
  const grade = (...events) =>
    m.gradeVoiceNetTest(new Map(events.map((event) => [event.step, event]))).map((s) => s.status);
  assert.deepEqual(
    grade(step("control", "passed"), step("udp", "failed"), step("voice", "failed"), step("tunnel", "passed"), step("reconnect", "passed")),
    ["passed", "warned", "skipped", "passed", "passed"],
    "NET TEST: UDP blocked, tunnel fine",
  );
  assert.deepEqual(
    grade(step("control", "passed"), step("udp", "failed"), step("voice", "failed"), step("tunnel", "failed"), step("reconnect", "failed")),
    ["passed", "failed", "failed", "failed", "failed"],
    "NET TEST: no way at all",
  );
  assert.deepEqual(
    grade(...["control", "udp", "voice", "tunnel", "reconnect"].map((name) => step(name, "failed"))),
    ["failed", "skipped", "skipped", "skipped", "skipped"],
    "NET TEST: no server",
  );
  assert.deepEqual(
    grade(step("control", "passed"), step("udp", "passed"), step("voice", "passed", { lossPct: 6 }), step("tunnel", "failed"), step("reconnect", "running")),
    ["passed", "passed", "warned", "warned", "running"],
    "NET TEST: loss, and a tunnel nobody needs",
  );

  // The store: one test at a time, over with the last step, or with a refusal.
  let emit;
  let asked = 0;
  let answer = { ok: true, data: { sent: true } };
  globalThis.window = {
    desktopApi: {
      onVoiceEngineEvent: (listener) => {
        emit = listener;
        return () => {
          emit = null;
        };
      },
      voiceEngineNetTest: async () => {
        asked += 1;
        return answer;
      },
    },
  };
  const store = m.useVoiceNetTestStore;
  const run = store.getState().start();
  await store.getState().start();
  assert.equal(asked, 1, "NET TEST: a second start while one runs asks nothing");
  for (const name of ["control", "udp", "voice", "tunnel", "reconnect"]) {
    emit(step(name, "running"));
    emit(step(name, "passed"));
  }
  await run;
  assert.equal(store.getState().running, false);
  assert.equal(emit, null, "NET TEST: stops listening");
  assert.ok(store.getState().steps.every((s) => s.status === "passed"));

  answer = { ok: false, error: { message: "Test sürüyor" } };
  await store.getState().start();
  assert.equal(store.getState().running, false);
  assert.ok(store.getState().error, "NET TEST: a refusal is shown");

  console.log("voice-engine-settings self-check passed (migration, devices, following, unplugged, state, network test)");
};

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
