import type { ReactNode } from "react";

import type { TurkiyeLobbyProps } from "../contract";
import { TURKIYE_TEAMS, teamsRefusal } from "@shared/turkiye";

import { HowTo } from "../hud/how-to";
import { Icon, PawnMark } from "../hud/icons";
import { Button } from "../hud/parts";
import { usePawnOf } from "../hud/seat-pawns";
import { TeamMark } from "../hud/team-mark";
import { press } from "../press";
import { TURKIYE_MODES } from "./modes";

const SEATS = [2, 3, 4, 5, 6];
const FORMS = [
  { id: false, name: "Tek tek" },
  { id: true, name: "Takımlı" },
];

export function TurkiyeLobby(props: TurkiyeLobbyProps) {
  const { table, mySeat, busy, isHost, onConfigure, onTeam, onStart, onChange, rules, onRules } = props;
  const pawnOf = usePawnOf();
  const mode = TURKIYE_MODES.find(({ id }) => id === table.options?.mode) ?? TURKIYE_MODES[0]!;
  const teams = table.options?.teams ?? false;
  const maxSeats = table.options?.maxSeats || SEATS.at(-1)!;
  const players = table.players.length;
  const free = Math.max(0, maxSeats - players);
  const refusal =
    players < 2 ? "En az 2 kişi gerekiyor" : teams ? teamsRefusal(table.players.map(({ team }) => team ?? 0)) : "";

  const seatRow = (seat: number) => {
    const player = table.players[seat]!;
    const mark = (
      <i style={{ background: pawnOf(seat).color }}>
        <PawnMark seat={seat} size={52} />
      </i>
    );
    return (
      <li key={seat}>
        {seat === mySeat ? (
          <button type="button" onClick={onChange}>
            {mark}
            <span>
              <b>Sen</b>
              <small>Karakteri değiştir</small>
            </span>
          </button>
        ) : (
          <>
            {mark}
            <span>
              <b title={player.username}>{player.username}</b>
              {player.userId === table.hostUserId && <small>Kurucu</small>}
            </span>
          </>
        )}
      </li>
    );
  };
  const freeRow = (key: string) => (
    <li key={key} data-free>
      <i />
      <span>Boş yer</span>
    </li>
  );

  const sides = TURKIYE_TEAMS.map(({ id, name }) => ({
    id,
    name,
    seats: table.players.flatMap(({ team }, seat) => (team === id ? [seat] : [])),
    free: 0,
  }));
  // The next to sit down goes to the smaller side, so that is where the free seats are.
  for (let seat = 0; seat < free; seat += 1) {
    const [ay, yildiz] = sides as [(typeof sides)[0], (typeof sides)[0]];
    (ay.seats.length + ay.free <= yildiz.seats.length + yildiz.free ? ay : yildiz).free += 1;
  }

  return (
    <div className="tth-lobby">
      <section className="tth-lobby-main tth-paper" aria-labelledby="tth-lobby-title">
        <header className="tth-sign">
          <h1 id="tth-lobby-title">Türkiye Turu</h1>
          <p>Şehirleri topla, ev dik, kira al.</p>
        </header>
        <div className="tth-scroll">
          <h2>
            Oyuncular
            <span>
              {players} / {maxSeats}
            </span>
          </h2>
          {teams ? (
            <div className="tth-teams">
              {sides.map((side) => {
                const mine = side.seats.includes(mySeat);
                return (
                  <section key={side.id} aria-label={`${side.name} takımı, ${side.seats.length} kişi`}>
                    <h3>
                      <TeamMark team={side.id} size={20} />
                      {side.name}
                      <span>{side.seats.length}</span>
                    </h3>
                    <ul className="tth-lobby-seats">
                      {side.seats.map(seatRow)}
                      {mySeat >= 0 && !mine ? (
                        <li data-move>
                          <button type="button" {...press(busy, () => onTeam(side.id))}>
                            Bu takıma geç
                          </button>
                        </li>
                      ) : null}
                      {/* The seat this account would take is one of the free ones. */}
                      {Array.from({ length: Math.max(0, side.free - (mySeat >= 0 && !mine ? 1 : 0)) }, (_, index) =>
                        freeRow(`free${index}`),
                      )}
                    </ul>
                  </section>
                );
              })}
            </div>
          ) : (
            <ul className="tth-lobby-seats">
              {table.players.map((_, seat) => seatRow(seat))}
              {Array.from({ length: free }, (_, index) => freeRow(`free${index}`))}
            </ul>
          )}

          <div className="tth-settings">
            <Setting label="Uzunluk" value={isHost ? "" : mode.name} note={mode.text}>
              {TURKIYE_MODES.map(({ id, name }) => (
                <Choice key={id} on={mode.id === id} off={busy} onPick={() => onConfigure({ mode: id })}>
                  {name}
                </Choice>
              ))}
            </Setting>
            <Setting
              label="Takım"
              value={isHost ? "" : FORMS[Number(teams)]!.name}
              note={teams ? "Takım arkadaşları birbirine kira ödemez. Az kişili takım daha çok parayla başlar." : ""}
            >
              {FORMS.map(({ id, name }) => (
                <Choice key={name} on={teams === id} off={busy} onPick={() => onConfigure({ teams: id })}>
                  {name}
                </Choice>
              ))}
            </Setting>
            {isHost ? (
              <Setting label="Kaç kişilik">
                {SEATS.map((count) => (
                  <Choice
                    key={count}
                    on={maxSeats === count}
                    off={busy || count < players}
                    label={`${count} kişi`}
                    title={count < players ? "Masada daha çok kişi var" : undefined}
                    onPick={() => onConfigure({ maxSeats: count })}
                  >
                    {count}
                  </Choice>
                ))}
              </Setting>
            ) : null}
          </div>
        </div>
        <footer>
          <Button tone="quiet" onPress={() => onRules(!rules)} expanded={rules}>
            <Icon name="help" />
            Nasıl oynanır
          </Button>
          {isHost ? (
            <Button tone="main" className="tth-big" off={busy || refusal !== ""} reason={refusal} onPress={onStart}>
              Başlat
            </Button>
          ) : (
            <p role="status">Kurucu başlatınca oyun açılacak</p>
          )}
        </footer>
      </section>

      {rules && <HowTo className="tth-howto" onClose={() => onRules(false)} />}
    </div>
  );
}

/** One choice of the host: buttons in a row, or what was chosen for the others. */
function Setting({
  label,
  value = "",
  note = "",
  children,
}: {
  label: string;
  value?: string;
  note?: string;
  children: ReactNode;
}) {
  return (
    <div className="tth-setting">
      <h2>{label}</h2>
      {value ? (
        <b>{value}</b>
      ) : (
        <div role="group" aria-label={label}>
          {children}
        </div>
      )}
      {note ? <p>{note}</p> : null}
    </div>
  );
}

function Choice({
  on,
  off,
  label,
  title,
  onPick,
  children,
}: {
  on: boolean;
  off: boolean;
  label?: string;
  title?: string;
  onPick: () => void;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      className="tth-choice"
      aria-pressed={on}
      aria-label={label}
      title={title}
      {...press(off, () => {
        if (!on) onPick();
      })}
    >
      <b>{children}</b>
    </button>
  );
}
