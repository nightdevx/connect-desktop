#!/usr/bin/env node
// Copies a native engine's release build into native/<name>-engine/bin/, where
// development runs it and electron-builder packs it (win.extraResources ->
// resources/<name>/). The binary is not committed.
//
// The engines come from their own repository, built with `cargo build --release
// -p <name>-engine`. Before copying, the engine's IPC schema is compared with
// the copy this app was written against: an engine that speaks another protocol
// is refused.
//
//   node scripts/copy-engine.mjs ekran|ses [path to the engine repository]
//
// The repository defaults to ../connect-ekran next to this one (or EKRAN_DIR);
// CARGO_TARGET_DIR is honoured as cargo does.
import { copyFileSync, existsSync, mkdirSync, readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const ENGINES = {
  ekran: {
    engineSchema: "engine-ipc.schema.json",
    appSchema: "screen-engine-ipc.schema.json",
    protocol: "screen-engine-protocol.ts",
    check: "check-screen-engine.cjs",
  },
  ses: {
    engineSchema: "ses-engine-ipc.schema.json",
    appSchema: "voice-engine-ipc.schema.json",
    protocol: "voice-engine-protocol.ts",
    check: "check-voice-engine.cjs",
    // Licence texts of what is compiled into the exe; they ship beside it.
    notices: "THIRD-PARTY-NOTICES.txt",
  },
};

const fail = (message) => {
  console.error(`[copy-engine] ${message}`);
  process.exit(1);
};

const name = process.argv[2];
if (!Object.hasOwn(ENGINES, name ?? "")) {
  fail("usage: node scripts/copy-engine.mjs ekran|ses [path to the engine repository]");
}
const engine = ENGINES[name];
const crate = `${name}-engine`;

const projectRoot = join(dirname(fileURLToPath(import.meta.url)), "..");
const engineRepo = resolve(process.argv[3] ?? process.env.EKRAN_DIR ?? join(projectRoot, "..", "connect-ekran"));
const targetDir = process.env.CARGO_TARGET_DIR ? resolve(process.env.CARGO_TARGET_DIR) : join(engineRepo, "target");
const source = join(targetDir, "release", `${crate}.exe`);
const engineSchema = join(engineRepo, "docs", engine.engineSchema);
const appSchema = join(projectRoot, "src", "shared", engine.appSchema);
const binDir = join(projectRoot, "native", crate, "bin");

if (!existsSync(source)) {
  fail(`no release build at ${source}. Run \`cargo build --release -p ${crate}\` in ${engineRepo} first.`);
}
if (!existsSync(engineSchema)) {
  fail(`no IPC schema at ${engineSchema}: is ${engineRepo} the engine repository?`);
}

// Parsed, so line endings and formatting do not count as a difference.
const read = (file) => JSON.stringify(JSON.parse(readFileSync(file, "utf8")));
if (read(engineSchema) !== read(appSchema)) {
  fail(
    `the engine's IPC schema differs from src/shared/${engine.appSchema}.\n` +
      `  Update the copy from ${engineSchema}, bring src/shared/${engine.protocol} in line\n` +
      `  and run scripts/${engine.check} before using this engine build.`,
  );
}

mkdirSync(binDir, { recursive: true });
copyFileSync(source, join(binDir, `${crate}.exe`));
if (engine.notices) {
  copyFileSync(join(projectRoot, "native", crate, engine.notices), join(binDir, engine.notices));
}
console.log(`[copy-engine] ${source} -> ${join(binDir, `${crate}.exe`)}`);
