#!/usr/bin/env node
// Self-check for Türkiye Turu's pure parts: the copy of the rules, the spelling
// of the moves, and the playback that paces the server's events.
//
// Playback is the part that breaks without breaking the page: an event played
// twice, money that changes before the piece arrives, or one animation that
// never settles and leaves every button disabled for the rest of the game.
//
//   node scripts/check-turkiye.cjs

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { pathToFileURL } = require("node:url");

const projectRoot = path.join(__dirname, "..");
const tick = (ms = 0) => new Promise((resolve) => setTimeout(resolve, ms));

const event = (id, kind, more = {}) => ({
  id,
  kind,
  seat: 0,
  other: -1,
  tile: -1,
  from: -1,
  amount: 0,
  ...more,
});

const board = (events, more = {}) => ({
  phase: "roll",
  seats: [0, 1].map(() => ({ pos: 0, money: 1000, bankrupt: false, left: false, stuck: false, freeCards: 0, worth: 1000 })),
  tiles: Array.from({ length: 40 }, () => ({ owner: -1, level: 0, mortgaged: false })),
  dice: [],
  pot: 0,
  round: 1,
  events,
  ...more,
});

/** A playback whose animations finish when the test says so. */
function rig(createPlayback, limits, hidden = () => false) {
  const log = { played: [], shown: [], placed: [], reveals: [], skips: 0, finish: null };
  const playback = createPlayback(
    {
      play: (next) =>
        new Promise((resolve) => {
          log.played.push(next.id);
          if (next.kind === "bid" || next.kind === "turn" || next.kind === "debt") resolve();
          else log.finish = resolve;
        }),
      skip: () => (log.skips += 1),
      show: (shown, settled) => log.shown.push({ shown, settled }),
      place: (placed) => log.placed.push(placed),
      reveal: (card) => log.reveals.push(card),
      hidden,
    },
    limits,
  );
  const last = () => log.shown.at(-1);
  const step = async () => {
    log.finish();
    await tick();
  };
  return { playback, log, last, step };
}

const main = async () => {
  const { build } = await import("vite");
  const cacheRoot = path.join(projectRoot, "node_modules", ".cache");
  fs.mkdirSync(cacheRoot, { recursive: true });
  const outDir = fs.mkdtempSync(path.join(cacheRoot, "ct-turkiye-"));

  // An ssr build names its file after the entry, whatever fileName says.
  const bundle = async (entry) => {
    await build({
      root: projectRoot,
      logLevel: "error",
      configFile: false,
      publicDir: false,
      resolve: { alias: { "@shared": path.join(projectRoot, "src", "shared") } },
      build: {
        outDir,
        emptyOutDir: false,
        ssr: true,
        lib: { entry: path.join(projectRoot, entry), formats: ["es"] },
      },
    });
    return import(pathToFileURL(path.join(outDir, `${path.basename(entry, ".ts")}.mjs`)).href);
  };

  try {
    const { TURKIYE_RULES } = await bundle("src/shared/turkiye-rules.ts");
    const { TURKIYE_PAWNS, turkiyeMove } = await bundle("src/shared/turkiye.ts");
    const { createPlayback, applyEvent } = await bundle("src/renderer/src/features/turkiye/playback.ts");
    const { arrivalOf, canBuild, canMortgage, canSell, cashAction, heldOfKind, helpNeeded, houseCost, layPlaces, mostHouses, ownsRegion, placesOf, spreadHouses } =
      await bundle("src/renderer/src/features/turkiye/hud/helpers.ts");
    const { arrivalCost } = await bundle("src/renderer/src/features/turkiye/hud/arrival.ts");
    const { listTablesInto, putTable } = await bundle("src/renderer/src/features/minigames/table-sync.ts");

    // --- the rules copy ------------------------------------------------------
    const server = path.join(require("./backend-dir.cjs"), "internal", "minigame");
    const source = path.join(server, "turkiye_rules.json");
    if (fs.existsSync(source)) {
      assert.deepEqual(
        TURKIYE_RULES,
        JSON.parse(fs.readFileSync(source, "utf8")),
        "src/shared/turkiye-rules.ts is stale: run node scripts/sync-turkiye-rules.cjs",
      );
      const [, figures] = /figures\(\) int \{ return (\d+) \}/.exec(fs.readFileSync(path.join(server, "turkiye.go"), "utf8"));
      assert.equal(Number(figures), TURKIYE_PAWNS.length, "the server gives out another number of characters");
    } else {
      console.log("check-turkiye: connect-backend not found, the rules cross-check was SKIPPED");
    }

    // --- every class the screens name has a rule: a merge once lost some -------
    {
      const read = (dir, wanted) => fs.readdirSync(path.join(projectRoot, dir), { recursive: true })
        .filter(wanted).map((name) => [name, fs.readFileSync(path.join(projectRoot, dir, name), "utf8")]);
      const css = read("src/renderer/src/styles/modules/features", (name) => name.startsWith("turkiye"))
        .map(([, text]) => text).join("\n");
      const missing = read("src/renderer/src/features/turkiye", (name) => name.endsWith(".tsx") && !name.startsWith("dev"))
        .flatMap(([name, text]) => [...text.matchAll(/className="([^"]+)"/g)]
          .flatMap(([, names]) => names.split(/\s+/).filter((one) => /^tt[a-z]?-/.test(one) && !css.includes(`.${one}`)))
          .map((one) => `${name}: ${one}`));
      assert.deepEqual(missing, []);
    }

    // --- moves -----------------------------------------------------------------
    assert.deepEqual(
      [
        turkiyeMove.roll(),
        turkiyeMove.freeCard(),
        turkiyeMove.buy(3),
        turkiyeMove.pass(3),
        turkiyeMove.bid(24, 150),
        turkiyeMove.fold(24),
        turkiyeMove.back(),
        turkiyeMove.help(),
        turkiyeMove.vote(true),
        turkiyeMove.ready(false),
        turkiyeMove.offer(2, [5, 6], 120, [], 0),
        turkiyeMove.accept(7),
      ],
      ["roll", "freecard", "buy:3", "pass:3", "bid:24:150", "fold:24", "back", "help", "vote:1", "ready:0", "offer:2:5,6:120::0", "accept:7"],
    );

    // --- order, and money that follows the piece ------------------------------
    {
      const { playback, log, last, step } = rig(createPlayback);
      playback.push(board([event(1, "turn", { amount: 1 })]));
      assert.deepEqual(log.played, [], "the first board is drawn, not replayed");
      assert.equal(last().settled, true);

      const events = [
        event(1, "turn", { amount: 1 }),
        event(2, "move", { from: 0, tile: 3 }),
        event(3, "buy", { tile: 3, amount: 60 }),
      ];
      const live = board(events);
      live.seats[0] = { ...live.seats[0], pos: 3, money: 940 };
      live.tiles[3] = { owner: 0, level: 0, mortgaged: false };
      playback.push(live);
      assert.deepEqual(log.played, [2]);
      assert.equal(last().settled, false);
      assert.equal(last().shown.seats[0].money, 1000, "money moved before the piece arrived");
      assert.equal(last().shown.seats[0].pos, 0);
      assert.deepEqual(last().shown.events.map((e) => e.id), [1], "the feed told an event before it was played");

      // The same frame again must not queue anything twice, and must not move
      // the pieces under a running animation.
      const placed = log.placed.length;
      playback.push(live);
      assert.equal(log.placed.length, placed, "a frame moved the pieces mid-animation");

      await step();
      assert.deepEqual(log.played, [2, 3]);
      assert.equal(last().shown.seats[0].pos, 3);
      assert.equal(last().shown.seats[0].money, 1000);
      assert.equal(last().shown.tiles[3].owner, -1);
      await step();
      assert.equal(last().settled, true);
      assert.equal(last().shown, live, "settled means the live board itself");
    }

    // --- events that take no time never unsettle the board --------------------
    {
      const { playback, log, last } = rig(createPlayback);
      playback.push(board([event(1, "turn")]));
      playback.push(board([event(1, "turn"), event(2, "bid"), event(3, "debt")], { phase: "auction" }));
      assert.deepEqual(log.played, [2, 3]);
      assert.equal(last().settled, true);
      assert.equal(last().shown.phase, "auction");
      assert.ok(log.shown.every((entry) => entry.settled), "a bid disabled the buttons");
    }

    // --- gap, backlog, hidden window, reconnect -------------------------------
    {
      const skipped = (name, prepare, events, hidden) => {
        const { playback, log, last } = rig(createPlayback, undefined, hidden);
        playback.push(board([event(1, "turn")]));
        prepare(playback);
        playback.push(board(events));
        assert.deepEqual(log.played, [], `${name}: should skip to the live board`);
        assert.equal(last().settled, true, name);
      };
      const nothing = () => {};
      skipped("gap", nothing, [event(5, "gain", { amount: 1 })]);
      skipped("backlog", nothing, Array.from({ length: 30 }, (_, i) => event(i + 2, "gain", { amount: 1 })));
      skipped("hidden window", nothing, [event(2, "gain")], () => true);
      skipped("reconnect", (playback) => playback.resync(), [event(2, "gain")]);
    }

    // --- an animation that never ends is abandoned -----------------------------
    {
      const { playback, log, last } = rig(createPlayback, { stallMs: 20, cardMs: 20, backlogMs: 12000 });
      playback.push(board([]));
      playback.push(board([event(1, "move", { from: 0, tile: 2 }), event(2, "gain", { amount: 5 })]));
      await tick(80);
      assert.deepEqual(log.played, [1, 2]);
      assert.equal(log.skips, 2);
      assert.equal(last().settled, true);
    }

    // --- a card waits to be read ----------------------------------------------
    {
      const { playback, log, last, step } = rig(createPlayback);
      playback.push(board([]));
      playback.push(board([event(1, "card", { card: "s1" }), event(2, "gain", { amount: 5 })]));
      await step();
      assert.deepEqual(log.reveals, [{ card: "s1", seat: 0 }]);
      await tick(10);
      assert.deepEqual(log.played, [1], "the game moved on under an unread card");
      playback.dismissCard();
      await tick();
      assert.deepEqual(log.played, [1, 2]);
      assert.equal(log.reveals.at(-1), null);
      // jump() ends whatever is playing at once.
      playback.jump();
      assert.equal(last().settled, true);
      assert.equal(log.skips, 1);
      playback.dispose();
    }
    // --- whoever walks away stays on the board until that is told --------------
    {
      const { playback, log, last, step } = rig(createPlayback);
      playback.push(board([]));
      const live = board([event(1, "move", { from: 0, tile: 2 }), event(2, "left", { seat: 1 })]);
      live.seats[1] = { ...live.seats[1], left: true, money: 0 };
      playback.push(live);
      await step();
      assert.deepEqual(log.played, [1, 2]);
      assert.equal(log.placed.at(-1).seats[1].left, false, "gone before their event");
      await step();
      assert.equal(log.placed.at(-1).seats[1].left, true);
      assert.equal(last().settled, true);
    }

    // --- fines feed the festival pot, the bank keeps the rest ------------------
    {
      const after = [
        event(1, "pay", { amount: 80 }),
        event(2, "free", { amount: 50 }),
        event(3, "free"),
        event(4, "buy", { tile: 3, amount: 60 }),
      ].reduce(applyEvent, board([]));
      assert.equal(after.pot, 130);
    }

    // --- a team-mate's help goes from one purse to the other -------------------
    {
      const after = applyEvent(board([]), event(1, "help", { seat: 1, other: 0, amount: 120 }));
      assert.deepEqual(after.seats.map(({ money }) => money), [1120, 880]);
    }

    // --- doubles in a row are counted between two boards of the server --------
    {
      const rolls = [[2, 2], [5, 5], [1, 1], [3, 4]].map((dice, i) => event(i + 1, "roll", { dice }));
      const counts = rolls.map((_, i) => rolls.slice(0, i + 1).reduce(applyEvent, board([], { doubles: 0 })).doubles);
      assert.deepEqual(counts, [1, 2, 3, 0]);
      assert.equal([rolls[0], event(2, "turn", { seat: 1 })].reduce(applyEvent, board([], { doubles: 0 })).doubles, 0);
    }

    // --- what a bankrupt player still has goes to the creditor -----------------
    {
      const debtor = event(1, "bankrupt", { amount: 130 });
      const owed = applyEvent(board([]), { ...debtor, other: 1 });
      assert.deepEqual(owed.seats.map(({ money }) => money), [0, 1130]);
      const bank = applyEvent(board([]), debtor);
      assert.deepEqual(bank.seats.map(({ money }) => money), [0, 1000]);
    }

    // --- a mortgaged place still counts, and offers only the way back ----------
    {
      const held = board([]);
      const [one, two] = TURKIYE_RULES.tiles.filter((tile) => tile.kind === "utility");
      held.tiles[one.id] = { owner: 0, level: 0, mortgaged: true };
      held.tiles[two.id] = { owner: 0, level: 0, mortgaged: false };
      assert.equal(heldOfKind(held, "utility", 0), 2);
      const both = { raise: true, redeem: true };
      assert.equal(cashAction(held, one.id, both).move, turkiyeMove.redeem(one.id));
      assert.equal(cashAction(held, two.id, both).move, turkiyeMove.mortgage(two.id));
      assert.equal(cashAction(held, two.id, { raise: false, redeem: true }), null);
    }

    // --- many houses at once: the card shows what the server will build --------
    {
      const land = board([]);
      land.seats = [{ ...land.seats[0], money: 2000 }, { ...land.seats[0], money: 2000 }];
      const region = TURKIYE_RULES.tiles.filter(({ region }) => region === "dogu").map(({ id }) => id);
      const [kars, van, erzurum] = region;
      const levels = (...to) => region.forEach((id, i) => (land.tiles[id] = { owner: 0, level: to[i], mortgaged: false }));
      const spread = (tile, count) => spreadHouses(land, tile, count).map(({ to }) => to);
      levels(0, 0, 0);
      // The same cases as TestTurkiyeBuildsManyHousesAtOnce in the backend.
      assert.deepEqual(spread(van, 2), [0, 1, 1], "the card's own city first, then the dearest");
      levels(0, 1, 1);
      assert.deepEqual(spread(van, 5), [2, 3, 2]);
      levels(2, 3, 2);
      assert.deepEqual(spread(kars, 8), [5, 5, 5]);
      assert.equal(mostHouses(land, kars, 0), 8, "no more than fit");
      land.seats[0].money = 3 * houseCost(kars) - 1;
      assert.equal(mostHouses(land, erzurum, 0), 2, "no more than there is money for");
      assert.equal(mostHouses(land, kars, 1), 0, "nothing on somebody else's land");
      land.tiles[van].mortgaged = true;
      assert.equal(mostHouses(land, kars, 0), 0, "nothing beside a mortgage");
      land.tiles[van].mortgaged = false;
      land.tiles[van].owner = 1;
      assert.equal(mostHouses(land, kars, 0), 0, "nothing before the region is whole");
      assert.equal(turkiyeMove.houses(van, 4), `houses:${van}:4`);

      levels(0, 1, 1);
      const paid = land.seats[0].money;
      const built = applyEvent(land, event(1, "build", { tile: van, amount: 100, count: 2 }));
      assert.equal(built.tiles[van].level, 3, "one event may put up more than one house");
      assert.equal(built.seats[0].money, paid - 100);
      assert.equal(applyEvent(land, event(1, "build", { tile: van, amount: 50 })).tiles[van].level, 2);
    }

    // --- a side counts together, and everybody sells only their own ------------
    {
      const teams = board([]);
      const seat = (team, money) => ({ ...teams.seats[0], team, money });
      teams.seats = [seat(1, 1000), seat(2, 1000), seat(1, 40)];
      const own = (owner, tile, level = 0) => (teams.tiles[tile] = { owner, level, mortgaged: false });
      const [kars, van, erzurum] = TURKIYE_RULES.tiles.filter(({ region }) => region === "dogu").map(({ id }) => id);
      own(0, kars, 1);
      own(2, van, 1);
      own(2, erzurum);
      assert.ok(ownsRegion(teams, kars), "team-mates hold a region together");
      assert.equal(canBuild(teams, erzurum, 0), "", "a team-mate's city may be built on");
      assert.notEqual(canBuild(teams, erzurum, 2), "", "whoever builds pays");
      assert.notEqual(canBuild(teams, erzurum, 1), "", "the other side may not");
      assert.notEqual(canBuild(teams, kars, 0), "", "houses go up evenly over the whole region");
      assert.equal(canSell(teams, van), "");
      assert.equal(canMortgage(teams, erzurum), "Önce bölgedeki evleri sat");
      own(2, van);
      assert.equal(canMortgage(teams, erzurum), "", "a team-mate's houses do not stand in the way");
      own(1, erzurum);
      assert.ok(!ownsRegion(teams, kars));
      const [one, two] = TURKIYE_RULES.tiles.filter((tile) => tile.kind === "utility");
      own(0, one.id);
      own(2, two.id);
      assert.equal(heldOfKind(teams, "utility", 0), 2);
      assert.equal(heldOfKind(teams, "utility", 1), 0);

      const debt = { ...teams, phase: "debt", debt: { seat: 2, amount: 160, creditor: 1 } };
      assert.deepEqual(helpNeeded(debt, 0), { seat: 2, amount: 120 });
      assert.equal(helpNeeded(debt, 1), null, "the other side does not help");
      assert.equal(helpNeeded(debt, 2), null, "nobody helps themselves");
      assert.equal(helpNeeded(teams, 0), null);
      debt.seats = debt.seats.map((one) => ({ ...one, team: 0 }));
      assert.equal(helpNeeded(debt, 0), null, "nobody is a team-mate without teams");
      assert.ok(!ownsRegion(debt, kars));
    }

    // --- whose place is shown: the last piece to arrive ------------------------
    {
      const walked = [
        event(1, "turn"),
        event(2, "move", { tile: 3 }),
        event(3, "roll"),
        event(4, "move", { tile: 9 }),
      ];
      assert.equal(arrivalOf(board([event(1, "turn")]), 0), null, "nobody has come to the first corner at the start");
      assert.deepEqual(arrivalOf(board(walked), 0), { seat: 0, tile: 9 }, "after a double the piece moves again");
      assert.deepEqual(
        arrivalOf(board([...walked, event(5, "turn", { seat: 1 })]), 1),
        { seat: 0, tile: 9 },
        "it stays until the next piece arrives",
      );
      assert.deepEqual(arrivalOf(board([...walked, event(5, "jump", { seat: 0, tile: 29 })]), 0), { seat: 0, tile: 29 });
      const late = board([], { round: 4 });
      late.seats[1].pos = 12;
      assert.deepEqual(arrivalOf(late, 1), { seat: 1, tile: 12 }, "a board without its events");
      assert.equal(arrivalOf(late, 7), null);
    }

    // --- what the arrival cost, whatever happens to the place afterwards --------
    {
      const [kars, van] = TURKIYE_RULES.tiles.filter(({ region }) => region === "dogu").map(({ id }) => id);
      const festival = TURKIYE_RULES.tiles.find(({ corner }) => corner === "festival").id;
      const come = (tile) => [event(1, "turn"), event(2, "roll"), event(3, "move", { tile })];
      const says = (after, { owner = 1, viewer = 0, tile = kars, ...more } = {}) => {
        const now = board([...come(tile), ...after], more);
        now.tiles[tile] = { owner, level: 0, mortgaged: false };
        return arrivalCost(now, viewer, tile, 0);
      };
      const rent = TURKIYE_RULES.tiles[kars].rent[0];
      const bare = { big: `₺${rent}`, small: "Kira ödersin" };
      assert.deepEqual(says([]), bare, "the rent that is about to be paid");
      assert.deepEqual(says([event(4, "rent", { other: 1, tile: kars, amount: rent }), event(5, "turn", { seat: 1 })]), bare);
      assert.deepEqual(says([event(4, "debt", { other: 1, tile: kars, amount: rent }), event(5, "sell", { tile: van })]), bare);

      const sold = [event(4, "auctionStart", { seat: -1, tile: kars }), event(5, "auctionEnd", { seat: 1, tile: kars, amount: 70 })];
      for (const viewer of [-1, 0, 1, 2]) {
        const { big, small } = says(sold, { viewer });
        assert.equal(big, "Kira yok", "nobody pays rent for a place that was sold after they came");
        assert.equal(small, viewer === 1 ? "Senin yerin" : "Sahibi var");
      }
      const elsewhere = [event(4, "auctionEnd", { seat: 1, tile: van, amount: 70 })];
      assert.deepEqual(says(elsewhere), bare, "another place's auction changes nothing");
      const given = [event(4, "tradeOpen", { seat: -1 }), event(5, "trade", { seat: 0, other: 1 })];
      assert.equal(says(given).big, "Kira yok", "given away in a trade after coming to it");
      assert.equal(says([event(4, "turn", { seat: 1 })]).big, "Kira yok", "redeemed on the next turn");
      const paid = [event(4, "rent", { other: 1, tile: kars, amount: rent }), event(5, "tradeOpen", { seat: -1 })];
      assert.equal(says(paid, { owner: 2, viewer: 2 }).small, "Kira", "the rent went to whoever owned it then");
      assert.equal(says(paid, { owner: 2, viewer: 1 }).small, "Kira alırsın");

      const pot = (after, amount) => says(after, { owner: -1, tile: festival, pot: amount }).big;
      assert.equal(pot([], 80), "+₺80");
      assert.equal(pot([event(4, "pot", { tile: festival, amount: 80 })], 0), "+₺80");
      assert.equal(pot([event(4, "turn", { seat: 1 }), event(5, "free", { seat: 1, amount: 50 })], 50), "Kasa boş");
    }

    // --- my places fit into their corner ---------------------------------------
    {
      const held = board([]);
      const priced = TURKIYE_RULES.tiles.filter(({ price }) => price > 0);
      // The corner in windows of 1024, 1280 and 1624 pixels; in a trade the half
      // sheet in windows of 1024, 1280 and 1584 pixels, and of 720 by 480, where
      // the piles are too tall and only their heads show. Cards stay large enough
      // to read there, so many of them scroll sideways.
      for (const [card, room, spread = false] of [
        [{ w: 52, h: 68 }, { w: 253, h: 132 }],
        [{ w: 64, h: 84 }, { w: 381, h: 132 }],
        [{ w: 64, h: 84 }, { w: 508, h: 132 }],
        [{ w: 64, h: 84 }, { w: 204, h: 144 }, true],
        [{ w: 76, h: 100 }, { w: 265, h: 235 }, true],
        [{ w: 88, h: 116 }, { w: 338, h: 404 }, true],
        [{ w: 52, h: 68 }, { w: 159, h: 68 }, true],
      ]) {
        for (let count = 1; count <= priced.length; count += 1) {
          priced.forEach(({ id }, index) => (held.tiles[id] = { owner: index < count ? 0 : -1, level: 0, mortgaged: false }));
          const groups = placesOf(held, 0);
          const { piles, rack, step, gap, scale } = layPlaces(groups, card, room, spread);
          assert.equal(piles.flatMap(({ tiles }) => tiles).length, count, "a place is missing");
          if (piles.length < groups.length) {
            assert.ok((piles.length + 1) * (card.w + 10) - 10 > room.w, `${count} places share more piles than they must`);
          }
          assert.ok(scale >= 0.64 && gap >= 10 && step >= 0.35 * card.h, "too small to read");
          // Four in one pile, all of transport, are the one exception.
          const four = groups.some(({ tiles }) => tiles.length > 3);
          assert.ok(!spread || scale * card.w > (four ? 35 : 43.9), `${count} places are ${scale * card.w} wide each in a trade`);
          // Laid out as the style sheet does it, a column of a rack fills up first.
          const columns = [];
          for (const { tiles } of piles) {
            const tall = tiles.length * step + (rack ? 0 : card.h - step);
            const last = columns.at(-1);
            if (rack && last && last.tall + 16 + tall <= room.h / scale) last.tall += 16 + tall;
            else columns.push({ tall });
          }
          const tall = Math.max(...columns.map((column) => column.tall)) * scale;
          const wide = (columns.length * card.w + (columns.length - 1) * gap) * scale;
          assert.ok(tall <= room.h + 0.01, `${count} places are ${tall} tall`);
          assert.ok(wide <= room.w + 0.5 || (spread && rack && scale * card.w < 46), `${count} places are ${wide} wide, the corner ${room.w}`);
        }
      }
    }

    // --- the board: 36 equal squares, side by side, and room for six on each ---
    {
      const { BASE_D, BASE_W, CELL, TILE_COUNT, WALKING, passing, pawnSlot, tileRect } = await bundle("src/renderer/src/features/turkiye/scene/layout.ts");
      const inside = ({ x, z }, reach) => Math.abs(x) + reach < BASE_W / 2 + 1e-9 && Math.abs(z) + reach < BASE_D / 2 + 1e-9;
      const squares = Array.from({ length: TILE_COUNT }, (_, id) => tileRect(id));
      assert.equal(squares.length, 36);
      squares.forEach((one, id) => {
        assert.ok(one.w === CELL && one.d === CELL && inside(one, CELL / 2), `square ${id} is another size or off the board`);
        squares.forEach((other, index) => {
          const [dx, dz] = [Math.abs(one.x - other.x), Math.abs(one.z - other.z)];
          if (index !== id) assert.ok(Math.max(dx, dz) > CELL - 1e-9, `squares ${id} and ${index} overlap`);
          if (index === (id + 1) % 36) assert.ok(Math.abs(dx + dz - CELL) < 1e-9, `squares ${id} and ${index} do not touch`);
        });
        assert.ok(inside(passing(id), 0.215 * WALKING), `the way past square ${id} leaves the board`);
        for (let count = 1; count <= 6; count += 1) {
          const stand = Array.from({ length: count }, (_, index) => pawnSlot(id, count, index));
          stand.forEach((slot, index) => {
            const base = 0.215 * slot.scale;
            assert.ok(inside(slot, base), `${index} of ${count} on square ${id} hangs over`);
            assert.ok(Math.max(Math.abs(slot.x - one.x), Math.abs(slot.z - one.z)) + base < CELL / 2 + 0.02, `${index} of ${count} stands beside square ${id}`);
            for (const other of stand.slice(index + 1)) {
              assert.ok(Math.hypot(slot.x - other.x, slot.z - other.z) > 2 * base, `${count} on square ${id} touch`);
            }
          });
        }
      });
    }

    // --- the landmarks and the buildings: nobody inside them, no word behind them
    {
      const { CELL, TILE_COUNT, TILE_TOP, WALKING, pawnSlot, route, tileRect } = await bundle("src/renderer/src/features/turkiye/scene/layout.ts");
      const { LandmarksView } = await bundle("src/renderer/src/features/turkiye/scene/landmarks.ts");
      const { buildings } = await bundle("src/renderer/src/features/turkiye/scene/models.ts");
      const { BUILT, printEnd } = await bundle("src/renderer/src/features/turkiye/scene/tile-face.ts");
      const { CameraRig } = await bundle("src/renderer/src/features/turkiye/scene/camera.ts");
      const BASE = 0.215;
      const houses = [1, 2, 3, 4, 5].map(buildings);
      const rects = Array.from({ length: TILE_COUNT }, (_, id) => tileRect(id));
      const tileAt = ({ x, z }) => rects.findIndex((one) => Math.abs(one.x - x) < CELL / 2 && Math.abs(one.z - z) < CELL / 2);
      const view = new LandmarksView({});

      // Everything that sticks up, by square, over a minute of its movements.
      const parts = new Map([5, 10, 16, 22, 26, 32].map((id) => [id, []]));
      const collect = (mesh) => {
        const points = mesh.geometry.getAttribute("position");
        const matrix = mesh.matrixWorld.clone();
        for (let copy = 0; copy < (mesh.count ?? 1); copy += 1) {
          if (mesh.isInstancedMesh) {
            mesh.getMatrixAt(copy, matrix);
          }
          for (let i = 0; i < points.count; i += 1) {
            const at = mesh.position.clone().fromBufferAttribute(points, i).applyMatrix4(matrix);
            const id = tileAt(at);
            assert.ok(parts.has(id), "a landmark sticks out over another square");
            parts.get(id).push(at);
          }
        }
      };
      view.group.updateMatrixWorld(true);
      view.group.children.forEach(collect);
      const still = view.group.children[0];
      for (let seconds = 1; seconds < 60; seconds += 1.7) {
        view.move(seconds);
        view.group.updateMatrixWorld(true);
        view.group.children.filter((mesh) => mesh !== still).forEach(collect);
      }

      for (const [width, height, right, bottom] of [[1280, 720, 0, 0], [1624, 954, 0, 0], [1920, 1080, 0, 0], [1280, 720, 330, 110], [1920, 1080, 400, 130]]) {
        const rig = new CameraRig(true);
        rig.resize(width, height);
        rig.cover(right, bottom);
        rig.rested("overview");
        const eye = rig.camera.position;
        for (const id of [16, 32]) {
          const behind = rects.findIndex(({ x, z }) => x === rects[id].x && Math.abs(z + CELL - rects[id].z) < 1e-9);
          const end = rects[behind].z + printEnd(behind);
          // Where the line of sight over each point meets the squares again.
          const hides = parts.get(id).reduce((far, { y, z }) => Math.min(far, eye.z + ((z - eye.z) * (eye.y - TILE_TOP)) / (eye.y - y)), Infinity);
          assert.ok(hides > end, `${id} covers the print of ${behind} by ${(end - hides).toFixed(3)} at ${width}x${height}`);
        }
        // Buildings may touch the hook of a "Ş", but no letter and no price.
        for (const { id, kind } of TURKIYE_RULES.tiles) {
          const behind = rects.findIndex(({ x, z }) => x === rects[id].x && Math.abs(z + CELL - rects[id].z) < 1e-9);
          if (kind !== "city" || behind < 0) continue;
          for (const geometry of houses) {
            const at = geometry.getAttribute("position");
            for (let i = 0; i < at.count; i += 1) {
              const z = rects[id].z + BUILT + at.getZ(i);
              const hides = eye.z + ((z - eye.z) * (eye.y - TILE_TOP)) / (eye.y - TILE_TOP - at.getY(i));
              assert.ok(hides > rects[behind].z + 0.52, `the buildings on ${id} cover ${behind} by ${(rects[behind].z + 0.52 - hides).toFixed(3)}`);
            }
          }
        }
      }

      // The ground each square's solid parts take, with a hair of tolerance.
      const spans = (points) => ["x", "z"].flatMap((axis) => points.reduce(([low, high], at) => [Math.min(low, at[axis]), Math.max(high, at[axis])], [Infinity, -Infinity]));
      const built = houses.slice(3).map((geometry) => {
        geometry.computeBoundingBox();
        const { min, max } = geometry.boundingBox;
        return [min.x, max.x, min.z + BUILT, max.z + BUILT];
      });
      const solids = TURKIYE_RULES.tiles.map(({ kind, id }) => {
        const { x, z } = rects[id];
        if (parts.has(id)) return [spans(parts.get(id))];
        return kind === "city" ? built.map(([left, right, far, near]) => [x + left, x + right, z + far, z + near]) : [];
      });
      const clear = ({ x, z }, base, id, who) => solids[id].forEach(([left, right, far, near]) => {
        const gap = Math.hypot(Math.max(left - x, 0, x - right), Math.max(far - z, 0, z - near));
        assert.ok(gap > base - 0.03, `${who} is ${(base - gap).toFixed(3)} inside what stands on ${id}`);
      });
      rects.forEach((_, id) => {
        for (let count = 1; count <= 6; count += 1) {
          for (let index = 0; index < count; index += 1) {
            const slot = pawnSlot(id, count, index);
            assert.ok(slot.scale > 0.6, `${count} on ${id} are only ${slot.scale.toFixed(2)} big`);
            clear(slot, BASE * slot.scale, id, `${index} of ${count}`);
          }
        }
        // Three squares on: past everybody who may stand there, out of one's own and into another.
        const to = (id + 3) % TILE_COUNT;
        const way = route(id, to, pawnSlot(id, 1, 0), pawnSlot(to, 1, 0));
        const near = [id, to, (id + 1) % TILE_COUNT, (id + 2) % TILE_COUNT, (id + 35) % TILE_COUNT, (to + 1) % TILE_COUNT];
        way.slice(1).forEach((next, leg) => {
          const last = way[leg];
          for (let part = 0; part <= 1; part += 0.05) {
            const at = { x: last.x + (next.x - last.x) * part, z: last.z + (next.z - last.z) * part };
            for (const tile of near) {
              clear(at, BASE * WALKING, tile, `a walker from ${id}`);
              for (let count = 1; count <= 5 && tile !== id && tile !== to; count += 1) {
                for (let index = 0; index < count; index += 1) {
                  const slot = pawnSlot(tile, count, index);
                  const gap = Math.hypot(at.x - slot.x, at.z - slot.z) - BASE * (WALKING + slot.scale);
                  assert.ok(gap > -0.005, `a walker from ${id} runs into ${index} of ${count} on ${tile} by ${(-gap).toFixed(3)}`);
                }
              }
            }
          }
        });
      });
    }

    // --- a sold square reads like the free one ---------------------------------
    {
      const { COIN, FACE, PLATE, drawPlate, drawTile } = await bundle("src/renderer/src/features/turkiye/scene/tile-face.ts");
      // What is written, in board units: how big, and where from the middle.
      const written = (draw) => {
        const lines = [];
        const canvas = { width: 0, height: 0 };
        const at = { x: 0, y: 0, across: 1, down: 1 };
        const kept = [];
        const known = {
          save: () => kept.push({ ...at }),
          restore: () => Object.assign(at, kept.pop()),
          translate: (x, y) => Object.assign(at, { x: at.x + x * at.across, y: at.y + y * at.down }),
          scale: (x, y) => Object.assign(at, { across: at.across * x, down: at.down * y }),
          measureText: (text) => ({ width: text.length * 0.45 * parseFloat(known.font.match(/([\d.]+)px/)[1]) }),
          fillText: (text, x, y) => {
            const unit = canvas.width / FACE;
            const px = parseFloat(known.font.match(/([\d.]+)px/)[1]);
            // Where Windows does not smooth text, a letter is a whole number of the
            // font's pixels wide: of a tiny font, scaled up, all lie on one spot.
            assert.ok(px >= 50, `"${text}" is written with a font of ${px} px`);
            lines.push({
              text, wide: (px * at.across) / unit, high: (px * at.down) / unit,
              x: (at.x + x * at.across - canvas.width / 2) / unit, y: (at.y + y * at.down - canvas.height / 2) / unit,
            });
          },
        };
        canvas.getContext = () => new Proxy(known, { get: (all, key) => all[key] ?? (() => undefined) });
        globalThis.document = { createElement: () => canvas };
        try {
          draw();
        } finally {
          delete globalThis.document;
        }
        return lines;
      };
      const near = (one, other, room) => Math.abs(one - other) <= room;
      for (const tile of TURKIYE_RULES.tiles.filter(({ price }) => price > 0)) {
        const free = written(() => drawTile(tile, { owner: -1, level: 0, mortgaged: false }));
        const price = free.pop();
        assert.equal(price.text, `₺${tile.price}`);
        for (const mortgaged of [false, true]) {
          assert.deepEqual(written(() => drawTile(tile, { owner: 2, level: 0, mortgaged })), free, `${tile.name} reads differently when sold`);
        }
        const [sold] = written(() => drawPlate("#123456", null, price.text));
        assert.ok(near(sold.wide, price.wide, 1e-3) && near(sold.high, price.high, 1e-3), `the price of ${tile.name} changes its size`);
        // Raised a little, it seems to lie further back.
        assert.ok(near(sold.y + PLATE.z - PLATE.h / 1.3, price.y, 0.005), `the price of ${tile.name} moves`);
        assert.ok(sold.x > price.x && sold.x - (price.text.length * 0.45 * price.wide) / 2 > COIN.x + COIN.r, "the price lies under the coin");
      }
    }

    // --- waiting for the start: every face shows, nobody stands off the board --
    {
      const { BASE_D, BASE_W, lineSlot } = await bundle("src/renderer/src/features/turkiye/scene/layout.ts");
      const turn = -0.6;
      for (let count = 1; count <= 6; count += 1) {
        const line = Array.from({ length: count }, (_, index) => lineSlot(count, index, turn));
        line.forEach((one, index) => {
          const base = 0.215 * one.scale;
          assert.ok(Math.abs(one.x) + base < BASE_W / 2 && Math.abs(one.z) + base < BASE_D / 2, `${index} of ${count} hangs over`);
          const next = line[index + 1];
          if (next) {
            const [dx, dz] = [next.x - one.x, next.z - one.z];
            assert.ok(Math.hypot(dx, dz) > 2 * base, `${index} of ${count} stands on somebody's base`);
            assert.ok(dx * Math.cos(turn) - dz * Math.sin(turn) > 0.4, `${index} of ${count} is hidden`);
          }
        });
      }
    }

    // --- the view locked to whoever plays: that figure stays in the middle -------
    {
      const { CameraRig } = await bundle("src/renderer/src/features/turkiye/scene/camera.ts");
      const { TILE_TOP, tileRect } = await bundle("src/renderer/src/features/turkiye/scene/layout.ts");
      const FRAME = 1 / 60;
      for (const [width, height, right, bottom, bar] of [
        [720, 480, 236, 176, 60], [1024, 700, 300, 190, 104], [1280, 720, 330, 190, 104], [1920, 1080, 420, 230, 125], [2560, 1392, 470, 260, 146],
      ]) {
        const rig = new CameraRig(false);
        const Vector = rig.camera.position.constructor;
        rig.resize(width, height);
        rig.cover(right, bottom, bar);
        const stand = (tile) => new Vector(tileRect(tile).x, TILE_TOP, tileRect(tile).z);
        // Where it shows, from the middle of what bar, dock, card and view buttons
        // leave free, in CSS pixels.
        const seen = (at) => {
          const point = at.clone().setY(TILE_TOP + 0.45).project(rig.camera);
          return {
            x: ((point.x + 1) / 2) * width - (34 + width - right) / 2,
            y: ((1 - point.y) / 2) * height - (bar + height - bottom) / 2,
          };
        };
        const free = { x: (width - right - 34) / 2, y: (height - bottom - bar) / 2 };
        const wait = (at, also, seconds) => {
          for (let t = 0; t < seconds; t += FRAME) {
            rig.hold(at, also, FRAME);
            rig.update(FRAME);
          }
        };
        const middle = (at, across, along, what) => {
          const { x, y } = seen(at);
          assert.ok(Math.abs(x) < free.x * across && Math.abs(y) < free.y * along, `${what} at ${width}x${height}: ${Math.round(x)}, ${Math.round(y)} from the middle`);
        };
        const dice = new Vector(-0.75, 0.03, 2.72);
        for (let tile = 0; tile < TURKIYE_RULES.tiles.length; tile += 1) {
          const at = stand(tile);
          rig.lock(at);
          wait(at, null, 4);
          middle(at, 0.02, 0.04, `the player on ${tile}`);
          rig.follow(dice);
          wait(at, null, 1.3);
          middle(at, 1, 1, `the player on ${tile} while the dice roll`);
          middle(dice, 1, 1, `the dice, thrown from ${tile},`);
          rig.release();
        }
        // Along the lower edge at full pace, around the corner and on. The view goes
        // along with the walker: it does not run ahead to where the walk ends.
        const way = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13].map(stand);
        const last = way.at(-1);
        const place = new Vector();
        // The view that is there at once, to tell how far off the other one is.
        const exact = new CameraRig(true);
        exact.resize(width, height);
        exact.cover(right, bottom, bar);
        const walk = (step, what, slack = 0) => {
          for (let along = 0; along < way.length + 1; along += (4 * FRAME) / 1.2) {
            const leg = Math.min(way.length - 2, Math.floor(along));
            const before = place.clone();
            place.lerpVectors(way[leg], way[leg + 1], Math.min(1, along - leg));
            step();
            rig.update(FRAME);
            // A little behind, as whoever walks is always ahead of the view. Coming
            // from the middle of the board there is some of the way left at first.
            const late = along < 3 ? slack : slack / 5;
            middle(place, 0.12 + 2 * late, 0.2 + 2 * late, what);
            const ahead = (dx, dz) => {
              const [now, goal] = [rig, exact].map(({ camera }) => place.clone().project(camera));
              return Math.max((goal.x - now.x) * free.x * Math.sign(dx), (now.y - goal.y) * free.y * Math.sign(dz));
            };
            exact.lock(place);
            exact.hold(place, null, FRAME);
            const run = ahead(place.x - before.x, place.z - before.z);
            assert.ok(run < 3 + slack * free.x, `${what} at ${width}x${height}: the view runs ${Math.round(run)} pixels ahead`);
          }
        };
        place.copy(way[0]);
        rig.lock(place);
        wait(place, null, 4);
        walk(() => rig.hold(place, null, FRAME), "the walker");
        // The dice were in the picture: it is back at the figure before that sets off.
        place.copy(way[0]);
        rig.lock(place);
        rig.follow(dice);
        wait(place, null, 1.3);
        rig.escort(place);
        wait(place, null, 0.42);
        walk(() => rig.hold(place, null, FRAME), "the walker after the dice", 0.1);
        rig.release();
        wait(last, null, 3);
        // By hand: turned and closer it stays in the middle, slid aside it comes back.
        rig.orbit(-120, 60);
        rig.zoom(-240, 0.6, 0.6);
        wait(last, null, 3);
        middle(last, 0.02, 0.04, "the player after a turn of the board");
        rig.slide({ x: 0, y: 0 }, { x: 0.8, y: 0.3 });
        assert.ok(Math.abs(seen(last).x) > free.x * 0.3, "the board does not slide while the view is locked");
        wait(last, null, 3);
        middle(last, 0.02, 0.04, "the player after the board was let go");
        rig.rested("overview");
        assert.equal(rig.locked, false);

        // Without the lock the view goes along with a walk as well, and back after it.
        const settled = () => {
          for (let t = 0; t < 4; t += FRAME) rig.update(FRAME);
          return [...rig.camera.position.toArray(), ...rig.camera.quaternion.toArray()].map((n) => Math.round(n * 1000) / 1000);
        };
        const whole = settled();
        for (const [name, start] of Object.entries({
          "the whole board": () => rig.rested("overview"),
          "one's own pawn": () => rig.look(new Vector(-5, 0, 3), 13, 0.92, 0),
        })) {
          start();
          const was = settled();
          place.copy(way[0]);
          assert.equal(rig.escort(place), true, `no way to the walker from ${name}`);
          for (let t = 0; t < 0.42; t += FRAME) rig.update(FRAME);
          walk(() => undefined, `the walker seen from ${name}`, 0.15);
          rig.release();
          assert.deepEqual(settled(), was, `${name} does not come back after a walk`);
        }
        // Not from above, where the whole board is wanted, nor away from a glance.
        rig.rested("top");
        const top = settled();
        assert.equal(rig.escort(place), false);
        assert.deepEqual(settled(), top, "a walk moves the view from above");
        rig.rested("overview");
        rig.look(new Vector(-5, 0, 3), 11, 0.88, 0, true);
        const there = settled();
        assert.equal(rig.escort(place), false);
        assert.deepEqual(settled(), there, "a walk pulls a glance away");
        rig.back();
        assert.deepEqual(settled(), whole);
        // A hand on the board has the last word.
        rig.escort(place);
        for (let t = 0; t < 0.2; t += FRAME) rig.update(FRAME);
        rig.orbit(-60, 0);
        const turned = settled();
        place.copy(way[4]);
        assert.deepEqual(settled(), turned, "a walk takes the view out of the hand");
        rig.release();
        // Without motion there is none here either.
        exact.rested("overview");
        const calm = exact.camera.position.toArray();
        assert.equal(exact.escort(place), false);
        exact.update(FRAME);
        assert.deepEqual(exact.camera.position.toArray(), calm);
      }
    }

    // --- a glance at a place or a player: the view from before it comes back
    {
      const { CameraRig } = await bundle("src/renderer/src/features/turkiye/scene/camera.ts");
      const FRAME = 1 / 60;
      const rig = new CameraRig(false);
      const { constructor: Vector } = rig.camera.position;
      const settle = () => {
        for (let t = 0; t < 4; t += FRAME) rig.update(FRAME);
        return [...rig.camera.position.toArray(), ...rig.camera.quaternion.toArray()].map((n) => Math.round(n * 1000) / 1000);
      };
      const glance = (x, z) => rig.look(new Vector(x, 0, z), 11, 0.88, 0, true);
      rig.resize(1280, 720);
      rig.cover(330, 190, 104);
      const before = {
        overview: () => rig.rested("overview"),
        top: () => rig.rested("top"),
        "one's own pawn": () => rig.look(new Vector(4, 0, 3), 13, 0.92, 0),
        "a view turned, slid and zoomed by hand": () => {
          rig.rested("overview");
          rig.orbit(-90, 40);
          rig.slide({ x: 0, y: 0 }, { x: 0.3, y: 0.1 });
          rig.zoom(-240, 0.2, 0.1);
        },
      };
      for (const [name, start] of Object.entries(before)) {
        start();
        const was = settle();
        glance(-5, 3);
        const there = settle();
        assert.notDeepEqual(there, was, `no glance from ${name}`);
        // Somebody else's move does not take the eye off it.
        rig.follow(new Vector(5, 0, -3));
        assert.deepEqual(settle(), there, `a move elsewhere pulls the glance from ${name} away`);
        rig.release();
        // Another place, a hand on the board and another window size in between.
        glance(5, -3);
        rig.zoom(-240, 0, 0);
        rig.orbit(60, 0);
        rig.resize(1624, 954);
        rig.resize(1280, 720);
        rig.back();
        assert.deepEqual(settle(), was, `the glance from ${name} does not come back`);
        rig.back();
        assert.deepEqual(settle(), was, `${name} is left without a glance`);
      }
      // A view that was asked for meanwhile stays.
      rig.rested("overview");
      glance(-5, 3);
      rig.rested("top");
      const top = settle();
      rig.back();
      assert.deepEqual(settle(), top, "a glance takes back the view that was chosen after it");
      // A trade shows the whole board and gives the view back, with a card open before it or not.
      for (const card of [false, true]) {
        before["one's own pawn"]();
        const was = settle();
        if (card) glance(-5, 3);
        rig.rested("overview", true);
        const whole = settle();
        rig.back();
        assert.deepEqual(settle(), was, "the view from before a trade does not come back");
        rig.rested("overview");
        assert.deepEqual(settle(), whole, "a trade does not show the whole board");
      }
    }

    // --- the character screen: the whole figure, between the buttons and the faces
    {
      const { CameraRig } = await bundle("src/renderer/src/features/turkiye/scene/camera.ts");
      const { TILE_TOP, lineSlot } = await bundle("src/renderer/src/features/turkiye/scene/layout.ts");
      const { x, z } = lineSlot(1, 0, -0.6);
      for (const [width, height] of [[720, 432], [1280, 752], [1920, 1032], [2560, 1392]]) {
        const rig = new CameraRig(true);
        rig.resize(width, height);
        rig.cover(0, 90);
        rig.rested("pick");
        const [hat, feet] = [TILE_TOP + 1.06, TILE_TOP].map((y) => {
          const point = rig.camera.position.clone().set(x, y, z).project(rig.camera);
          return { x: ((point.x + 1) / 2) * width, y: ((1 - point.y) / 2) * height };
        });
        const where = `${width}x${height}: ${Math.round(hat.y)} to ${Math.round(feet.y)}`;
        assert.ok(hat.y > 56 && feet.y < height - 96, `the figure is covered at ${where}`);
        assert.ok(feet.y - hat.y > (height - 146) * 0.65, `the figure is small at ${where}`);
        assert.ok(Math.abs(hat.x - width / 2) < 2, `the figure is off the middle at ${where}`);
      }
    }

    // --- the right button slides the board: what was grabbed stays under the mouse ---
    {
      const { CameraRig } = await bundle("src/renderer/src/features/turkiye/scene/camera.ts");
      const { BASE_D, BASE_W } = await bundle("src/renderer/src/features/turkiye/scene/layout.ts");
      const rig = new CameraRig(true);
      rig.resize(1280, 720);
      rig.cover(330, 110);
      const seen = (x, z) => rig.camera.position.clone().set(x, 0, z).project(rig.camera);
      const isAt = (point, x, z, what) => {
        const { x: right, y: up } = seen(x, z);
        assert.ok(Math.hypot(right - point.x, up - point.y) < 0.001, what);
      };
      for (const kind of ["overview", "top"]) {
        rig.rested(kind);
        const start = seen(-4, 2);
        const end = { x: start.x + 0.5, y: start.y - 0.3 };
        rig.slide(start, end);
        isAt(end, -4, 2, `it slips from under the mouse in "${kind}"`);
        rig.zoom(-120, end.x, end.y);
        isAt(end, -4, 2, `the wheel takes it from where it was put in "${kind}"`);
        for (const way of [-1, 1]) {
          for (let i = 0; i < 40; i += 1) rig.slide({ x: -0.8 * way, y: -0.8 * way }, { x: 0.8 * way, y: 0.8 * way });
          const corner = seen((-way * BASE_W) / 2, (way * BASE_D) / 2);
          assert.ok(Math.abs(corner.x) < 0.8 && Math.abs(corner.y) < 0.8, `the board is lost in "${kind}"`);
        }
        rig.rested(kind);
        isAt(start, -4, 2, `"${kind}" does not put it back`);
      }
    }

    // --- "auto" quality: down when frames are late, and up again ---------------
    {
      const { Pace } = await bundle("src/renderer/src/features/turkiye/scene/motion.ts");
      /** Draws for `seconds`; `cost(step)` is what a frame takes. Returns [when, step] of every change. */
      const draw = (pace, seconds, cost, moving = true) => {
        const changes = [];
        for (let ms = 0; ms < seconds * 1000; ) {
          const gap = cost(pace.step, ms);
          ms += gap;
          if (pace.frame(gap, moving)) changes.push([ms / 1000, pace.step]);
        }
        return changes;
      };
      const slow = draw(new Pace("auto"), 60, () => 60);
      assert.deepEqual(slow.map(([, step]) => step), [1, 2], "a slow computer gives up both steps and stays there");
      assert.ok(slow[0][0] > 2 && slow[0][0] < 5, `helped after ${slow[0][0]} s`);

      const busy = new Pace("auto");
      assert.deepEqual(draw(busy, 1.9, () => 90), [], "the first moments do not count");
      assert.deepEqual(draw(busy, 30, () => 17), []);
      draw(busy, 6, () => 50);
      assert.equal(busy.step, 2);
      const back = draw(busy, 40, () => 17);
      assert.deepEqual(back.map(([, step]) => step), [1, 0], "a passing load leaves nothing behind");
      assert.ok(back[1][0] < 26, `sharp again after ${back[1][0]} s`);
      draw(busy, 600, () => 17);
      draw(busy, 2.2, () => 50);
      assert.ok(draw(busy, 60, () => 17)[0][0] < 14, "an hour later the wait is short again");

      // Too slow for full pixels, fine without them.
      const tries = draw(new Pace("auto"), 3600, (step) => (step === 0 ? 40 : 17)).filter(([, step]) => step === 0);
      assert.ok(tries.length >= 3 && tries.length <= 8, `${tries.length} tries in an hour`);
      tries.slice(1, 4).forEach(([at], i) => assert.ok(at - tries[i][0] > 10 * 4 ** (i + 1), "each wait is longer"));
      // The same computer at a table where something moves for a few seconds and
      // then nothing does: a full picture is on time only while nothing moves.
      for (const [idle, move] of [[12, 3], [55, 4], [90, 6]]) {
        const table = new Pace("auto");
        let ups = 0;
        for (let s = 0; s < 3600; s += idle + move) {
          ups += draw(table, idle, () => 34, false).filter(([, step]) => step === 0).length;
          draw(table, move, (step) => (step === 0 ? 40 : 17));
        }
        assert.ok(ups <= 8, `${ups} tries in an hour of play, ${idle} s apart`);
      }

      for (const [quality, step] of [["high", 0], ["low", 2]]) {
        const fixed = new Pace(quality);
        assert.deepEqual([draw(fixed, 60, () => 90), draw(fixed, 60, () => 17), fixed.step], [[], [], step]);
      }
      const stalled = new Pace("auto");
      draw(stalled, 5, () => 17);
      assert.deepEqual(draw(stalled, 60, (_, ms) => (ms % 5 < 1 ? 900 : 17)), [], "a stalled app is no slow picture");
      assert.deepEqual(draw(stalled, 60, () => 401), []);
    }

    // --- the table list --------------------------------------------------------
    {
      const table = (rev) => ({ id: "t", rev });
      const held = putTable(new Map(), "t", table(9));
      assert.equal(putTable(held, "t", table(3)), held, "a late frame replaced a newer one");
      await tick(5);
      const askedAt = performance.now();
      assert.equal(
        listTablesInto(held, [table(3)], askedAt).get("t").rev,
        3,
        "a restarted server's lower rev must win the re-read",
      );
      await tick(5);
      const fresher = putTable(new Map(), "t", table(9));
      assert.equal(listTablesInto(fresher, [table(3)], askedAt).get("t").rev, 9);
    }

    // --- a seat at another game --------------------------------------------------
    {
      const { sitsElsewhere } = await bundle("src/renderer/src/features/minigames/turkiye-turn.ts");
      const at = (game, over = {}) => ({ game, winner: null, draw: false, started: true, ...over });
      assert.equal(sitsElsewhere(null), false);
      assert.equal(sitsElsewhere(at("turkiye")), false, "the own table is no other game");
      assert.equal(sitsElsewhere(at("chess")), true, "a running game would be lost");
      assert.equal(sitsElsewhere(at("chess", { started: false })), true, "a waiting table would close");
      assert.equal(sitsElsewhere(at("chess", { winner: 0 })), false, "a finished game holds nobody back");
      assert.equal(sitsElsewhere(at("chess", { draw: true })), false, "nor does a drawn one");
    }
    // --- a free flight, told to the table ----------------------------------------
    {
      const { createSoarSender } = await bundle("src/renderer/src/features/turkiye/soar-sender.ts");
      const sent = [];
      let open = 0;
      let most = 0;
      const send = createSoarSender(async (flight) => {
        sent.push(flight);
        most = Math.max(most, (open += 1));
        await tick(5);
        open -= 1;
      }, 20);

      for (let x = 0; x < 20; x += 1) send({ on: true, x, z: 0 });
      assert.deepEqual(sent, [{ on: true, x: 0, z: 0 }], "the first goes at once, the rest wait");
      await tick(80);
      assert.deepEqual(sent.at(-1), { on: true, x: 19, z: 0 }, "what it ends on is what the table hears");
      assert.equal(sent.length, 2, "what changed meanwhile is not sent one by one");

      send({ on: true, x: 19, z: 0 });
      await tick(40);
      assert.equal(sent.length, 2, "the same again is not news");

      send({ on: false });
      await tick(40);
      assert.deepEqual(sent.at(-1), { on: false }, "coming down is told");
      assert.equal(most, 1, "one request at a time");

      // A server that refuses must not stop the next one from going out.
      const tried = [];
      const failing = createSoarSender((flight) => (tried.push(flight), Promise.reject(new Error("429"))), 5);
      failing({ on: true });
      await tick(30);
      failing({ on: false });
      await tick(30);
      assert.equal(tried.length, 2, "a refused flight does not block the next");
    }
    // --- the window of its own ---------------------------------------------------
    {
      const { isGameWindowRequest } = await bundle("src/main/window-state.ts");
      const asks = (url, frameName = "turkiye-turu") => isGameWindowRequest({ url, frameName });
      assert.equal(asks("about:blank"), true);
      assert.equal(asks(""), true);
      for (const url of ["about:blank#x", "about:srcdoc", "file:///index.html", "https://example.com/", "data:text/html,x", "javascript:0"]) {
        assert.equal(asks(url), false, `${url} must not open a window`);
      }
      for (const name of ["", "_blank", "Turkiye-Turu", "turkiye-turu2"]) {
        assert.equal(asks("about:blank", name), false, `"${name}" must not open a window`);
      }

      // Its name is written on both sides of the process border.
      const opener = fs.readFileSync(path.join(projectRoot, "src/renderer/src/features/turkiye/game-window.ts"), "utf8");
      const [, url, name] = /window\.open\("([^"]*)", "([^"]*)"\)/.exec(opener);
      assert.equal(asks(url, name), true, "main refuses the window the page asks for");
      // Without it a table in that window has the app's own text colour: white on cream.
      assert.match(opener, /document\.write\("<!doctype html>/, "the game's own window must be a standards page");

      const view = await bundle("src/renderer/src/store/turkiye-view.ts");
      const place = () => view.useTurkiyeView.getState().place;
      const shown = [];
      globalThis.window = { desktopApi: { showWindow: async (which) => shown.push(which.window) } };
      view.hideTurkiye();
      assert.equal(place(), "closed", "no game to keep behind the app");
      view.openTurkiye();
      view.hideTurkiye();
      assert.equal(place(), "behind");
      const own = {};
      view.moveTurkiye("window", own);
      view.hideTurkiye();
      view.openTurkiye("t1");
      assert.equal(place(), "window", "a game in its own window stays there");
      assert.deepEqual(shown, ["game"], "and that window comes to the front");
      assert.equal(view.takeTurkiyeJoin(), "t1");
      view.closeTurkiye();
      assert.equal(view.useTurkiyeView.getState().own, null);
      delete globalThis.window;
    }

    // --- sounds: each at the moment its picture shows, none for a skipped one ---
    {
      const { Director } = await bundle("src/renderer/src/features/turkiye/scene/director.ts");
      const { Timeline } = await bundle("src/renderer/src/features/turkiye/scene/motion.ts");
      globalThis.window = globalThis;
      const still = () => undefined;
      const everything = new Set();

      /** Plays one event in steps of 10 ms; what was heard, and after how many ms. */
      const film = async (next, { reducedMotion = false, instantly = false, doubles = 0, skipAt = -1, flies = false } = {}) => {
        const heard = [];
        let ms = 0;
        let over = false;
        const timeline = new Timeline(still);
        const director = new Director({
          timeline, reducedMotion,
          sound: (cue, seat) => {
            heard.push({ cue, seat, ms });
            everything.add(cue);
          },
          board: { state: () => ({ owner: -1, level: 0, mortgaged: false }), set: () => [] },
          pawns: {
            animated: true, setMover: still, act: still, hold: still, position: () => null, leave: () => still, leap: () => still,
            // The walk says how long it takes, since a figure with wings flies the long ones: here, as on foot.
            walk: (seat, from, tile) => {
              const steps = (tile - from + 36) % 36;
              return { steps, time: Math.min(3000, Math.max(700, 380 + steps * 270)), flies, step: still };
            },
          },
          dice: { center: null, throw: () => still, glow: still, hop: () => still },
          doubles: { show: () => still },
          decks: { invite: still, at: still, lift: () => still },
          rig: { locked: false, follow: still, release: still, escort: () => false },
          confetti: { rain: () => still },
        });
        director.recount(doubles);
        void director.play(next, instantly).then(() => (over = true));
        const settle = () => new Promise((resolve) => setImmediate(resolve));
        await settle();
        while (!over || timeline.busy) {
          if (ms === skipAt) director.skip();
          timeline.update(0.01);
          ms += 10;
          await settle();
          assert.ok(ms < 9000, `${next.kind} never ends`);
        }
        director.dispose();
        return heard;
      };
      const cues = async (...of) => (await film(...of)).map(({ cue }) => cue);

      const card = TURKIYE_RULES.cards[0].id;
      const atOnce = {
        buy: "buy", start: "start", gain: "gain", collect: "gain", pay: "pay", rent: "pay", help: "pay", pot: "pot",
        build: "build", sell: "sell", mortgage: "lock", redeem: "lock", card: "card", stuck: "stuck", free: "free",
        auctionStart: "auction", bid: "bid", auctionEnd: "sold", tradeOpen: "trade-open", trade: "trade",
        turn: "turn", debt: "debt", bankrupt: "bankrupt", over: "win",
      };
      for (const [kind, cue] of Object.entries(atOnce)) {
        const next = event(1, kind, { seat: 1, tile: 3, amount: 50, card, offer: { from: 0, to: 1, give: [], want: [] } });
        assert.deepEqual(await film(next), [{ cue, seat: 1, ms: 0 }], kind);
        assert.deepEqual(await film(next, { instantly: true }), [], `${kind} is not shown, so not heard`);
      }
      for (const kind of ["jump", "left", "tradeClose"]) assert.deepEqual(await cues(event(1, kind, { tile: 3 })), [], kind);
      assert.deepEqual(await cues(event(1, "auctionEnd", { seat: -1, tile: 3 })), [], "nobody bought it");

      // The hand lets go after 330 ms; the first die is on the table 344 ms later.
      const [dice, ...rest] = await film(event(1, "roll", { dice: [3, 4] }));
      assert.equal(dice.cue, "dice");
      assert.ok(Math.abs(dice.ms - 674) <= 20, `the dice are heard at ${dice.ms} ms`);
      assert.deepEqual(rest, []);
      assert.deepEqual(await cues(event(1, "die", { dice: [5] })), ["die"]);
      assert.deepEqual(await cues(event(1, "roll", { dice: [2, 2] })), ["dice", "double"]);
      assert.deepEqual(await cues(event(1, "roll", { dice: [2, 2] }), { doubles: 2 }), ["dice"], "the third double is no luck");

      const walk = (steps, how) => film(event(1, "move", { from: 34, tile: (34 + steps) % 36 }), how);
      assert.deepEqual((await walk(8)).map(({ cue }) => cue), [0, 1, 2, 3, 4, 5, 0, 1].map((note) => `step-${note}`), "a note for every square");
      for (const steps of [1, 2, 7, 12, 35]) {
        const notes = await walk(steps);
        const apart = notes.slice(1).map(({ ms }, index) => ms - notes[index].ms);
        assert.ok(notes.length > 0 && Math.min(...apart, 999) >= 140, `${steps} squares: notes ${Math.min(...apart)} ms apart`);
      }
      const cut = await walk(8, { skipAt: 1000 });
      assert.ok(cut.length > 0 && cut.every(({ ms }) => ms <= 1000), "a skipped walk goes silent");
      assert.equal((await walk(8, { reducedMotion: true })).length, 1, "a cut is one step");
      assert.deepEqual(await cues(event(1, "roll", { dice: [3, 4] }), { reducedMotion: true }), ["dice"]);
      assert.deepEqual(await walk(8, { flies: true }), [], "one that flies takes no steps");
      delete globalThis.window;

      const { readSounds, withLevel } = await bundle("src/renderer/src/features/turkiye/sound-level.ts");
      const fresh = { on: true, level: 100 };
      for (const broken of [null, "", "off", "{", "null", "[]", '{"on":1,"level":100}', '{"on":true,"level":0}', '{"on":true,"level":201}', '{"on":true,"level":"9"}']) {
        assert.deepEqual(readSounds(broken), fresh, `stored as ${broken}`);
      }
      assert.deepEqual(readSounds(JSON.stringify({ on: false, level: 35 })), { on: false, level: 35 });
      assert.deepEqual(withLevel(fresh, 35), { on: true, level: 35 });
      assert.deepEqual(withLevel({ on: true, level: 35 }, 0), { on: false, level: 35 }, "all the way down is off, and remembers what it was");
      assert.deepEqual(withLevel({ on: false, level: 35 }, 60), { on: true, level: 60 }, "turned up again it is on");

      const sounds = path.join(projectRoot, "src/renderer/src/assets/turkiye/sounds");
      const files = fs.readdirSync(sounds).filter((name) => name.endsWith(".wav"));
      assert.deepEqual(files.map((name) => name.slice(0, -4)).sort(), [...everything].sort(), "one file for every sound, none unused");
      for (const name of files) {
        const wav = fs.readFileSync(path.join(sounds, name));
        const loudest = wav.subarray(44).reduce((top, _, at, data) => (at % 2 ? top : Math.max(top, Math.abs(data.readInt16LE(at)))), 0);
        assert.deepEqual([wav.readUInt16LE(22), wav.readUInt32LE(24), wav.readUInt16LE(34)], [1, 24000, 16], name);
        assert.ok(loudest > 800 && loudest < 9900, `${name} peaks at ${loudest}: too quiet or too loud`);
      }
    }

    // A picture inside a figure is read back through a blob: address. Where the
    // page's policy refuses it, the loader goes on without and the figure is white.
    {
      const figures = path.join(projectRoot, "src/renderer/src/assets/turkiye");
      const pictured = fs.readdirSync(figures).filter((name) => {
        if (!name.endsWith(".glb")) return false;
        const file = fs.readFileSync(path.join(figures, name));
        return (JSON.parse(file.subarray(20, 20 + file.readUInt32LE(12)).toString("utf8")).images ?? []).length > 0;
      });
      const page = fs.readFileSync(path.join(projectRoot, "src/renderer/index.html"), "utf8");
      const allowed = /content="[^"]*connect-src ([^;"]*)/.exec(page)[1].split(" ");
      assert.ok(pictured.length === 0 || allowed.includes("blob:"), `connect-src must allow blob: or these figures are white: ${pictured.join(", ")}`);
    }
    // --- a key pressed in the game's own window -------------------------------------
    {
      const { typesInto } = await bundle("src/renderer/src/features/turkiye/typing.ts");
      // What is in another window is no HTMLElement of this one: only what it says of itself counts.
      assert.equal(typesInto({ tagName: "INPUT", isContentEditable: false }), true, "a key typed into a field of the game's own window flies the figure");
      assert.equal(typesInto({ tagName: "SELECT", isContentEditable: false }), true, "a key in a list of the game's own window flies the figure");
      assert.equal(typesInto({ tagName: "DIV", isContentEditable: true }), true, "a key typed into editable text flies the figure");
      assert.equal(typesInto({ tagName: "CANVAS", isContentEditable: false }), false, "a key on the board counts as typing");
      assert.equal(typesInto(null), false, "a key with no target counts as typing");
    }
    // --- a bankrupt figure that flies freely still beats its wings ------------------
    {
      const { PawnsView } = await bundle("src/renderer/src/features/turkiye/scene/pieces.ts");
      const { MeshBasicMaterial, Object3D } = await import("three");
      const moved = TURKIYE_PAWNS.map(() => 0);
      const figures = TURKIYE_PAWNS.map((_, pawn) => ({
        object: new Object3D(),
        play: () => new Promise(() => undefined),
        update: (seconds) => {
          moved[pawn] += seconds;
        },
        still: () => undefined,
        wings: { takeoff: 1, beat: 1, land: 1 },
        dispose: () => undefined,
      }));
      const pawns = new PawnsView({ paint: new MeshBasicMaterial(), anisotropy: 1 }, false, () => 0);
      pawns.adopt(figures);
      pawns.fill([0, 1]);
      pawns.set(0, 5, true, false);
      pawns.soar(0);
      pawns.update(0.1);
      assert.ok(moved[0] > 0, "a bankrupt figure in free flight stands stiff");
      assert.equal(pawns.lively, true, "a bankrupt figure in free flight is not drawn every frame");
      // Bankrupt and on the ground: gone, and nothing to move.
      pawns.set(1, 5, true, false);
      const before = moved[1];
      pawns.update(0.1);
      assert.equal(moved[1], before, "a bankrupt figure on the ground is still animated");
      assert.ok(before > 0, "a figure in the game stands stiff");
    }
  } finally {
    fs.rmSync(outDir, { recursive: true, force: true });
  }

  console.log("check-turkiye passed (rules copy, moves, playback, property, teams, arrivals, squares, landmarks, sold squares, line-up, locked view, glances, character screen, picture quality, table list, other games, own window, sounds, figure pictures, free flight)");
};

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
