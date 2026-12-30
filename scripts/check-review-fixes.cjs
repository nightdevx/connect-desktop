#!/usr/bin/env node
// Acceptance check for the defects the whole-branch review found
// (plan SES-VERIMLILIK, final review, 2026-11-27; R1, the update check, moved to
// check-update-schedule.cjs):
//
//   R2  every way a session ends (sign-out, expiry or ban, account deletion)
//       clears the attachment cache, not only the sign-out button.
//   R4  two downloads of the same attachment at once never leave a half-written
//       file in the cache.
//   R8  a room switch ends the camera and the screen share (owner's decision,
//       2026-11-27): nothing is carried into the next room, the capture stops,
//       the UI turns off, the microphone stays as it is.
//
// Needs dist/ (build main first).
//   node scripts/check-review-fixes.cjs

const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const Module = require("node:module");

const projectRoot = path.join(__dirname, "..");
const read = (rel) => fs.readFileSync(path.join(projectRoot, rel), "utf8").replace(/\r\n/g, "\n");

const main = async () => {
  // ---------------------------------------------------------------- R2
  {
    const context = read("src/main/ipc/context.ts");
    const endSession = context.slice(context.indexOf("export const endSession"), context.indexOf("\n};", context.indexOf("export const endSession")));
    assert.match(endSession, /clearAttachmentCache\(/, "R2: endSession (expiry, ban) must clear the attachment cache");
    const auth = read("src/main/ipc/handlers/auth-handlers.ts");
    const delStart = auth.indexOf('"desktop:auth-delete-account"');
    assert.ok(delStart > 0, "the delete-account handler was not found");
    const deleteAccount = auth.slice(delStart, auth.indexOf("handle(", delStart + 10));
    assert.match(deleteAccount, /clearAttachmentCache\(|endSession\(/, "R2: deleting the account must clear the attachment cache");
  }

  // ---------------------------------------------------------------- R4
  {
    const realLoad = Module._load;
    Module._load = function load(request, ...rest) {
      if (request === "electron") return { app: { getPath: () => os.tmpdir() } };
      return realLoad.call(this, request, ...rest);
    };
    delete require.cache[require.resolve(path.join(projectRoot, "dist/main/attachment-cache.js"))];
    const { createAttachmentCache } = require(path.join(projectRoot, "dist/main/attachment-cache.js"));
    Module._load = realLoad;
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "ct-attach-race-"));
    const cache = createAttachmentCache({ dir, maxBytes: 50 * 1024 * 1024 });
    const big = (fill) => Buffer.alloc(2_000_000, fill);
    for (let round = 0; round < 25; round += 1) {
      const id = `same-${round}`;
      await Promise.all([cache.put(id, "image/png", big(1)), cache.put(id, "image/png", big(2)), cache.put(id, "image/png", big(3))]);
      const got = await cache.get(id);
      assert.ok(got, `R4: round ${round}: nothing cached`);
      assert.equal(got.bytes.length, 2_000_000, `R4: round ${round}: a half-written file was cached (${got.bytes.length} bytes)`);
      const first = got.bytes[0];
      assert.ok(got.bytes.every((b) => b === first), `R4: round ${round}: the cached file mixes two downloads`);
    }
    const leftovers = fs.readdirSync(dir).filter((n) => n.endsWith(".tmp"));
    assert.deepEqual(leftovers, [], "R4: temporary files were left behind");
    fs.rmSync(dir, { recursive: true, force: true });
  }

  // ---------------------------------------------------------------- R8
  // Owner's decision (2026-11-27): a room switch never carries the camera or
  // the screen share over. They end, through the app's own "capture ended"
  // handlers so the UI turns off too; the microphone is not touched.
  {
    const manager = read("src/renderer/src/features/livekit/services/stream/stream-manager.ts");
    const session = require("./media-session-sources.cjs").all();
    assert.doesNotMatch(session, /keepScreenShare/, "R8: nothing may keep a share alive across a room switch any more");
    assert.doesNotMatch(session, /unpublishTrack\([^)]*,\s*false\s*\)/, "R8: tracks are never unpublished without being stopped");
    const from = manager.indexOf("private async leaveRoomFor(");
    assert.ok(from > 0, "leaveRoomFor was not found");
    const to = manager.indexOf("await this.closeRoom(", from);
    assert.ok(to > from, "the old room is no longer left with this.closeRoom() in leaveRoomFor");
    const switchBlock = manager.slice(from, to);
    assert.match(manager, /leaveRoomFor\(lobbyId, this\.currentLobbyId === lobbyId\)/, "R8: connect() must say whether it is the same room");
    assert.match(switchBlock, /!sameRoom/, "R8: only a switch to ANOTHER room ends them; a rebuild of the same room after a drop is not a room switch");
    assert.match(switchBlock, /logLiveKitDebug\(\s*"stream-manager",\s*"room-switch-ends-share"/, "R8: a room switch logs stream-manager / room-switch-ends-share, before the old room is left");
    assert.match(switchBlock, /desiredScreenEnabled/, "R8: the room switch must end the screen share");
    assert.match(switchBlock, /desiredCameraEnabled/, "R8: the room switch must end the camera");
    assert.match(switchBlock, /dispatchEvent\(\s*new Event\(\s*"ended"\s*\)\s*\)/, "R8: the UI learns through the capture's own ended handler");
    assert.doesNotMatch(switchBlock, /icrophone/, "R8: the microphone is not touched by a room switch");
  }

  console.log("review-fixes check passed (every session end clears attachments; concurrent puts never cache a partial file; a room switch ends camera and screen share)");
};

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
