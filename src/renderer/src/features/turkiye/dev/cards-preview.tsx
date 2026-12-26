// Headless look at every card side by side, on a made-up table.
// ?show=scenes|deeds|mini|cards|backs &tiles=1,3,4 (or none) &w=340 &h= &small=1 &em=16
// &owner=-1..5 &level= &mortgaged=1 &full=1 &teams=1 &arrival=<seat> &phase= &names=long &cards=s1,f3 &turning=<ms>
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";

import "../../../styles/global.css";
import type { TurkiyeBoard, TurkiyePhase } from "@shared/turkiye";
import { TURKIYE_RULES } from "@shared/turkiye-rules";

import { arrivalCost, rentOf } from "../hud/arrival";
import { CardBack, CardReveal } from "../hud/card-reveal";
import { type MiniBadge, MiniDeed } from "../hud/mini-deed";
import { CardScene, Scene } from "../hud/scenes";
import { TileCard } from "../hud/tile-card";
import { sampleBoard, sampleTable } from "./sample";

const query = new URLSearchParams(location.search);
const show = query.get("show") ?? "scenes";
const picked = query.get("tiles")?.split(",").map(Number);
const places = TURKIYE_RULES.tiles.filter(({ id }) => !picked || picked.includes(id));

function Scenes() {
  const [w, h] = query.has("small") ? [60, 40] : [Number(query.get("w") ?? 340), Number(query.get("h") ?? 104)];
  const box = { width: w, height: h, borderRadius: 6, overflow: "hidden", display: "flex" };
  const once = TURKIYE_RULES.cards.filter(
    ({ action, deck }, index, all) => all.findIndex((card) => card.action === action && card.deck === deck) === index,
  );
  return (
    <>
      {places.map((rule) => (
        <figure key={rule.id} style={{ margin: 0, font: "12px sans-serif" }}>
          <div style={box}><Scene rule={rule} /></div>
          {rule.name}
        </figure>
      ))}
      {query.get("tiles") !== "none" ? null : once.map((card) => (
        <figure key={card.id} style={{ margin: 0, font: "12px sans-serif" }}>
          <div style={box}><CardScene card={card} /></div>
          {card.id} {card.action}
        </figure>
      ))}
    </>
  );
}

const number = (key: string, fallback: number) => Number(query.get(key) ?? fallback);
const phase = (query.get("phase") ?? "end") as TurkiyePhase;
const table = sampleTable(phase, 6);
const board = table.turkiye!;
Object.assign(board.seats[5]!, { bankrupt: false, money: 700 });
if (query.has("names")) table.players.forEach((player) => (player.username = "Abdurrahman_Şıkoğlu"));
if (query.has("teams")) board.seats.forEach((seat, index) => (seat.team = (index % 2) + 1));

/** The table with one place, or its whole region, in the state asked for. */
function boardWith(tile: number, index: number): TurkiyeBoard {
  const owner = query.get("owner") === "each" ? index % 6 : number("owner", -2);
  const { region, kind } = TURKIYE_RULES.tiles[tile]!;
  if (owner === -2 && !query.has("full")) return board;
  return {
    ...board,
    tiles: board.tiles.map((state, id) => {
      const rule = TURKIYE_RULES.tiles[id]!;
      const same = id === tile || (query.has("full") && rule.kind === kind && rule.region === region);
      if (!same) return state;
      return { owner, level: kind === "city" ? number("level", 0) : 0, mortgaged: id === tile && query.has("mortgaged") };
    }),
  };
}

function Deeds() {
  return places.map((rule, index) => (
    <div key={rule.id} className="tth-hud ttk-stage" style={{ width: number("w", 340) }}>
      <TileCard
        {...{ table, mySeat: 0, settled: true, busy: false }}
        board={boardWith(rule.id, index)}
        tile={rule.id}
        arrival={query.has("arrival") ? number("arrival", 0) : undefined}
        act={() => undefined}
        onClose={() => undefined}
      />
    </div>
  ));
}

function Minis() {
  return places
    .filter(({ price }) => price > 0)
    .map((rule, index) => (
      <div key={rule.id} className="tth-hud ttk-stage">
        <MiniDeed
          board={boardWith(rule.id, index)}
          tile={rule.id}
          open={index === number("open", -1)}
          badge={(query.get("badge") as MiniBadge | null) ?? undefined}
          onOpen={() => undefined}
        />
      </div>
    ));
}

function Cards() {
  const ids = query.get("cards")?.split(",");
  return TURKIYE_RULES.cards
    .filter(({ id }) => !ids || ids.includes(id))
    .map(({ id }) => (
      <div key={id} className="tth-hud ttk-stage" style={{ width: 332, height: number("h", 472) }}>
        <CardReveal {...{ table, mySeat: 0 }} reveal={{ card: id, seat: number("arrival", 0) }} onDone={() => undefined} />
      </div>
    ));
}

const STAGE = `
  .ttk-stage { position: relative; inset: auto; overflow: visible; }
  .ttk-stage .tth-panel { position: relative; inset: auto; width: 100%; max-height: ${number("h", 900)}px; }
  .ttk-stage > .ttk-back { position: relative; width: 316px; height: 456px; transform: none; }
  .tth-hud .ttk-mini { font-size: ${number("em", 16)}px !important; }
  .ttk-stage * { ${query.has("turning") ? `animation-play-state: paused !important; animation-delay: -${number("turning", 0)}ms !important` : "animation-duration: 1ms !important"}; }
`;

/** What coming to a place costs, checked on every load of this page. */
function selfCheck(): string[] {
  const failed: string[] = [];
  const b = sampleBoard("end", 4);
  const expect = (what: string, ok: boolean) => {
    if (!ok) failed.push(what);
  };
  const cost = (tile: number, seat: number) => arrivalCost(b, 0, tile, seat);
  expect("two houses in Kars", rentOf(b, 1) === 90);
  const each = TURKIYE_RULES.cards.filter(({ action }) => action === "collectEach");
  expect("the words the reveal swaps for a team", each.every(({ text }) => text.includes("Her oyuncudan")));
  expect("two transport places", rentOf(b, 5) === 25);
  expect("own place", cost(1, 0).big === "Kira yok" && cost(1, 0).small === "Kendi yerin");
  expect("rent for me", cost(1, 1).big === "₺90" && cost(1, 1).small === "Kira alırsın");
  expect("mortgaged", cost(9, 0).small === "İpotekli");
  expect("for sale", cost(3 + 21, 0).big === "₺260");
  expect("die still to be thrown", cost(10, 1).big === "Zar × 4");
  b.events = [
    { id: 1, kind: "rent", seat: 1, other: 0, tile: 1, from: -1, amount: 30 },
    { id: 2, kind: "move", seat: 1, other: -1, tile: 1, from: 0, amount: 0 },
  ];
  expect("an older rent does not count", cost(1, 1).big === "₺90");
  b.events.push({ id: 3, kind: "rent", seat: 1, other: 0, tile: 1, from: -1, amount: 200 });
  expect("what was paid counts", cost(1, 1).big === "₺200");
  b.events = [];
  Object.assign(b.tiles[7]!, { owner: 1 });
  Object.assign(b.tiles[9]!, { owner: 1, mortgaged: false });
  expect("a full region doubles", rentOf(b, 6) === 20);
  b.seats[0]!.team = b.seats[1]!.team = 1;
  expect("a team-mate pays nothing", cost(6, 0).big === "Kira yok");
  return failed;
}

const failed = selfCheck();
createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <style>{STAGE}</style>
    <div className="tt-root" data-tt-theme={query.get("theme") ?? undefined} style={{ position: "fixed", inset: 0, overflow: "auto", background: "#f3c9a4" }}>
      {failed.length > 0 && <pre style={{ background: "red", color: "white" }}>{failed.join("\n")}</pre>}
      <div style={{ display: "flex", flexWrap: "wrap", gap: 12, padding: 12, alignItems: "flex-start" }}>
        {show === "scenes" && <Scenes />}
        {show === "deeds" && <Deeds />}
        {show === "mini" && <Minis />}
        {show === "cards" && <Cards />}
        {show === "backs" &&
          (["sans", "fon"] as const).map((deck) => (
            <div key={deck} className="tth-hud ttk-stage">
              <CardBack deck={deck} />
            </div>
          ))}
      </div>
    </div>
  </StrictMode>,
);
