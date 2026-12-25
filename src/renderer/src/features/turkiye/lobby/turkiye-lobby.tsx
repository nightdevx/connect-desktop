import { useEffect, useState } from "react";

import type { TurkiyeLobbyProps } from "../contract";
import type { TurkiyeMode } from "@shared/turkiye";
import { TURKIYE_RULES } from "@shared/turkiye-rules";

import { HowTo } from "../hud/how-to";
import { Icon, PawnMark } from "../hud/icons";
import { Button } from "../hud/parts";
import { usePawnOf } from "../hud/seat-pawns";

const R = TURKIYE_RULES;
const SEATS = [2, 3, 4, 5, 6];

const MODES: { id: TurkiyeMode; name: string; text: string }[] = [
  { id: "hizli", name: "Hızlı", text: `${R.quickRounds} tur sürer, en zengin kazanır` },
  {
    id: "klasik",
    name: "Klasik",
    text:
      R.classicRoundCap > 0
        ? `Son kalan kazanır, en çok ${R.classicRoundCap} tur`
        : "Son kalan kazanır, uzun sürer",
  },
  { id: "sinirsiz", name: "Sınırsız", text: "Tur sınırı yok, son kalan kazanır" },
];

export function TurkiyeLobby(props: TurkiyeLobbyProps) {
  const { table, mySeat, busy, isHost, onConfigure, onStart, onChange } = props;
  const pawnOf = usePawnOf();
  const [help, setHelp] = useState(false);
  useEffect(() => {
    if (!help) return;
    const onKey = (event: KeyboardEvent): void => {
      if (event.key === "Escape") setHelp(false);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [help]);
  const mode = table.options?.mode ?? "hizli";
  const maxSeats = table.options?.maxSeats || SEATS.at(-1)!;
  const players = table.players.length;
  const alone = players < 2;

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
          <ul className="tth-lobby-seats">
            {Array.from({ length: maxSeats }, (_, seat) => {
              const player = table.players[seat];
              if (!player) {
                return (
                  <li key={seat} data-free>
                    <i />
                    <span>Boş yer</span>
                  </li>
                );
              }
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
            })}
          </ul>

          <h2>Oyun türü</h2>
          {isHost ? (
            <div className="tth-modes" role="group" aria-label="Oyun türü">
              {MODES.map((entry) => (
                <button
                  key={entry.id}
                  type="button"
                  className="tth-choice"
                  aria-pressed={mode === entry.id}
                  aria-disabled={busy || undefined}
                  onClick={() => {
                    if (!busy && mode !== entry.id) onConfigure({ mode: entry.id });
                  }}
                >
                  <b>{entry.name}</b>
                  <span>{entry.text}</span>
                </button>
              ))}
            </div>
          ) : (
            <p className="tth-lobby-fact">
              <b>{MODES.find((entry) => entry.id === mode)!.name}</b>
              {MODES.find((entry) => entry.id === mode)!.text}
            </p>
          )}

          {isHost && (
            <div className="tth-lobby-size">
              <h2>Kaç kişilik</h2>
              <div className="tth-counts" role="group" aria-label="Kaç kişilik">
                {SEATS.map((count) => {
                  const off = busy || count < players;
                  return (
                    <button
                      key={count}
                      type="button"
                      className="tth-choice"
                      aria-pressed={maxSeats === count}
                      aria-disabled={off || undefined}
                      aria-label={`${count} kişi`}
                      title={count < players ? "Masada daha çok kişi var" : undefined}
                      onClick={() => {
                        if (!off && maxSeats !== count) onConfigure({ maxSeats: count });
                      }}
                    >
                      <b>{count}</b>
                    </button>
                  );
                })}
              </div>
            </div>
          )}
        </div>
        <footer>
          <Button tone="quiet" onPress={() => setHelp(!help)} expanded={help}>
            <Icon name="help" />
            Nasıl oynanır
          </Button>
          {isHost ? (
            <Button
              tone="main"
              className="tth-big"
              off={busy || alone}
              reason={alone ? "En az 2 kişi gerekiyor" : ""}
              onPress={onStart}
            >
              Başlat
            </Button>
          ) : (
            <p role="status">Kurucu başlatınca oyun açılacak</p>
          )}
        </footer>
      </section>

      {help && <HowTo className="tth-howto" onClose={() => setHelp(false)} />}
    </div>
  );
}
