// What both holders of the table list share: frames and replies can arrive out
// of order, and a dropped socket loses whatever was pushed meanwhile.
import type { MinigameTable } from "@shared/minigames";
import { multiplayerService } from "./multiplayer-service";

const arrived = new WeakMap<MinigameTable, number>();

/** performance.now() when this copy of a table reached the renderer. */
export const tableArrivedAt = (table: MinigameTable): number => arrived.get(table) ?? performance.now();

const isStale = (held: MinigameTable | undefined, next: MinigameTable): boolean =>
  held?.rev !== undefined && next.rev !== undefined && next.rev < held.rev;

const stamp = (table: MinigameTable): MinigameTable => {
  arrived.set(table, performance.now());
  return table;
};

export function putTable(
  current: Map<string, MinigameTable>,
  tableId: string,
  table: MinigameTable | null,
): Map<string, MinigameTable> {
  if (table && isStale(current.get(table.id), table)) {
    return current;
  }
  const next = new Map(current);
  if (table) {
    next.set(table.id, stamp(table));
  } else {
    next.delete(tableId);
  }
  return next;
}

/** A full read, keeping only what arrived after it was asked for: a table it
 *  does not list yet, or a higher rev. A restarted server can restore a lower
 *  rev, so an older copy never outranks the read. */
export function listTablesInto(
  current: Map<string, MinigameTable>,
  listed: MinigameTable[],
  askedAt: number,
): Map<string, MinigameTable> {
  const next = new Map<string, MinigameTable>();
  for (const table of listed) {
    const held = current.get(table.id);
    const newer = held && (arrived.get(held) ?? 0) > askedAt && isStale(held, table);
    next.set(table.id, newer ? held : stamp(table));
  }
  for (const held of current.values()) {
    if (!next.has(held.id) && (arrived.get(held) ?? 0) > askedAt) {
      next.set(held.id, held);
    }
  }
  return next;
}

/** Calls `reread` each time the lobby stream comes (back) up. */
export const onTablesReconnect = (reread: () => void): (() => void) =>
  multiplayerService.onLobbyStreamEvent((event) => {
    if (event.type === "stream-status" && event.status === "connected") {
      reread();
    }
  });
