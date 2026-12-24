import { isSeatedAt, isTableFinished, isTableOpen, seatOf, tableSeats, type MinigameTable } from "@shared/minigames";
import { openTurkiye } from "@/store/turkiye-view";
import { useDisabledGames } from "../use-game-activity";
import { useMultiplayerTables } from "../use-multiplayer-tables";

/**
 * Türkiye Turu's way in: a game with its own window, so it is a sign at the top
 * of the games page rather than one card among the others.
 *
 * `compact` is the game pages' version, shown only to somebody at a table: the
 * window was made small and the game is still going.
 */
export function TurkiyeBanner({ currentUserId, compact = false }: { currentUserId: string; compact?: boolean }) {
  const { allTables, myTable, watching, watch, stopWatching } = useMultiplayerTables("turkiye", currentUserId);
  const disabled = useDisabledGames().includes("turkiye");
  const tables = allTables.filter((table) => table.game === "turkiye");
  const mine = myTable?.game === "turkiye" ? myTable : null;
  const myTurn = mine !== null && isMyTurn(mine, currentUserId);

  const back = (): void => {
    stopWatching();
    openTurkiye();
  };

  if (compact) {
    const current = mine ?? (watching?.game === "turkiye" ? watching : null);
    return current ? (
      <button
        type="button"
        className="tt-root tt-entry-chip"
        onClick={() => (mine ? back() : openTurkiye())}
      >
        <strong>Türkiye Turu</strong>
        <span>{myTurn ? "Sıra sende, masaya dön" : "Masaya dön"}</span>
      </button>
    ) : null;
  }

  if (disabled && !mine) {
    return null;
  }

  return (
    <section className="tt-root tt-entry" aria-label="Türkiye Turu">
      <div className="tt-entry-head">
        <div>
          <h2>Türkiye Turu</h2>
          <p>Şehirleri al, kirayı topla, arkadaşlarınla takas yap.</p>
        </div>
        {mine ? (
          <button type="button" className="tt-entry-go" onClick={back}>
            {myTurn ? "Sıra sende, masaya dön" : "Masaya dön"}
          </button>
        ) : (
          <button type="button" className="tt-entry-go" onClick={() => openTurkiye({ kind: "open" })}>
            Masa aç
          </button>
        )}
      </div>

      {tables.some((table) => table !== mine) ? (
        <ul className="tt-entry-tables">
          {tables
            .filter((table) => table !== mine)
            .map((table) => (
              <li key={table.id}>
                <span className="tt-entry-names">
                  {table.players.map((player) => player.username).join(", ")}
                </span>
                <span className="tt-entry-state">{describe(table)}</span>
                {isTableOpen(table) && !mine ? (
                  <button type="button" onClick={() => openTurkiye({ kind: "join", tableId: table.id })}>
                    Katıl
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => {
                      watch(table.id);
                      openTurkiye();
                    }}
                  >
                    İzle
                  </button>
                )}
              </li>
            ))}
        </ul>
      ) : null}
    </section>
  );
}

function isMyTurn(table: MinigameTable, userId: string): boolean {
  return (
    table.started &&
    !isTableFinished(table) &&
    isSeatedAt(table, userId) &&
    table.turn === seatOf(table, userId)
  );
}

function describe(table: MinigameTable): string {
  const seats = `${table.players.length}/${tableSeats(table).max} kişi`;
  if (isTableFinished(table)) return `${seats}, bitti`;
  return `${seats}, ${table.started ? "oynanıyor" : "oyuncu bekliyor"}`;
}
