#!/usr/bin/env node
// Self-check for the screen engine's supervisor (src/main/ekran-engine/manager.ts)
// and its protocol mirror (src/shared/screen-engine-protocol.ts).
//
//   - restarts engine within 3s after crash: the engine is killed, a new one
//     is up and has said `ready` within 3 s, and the restore hooks run after
//     that handshake so a share can be re-issued on the new process;
//   - gives up after repeated crashes: an engine that dies on every start is
//     not respawned forever; the manager reports itself unhealthy;
//   - kills engine on quit: dispose() closes stdin (the engine's signal to
//     exit), kills one that does not go, never restarts it, and ignores a
//     ready that arrives after it started;
//   - dispose during restart gap rejects pending send: nothing waits forever
//     on a restart that will not come;
//   - a silent engine or one with another protocol fails its start and is
//     killed; lines that are not JSON objects are dropped; a throwing listener
//     does not stop the others; a missing binary or exit code 2 (bad
//     arguments) goes straight to unhealthy, with no restart loop;
//   - protocol types match engine-ipc.schema.json: every command and event
//     type in the TS mirror has the schema's fields, optionality and literal
//     values, read from the TypeScript compiler, against the committed copy
//     of the schema.
//
// A fake engine (a node script speaking the engine's line protocol) stands in
// for ekran-engine.exe, so nothing captures the screen and no window opens.
//
//   node scripts/check-screen-engine.cjs   (after build:main)
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const ts = require("typescript");

const projectRoot = path.join(__dirname, "..");
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const { ScreenEngineManager } = require(path.join(projectRoot, "dist/main/ekran-engine/manager.js"));

// argv[2]: the mode below; argv[3]: a file that gets the pid of every start.
//   normal          ready at once, answers probe and startShare, leaves on EOF
//   ignore-eof      as normal, but stays after EOF
//   crash-on-start  exits 101 at once
//   bad-args        exits 2 at once, as the engine does for an unknown argument
//   silent          never says ready
//   wrong-protocol  says ready with protocol 2
//   junk-first      writes lines that are not JSON objects, then ready
//   slow-ready      says ready after 300 ms and stays after EOF
const FAKE_ENGINE = `
const mode = process.argv[2];
if (process.argv[3]) require("node:fs").appendFileSync(process.argv[3], process.pid + "\\n");
if (mode === "crash-on-start") process.exit(101);
if (mode === "bad-args") process.exit(2);
const write = (event) => process.stdout.write(JSON.stringify(event) + "\\n");
const ready = () => write({ type: "ready", version: "0.0.0-fake", protocol: mode === "wrong-protocol" ? 2 : 1, pid: process.pid });
if (mode === "junk-first") process.stdout.write("null\\n[1]\\n\\"text\\"\\nnot json\\n");
if (mode === "slow-ready") setTimeout(ready, 300);
else if (mode !== "silent") ready();
let buffer = "";
process.stdin.setEncoding("utf8");
process.stdin.on("data", (chunk) => {
  buffer += chunk;
  let at;
  while ((at = buffer.indexOf("\\n")) !== -1) {
    const command = JSON.parse(buffer.slice(0, at));
    buffer = buffer.slice(at + 1);
    if (command.type === "probe") {
      write({ type: "probeResult", id: command.id, caps: { adapters: [], software: null, error: null } });
    } else if (command.type === "startShare") {
      write({ type: "shareState", id: command.id, shareId: command.shareId, state: "starting" });
    }
  }
});
const stays = mode === "ignore-eof" || mode === "slow-ready" || mode === "silent";
process.stdin.on("end", () => {
  if (!stays) process.exit(0);
});
if (stays) setInterval(() => {}, 1000);
`;

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "ct-screen-engine-"));
const fakeEngine = path.join(tmp, "fake-engine.cjs");
fs.writeFileSync(fakeEngine, FAKE_ENGINE);

const isAlive = (pid) => {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
};

const waitFor = async (predicate, timeoutMs, what) => {
  const until = Date.now() + timeoutMs;
  while (Date.now() < until) {
    if (predicate()) return;
    await sleep(20);
  }
  assert.fail(`timed out waiting for ${what}`);
};

// The manager's warnings would drown the results; a case that needs them passes its own.
const silent = { info() {}, warn() {}, error() {} };
const managerFor = (mode, options = {}, starts) =>
  new ScreenEngineManager({
    command: process.execPath,
    args: [fakeEngine, mode, ...(starts ? [starts] : [])],
    logger: silent,
    ...options,
  });
const startsFile = (name) => path.join(tmp, `${name}.txt`);
const pidsIn = (file) => (fs.existsSync(file) ? fs.readFileSync(file, "utf8").split("\n").filter(Boolean).map(Number) : []);

const cases = [];
const test = (name, run) => cases.push({ name, run });

test("restarts engine within 3s after crash", async () => {
  const manager = managerFor("normal");
  const events = [];
  manager.onEvent((event) => events.push(event));
  const first = await manager.ensureStarted();
  assert.equal(first.protocol, 1);

  // The owner of a share re-issues it on the new engine with a fresh ticket.
  let restores = 0;
  manager.onRestore(async () => {
    restores += 1;
    await manager.send({
      type: "startShare",
      id: "restored",
      shareId: "s1",
      ticket: "fresh",
      controlUrl: "wss://control.invalid",
      source: { kind: "window", hwnd: "1" },
      preset: { width: 1280, height: 720, fps: 30, maxBitrateKbps: 2500 },
      audio: false,
      roomKind: "room",
    });
  });

  const crashedAt = Date.now();
  process.kill(first.pid);
  await waitFor(() => events.some((event) => event.type === "shareState" && event.id === "restored"), 3000, "the restored share");
  assert.ok(Date.now() - crashedAt < 3000, "the engine was not back within 3 s");
  assert.equal(restores, 1, "restore hooks did not run exactly once");

  const second = await manager.ensureStarted();
  assert.notEqual(second.pid, first.pid, "ensureStarted still answers with the crashed engine");
  assert.equal(manager.getHealth(), "ready");
  // Commands go to the new process.
  // The capability probe reads commandsSent to know somebody else is using the
  // engine: its own probe (counted: false) does not move it, anything else does.
  const used = manager.commandsSent;
  await manager.send({ type: "probe", id: "p" }, { counted: false });
  await waitFor(() => events.some((event) => event.type === "probeResult" && event.id === "p"), 1000, "probeResult");
  assert.equal(manager.commandsSent, used, "the feature's own probe counted as engine use");
  await manager.send({ type: "probe", id: "p2" });
  assert.equal(manager.commandsSent, used + 1, "a renderer probe was not counted");
  await manager.send({ type: "startShare", id: "c1", shareId: "s1" });
  assert.equal(manager.commandsSent, used + 2, "a share command was not counted");
  await manager.dispose();
});

test("gives up after repeated crashes", async () => {
  const starts = startsFile("crash-loop");
  const countStarts = () => pidsIn(starts).length;
  const manager = managerFor("crash-on-start", { restartDelayMs: 10, maxRestarts: 3, restartWindowMs: 60_000 }, starts);
  await assert.rejects(manager.ensureStarted());
  await waitFor(() => manager.getHealth() === "unhealthy", 5000, "unhealthy");
  await sleep(200);
  assert.equal(countStarts(), 4, "not one start plus maxRestarts restarts");
  assert.equal(manager.getHealth(), "unhealthy", "restarted after giving up");
  // Within the cool-down a later use fails without a relaunch (F8.8c Minor 10).
  await assert.rejects(manager.send({ type: "probe" }), /cooling down/);
  await sleep(100);
  assert.equal(countStarts(), 4, "a use right after giving up relaunched the engine");
  await manager.dispose();
  // After it, a later use is a fresh attempt.
  const cooled = managerFor("crash-on-start", { restartDelayMs: 10, maxRestarts: 0, restartWindowMs: 50 }, starts);
  await assert.rejects(cooled.ensureStarted());
  await waitFor(() => cooled.getHealth() === "unhealthy", 5000, "unhealthy");
  const before = countStarts();
  await sleep(80);
  await assert.rejects(cooled.send({ type: "probe" }));
  await waitFor(() => countStarts() > before, 5000, "a fresh start after the cool-down");
  await cooled.dispose();
});

test("kills engine on quit", async () => {
  // A well-behaved engine leaves on stdin EOF.
  const polite = managerFor("normal");
  const { pid } = await polite.ensureStarted();
  await polite.dispose();
  assert.equal(isAlive(pid), false, "the engine outlived dispose()");
  assert.equal(polite.getHealth(), "stopped");
  await assert.rejects(polite.ensureStarted(), /disposed/);

  // One that ignores EOF is killed after the grace period, and not restarted.
  const stubborn = managerFor("ignore-eof", { quitGraceMs: 300 });
  const restarted = [];
  stubborn.onHealth((state) => restarted.push(state));
  const stuck = await stubborn.ensureStarted();
  const startedAt = Date.now();
  await stubborn.dispose();
  assert.ok(Date.now() - startedAt < 2000, "dispose() waited too long");
  assert.equal(isAlive(stuck.pid), false, "an engine that ignores EOF survived dispose()");
  await sleep(200);
  assert.ok(!restarted.includes("restarting"), "a disposed engine was restarted");

  // A ready that arrives after dispose() started changes nothing.
  const late = managerFor("slow-ready", { quitGraceMs: 600 });
  const lateStart = late.ensureStarted();
  await sleep(50);
  const lateGone = late.dispose();
  await assert.rejects(lateStart, "a start pending at dispose() did not fail");
  await lateGone;
  assert.equal(late.getHealth(), "stopped", "a late ready revived a disposed manager");

  // Never started: nothing to do.
  await managerFor("normal").dispose();
});

test("dispose during restart gap rejects pending send", async () => {
  const manager = managerFor("normal", { restartDelayMs: 1000 });
  const { pid } = await manager.ensureStarted();
  process.kill(pid);
  await waitFor(() => manager.getHealth() === "restarting", 2000, "restarting");
  const pending = manager.send({ type: "probe", id: "gap" });
  const waiting = manager.ensureStarted();
  const at = Date.now();
  await manager.dispose();
  await assert.rejects(pending, /disposed/);
  await assert.rejects(waiting, /disposed/);
  assert.ok(Date.now() - at < 500, "pending callers waited for the restart timer");
});

test("fails a start when the engine does not say ready in time", async () => {
  const starts = startsFile("silent");
  const manager = managerFor("silent", { readyTimeoutMs: 300, maxRestarts: 0 }, starts);
  await assert.rejects(manager.ensureStarted(), /ready in time/);
  await waitFor(() => manager.getHealth() === "unhealthy", 2000, "unhealthy");
  await waitFor(() => !isAlive(pidsIn(starts)[0]), 2000, "the silent engine to be killed");
  await manager.dispose();
});

test("rejects an engine that speaks another protocol", async () => {
  const starts = startsFile("wrong-protocol");
  const manager = managerFor("wrong-protocol", { maxRestarts: 0 }, starts);
  await assert.rejects(manager.ensureStarted(), /unexpected protocol/);
  await waitFor(() => !isAlive(pidsIn(starts)[0]), 2000, "the engine to be killed");
  await manager.dispose();
});

test("drops lines that are not objects and survives throwing listeners", async () => {
  const warnings = [];
  const manager = managerFor("junk-first", { logger: { ...silent, warn: (...args) => warnings.push(args.join(" ")) } });
  const ready = await manager.ensureStarted();
  assert.equal(ready.type, "ready", "lines before ready were not skipped");
  assert.equal(warnings.filter((line) => /not a JSON object/.test(line)).length, 4, "not every bad line was dropped");

  const heard = [];
  manager.onEvent(() => {
    throw new Error("listener bug");
  });
  manager.onEvent((event) => heard.push(event));
  manager.onHealth(() => {
    throw new Error("listener bug");
  });
  await manager.send({ type: "probe", id: "after-throw" });
  await waitFor(() => heard.some((event) => event.id === "after-throw"), 1000, "the second listener");
  await manager.dispose(); // health "stopped" reaches the throwing listener
  assert.ok(warnings.some((line) => /a listener failed/.test(line)), "the listener failure was not logged");
});

test("does not restart an engine that cannot run", async () => {
  const missing = new ScreenEngineManager({ command: path.join(tmp, "no-such-engine.exe"), logger: silent });
  const health = [];
  missing.onHealth((state) => health.push(state));
  await assert.rejects(missing.ensureStarted());
  await waitFor(() => missing.getHealth() === "unhealthy", 1000, "unhealthy for a missing binary");
  assert.ok(!health.includes("restarting"), "a missing binary was restarted");
  await missing.dispose();

  const starts = startsFile("bad-args");
  const refused = managerFor("bad-args", { restartDelayMs: 10 }, starts);
  await assert.rejects(refused.ensureStarted());
  await waitFor(() => refused.getHealth() === "unhealthy", 1000, "unhealthy for exit code 2");
  await sleep(200);
  assert.equal(pidsIn(starts).length, 1, "an engine that refused its arguments was restarted");
  await refused.dispose();
});

// --- protocol ----------------------------------------------------------------

const schema = JSON.parse(fs.readFileSync(path.join(projectRoot, "src/shared/screen-engine-ipc.schema.json"), "utf8"));
const deref = (node) => {
  while (node && node.$ref) node = schema.$defs[node.$ref.replace("#/$defs/", "")];
  return node;
};

const protocolFile = path.join(projectRoot, "src/shared/screen-engine-protocol.ts");
const program = ts.createProgram([protocolFile], { strict: true, noEmit: true });
const checker = program.getTypeChecker();
const moduleSymbol = checker.getSymbolAtLocation(program.getSourceFile(protocolFile));
const exported = new Map(checker.getExportsOfModule(moduleSymbol).map((symbol) => [symbol.name, symbol]));
const exportedType = (name) => checker.getDeclaredTypeOfSymbol(exported.get(name));

// A type as its union members, undefined left out: an optional field reads as
// T | undefined, and the schema knows no undefined.
const partsOf = (type) =>
  (type.isUnion() ? type.types : [type]).filter((t) => !(t.flags & ts.TypeFlags.Undefined));
const literalSet = (parts, where) =>
  parts.map((t) => {
    assert.ok(t.isLiteral() || t.flags & ts.TypeFlags.BooleanLiteral, `${where}: ${checker.typeToString(t)} is not a literal`);
    return t.value;
  });
const kindOf = (parts, where) => {
  if (parts.length > 0 && parts.every((t) => t.flags & ts.TypeFlags.BooleanLiteral)) return "boolean";
  assert.equal(parts.length, 1, `${where}: unexpected union ${parts.map((t) => checker.typeToString(t)).join(" | ")}`);
  const [type] = parts;
  if (type.flags & ts.TypeFlags.String) return "string";
  if (type.flags & ts.TypeFlags.Number) return "number";
  if (checker.isArrayType(type)) return "array";
  if (type.flags & ts.TypeFlags.Object) return "object";
  return checker.typeToString(type);
};

// Compares one schema node with one TS type (as its union members), recursing
// into objects, arrays and tagged unions. `where` names the spot on failure.
const compare = (node, parts, where) => {
  node = deref(node);
  if (node.const !== undefined) {
    assert.deepEqual(literalSet(parts, where), [node.const], `${where}: const`);
    return;
  }
  if (node.enum) {
    assert.deepEqual(literalSet(parts, where).sort(), [...node.enum].sort(), `${where}: enum`);
    return;
  }
  if (node.oneOf) {
    assert.equal(parts.length, node.oneOf.length, `${where}: union size`);
    for (const branch of node.oneOf) {
      const [key, tag] = Object.entries(deref(branch).properties)
        .filter(([, prop]) => prop.const !== undefined)
        .map(([name, prop]) => [name, prop.const])[0];
      const member = parts.find((m) => {
        const prop = m.getProperty(key);
        return prop && checker.getTypeOfSymbol(prop).value === tag;
      });
      assert.ok(member, `${where}: no TS member with ${key} = ${tag}`);
      compare(branch, [member], `${where}[${tag}]`);
    }
    return;
  }
  const types = Array.isArray(node.type) ? node.type : [node.type];
  const isNull = (t) => t.flags & ts.TypeFlags.Null;
  assert.equal(parts.some(isNull), types.includes("null"), `${where}: nullability`);
  parts = parts.filter((t) => !isNull(t));
  const wanted = types.filter((t) => t !== "null")[0];
  assert.equal(kindOf(parts, where), wanted === "integer" ? "number" : wanted, `${where}: type`);
  if (wanted === "array") {
    compare(node.items, partsOf(checker.getTypeArguments(parts[0])[0]), `${where}[]`);
  } else if (wanted === "object" && node.properties) {
    const props = parts[0].getProperties();
    assert.deepEqual(props.map((p) => p.name).sort(), Object.keys(node.properties).sort(), `${where}: fields`);
    const required = new Set(node.required ?? []);
    for (const prop of props) {
      const optional = (prop.flags & ts.SymbolFlags.Optional) !== 0;
      assert.equal(optional, !required.has(prop.name), `${where}.${prop.name}: optionality`);
      compare(node.properties[prop.name], partsOf(checker.getTypeOfSymbol(prop)), `${where}.${prop.name}`);
    }
  } else if (wanted === "object") {
    // A free-form object in the schema (stats rows, encoder caps): a record.
    assert.ok(checker.getIndexInfosOfType(parts[0]).length > 0, `${where}: expected a Record<string, unknown>`);
  }
};

test("protocol types match engine-ipc.schema.json", async () => {
  compare(schema.$defs.command, partsOf(exportedType("EngineCommand")), "command");
  compare(schema.$defs.event, partsOf(exportedType("EngineEvent")), "event");
  const version = partsOf(checker.getTypeOfSymbol(exported.get("ENGINE_PROTOCOL_VERSION")));
  assert.deepEqual(literalSet(version, "version"), [schema.$defs.ready.properties.protocol.const], "ENGINE_PROTOCOL_VERSION");
});

// A case whose promise never settles leaves node with nothing to wait for, and
// node would exit 0 halfway through. Fail unless the loop finished.
let current = null;
process.exitCode = 1;
process.on("beforeExit", () => {
  if (current) {
    console.error(`  FAIL  ${current}: hung (a promise never settled)`);
    process.exit(1);
  }
});

(async () => {
  let failed = 0;
  for (const { name, run } of cases) {
    current = name;
    try {
      await run();
      console.log(`  ok  ${name}`);
    } catch (error) {
      failed += 1;
      console.error(`  FAIL  ${name}\n${error.stack}`);
    }
  }
  current = null;
  fs.rmSync(tmp, { recursive: true, force: true });
  if (failed) process.exit(1);
  process.exitCode = 0;
  console.log(`screen-engine self-check passed (${cases.length} cases)`);
})();
