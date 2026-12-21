#!/usr/bin/env node
// Copies the screen engine's release build into native/ekran-engine/bin/,
// where development runs it and electron-builder packs it (win.extraResources
// -> resources/ekran/). The binary is not committed.
//
// The engine comes from its own repository, built with `cargo build --release
// -p ekran-engine`. Before copying, its IPC schema is compared with the copy
// this app was written against (src/shared/screen-engine-ipc.schema.json): an
// engine that speaks another protocol is refused.
//
//   node scripts/copy-ekran-engine.mjs [path to the engine repository]
//
// The repository defaults to ../connect-ekran next to this one (or EKRAN_DIR);
// CARGO_TARGET_DIR is honoured as cargo does.
import { copyFileSync, existsSync, mkdirSync, readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const projectRoot = join(dirname(fileURLToPath(import.meta.url)), "..");
const engineRepo = resolve(process.argv[2] ?? process.env.EKRAN_DIR ?? join(projectRoot, "..", "connect-ekran"));
const targetDir = process.env.CARGO_TARGET_DIR ? resolve(process.env.CARGO_TARGET_DIR) : join(engineRepo, "target");
const source = join(targetDir, "release", "ekran-engine.exe");
const engineSchema = join(engineRepo, "docs", "engine-ipc.schema.json");
const appSchema = join(projectRoot, "src", "shared", "screen-engine-ipc.schema.json");
const destination = join(projectRoot, "native", "ekran-engine", "bin", "ekran-engine.exe");

const fail = (message) => {
  console.error(`[copy-ekran-engine] ${message}`);
  process.exit(1);
};

if (!existsSync(source)) {
  fail(`no release build at ${source}. Run \`cargo build --release -p ekran-engine\` in ${engineRepo} first.`);
}
if (!existsSync(engineSchema)) {
  fail(`no IPC schema at ${engineSchema}: is ${engineRepo} the engine repository?`);
}

// Parsed, so line endings and formatting do not count as a difference.
const read = (file) => JSON.stringify(JSON.parse(readFileSync(file, "utf8")));
if (read(engineSchema) !== read(appSchema)) {
  fail(
    "the engine's IPC schema differs from src/shared/screen-engine-ipc.schema.json.\n" +
      `  Update the copy from ${engineSchema}, bring src/shared/screen-engine-protocol.ts in line\n` +
      "  and run scripts/check-screen-engine.cjs before using this engine build.",
  );
}

mkdirSync(dirname(destination), { recursive: true });
copyFileSync(source, destination);
console.log(`[copy-ekran-engine] ${source} -> ${destination}`);
