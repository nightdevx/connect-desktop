import { useCallback, useEffect, useMemo, useState } from "react";
import { toErrorMessage } from "@shared/error-message";
import { isTableFinished, isTableOpen, seatOf, type MinigameTable } from "@shared/minigames";
import {
  multiplayerService,
  sitsElsewhere,
  tableArrivedAt,
  useMultiplayerTables,
  type TableSettings,
} from "@/features/minigames";

export const ELSEWHERE = "Başka bir masadasın. Katılmak için önce o masadan kalk.";

export interface TurkiyeTableController {
  /** The other tables, unfinished: the ones with a free seat first, and of those
   *  the one that has waited longest, so a new table never moves a row that
   *  somebody is about to press. */
  others: MinigameTable[];
  /** The Türkiye Turu table this account watches or sits at, or null. */
  table: MinigameTable | null;
  /** This account's game at a table of another kind would be given up for a seat
   *  here: `open` and `join` refuse. */
  elsewhere: boolean;
  /** -1 for the audience. */
  mySeat: number;
  /** performance.now() at which the current decision runs out; 0 for no clock. */
  deadline: number;
  loading: boolean;
  busy: boolean;
  error: string | null;
  dismissError: () => void;
  open: () => void;
  join: (tableId: string) => void;
  watch: (tableId: string) => void;
  stopWatching: () => void;
  configure: (settings: TableSettings) => void;
  pick: (pawn: number) => void;
  team: (team: number) => void;
  start: () => void;
  restart: () => void;
  leave: () => void;
  act: (move: string) => void;
}

export function useTurkiyeTable(currentUserId: string): TurkiyeTableController {
  const tables = useMultiplayerTables("turkiye", currentUserId);
  const mine = tables.myTable?.game === "turkiye" ? tables.myTable : null;
  // Watching is something just asked for, so it wins over the own seat.
  const watched = tables.watching?.game === "turkiye" ? tables.watching : null;
  const table = watched ?? mine;
  const mySeat = table && table === mine ? seatOf(table, currentUserId) : -1;

  const { otherTables } = tables;
  const others = useMemo(() => {
    const rest = otherTables.filter((other) => !isTableFinished(other));
    return [...rest.filter(isTableOpen).reverse(), ...rest.filter((other) => !isTableOpen(other))];
  }, [otherTables]);

  // Counted from when the frame arrived, not from when it was first drawn.
  const deadline = useMemo(() => {
    const left = table?.turkiye?.remainingMs ?? 0;
    return table && left > 0 ? tableArrivedAt(table) + left : 0;
  }, [table]);

  // The games page sends the audience seat only while it is mounted, and takes
  // it back when it goes; this window can be up without it.
  const unlisted =
    watched && !watched.spectators?.some((spectator) => spectator.userId === currentUserId)
      ? watched.id
      : null;
  const { stopWatching: stop, dismissError: dismissTableError } = tables;
  const [refused, setRefused] = useState<string | null>(null);
  useEffect(() => {
    if (!unlisted) return;
    void multiplayerService.watch(unlisted).then((result) => {
      if (result.ok) return;
      setRefused(toErrorMessage(result.error, "Bu masa izlenemiyor."));
      stop();
    });
  }, [unlisted, stop]);
  const dismissError = useCallback(() => {
    setRefused(null);
    dismissTableError();
  }, [dismissTableError]);

  const elsewhere = sitsElsewhere(tables.myTable);
  const refuse = useCallback(() => setRefused(ELSEWHERE), []);

  const stopWatching = useCallback(() => {
    stop();
    void multiplayerService.unwatch();
  }, [stop]);

  return {
    others,
    table,
    elsewhere,
    mySeat,
    deadline,
    loading: tables.isLoading,
    busy: tables.isBusy,
    error: refused ?? tables.error,
    dismissError,
    open: elsewhere ? refuse : tables.open,
    join: elsewhere ? refuse : tables.join,
    watch: tables.watch,
    stopWatching,
    configure: tables.configure,
    pick: tables.pick,
    team: tables.team,
    start: tables.start,
    restart: tables.restart,
    leave: tables.leave,
    act: tables.sendMove,
  };
}
