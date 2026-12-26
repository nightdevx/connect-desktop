// Headless preview of the trade table and the result screen.
// ?view=trade|over  &seats=2..6  &offers=none|some|many  &rich  &long  &me=-1
// &pick  &clock=0  &draw  &act=hover-gone  &teams  &limit=0  &over (the rounds ran out)
import { StrictMode, useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import "../../../styles/global.css";
import { TurkiyeResult } from "../result/turkiye-result";
import { TurkiyeTrade } from "../trade/turkiye-trade";
import { sampleTable, seatTeams } from "./sample";

const query = new URLSearchParams(window.location.search);
const view = query.get("view") === "over" ? "over" : "trade";
const seats = Number(query.get("seats") ?? 4);
const mySeat = Number(query.get("me") ?? 0);
const table = sampleTable(view, seats);
const board = table.turkiye!;

if (query.has("long")) {
  table.players.forEach((player, index) => {
    if (index) player.username = `${player.username} Karadenizlioğlu${index}`;
  });
}
if (query.has("rich")) {
  // Fifteen places for me, two houses-locked regions included.
  [1, 3, 4, 5, 6, 7, 9, 10, 12, 13, 17, 19, 20, 24, 28].forEach((id) => {
    board.tiles[id] = { ...board.tiles[id], owner: 0 };
  });
}
if (query.has("teams")) seatTeams(board);
if (query.has("limit")) board.roundLimit = Number(query.get("limit"));
if (query.has("over")) {
  board.round = board.roundLimit;
  board.events = [{ id: 1, kind: "over", seat: 2, other: -1, tile: -1, from: -1, amount: 0 }];
}
if (query.has("draw")) {
  table.draw = true;
  table.winner = null;
  board.seats[0] = { ...board.seats[0], worth: board.seats[2].worth, money: board.seats[2].money };
}
const offers = query.get("offers") ?? "some";
if (board.trade && offers === "none") board.trade.offers = [];
if (board.trade && offers === "many") {
  board.trade.offers.push(
    { id: 3, from: 2, to: 0, give: [15], giveMoney: 0, want: [], wantMoney: 300 },
    { id: 4, from: 3, to: 0, give: [33], giveMoney: 50, want: [23, 10], wantMoney: 0 },
    { id: 5, from: 1, to: 2, give: [6], giveMoney: 0, want: [35], wantMoney: 100 },
    { id: 6, from: 2, to: 3, give: [], giveMoney: 200, want: [20], wantMoney: 0 },
  );
}
if (board.trade) {
  board.trade.offers = board.trade.offers.filter((offer) => offer.from < seats && offer.to < seats);
}

function Preview() {
  const [deadline] = useState(() => (query.get("clock") === "0" ? 0 : performance.now() + 42_000));
  const [sent, setSent] = useState("");
  // Clicks through the builder so a filled-in offer can be photographed.
  useEffect(() => {
    if (!query.has("pick")) return;
    const press = (label: string) =>
      [...document.querySelectorAll<HTMLButtonElement>(".tt-place")]
        .find((button) => button.textContent?.includes(label))
        ?.click();
    const timers = (query.get("pick") || "Van,Mardin")
      .split(",")
      .map((label, index) => window.setTimeout(() => press(label), 100 + index * 100));
    return () => timers.forEach((timer) => window.clearTimeout(timer));
  }, []);
  const panel = {
    table,
    board,
    mySeat,
    settled: true,
    deadline,
    busy: false,
    act: setSent,
    selectedTile: null,
    selectTile: () => undefined,
  };
  return (
    <div
      className="tt-root"
      data-sent={sent}
      style={{
        position: "fixed",
        inset: 0,
        background: "radial-gradient(120% 90% at 50% 38%, #ffdcb4 0%, #f8b588 48%, #e98a68 100%)",
      }}
    >
      {view === "over" ? (
        <TurkiyeResult {...panel} onRestart={() => setSent("restart")} onLeave={() => setSent("leave")} />
      ) : (
        <TurkiyeTrade {...panel} highlight={highlight} />
      )}
    </div>
  );
}

const highlight = (tiles: number[]) => {
  document.body.dataset.highlight = tiles.join();
};

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <Preview />
  </StrictMode>,
);
