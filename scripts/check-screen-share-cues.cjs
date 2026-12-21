#!/usr/bin/env node
// Self-check for the screen share cues in
// src/renderer/src/features/workspace/hooks/core/use-workspace-audio-cues.ts,
// run against a stand-in for React with the cue player stubbed (nothing plays):
//
//   - an engine share in a room (the roster's screenSharing with provider
//     ekran) plays the share start and stop cues, as a LiveKit share does;
//   - an engine share in a 1:1 call (the peer's ekran share attribute) does too;
//   - a viewer leaving an engine share plays "stopped watching" for the sharer.
//
//   node scripts/check-screen-share-cues.cjs
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { pathToFileURL } = require("node:url");

const projectRoot = path.join(__dirname, "..");

// The same stand-in for React as check-stage-resize.cjs: state, refs, memos
// and effects, with a render loop that repeats until no state changed.
const FAKE_REACT = `
const state = (globalThis.__fakeReact ??= { slots: [], index: 0, effects: [], dirty: false });
const changed = (a, b) => !a || !b || a.length !== b.length || a.some((v, i) => !Object.is(v, b[i]));
export function useState(initial) {
  const i = state.index++;
  if (!(i in state.slots)) {
    const slot = { value: typeof initial === "function" ? initial() : initial };
    slot.set = (next) => {
      const value = typeof next === "function" ? next(slot.value) : next;
      if (!Object.is(value, slot.value)) { slot.value = value; state.dirty = true; }
    };
    state.slots[i] = slot;
  }
  return [state.slots[i].value, state.slots[i].set];
}
export function useRef(initial) {
  const i = state.index++;
  if (!(i in state.slots)) state.slots[i] = { current: initial };
  return state.slots[i];
}
export function useMemo(compute, deps) {
  const i = state.index++;
  const slot = state.slots[i];
  if (!slot || changed(slot.deps, deps)) state.slots[i] = { value: compute(), deps };
  return state.slots[i].value;
}
export function useCallback(fn, deps) { return useMemo(() => fn, deps); }
export function useEffect(effect, deps) {
  const i = state.index++;
  const slot = state.slots[i] ?? (state.slots[i] = { deps: null, cleanup: null });
  if (slot.deps === null || changed(slot.deps, deps)) state.effects.push({ slot, effect, deps });
}
export function __render(hook) {
  let result;
  for (let pass = 0; pass < 20; pass += 1) {
    state.index = 0;
    state.dirty = false;
    result = hook();
    const effects = state.effects.splice(0);
    for (const { slot } of effects) { slot.cleanup?.(); slot.cleanup = null; }
    for (const { slot, effect, deps } of effects) { slot.cleanup = effect() ?? null; slot.deps = deps; }
    if (!state.dirty) return result;
  }
  throw new Error("the hook never settled");
}
export function __reset() { state.slots = []; state.effects = []; state.index = 0; }
`;

const FAKES = {
  "@/features/livekit":
    "export const useScreenWatchersStore = (select) => select({ watchersByUserId: globalThis.__cues.watchers });",
  // Every cue is a recorded call; the real player is never loaded.
  "@/features/sound-effects":
    "export const soundEffectManager = new Proxy({}, { get: (_t, name) => () => globalThis.__cues.played.push(name) });",
};

const build = async () => {
  const { build: viteBuild } = await import("vite");
  const cacheRoot = path.join(projectRoot, "node_modules", ".cache");
  fs.mkdirSync(cacheRoot, { recursive: true });
  const outDir = fs.mkdtempSync(path.join(cacheRoot, "ct-screen-share-cues-"));
  const fakeReact = path.join(outDir, "fake-react.mjs");
  fs.writeFileSync(fakeReact, FAKE_REACT);
  try {
    await viteBuild({
      root: projectRoot,
      logLevel: "error",
      configFile: false,
      publicDir: false,
      resolve: { alias: { react: fakeReact, "@shared": path.join(projectRoot, "src/shared") } },
      plugins: [
        {
          name: "fakes",
          enforce: "pre",
          resolveId: (id) => (Object.hasOwn(FAKES, id) ? `\0fake:${id}` : null),
          load: (id) => (id.startsWith("\0fake:") ? FAKES[id.slice("\0fake:".length)] : null),
        },
      ],
      build: {
        outDir: path.join(outDir, "out"),
        emptyOutDir: true,
        ssr: true,
        lib: {
          entry: path.join(projectRoot, "src/renderer/src/features/workspace/hooks/core/use-workspace-audio-cues.ts"),
          formats: ["es"],
        },
      },
    });
    const cues = await import(pathToFileURL(path.join(outDir, "out", "use-workspace-audio-cues.mjs")).href);
    const react = await import(pathToFileURL(fakeReact).href);
    return { ...cues, ...react };
  } finally {
    fs.rmSync(outDir, { recursive: true, force: true });
  }
};

globalThis.window = { setTimeout: () => 0, clearTimeout: () => undefined };
globalThis.__cues = { played: [], watchers: {} };

const member = (userId, screen = false) => ({
  userId,
  username: userId,
  joinedAt: "",
  muted: false,
  serverMuted: false,
  deafened: false,
  speaking: false,
  screenSharing: screen,
  ...(screen ? { screenProvider: "ekran", screenProducerId: `share_${userId}` } : {}),
});
const media = (extra = {}) => ({ cameraEnabled: false, screenAvailable: false, ...extra });

const run = async () => {
  const { useWorkspaceAudioCues, __render, __reset } = await build();
  const played = globalThis.__cues.played;
  const room = (props) => () =>
    useWorkspaceAudioCues({ liveKitConnectionState: "connected", currentUserId: "me", ...props });

  // a room: the roster carries the engine share
  __reset();
  const streams = { me: media(), bob: media() };
  __render(room({ activeLobbyId: "l1", lobbyMembers: [member("me"), member("bob")], remoteParticipantStreams: streams }));
  __render(room({ activeLobbyId: "l1", lobbyMembers: [member("me"), member("bob", true)], remoteParticipantStreams: streams }));
  assert.deepEqual(played, ["playScreenEnabled"], "an engine share start played no cue");
  __render(room({ activeLobbyId: "l1", lobbyMembers: [member("me"), member("bob")], remoteParticipantStreams: streams }));
  assert.deepEqual(played.splice(0), ["playScreenEnabled", "playScreenDisabled"], "an engine share stop played no cue");

  // a 1:1 call: the peer's ekran share attribute
  __reset();
  const call = (streamsNow) => room({ activeLobbyId: "call_c1", lobbyMembers: [member("me"), member("bob")], remoteParticipantStreams: streamsNow });
  __render(call({ me: media(), bob: media() }));
  __render(call({ me: media(), bob: media({ ekranShareId: "s1" }) }));
  __render(call({ me: media(), bob: media() }));
  assert.deepEqual(played.splice(0), ["playScreenEnabled", "playScreenDisabled"], "a call engine share played no cue");

  // the sharer hears a viewer leave their engine share
  __reset();
  const own = [member("me", true), member("bob"), member("carol")];
  const props = { activeLobbyId: "l2", lobbyMembers: own, remoteParticipantStreams: { me: media(), bob: media(), carol: media() } };
  globalThis.__cues.watchers = { me: ["bob", "carol"] };
  __render(room(props));
  globalThis.__cues.watchers = { me: ["bob"] };
  __render(room(props));
  assert.deepEqual(played.splice(0), ["playStreamViewerLeft"], "a viewer leaving an engine share played no cue");

  process.stdout.write("screen-share-cues self-check passed\n");
};

run().then(
  () => process.exit(0),
  (error) => {
    process.stderr.write(`${error.stack || error}\n`);
    process.exit(1);
  },
);
