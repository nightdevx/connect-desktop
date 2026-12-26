import { isSeatedAt, isTableFinished, seatOf, type MinigameTable } from "@shared/minigames";

/** Whether this account's table is one of another game that is not over: the
 *  server takes a player away from it who opens or joins a table here. */
export function sitsElsewhere(mine: MinigameTable | null): boolean {
  return mine !== null && mine.game !== "turkiye" && !isTableFinished(mine);
}

/** Whether a game of Türkiye Turu waits for this account, for the words on the
 *  buttons that lead back to it. */
export function isMyTurkiyeTurn(table: MinigameTable, userId: string): boolean {
  if (!table.started || isTableFinished(table) || !isSeatedAt(table, userId)) return false;
  const seat = seatOf(table, userId);
  const phase = table.turkiye?.phase;
  // Nobody's turn in these two, and a debt is the debtor's.
  if (phase === "auction" || phase === "trade") return false;
  if (phase === "debt" && table.turkiye?.debt) return table.turkiye.debt.seat === seat;
  return table.turn === seat;
}
