// Headless look at the lobby and the in-game screens, on made-up tables.
// ?phase= &seats= &seat= &tile= &reveal= &names=long &panel= &lobby=host|guest
// &marks=1 (the six pawn marks at every size) &me=stuck|away|poor|rich &vote=closed|pending &moving=1
// &teams=1 &places=0..28 (what the viewer holds) &arrive=<tile>,<seat> &limit=0 (no last round) &doubles=1
// &debtor=<seat> &scene=1 (the real board behind it) &zones=1 (the room of the window's own buttons)
// &double=1|2|3 with &scene=1: a moving board; window.throwDouble() throws that many in a row,
// window.look(tile) goes there first
// &phase=trade: &offers=none|many &rich &clock=<seconds>; its moves are
// played, and window.answer(seat, move) plays somebody else's
import { StrictMode, useEffect, useRef, useState } from "react";
import { createRoot } from "react-dom/client";

import "../../../styles/global.css";
import type { TurkiyeEvent, TurkiyeEventKind, TurkiyePhase } from "@shared/turkiye";

import { PawnMark, SeatBadge } from "../hud/icons";
import { pawnLook } from "../hud/seat-pawns";
import { canBuild, canMortgage, canSell, raisable, redeemCost } from "../hud/helpers";
import { HowTo } from "../hud/how-to";
import { TurkiyeHud } from "../hud/turkiye-hud";
import { TurkiyeLobby } from "../lobby/turkiye-lobby";
import { createTurkiyeScene } from "../scene";
import type { TurkiyeScene } from "../contract";
import { deal, enrich, sampleBoard, sampleTable, seatTeams, tradeMove } from "./sample";

const query = new URLSearchParams(location.search);
const number = (key: string, fallback: number) => Number(query.get(key) ?? fallback);

const phase = (query.get("phase") ?? "roll") as TurkiyePhase;
const table = sampleTable(phase, number("seats", 4));
const board = table.turkiye!;
const mySeat = number("seat", 0);
const me = board.seats[mySeat];
table.turn = number("turn", 0);
const actor = board.seats[table.turn];

if (query.get("names") === "long") {
  ["Abdurrahman_Şıkoğlu", "xX_GeceKuşu_Xx", "Müzeyyen Çağlayan", "Muhammed-Emin", "ıIğĞüÜşŞiİ", "W"].forEach(
    (username, index) => {
      if (table.players[index]) table.players[index].username = username;
    },
  );
}
if (phase === "buy") actor!.pos = query.get("me") === "utility" ? 26 : 25;
if (phase === "draw") actor!.pos = 31;
if (phase === "die") {
  actor!.pos = 26;
  board.tiles[26]!.owner = 1;
}
if (me) {
  if (query.get("me") === "stuck") Object.assign(me, { stuck: true, pos: 29 });
  if (query.get("me") === "away") me.away = true;
  if (query.get("me") === "poor") me.money = 45;
  if (query.get("me") === "rich") me.money = 12480;
}
if (query.get("vote") === "closed") board.tradeVote.open = false;
if (query.get("vote") === "pending") board.tradeVote.pending = true;
if (query.has("teams")) seatTeams(board);
if (query.has("places")) deal(board, mySeat, number("places", 0));
if (query.has("rich")) enrich(board, mySeat);
if (board.trade) {
  if (query.get("offers") === "none") board.trade.offers = [];
  if (query.get("offers") === "many") {
    board.trade.offers.push(
      { id: 3, from: 2, to: 0, give: [35], giveMoney: 0, want: [], wantMoney: 300 },
      { id: 4, from: 3, to: 0, give: [33], giveMoney: 50, want: [23, 10], wantMoney: 0 },
      { id: 5, from: 1, to: 2, give: [6], giveMoney: 0, want: [35], wantMoney: 100 },
      { id: 6, from: 2, to: 3, give: [], giveMoney: 200, want: [20], wantMoney: 0 },
    );
  }
  board.trade.offers = board.trade.offers.filter(({ from, to }) => Math.max(from, to) < board.seats.length);
}
if (query.has("limit")) board.roundLimit = number("limit", 0);
if (query.has("doubles")) board.doubles = number("doubles", 1);
if (board.debt && query.has("debtor")) {
  board.debt = { seat: number("debtor", 2), creditor: 1, amount: board.seats[number("debtor", 2)]!.money + 120 };
}
if (query.get("bid") === "none") Object.assign(board.auction!, { bid: 120, bidder: -1, folded: [1] });

const event = (
  id: number,
  kind: TurkiyeEventKind,
  seat: number,
  more: Partial<TurkiyeEvent> = {},
): TurkiyeEvent => ({ id, kind, seat, other: -1, tile: -1, from: -1, amount: 0, ...more });
board.events = [
  event(1, "start", 1, { amount: 200 }),
  event(2, "buy", 0, { tile: 23, amount: 260 }),
  event(3, "turn", 1, { amount: 7 }),
  event(4, "auctionEnd", 1, { tile: 27, amount: 140 }),
  event(5, "pay", 0, { amount: 80 }),
  event(6, "rent", 1, { other: 0, tile: 10, amount: 40 }),
  event(7, "build", 0, { tile: 4, amount: 50 }),
  event(8, "rent", 0, { other: 1, tile: 5, amount: 100 }),
];
if (query.has("arrive")) {
  const [tile, seat] = query.get("arrive")!.split(",").map(Number);
  board.seats[seat]!.pos = tile;
  board.events.push(
    event(9, "roll", seat, { dice: [4, 4] }),
    event(10, "move", seat, { from: 0, tile }),
  );
}

/** The even-building and mortgage rules, checked on every load of this page. */
function selfCheck(): string[] {
  const failed: string[] = [];
  const expect = (what: string, ok: boolean) => {
    if (!ok) failed.push(what);
  };
  const b = sampleBoard("end", 4);
  expect("level 2 city beside a 3 may build", canBuild(b, 1) === "");
  expect("the highest city may not", canBuild(b, 4) !== "");
  expect("an incomplete region may not", canBuild(b, 23) !== "");
  expect("the highest city sells first", canSell(b, 4) === "" && canSell(b, 1) !== "");
  expect("no mortgage beside houses", canMortgage(b, 1) !== "" && canMortgage(b, 23) === "");
  b.tiles[3]!.mortgaged = true;
  expect("no house beside a mortgage", canBuild(b, 1) !== "");
  b.tiles[3]!.mortgaged = false;
  b.seats[0]!.money = 40;
  expect("no house without cash", canBuild(b, 1) !== "");
  // 7 houses x 25 + 45 + 45 + 55 + 75 (Baraj) + 130 (Adana)
  expect("raisable", raisable(b, 0) === 525);
  expect("redeem rounds up", redeemCost(23) === 143 && redeemCost(1) === 50);
  return failed;
}

/** What the HUD makes of a click on the deck, as in the game. */
let draw: (() => void) | null = null;
const onDeck = (next: typeof draw): void => {
  draw = next;
};
/** The real board, so that what lies over it shows. */
let scene: TurkiyeScene | null = null;
const mountScene = (canvas: HTMLCanvasElement): (() => void) => {
  scene = createTurkiyeScene({
    canvas,
    quality: query.has("double") ? "high" : "low",
    reducedMotion: !query.has("double"),
    onTile: (tile) => pressed(tile),
    onDeck: () => draw?.(),
    onCue: () => undefined,
    onLost: () => undefined,
  });
  scene.seat(board.seats.map(({ pawn }) => pawn));
  scene.setBoard(board);
  scene.cover(...covered);
  scene.setActive(true);
  return () => {
    scene?.dispose();
    scene = null;
  };
};
const throwDouble = (): void => {
  const row = number("double", 1);
  scene?.setBoard({ ...board, doubles: row - 1 });
  void scene?.play(event(100, "roll", table.turn, { dice: [row + 2, row + 2] }));
};
Object.assign(window, { throwDouble, look: (tile: number) => scene?.focus({ kind: "tile", tile }) });
let covered: Parameters<TurkiyeScene["cover"]> = [0, 0];
const cover = (...room: typeof covered): void => {
  covered = room;
  scene?.cover(...room);
};
let pressed: (tile: number) => void = () => undefined;
const focus: TurkiyeScene["focus"] = (target) => scene?.focus(target);
const highlight: TurkiyeScene["highlight"] = (tiles) => scene?.highlight(tiles);

function Preview() {
  const [shown, setShown] = useState(board);
  const played = useRef(board);
  const play = (seat: number, move: string) => {
    if (!played.current.trade) return;
    played.current = tradeMove(played.current, seat, move);
    scene?.setBoard(played.current);
    setShown(played.current);
  };
  const [selected, setSelected] = useState<number | null>(
    query.has("tile") ? number("tile", 0) : null,
  );
  const [reveal, setReveal] = useState(
    query.has("reveal") ? { card: query.get("reveal")!, seat: number("revealSeat", 0) } : null,
  );
  const [log, setLog] = useState<string[]>([]);
  const [deadline] = useState(
    () => performance.now() + (query.has("clock") ? number("clock", 0) * 1000 : phase === "auction" ? 5000 : 42_000),
  );
  const say = (what: string) => setLog((old) => [...old, what]);
  useEffect(() => {
    pressed = setSelected;
    Object.assign(window, { answer: play });
  }, []);
  const lobby = query.get("lobby");
  const failed = selfCheck();

  return (
    <div className="tt-root" data-tt-theme={query.get("theme") ?? undefined} style={{ position: "fixed", inset: 0, overflow: "hidden" }}>
      <div
        style={{
          position: "absolute",
          inset: 0,
          background: "linear-gradient(#ffdcb4, #e98a68)",
          display: "grid",
          placeItems: "center",
        }}
      >
        {query.has("scene") ? (
          <canvas ref={mountScene} style={{ position: "absolute", inset: 0, width: "100%", height: "100%" }} />
        ) : (
          <div
            style={{
              width: "min(78vw, 118vh)",
              aspectRatio: "1.5",
              background: "#d9c9a3",
              border: "34px solid #f7efdd",
              borderRadius: 10,
            }}
          />
        )}
      </div>
      {query.has("marks") ? (
        <div style={{ position: "relative", display: "grid", gap: 12, padding: 24 }}>
          {[20, 22, 28, 40, 120].map((size) => (
            <div key={size} style={{ display: "flex", gap: 12 }}>
              {[0, 1, 2, 3, 4, 5].map((seat) =>
                size === 20 ? (
                  <SeatBadge key={seat} seat={seat} size={size} />
                ) : (
                  <span
                    key={seat}
                    style={{ background: pawnLook(seat).color, padding: 4 }}
                  >
                    <PawnMark seat={seat} size={size} />
                  </span>
                ),
              )}
            </div>
          ))}
        </div>
      ) : lobby ? (
        <TurkiyeLobby
          table={{ ...table, started: false }}
          mySeat={mySeat}
          busy={false}
          isHost={lobby === "host"}
          onConfigure={(settings) => say(JSON.stringify(settings))}
          onTeam={(team) => say(`team:${team}`)}
          onStart={() => say("start")}
          onChange={() => say("change")}
          rules={false}
          onRules={() => say("rules")}
        />
      ) : (
        <TurkiyeHud
          table={table}
          board={shown}
          settled={!query.has("moving")}
          mySeat={mySeat}
          deadline={deadline}
          busy={query.has("busy")}
          act={(move) => {
            say(move);
            play(mySeat, move);
          }}
          selectedTile={selected}
          selectTile={setSelected}
          reveal={reveal}
          onRevealDone={() => {
            say("revealDone");
            setReveal(null);
          }}
          focus={focus}
          cover={cover}
          highlight={highlight}
          onDeck={onDeck}
          rules={query.has("rules")}
        />
      )}
      {query.has("zones") &&
        [
          { left: 10, top: 104, width: 56, height: 196 },
          { right: 10, top: 14, width: number("zones", 300), height: 54 },
        ].map((zone) => (
          <i
            key={zone.top}
            data-zone=""
            style={{ position: "absolute", background: "rgb(120 0 160 / 0.35)", pointerEvents: "none", ...zone }}
          />
        ))}
      {query.has("rules") && (
        <div className="tth-hud">
          <HowTo className="tth-panel" onClose={() => say("close")} />
        </div>
      )}
      {[246, 420].includes(number("zones", 0)) && (
        <div className="tt-shell-strip" hidden>
          <i className="is-icon" />
          <i className="is-icon" />
        </div>
      )}
      <output id="log" hidden={!query.has("log")} style={{ position: "absolute", top: 120, left: 16 }}>
        {log.join(" | ")}
      </output>
      {failed.length > 0 && (
        <pre style={{ position: "absolute", inset: "40% 0 auto", background: "red", color: "white" }}>
          {failed.join("\n")}
        </pre>
      )}
    </div>
  );
}

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <Preview />
  </StrictMode>,
);

// A screenshot cannot press anything: ?press= clicks by accessible text first.
query.getAll("press").forEach((text, index) => {
  window.setTimeout(
    () => {
      [...document.querySelectorAll("button")]
        .find((button) => (button.ariaLabel ?? button.textContent ?? "").includes(text))
        ?.click();
    },
    400 + index * 300,
  );
});
