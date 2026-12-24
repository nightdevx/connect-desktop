import { useState } from "react";

import type { TurkiyeLobbyProps } from "../contract";
import type { TurkiyeMode } from "@shared/turkiye";
import { TURKIYE_RULES } from "@shared/turkiye-rules";

import { money, pawnOf, seatInk } from "../hud/helpers";
import { Icon, PawnMark } from "../hud/icons";
import { Button } from "../hud/parts";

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
];

const HOW_TO = [
  "Zar at, ilerle. Boş bir yere gelince satın alabilirsin.",
  "Almazsan yer açık artırmaya çıkar, herkes teklif verir.",
  "Başkasının yerine gelince kira ödersin.",
  "Bir bölgenin üç şehri de seninse kira iki katı olur, ev dikebilirsin.",
  "Baraj ve Rüzgâr Santrali'nde kirayı tek zar belirler.",
  "Oyuncuların çoğu Takas iste derse tur sonunda takas açılır.",
  `Trafik'te sıkışırsan ${money(R.trafficFee)} öde ya da bir tur bekle.`,
  "Paran yetmezse ev sat ya da ipotek et. Yine yetmezse iflas edersin.",
  "Sona kalan kazanır. Tur sınırı dolarsa en zengin kazanır.",
];

export function TurkiyeLobby(props: TurkiyeLobbyProps) {
  const { table, mySeat, busy, isHost, onConfigure, onStart, onLeave } = props;
  const [help, setHelp] = useState(false);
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
              return (
                <li key={seat} data-free={!player || undefined}>
                  <i
                    style={
                      player
                        ? { background: pawnOf(seat).color, color: seatInk(seat) }
                        : { color: pawnOf(seat).color }
                    }
                  >
                    <PawnMark seat={seat} size={40} cut={player ? undefined : "var(--tt-paper)"} />
                  </i>
                  <span>
                    <b title={player?.username}>
                      {player ? (seat === mySeat ? "Sen" : player.username) : "Boş yer"}
                    </b>
                    <small>
                      {pawnOf(seat).name}
                      {player && player.userId === table.hostUserId && ", kurucu"}
                    </small>
                  </span>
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
            <>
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
            </>
          )}
        </div>
        <footer>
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
          <div>
            <Button onPress={() => setHelp(!help)} expanded={help}>
              <Icon name="help" />
              Nasıl oynanır
            </Button>
            <Button tone="quiet" off={busy} onPress={onLeave}>
              <Icon name="door" />
              Masadan ayrıl
            </Button>
          </div>
        </footer>
      </section>

      {help && (
        <section className="tth-howto tth-paper" aria-labelledby="tth-howto-title">
          <div className="tth-panel-head">
            <h2 id="tth-howto-title">Nasıl oynanır</h2>
            <button
              type="button"
              className="tth-icon-button"
              aria-label="Kapat"
              onClick={() => setHelp(false)}
            >
              <Icon name="close" />
            </button>
          </div>
          <ul>
            {HOW_TO.map((line) => (
              <li key={line}>{line}</li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}
