#!/usr/bin/env node
// Self-check for what the admin's diagnostics summary shows of a session on the
// own voice server (src/renderer/src/features/admin/voice-rows.ts), and that
// older and LiveKit recordings gain no row.
//
//   node scripts/check-admin-voice.cjs

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { pathToFileURL } = require("node:url");

const projectRoot = path.join(__dirname, "..");

const load = async () => {
  const { build } = await import("vite");
  const cacheRoot = path.join(projectRoot, "node_modules", ".cache");
  fs.mkdirSync(cacheRoot, { recursive: true });
  const outDir = fs.mkdtempSync(path.join(cacheRoot, "ct-admin-voice-"));
  try {
    await build({
      root: projectRoot,
      logLevel: "error",
      configFile: false,
      publicDir: false,
      build: {
        outDir,
        emptyOutDir: true,
        ssr: true,
        lib: {
          entry: path.join(projectRoot, "src/renderer/src/features/admin/voice-rows.ts"),
          formats: ["es"],
          fileName: () => "voice-rows.mjs",
        },
      },
    });
    return await import(pathToFileURL(path.join(outDir, "voice-rows.mjs")).href);
  } finally {
    fs.rmSync(outDir, { recursive: true, force: true });
  }
};

(async () => {
  const { opensToEveryone, voiceRows } = await load();

  assert.deepEqual(voiceRows(null), []);
  assert.deepEqual(voiceRows({}), [], "schema 4 and older");
  assert.deepEqual(voiceRows({ voiceProvider: "livekit" }), []);
  assert.deepEqual(voiceRows({ voiceProvider: "ses" }), [{ label: "Ses sistemi", value: "Ses sunucusu" }]);

  const voice = {
    protection: { burst: 1, clean: 3, later: 0 },
    latencyMs: { n: 4, min: 60, mean: 80, max: 140 },
    bufferMs: null,
    late: 7,
    skipped: 0,
    missedInput: 2,
    missedOutput: 0,
  };
  const values = voiceRows({ voiceProvider: "ses", voice }).map((row) => row.value);
  assert.deepEqual(values, [
    "Ses sunucusu",
    "60 / 80 / 140 ms",
    "—",
    "temiz %75 · art arda kayıp %25 · later %0",
    "7 / 0",
    "2 / 0",
  ]);
  assert.match(voiceRows({ voiceProvider: "livekit", voice })[0].value, /^LiveKit/);

  // Taking the last name out of a trial opens the engine to everybody, which asks first.
  const trial = { enabled: true, calls: false, lobbyIds: ["l1"], guildIds: [], userIds: [] };
  assert.equal(opensToEveryone(trial, { lobbyIds: [] }), true, "emptying the last list");
  assert.equal(opensToEveryone({ ...trial, userIds: ["u1"] }, { lobbyIds: [] }), false, "people still limit it");
  assert.equal(opensToEveryone({ ...trial, enabled: false, lobbyIds: [] }, { enabled: true }), true, "switching on without a list");
  assert.equal(opensToEveryone({ ...trial, lobbyIds: [] }, { calls: true }), false, "already open");
  assert.equal(opensToEveryone(trial, { enabled: false }), false, "switching off");

  console.log("check-admin-voice: ok");
})().catch((error) => {
  console.error(error);
  process.exit(1);
});
