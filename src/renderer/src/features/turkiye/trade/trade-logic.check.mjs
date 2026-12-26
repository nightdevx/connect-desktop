// Self-check of the pure trade and ranking logic: node trade-logic.check.mjs
/* global URL, console */
import assert from "node:assert/strict";
import { registerHooks } from "node:module";

const shared = new URL("../../../../../shared/", import.meta.url);
registerHooks({
  resolve: (specifier, context, next) =>
    specifier.startsWith("@shared/")
      ? next(new URL(`${specifier.slice(8)}.ts`, shared).href, context)
      : next(specifier, context),
});

const logic = await import("./trade-logic.ts");
const { ranking, ranOut, sides: sidesOf } = await import("../result/result-logic.ts");

const tiles = Array.from({ length: 36 }, () => ({ owner: -1, level: 0, mortgaged: false }));
const own = (seat, ...ids) => ids.forEach((id) => (tiles[id].owner = seat));
own(0, 1, 3, 12, 5); // Kars, Van, Rize, Tren Garı
own(1, 4, 13, 15); // Erzurum, Trabzon, Samsun
const seat = (money, more) => ({ money, bankrupt: false, online: true, worth: money, ...more });
const board = { tiles, seats: [seat(500), seat(300), seat(900, { online: false })] };
const table = { players: [{}, {}, {}] };

assert.deepEqual(logic.completions(board, { from: 0, to: 1, give: [12], want: [4] }), [
  { seat: 0, region: "dogu" },
  { seat: 1, region: "karadeniz" },
]);

// Team-mates 0 and 2 hold Doğu Anadolu together once Erzurum comes over.
const sides = { ...board, seats: [1, 2, 1].map((team, i) => ({ ...board.seats[i], team })) };
sides.tiles = tiles.map((tile, id) => (id === 3 ? { ...tile, owner: 2 } : tile));
assert.deepEqual(logic.completions(sides, { from: 0, to: 1, give: [], want: [4] }), [{ seat: 0, region: "dogu" }]);
assert.deepEqual(logic.completions(sides, { from: 0, to: 2, give: [1], want: [] }), []);

// Erzurum is not mine to give, Rize not theirs, and nobody pays more than they have.
assert.deepEqual(logic.cleanDraft(board, 0, 1, { give: [1, 4], giveMoney: 900, want: [13, 12], wantMoney: 50 }), {
  give: [1], giveMoney: 500, want: [13], wantMoney: 50,
});
board.tiles[13].mortgaged = true;
assert.equal(logic.sumOf(board, [1, 13], 40), 90 + 85 + 40, "a mortgaged place counts half");
board.tiles[13].mortgaged = false;

tiles[3].level = 2;
tiles[1].level = 1;
assert.equal(logic.houseLocked(board, 1), true, "own houses lock the region");
assert.equal(logic.houseLocked(board, 4), false, "the other side's houses do not");
assert.equal(logic.houseLocked(sides, 4), false);
sides.tiles = board.tiles.map((tile, id) => (id === 4 ? { ...tile, owner: 2 } : tile));
assert.equal(logic.houseLocked(sides, 4), true, "a team-mate's houses do");
assert.equal(logic.offerStillPossible(board, { from: 0, to: 1, give: [1], want: [], giveMoney: 0, wantMoney: 0 }), false);

assert.deepEqual(logic.cleanDraft(board, 0, 1, { give: [1, 12], giveMoney: 0, want: [], wantMoney: 0 }).give, [12]);

// One offer lies between two players: the newest, read from either chair.
const mine = { id: 4, from: 0, to: 1, give: [12, 5], giveMoney: 0, want: [], wantMoney: 40 };
const theirs = { id: 7, from: 1, to: 0, give: [15], giveMoney: 10, want: [12], wantMoney: 0 };
const elsewhere = { ...theirs, id: 9, to: 2 };
assert.equal(logic.dealBetween([theirs, mine, elsewhere], 0, 1).id, 7);
assert.equal(logic.dealBetween([mine, elsewhere], 1, 0).id, 4);
assert.equal(logic.dealBetween([elsewhere], 0, 1), null);
assert.deepEqual(logic.seenFrom(theirs, 0), { give: [12], giveMoney: 0, want: [15], wantMoney: 10 });
assert.deepEqual(logic.seenFrom(mine, 0), { give: [12, 5], giveMoney: 0, want: [], wantMoney: 40 });
assert.equal(logic.isEmpty(logic.EMPTY_DRAFT), true);
assert.equal(logic.isEmpty({ ...logic.EMPTY_DRAFT, wantMoney: 5 }), false);

const traded = { kind: "trade", seat: 1, other: 0 };
const after = (...events) => logic.haveTraded({ ...board, events }, 0, 1);
assert.equal(after({ kind: "tradeOpen", seat: -1, other: -1 }, traded, { ...traded, other: 2 }), true);
assert.equal(after(traded, { kind: "tradeOpen", seat: -1, other: -1 }), false, "that was the round before");
assert.equal(after({ ...traded, seat: 2 }), false, "somebody else's trade");
assert.equal(after(), false);

board.seats = [seat(10, { worth: 50 }), seat(0, { bankrupt: true, worth: 0 }), seat(20, { worth: 900 })];
assert.deepEqual(ranking({ ...table, winner: 0 }, board).map((r) => r.seat), [0, 2, 1]);
assert.deepEqual(ranking({ ...table, winner: null }, board).map((r) => r.seat), [2, 0, 1]);

const teams = { ...board, round: 25, roundLimit: 25, events: [{ kind: "over" }] };
teams.seats = [[1, 50], [2, 300], [1, 400]].map(([team, worth]) => seat(10, { team, worth }));
assert.deepEqual(sidesOf({ ...table, winner: 2 }, teams).map((s) => [s.team, s.worth, s.rows.map((r) => r.seat)]), [
  [1, 450, [2, 0]], [2, 300, [1]],
]);
assert.equal(ranOut(teams), true);
teams.seats[1].bankrupt = true;
assert.equal(ranOut(teams), false, "one side left is no question of rounds");
assert.equal(ranOut({ ...teams, roundLimit: 0 }), false);
assert.deepEqual(sidesOf({ ...table, winner: 0 }, board), []);
console.log("ok");
