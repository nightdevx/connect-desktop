import { isSeatedAt, isTableFinished, seatOf, type MinigameTable } from "@shared/minigames";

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
