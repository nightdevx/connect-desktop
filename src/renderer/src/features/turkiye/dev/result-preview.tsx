// Headless preview of the result screen.
// ?seats=2..6  &long  &me=-1  &draw  &teams  &limit=0  &over (the rounds ran out)
import { StrictMode, useState } from "react";
import { createRoot } from "react-dom/client";
import "../../../styles/global.css";
import { TurkiyeResult } from "../result/turkiye-result";
import { sampleTable, seatTeams } from "./sample";

const query = new URLSearchParams(window.location.search);
const seats = Number(query.get("seats") ?? 4);
const mySeat = Number(query.get("me") ?? 0);
const table = sampleTable("over", seats);
const board = table.turkiye!;

if (query.has("long")) {
  table.players.forEach((player, index) => {
    if (index) player.username = `${player.username} Karadenizlioğlu${index}`;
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

function Preview() {
  const [deadline] = useState(() => performance.now() + 42_000);
  const [sent, setSent] = useState("");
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
      data-tt-theme={query.get("theme") ?? undefined}
      data-sent={sent}
      style={{
        position: "fixed",
        inset: 0,
        background: "radial-gradient(120% 90% at 50% 38%, #ffdcb4 0%, #f8b588 48%, #e98a68 100%)",
      }}
    >
      <TurkiyeResult {...panel} onRestart={() => setSent("restart")} onLeave={() => setSent("leave")} />
    </div>
  );
}

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <Preview />
  </StrictMode>,
);
