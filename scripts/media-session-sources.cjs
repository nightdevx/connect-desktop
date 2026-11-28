// The media session's source files (src/renderer/src/features/livekit/services/
// stream), for the checks that read its source rather than run it.
//
// LiveKitMediaSession was one 3,000-line stream-manager.ts; it is split by
// responsibility now. A check that wants one piece reads the file that holds
// it (`file("screen-publisher.ts")`); a rule that must hold nowhere in the
// session ("never capture a camera itself") is checked against `all`, every
// file of it, so moving code between them cannot slip past it.
const fs = require("node:fs");
const path = require("node:path");

const streamDir = path.join(__dirname, "..", "src/renderer/src/features/livekit/services/stream");

const MEDIA_SESSION_FILES = [
  "stream-manager.ts",
  "session-context.ts",
  "session-audio.ts",
  "camera-publisher.ts",
  "screen-publisher.ts",
  "video-targets.ts",
  "remote-subscriptions.ts",
  "participant-media.ts",
  "speaking-monitor.ts",
  "link-monitor.ts",
  "encoder-watch.ts",
  "room-instrumentation.ts",
];

const file = (name) => fs.readFileSync(path.join(streamDir, name), "utf8");

module.exports = {
  MEDIA_SESSION_FILES,
  file,
  all: () => MEDIA_SESSION_FILES.map(file).join("\n"),
};
