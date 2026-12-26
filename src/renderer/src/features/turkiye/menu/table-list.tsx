import { isTableOpen, tableSeats, type MinigameTable } from "@shared/minigames";
import { TURKIYE_PAWNS } from "@shared/turkiye";
import { Button } from "../hud/parts";
import { pawnLook } from "../hud/seat-pawns";
import { TURKIYE_MODES } from "../lobby/modes";

interface Props {
  /** Nobody's of this account, unfinished; the ones with a free seat first. */
  tables: MinigameTable[];
  loading: boolean;
  busy: boolean;
  /** This account sits at a table already, so all it can do is watch. */
  seated: boolean;
  onOpen: () => void;
  onJoin: (tableId: string) => void;
  onWatch: (tableId: string) => void;
}

export function TableList({ tables, loading, busy, seated, onOpen, onJoin, onWatch }: Props) {
  if (tables.length === 0) {
    return (
      <div className="ttm-none">
        <p role="status">{loading ? "Masalar geliyor" : "Şu anda açık masa yok."}</p>
        {loading || seated ? null : (
          <Button tone="main" className="tth-big" off={busy} onPress={onOpen}>
            Masa aç
          </Button>
        )}
      </div>
    );
  }
  const toJoin = seated ? [] : tables.filter(isTableOpen);
  const toWatch = tables.filter((table) => !toJoin.includes(table));
  return (
    <>
      {[
        { name: "Katılabileceğin masalar", list: toJoin },
        { name: "İzleyebileceğin masalar", list: toWatch },
      ].map(({ name, list }) =>
        list.length > 0 ? (
          <section key={name} aria-label={name}>
            <h2>
              {name} <span>{list.length}</span>
            </h2>
            <ul className="ttm-tables">
              {list.map((table) => {
                const host = hostOf(table);
                const free = list === toJoin;
                return (
                  <li key={table.id}>
                    <p className="ttm-host">
                      <b title={host}>{host}</b> <span>kurdu</span>
                    </p>
                    <p className="ttm-kind">{kindOf(table)}</p>
                    <Faces table={table} />
                    <Button
                      tone={free ? "main" : "plain"}
                      off={busy}
                      label={`${host} kurdu, ${free ? "katıl" : "izle"}`}
                      onPress={() => (free ? onJoin : onWatch)(table.id)}
                    >
                      {free ? "Katıl" : "İzle"}
                    </Button>
                  </li>
                );
              })}
            </ul>
          </section>
        ) : null,
      )}
    </>
  );
}

/** The figure of everybody who sits there, and the seats still free. */
function Faces({ table }: { table: MinigameTable }) {
  const { max } = tableSeats(table);
  const seats = table.started ? table.players.length : Math.max(max, table.players.length);
  return (
    <p className="ttm-faces">
      <span role="img" aria-label={`Masada: ${table.players.map(({ username }) => username).join(", ")}`}>
        {Array.from({ length: seats }, (_, seat) => {
          const player = table.players[seat];
          if (!player) return <i key={seat} data-free />;
          const pawn = player.pawn ?? 0;
          const { color, portrait } = pawnLook(TURKIYE_PAWNS[pawn] ? pawn : 0);
          return (
            <i key={seat} title={player.username} data-left={player.left || undefined} style={{ background: color }}>
              <img src={portrait} alt="" draggable={false} />
            </i>
          );
        })}
      </span>
      <b>{table.started ? `${seats} kişi` : `${table.players.length} / ${max}`}</b>
    </p>
  );
}

function hostOf(table: MinigameTable): string {
  const host = table.players.find(({ userId }) => userId === table.hostUserId) ?? table.players[0];
  return host?.username ?? "Oyuncu";
}

function kindOf(table: MinigameTable): string {
  const mode = TURKIYE_MODES.find(({ id }) => id === table.options?.mode) ?? TURKIYE_MODES[0]!;
  // The board of a table reaches only those who sit at it or watch it.
  const state = table.started ? "oynanıyor" : isTableOpen(table) ? "" : "masa dolu";
  return [mode.name, table.options?.teams && "takımlı", state].filter(Boolean).join(", ");
}
