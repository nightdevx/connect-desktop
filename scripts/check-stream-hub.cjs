#!/usr/bin/env node
// Self-check for the multiplexed stream socket (src/main/ipc/stream-hub.ts),
// against a real websocket server on loopback.
//
// What it holds:
//   - the three streams' starts share ONE socket, also when they race;
//   - frames reach the renderer channel of the stream they belong to, and only
//     a stream that was started gets them (stream-frames.ts covers every type
//     the stream event unions declare);
//   - a start on a live socket does not redial, a stop of one stream keeps it,
//     the last stop closes it;
//   - the server closing it is reported as "closed" to every started stream;
//   - probe() keeps a socket that answers and terminates one that does not;
//   - a 404 on /ws (the proxy during a deploy or an outage) is an outage like
//     any other: the start rejects and the next start dials /ws again;
//   - a 401 comes back as a 401 for withAccessToken's refresh;
//   - the socket sends the desktop's User-Agent and asks for the v2 room list
//     (proto=2); v2 snapshots and deltas reach the page as the whole list in
//     the server's order, a reconnect resumes with since=<last seq>, a delta
//     with no list under it drops the socket, and a page joining a live socket
//     is handed the list;
//   - the feature list main sends is what the socket announces (?features=), and
//     a changed list drops open sockets so the renderer redials with it;
//   - a close says its code (1012: the server restarting).
//
//   node scripts/check-stream-hub.cjs
const assert = require("node:assert/strict");
const fs = require("node:fs");
const http = require("node:http");
const path = require("node:path");
const { pathToFileURL } = require("node:url");
const { WebSocketServer } = require("ws");

const projectRoot = path.join(__dirname, "..");
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
// Polls instead of sleeping a guessed time: resolves as soon as it holds.
const until = async (condition, what, timeoutMs = 3000) => {
  const deadline = Date.now() + timeoutMs;
  while (!condition()) {
    assert.ok(Date.now() < deadline, `timed out waiting for ${what}`);
    await sleep(5);
  }
};

const fakeSender = (id) => {
  const sent = [];
  return {
    id,
    sent,
    send: (channel, payload) => sent.push({ channel, payload }),
    isDestroyed: () => false,
    once: () => {},
    framesOn: (channel) => sent.filter((entry) => entry.channel === channel).map((entry) => entry.payload),
  };
};

// A loopback server for /ws. mode: "ok" | "404" | "401" | "drop" (the
// connection dies before the upgrade); pong: answer pings.
const startServer = async ({ mode = "ok", pong = true } = {}) => {
  const server = http.createServer();
  const wss = new WebSocketServer({ noServer: true, autoPong: pong });
  const connections = [];
  const requests = [];
  server.on("upgrade", (request, socket, head) => {
    requests.push({ url: new URL(request.url, "http://x"), userAgent: request.headers["user-agent"] });
    if (mode === "drop") {
      socket.destroy();
      return;
    }
    if (mode === "404" || mode === "401") {
      socket.write(`HTTP/1.1 ${mode === "404" ? "404 Not Found" : "401 Unauthorized"}\r\nContent-Length: 0\r\nConnection: close\r\n\r\n`);
      socket.destroy();
      return;
    }
    wss.handleUpgrade(request, socket, head, (ws) => {
      connections.push(ws);
      wss.emit("connection", ws, request);
    });
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address();
  return {
    url: `http://127.0.0.1:${port}`,
    connections,
    requests,
    close: async () => {
      for (const ws of connections) ws.terminate();
      await new Promise((resolve) => server.close(resolve));
    },
  };
};

const main = async () => {
  const { build } = await import("vite");
  const cacheRoot = path.join(projectRoot, "node_modules", ".cache");
  fs.mkdirSync(cacheRoot, { recursive: true });
  const outDir = fs.mkdtempSync(path.join(cacheRoot, "ct-stream-hub-"));

  for (const [entry, fileName] of [
    ["src/main/ipc/stream-hub.ts", "stream-hub.mjs"],
    ["src/main/ipc/stream-frames.ts", "stream-frames.mjs"],
  ]) {
    await build({
      root: projectRoot,
      logLevel: "error",
      configFile: false,
      publicDir: false,
      build: {
        outDir,
        emptyOutDir: false,
        ssr: true,
        rollupOptions: { external: ["electron", "ws"] },
        lib: { entry: path.join(projectRoot, entry), formats: ["es"], fileName: () => fileName },
      },
    });
  }

  const { StreamHub, STREAM_EVENT_CHANNELS, PROBE_TIMEOUT_MS } = await import(
    pathToFileURL(path.join(outDir, "stream-hub.mjs")).href
  );
  const { streamOfFrame } = await import(pathToFileURL(path.join(outDir, "stream-frames.mjs")).href);

  // --- classification against the declared stream event types ---------------
  const types = fs.readFileSync(path.join(projectRoot, "src/shared/desktop-api-types.ts"), "utf8");
  const unionTypes = (name) => {
    const start = types.indexOf(`export type ${name} =`);
    assert.ok(start >= 0, `${name} not found`);
    const end = types.indexOf("\nexport ", start + 10);
    const body = types.slice(start, end);
    return [...body.matchAll(/type:\s*((?:"[a-z-]+"\s*\|?\s*)+)/g)]
      .flatMap((match) => [...match[1].matchAll(/"([a-z-]+)"/g)].map((m) => m[1]))
      .filter((type) => type !== "stream-status" && type !== "system-error");
  };
  const expected = [
    ["LobbyStreamEvent", "lobby"],
    ["UserDirectoryStreamEvent", "users"],
    ["DirectMessagesStreamEvent", "dm"],
  ];
  for (const [union, kind] of expected) {
    const declared = unionTypes(union);
    assert.ok(declared.length > 0, `${union}: no types parsed`);
    for (const type of declared) {
      assert.equal(streamOfFrame(type), kind, `${union} frame "${type}" is routed to ${streamOfFrame(type)}`);
    }
  }
  // Frames the renderer handles but the unions declare loosely, and the ones
  // the backend emits for calls and friends.
  for (const type of ["lobby-emote", "music-state", "watch-state", "minigame-table", "minigame-soar"]) {
    assert.equal(streamOfFrame(type), "lobby", type);
  }
  for (const type of ["incoming-call", "call-accepted", "call-rejected", "call-cancelled", "friend-request", "friend-accepted", "friend-removed"]) {
    assert.equal(streamOfFrame(type), "users", type);
  }
  assert.equal(streamOfFrame("stream-status"), null, "the server's stream-status is not forwarded; the hub reports its own");

  // --- one socket, routing, stops ------------------------------------------
  {
    const server = await startServer();
    const hub = new StreamHub(server.url);
    const sender = fakeSender(1);

    await Promise.all([
      hub.start("lobby", sender, "token"),
      hub.start("users", sender, "token"),
    ]);
    assert.equal(server.connections.length, 1, "two racing starts opened two sockets");

    server.connections[0].send(JSON.stringify({ type: "lobbies-snapshot", lobbies: [] }));
    server.connections[0].send(JSON.stringify({ type: "user-presence-updated" }));
    server.connections[0].send(JSON.stringify({ type: "direct-chat-message", peerUserId: "u2" }));
    await sleep(100);
    assert.deepEqual(
      sender.framesOn(STREAM_EVENT_CHANNELS.lobby).map((frame) => frame.type),
      ["stream-status", "lobbies-snapshot"],
    );
    assert.deepEqual(
      sender.framesOn(STREAM_EVENT_CHANNELS.users).map((frame) => frame.type),
      ["stream-status", "user-presence-updated"],
    );
    assert.equal(sender.framesOn(STREAM_EVENT_CHANNELS.dm).length, 0, "a stream nobody started got frames");

    await hub.start("dm", sender, "token");
    await hub.start("lobby", sender, "token");
    assert.equal(server.connections.length, 1, "a start on a live socket redialled");
    assert.equal(sender.framesOn(STREAM_EVENT_CHANNELS.dm)[0].type, "stream-status", "joining a live socket is a connect");

    hub.stop("users", 1);
    hub.stop("dm", 1);
    await sleep(100);
    assert.equal(server.connections[0].readyState, 1, "stopping some streams closed the socket");
    hub.stop("lobby", 1);
    await sleep(150);
    assert.notEqual(server.connections[0].readyState, 1, "the last stop left the socket open");
    const closedReports = sender.sent.filter((entry) => entry.payload.status === "closed");
    assert.equal(closedReports.length, 0, "a stop announced itself as a dropped connection");
    await server.close();
  }

  // --- the server closing --------------------------------------------------
  {
    const server = await startServer();
    const hub = new StreamHub(server.url);
    const sender = fakeSender(2);
    await hub.start("lobby", sender, "token");
    await hub.start("dm", sender, "token");
    server.connections[0].close(1001, "going away");
    await sleep(150);
    for (const kind of ["lobby", "dm"]) {
      const last = sender.framesOn(STREAM_EVENT_CHANNELS[kind]).at(-1);
      assert.equal(last.status, "closed", `${kind} was not told the socket closed`);
    }
    assert.equal(sender.framesOn(STREAM_EVENT_CHANNELS.users).length, 0);
    // The renderer's reconnect: a start after the close dials again.
    await hub.start("lobby", sender, "token");
    assert.equal(server.connections.length, 2, "a start after a close did not redial");
    await server.close();
  }

  // --- a dial that fails ----------------------------------------------------
  // Rejects (the renderer's reconnect runs off that) and says nothing else: a
  // "closed" for a socket that never opened made the renderer schedule a
  // second reconnect for every failed one.
  {
    const dead = await startServer({ mode: "drop" });
    const hub = new StreamHub(dead.url);
    const sender = fakeSender(8);
    await assert.rejects(Promise.all([hub.start("lobby", sender, "token"), hub.start("users", sender, "token")]));
    await sleep(100);
    assert.deepEqual(
      sender.sent.filter((entry) => entry.payload.status === "closed").map((entry) => entry.channel),
      [],
      "a dial that never opened announced a closure",
    );
    await dead.close();
  }

  // --- probe ---------------------------------------------------------------
  {
    const answering = await startServer({ pong: true });
    const hub = new StreamHub(answering.url);
    const sender = fakeSender(3);
    await hub.start("lobby", sender, "token");
    hub.probe();
    await sleep(PROBE_TIMEOUT_MS + 300);
    assert.equal(answering.connections[0].readyState, 1, "probe killed a socket that answered");
    assert.ok(!sender.sent.some((entry) => entry.payload.status === "closed"), "probe reported a healthy socket closed");
    hub.stopAll();
    await answering.close();

    const silent = await startServer({ pong: false });
    const hub2 = new StreamHub(silent.url);
    const sender2 = fakeSender(4);
    await hub2.start("lobby", sender2, "token");
    hub2.probe();
    await sleep(PROBE_TIMEOUT_MS + 500);
    const last = sender2.framesOn(STREAM_EVENT_CHANNELS.lobby).at(-1);
    assert.equal(last.status, "closed", "probe kept a socket that never answered");
    await silent.close();
  }

  // --- features: main's list reaches the next connect; a change redials --------
  {
    const server = await startServer({ pong: true });
    const hub = new StreamHub(server.url);
    const sender = fakeSender(9);
    hub.setFeatures("guilds,ekran-share");
    await hub.start("lobby", sender, "token");
    assert.equal(server.requests[0].url.searchParams.get("features"), "guilds,ekran-share", "the socket did not announce the list main sent");
    hub.setFeatures("guilds,ekran-share");
    // Nothing to wait for when nothing happens: a short grace only.
    await sleep(100);
    assert.equal(server.connections[0].readyState, 1, "an unchanged list dropped the socket");
    hub.setFeatures("guilds");
    await until(() => server.connections[0].readyState !== 1, "the socket to drop after a changed list");
    await hub.start("lobby", sender, "token");
    assert.equal(server.requests.at(-1).url.searchParams.get("features"), "guilds", "the redial announced the old list");
    hub.stopAll();
    await server.close();
  }

  // --- 404 (proxy during an outage), expired token ---------------------------
  {
    const proxy = await startServer({ mode: "404" });
    const hub3 = new StreamHub(proxy.url);
    await assert.rejects(hub3.start("lobby", fakeSender(7), "token"), (error) => error.statusCode === 404);
    await assert.rejects(hub3.start("lobby", fakeSender(7), "token"), (error) => error.statusCode === 404);
    assert.equal(proxy.requests.length, 2, "a 404 pinned the window: the next start did not dial /ws again");
    await proxy.close();

    const expired = await startServer({ mode: "401" });
    const hub2 = new StreamHub(expired.url);
    await assert.rejects(
      hub2.start("lobby", fakeSender(6), "stale"),
      (error) => error.statusCode === 401,
      "a 401 did not reach withAccessToken as a 401",
    );
    await expired.close();
  }

  // --- v2 room list, resume, User-Agent, 1012 --------------------------------
  {
    const server = await startServer();
    const hub = new StreamHub(server.url, "Mozilla/5.0 connect-desktop/0.3.0 Electron/45");
    const sender = fakeSender(9);
    const room = (id, createdAt, extra = {}) => ({ id, name: id, createdAt, members: [], ...extra });
    const lobbyFrames = () =>
      sender.framesOn(STREAM_EVENT_CHANNELS.lobby).filter((frame) => frame.type === "lobbies-snapshot");
    const ids = (frame) => frame.lobbies.map((lobby) => lobby.id);

    await hub.start("lobby", sender, "token");
    assert.equal(server.requests[0].userAgent, "Mozilla/5.0 connect-desktop/0.3.0 Electron/45", "the socket did not send the desktop User-Agent");
    assert.equal(server.requests[0].url.searchParams.get("proto"), "2", "the socket did not ask for v2");
    assert.equal(server.requests[0].url.searchParams.has("since"), false, "a first connect sent since");

    const ws = server.connections[0];
    ws.send(JSON.stringify({ type: "lobbies-snapshot", seq: 100, at: "t0", lobbies: [room("b", "2026-01-02"), room("z", "2026-01-01"), room("main-lobby", "2026-03-01"), room("a", "2026-01-02")] }));
    await sleep(80);
    assert.deepEqual(ids(lobbyFrames().at(-1)), ["main-lobby", "z", "a", "b"], "the list is not in the server's order");

    ws.send(JSON.stringify({ type: "lobby-delta", seq: 103, at: "t1", lobbies: [room("a", "2026-01-02", { memberCount: 2 }), room("c", "2026-02-01")], removed: ["z"] }));
    await sleep(80);
    const afterDelta = lobbyFrames().at(-1);
    assert.deepEqual(ids(afterDelta), ["main-lobby", "a", "b", "c"], "a delta did not update, add and remove");
    assert.equal(afterDelta.lobbies.find((lobby) => lobby.id === "a").memberCount, 2, "a changed room kept its old copy");
    assert.equal(afterDelta.at, "t1");
    assert.ok(!sender.framesOn(STREAM_EVENT_CHANNELS.lobby).some((frame) => frame.type === "lobby-delta"), "a raw delta reached the page");

    // A second page load joins the live socket and is handed the list at once.
    await hub.start("lobby", sender, "token");
    assert.deepEqual(ids(lobbyFrames().at(-1)), ["main-lobby", "a", "b", "c"], "a page joining the socket was not handed the list");

    ws.close(1012, "server restarting");
    await sleep(120);
    const closed = sender.framesOn(STREAM_EVENT_CHANNELS.lobby).at(-1);
    assert.equal(closed.status, "closed");
    assert.equal(closed.code, 1012, "the close did not carry its code");

    await hub.start("lobby", sender, "token");
    assert.equal(server.requests[1].url.searchParams.get("since"), "103", "a reconnect did not resume from the last seq");
    const before = lobbyFrames().length;
    server.connections[1].send(JSON.stringify({ type: "lobby-delta", seq: 103, at: "t2", lobbies: [], removed: [] }));
    await sleep(80);
    assert.equal(lobbyFrames().length, before + 1, "an empty resume delta did not hand the page its list");
    assert.deepEqual(ids(lobbyFrames().at(-1)), ["main-lobby", "a", "b", "c"]);

    // A v1 snapshot (an older backend) carries no seq: nothing to resume from.
    server.connections[1].send(JSON.stringify({ type: "lobbies-snapshot", lobbies: [room("x", "2026-01-01")] }));
    await sleep(80);
    assert.deepEqual(ids(lobbyFrames().at(-1)), ["x"]);
    server.connections[1].send(JSON.stringify({ type: "lobby-delta", seq: 5, lobbies: [room("y", "2026-01-01")], removed: [] }));
    await sleep(120);
    assert.notEqual(server.connections[1].readyState, 1, "a delta with no list under it did not drop the socket");
    assert.deepEqual(ids(lobbyFrames().at(-1)), ["x"], "a delta with no list under it reached the page");
    await hub.start("lobby", sender, "token");
    assert.equal(server.requests[2].url.searchParams.has("since"), false, "a resync resumed instead of asking for the whole list");

    hub.stopAll();
    await server.close();
  }

  fs.rmSync(outDir, { recursive: true, force: true });
  console.log(
    "stream-hub self-check passed (one socket for three streams, routing, stops, server close, probe, 404 fallback, 401, v2 list and resume, User-Agent, 1012)",
  );
};

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
