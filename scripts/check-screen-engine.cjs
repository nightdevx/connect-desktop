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
//     exit), kills one that does not go, and never restarts it;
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

// argv[2]: "normal" | "ignore-eof" | "crash-on-start"; argv[3]: a file that
// gets one line per start.
const FAKE_ENGINE = `
const mode = process.argv[2];
if (process.argv[3]) require("node:fs").appendFileSync(process.argv[3], "start\\n");
if (mode === "crash-on-start") process.exit(101);
const write = (event) => process.stdout.write(JSON.stringify(event) + "\\n");
write({ type: "ready", version: "0.0.0-fake", protocol: 1, pid: process.pid });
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
process.stdin.on("end", () => {
  if (mode !== "ignore-eof") process.exit(0);
});
if (mode === "ignore-eof") setInterval(() => {}, 1000);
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

const managerFor = (mode, options = {}, starts) =>
  new ScreenEngineManager({ command: process.execPath, args: [fakeEngine, mode, ...(starts ? [starts] : [])], ...options });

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
  await manager.send({ type: "probe", id: "p" });
  await waitFor(() => events.some((event) => event.type === "probeResult" && event.id === "p"), 1000, "probeResult");
  await manager.dispose();
});

test("gives up after repeated crashes", async () => {
  const starts = path.join(tmp, "starts.txt");
  const countStarts = () => (fs.existsSync(starts) ? fs.readFileSync(starts, "utf8").split("\n").filter(Boolean).length : 0);
  const manager = managerFor("crash-on-start", { restartDelayMs: 10, maxRestarts: 3, restartWindowMs: 60_000 }, starts);
  await assert.rejects(manager.ensureStarted());
  await waitFor(() => manager.getHealth() === "unhealthy", 5000, "unhealthy");
  await sleep(200);
  assert.equal(countStarts(), 4, "not one start plus maxRestarts restarts");
  assert.equal(manager.getHealth(), "unhealthy", "restarted after giving up");
  await assert.rejects(manager.send({ type: "probe" }), "a later use did not try a fresh start");
  assert.ok(countStarts() >= 5, "a later use did not try a fresh start");
  await manager.dispose();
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

  // Never started: nothing to do.
  await managerFor("normal").dispose();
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

(async () => {
  let failed = 0;
  for (const { name, run } of cases) {
    try {
      await run();
      console.log(`  ok  ${name}`);
    } catch (error) {
      failed += 1;
      console.error(`  FAIL  ${name}\n${error.stack}`);
    }
  }
  fs.rmSync(tmp, { recursive: true, force: true });
  if (failed) process.exit(1);
  console.log(`screen-engine self-check passed (${cases.length} cases)`);
})();
