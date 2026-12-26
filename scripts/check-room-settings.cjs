#!/usr/bin/env node
// Self-check for what the room dialogs send: from the hook behind "Yeni oda
// oluştur" and "Oda ayarları" (use-workspace-lobby-actions.ts) through the IPC
// handler and its schema to the request body. Every layer names its fields one
// by one, and a room's feature switches were once dropped on the way.
//
//   CREATE    the create route refuses fields it does not know, so the switches
//             go in an update right after, and only when one was touched
//   SAVE      an untouched voice engine switch is not sent: the server refuses
//             it from anybody but an admin, and the whole save with it
//
//   node scripts/check-room-settings.cjs

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { pathToFileURL } = require("node:url");

const projectRoot = path.join(__dirname, "..");
const src = path.join(projectRoot, "src").replace(/\\/g, "/");

const FAKES = {
  react: "export const useState = (value) => [value, () => {}];",
  "../../services": `
    const call = (channel) => (payload) => globalThis.handlers[channel]({}, payload);
    export default { createLobby: call("desktop:lobbies-create"), updateLobby: call("desktop:lobbies-update") };`,
  "@/features/voice": "export const voiceConnectRequest = () => ({});",
  "@/features/sound-effects": "export const soundEffectManager = {};",
  "@/features/workspace/workspace-utils": "export const getApiErrorMessage = (error) => error.message;",
  "@/features/guilds":
    'export const useGuildUi = { getState: () => ({ viewingGuildId: null, selectedGuildId: "night" }) };',
  "../handle":
    "globalThis.handlers = {}; export const handle = (channel, run) => { globalThis.handlers[channel] = run; };",
  "../context": `
    export const backendClient = { get lobby() { return globalThis.lobbyClient; } };
    export const streamHub = {};
    export const ok = (data) => ({ ok: true, data });
    export const fail = (error) => ({ ok: false, error: { code: "REFUSED", message: String(error.message) } });
    export const withAccessToken = (run) => run("token");`,
  "../../ses-engine/voice-engine": "export const waitForVoiceEngine = async () => false;",
  entry: `
    export { useWorkspaceLobbyActions } from "${src}/renderer/src/features/workspace/hooks/lobby/use-workspace-lobby-actions.ts";
    export { registerLobbyHandlers } from "${src}/main/ipc/handlers/lobby-handlers.ts";
    export { LobbyClient } from "${src}/main/clients/lobby-client.ts";`,
};

const load = async () => {
  const { build } = await import("vite");
  const cacheRoot = path.join(projectRoot, "node_modules", ".cache");
  fs.mkdirSync(cacheRoot, { recursive: true });
  const outDir = fs.mkdtempSync(path.join(cacheRoot, "ct-room-settings-"));
  try {
    await build({
      root: projectRoot,
      logLevel: "error",
      configFile: false,
      publicDir: false,
      resolve: { alias: { "@shared": path.join(projectRoot, "src/shared") } },
      plugins: [
        {
          name: "fakes",
          enforce: "pre",
          resolveId: (id) => (id in FAKES ? `\0fake:${id}` : null),
          load: (id) => (id.startsWith("\0fake:") ? FAKES[id.slice(6)] : null),
        },
      ],
      build: {
        outDir,
        emptyOutDir: true,
        ssr: true,
        rollupOptions: {
          input: "entry",
          external: ["electron"],
          output: { format: "es", entryFileNames: "out.mjs" },
        },
      },
    });
    return await import(pathToFileURL(path.join(outDir, "out.mjs")).href);
  } finally {
    fs.rmSync(outDir, { recursive: true, force: true });
  }
};

(async () => {
  const { useWorkspaceLobbyActions, registerLobbyHandlers, LobbyClient } = await load();

  let sent = [];
  let refuse = null;
  globalThis.lobbyClient = new LobbyClient({
    request: async (route, init) => {
      sent.push({ call: `${init.method} ${route}`, body: JSON.parse(init.body) });
      if (init.method === refuse) throw new Error("refused");
      return { lobby: { id: "deneme", name: "Deneme" } };
    },
  });
  registerLobbyHandlers();

  let said = "";
  const { createLobby, updateLobby } = useWorkspaceLobbyActions({
    setKnownLobbies: () => {},
    setStatus: (message) => {
      said = message;
    },
    hasLiveSnapshotRef: { current: true },
  });
  const after = async (run) => {
    sent = [];
    assert.equal(await run(), true);
    return sent;
  };
  const create = (features, voiceEngine) => () =>
    createLobby("Deneme", false, [], undefined, false, undefined, features, voiceEngine);

  // CREATE
  let [first, second] = await after(create([], true));
  assert.equal(first.call, "POST /lobby/rooms");
  assert.equal("voiceEngine" in first.body, false, "the create route does not know the switch");
  assert.equal(second?.call, "PATCH /lobby/rooms/deneme", "the switch follows in an update");
  assert.equal(second.body.voiceEngine, true);

  [first, second] = await after(create(["music"], false));
  assert.deepEqual(second.body.disabledFeatures, ["music"]);
  assert.equal("voiceEngine" in second.body, false, "off is what a new room is; only an admin may say so");

  assert.equal((await after(create([], false))).length, 1, "nothing switched, nothing more to send");

  refuse = "PATCH";
  await after(create([], true));
  assert.match(said, /Oda ayarları/, "a room made without its switch says where to finish");
  refuse = null;

  // SAVE
  const save = (features, voiceEngine) => () =>
    updateLobby("deneme", "Deneme", false, [], undefined, 0, features, voiceEngine);
  [first] = await after(save([]));
  assert.equal("voiceEngine" in first.body, false, "an untouched switch is not sent");
  [first] = await after(save(["music"], false));
  assert.equal(first.body.voiceEngine, false);
  assert.deepEqual(first.body.disabledFeatures, ["music"]);

  console.log("check-room-settings: ok");
})().catch((error) => {
  console.error(error);
  process.exit(1);
});
