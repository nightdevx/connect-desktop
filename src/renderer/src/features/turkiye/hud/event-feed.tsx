import { type ReactNode, useState } from "react";

import type { MinigameTable } from "@shared/minigames";
import type { TurkiyeEvent } from "@shared/turkiye";

import { money, nameOf, tileRule } from "./helpers";
import { Icon, SeatBadge } from "./icons";

/** Sentences are built so no name ever needs a Turkish case ending: usernames
 *  can end in anything. */
export function sentence(event: TurkiyeEvent, table: MinigameTable, mySeat: number): string {
  const { seat, other, amount } = event;
  const mine = seat === mySeat && seat >= 0;
  const name = nameOf(table, mySeat, seat);
  const did = (they: string, you: string): string => (mine ? you : `${name} ${they}`);
  const place = event.tile >= 0 ? tileRule(event.tile).name : "";
  const cash = money(amount);
  switch (event.kind) {
    case "roll": {
      const dice = (event.dice ?? []).join(" ve ");
      if (event.dice?.[0] === event.dice?.[1]) return did(`çift attı: ${dice}`, `Çift attın: ${dice}`);
      return did(`${dice} attı`, `${dice} attın`);
    }
    case "die":
      return did(`tek zar attı: ${event.dice?.[0]}`, `Tek zar attın: ${event.dice?.[0]}`);
    case "move":
      return did(`geldi: ${place}`, `Geldin: ${place}`);
    case "start":
      return did(`Yola Çık'tan ${cash} aldı`, `Yola Çık'tan ${cash} aldın`);
    case "buy":
      return did(`yer aldı: ${place}, ${cash}`, `Yer aldın: ${place}, ${cash}`);
    case "auctionStart":
      return `${place} açık artırmada`;
    case "auctionEnd":
      return seat < 0
        ? `${place} satılmadı, boşta kaldı`
        : did(`artırmayı kazandı: ${place}, ${cash}`, `Artırmayı kazandın: ${place}, ${cash}`);
    case "rent":
      if (mine) return `${place} için ${cash} kira ödedin`;
      return `${name}, ${place} için ${other === mySeat ? "sana " : ""}${cash} kira ödedi`;
    case "gain":
      return did(`${cash} aldı`, `${cash} aldın`);
    case "pay":
      return did(`${cash} ödedi`, `${cash} ödedin`);
    case "collect":
      if (other === mySeat) return `${name} senden ${cash} aldı`;
      return did(`${cash} topladı`, `${cash} topladın`);
    case "pot":
      return did(`festivalden ${cash} aldı`, `Festivalden ${cash} aldın`);
    case "stuck":
      return did("Trafik'te sıkıştı", "Trafik'te sıkıştın");
    case "free":
      return amount > 0
        ? did(`${cash} verip Trafik'ten çıktı`, `${cash} verip Trafik'ten çıktın`)
        : did("Trafik'ten çıktı", "Trafik'ten çıktın");
    case "build":
      return (event.count ?? 1) > 1
        ? did(`${event.count} ev dikti: ${place}`, `${event.count} ev diktin: ${place}`)
        : did(`ev dikti: ${place}`, `Ev diktin: ${place}`);
    case "sell":
      return did(`ev sattı: ${place}`, `Ev sattın: ${place}`);
    case "mortgage":
      return did(`ipotek etti: ${place}`, `İpotek ettin: ${place}`);
    case "redeem":
      return did(`ipoteği kaldırdı: ${place}`, `İpoteği kaldırdın: ${place}`);
    case "tradeOpen":
      return "Takas turu açıldı";
    case "trade":
      if (mine) return `${nameOf(table, mySeat, other)} ile takas yaptın`;
      if (other === mySeat) return `${name} ile takas yaptın`;
      return `${name} ile ${nameOf(table, mySeat, other)} takas yaptı`;
    case "tradeClose":
      return "Takas turu bitti";
    case "debt":
      return did(`borçlandı: ${cash}`, `Borçlandın: ${cash}`);
    case "help":
      if (other === mySeat) return `${name} senin için ${cash} ödedi`;
      return did(
        `takım arkadaşı ${nameOf(table, mySeat, other)} için ${cash} ödedi`,
        `Takım arkadaşın ${nameOf(table, mySeat, other)} için ${cash} ödedin`,
      );
    case "bankrupt":
      return did("iflas etti", "İflas ettin");
    case "left":
      return did("masadan ayrıldı", "Masadan ayrıldın");
    default:
      return "";
  }
}

export function EventFeed({
  table,
  events,
  mySeat,
  brief,
  children,
}: {
  table: MinigameTable;
  events: TurkiyeEvent[];
  mySeat: number;
  /** One line only: the rules lie where the list would be. */
  brief: boolean;
  /** What stands beside the button for the whole list. */
  children?: ReactNode;
}) {
  const [opened, setOpen] = useState(false);
  const open = opened && !brief;
  const lines = events
    .map((event) => ({ event, text: sentence(event, table, mySeat) }))
    .filter((line) => line.text !== "");
  // Everybody sees the walk on the board; the closed list only says it aloud.
  const first = lines.filter(({ event }) => event.kind !== "move").at(brief ? -1 : -4);
  const shown = open || !first ? lines : lines.slice(lines.indexOf(first));
  return (
    <>
      <section className="tth-feed" data-open={open || undefined} aria-label="Olan bitenler">
        {/* Newest first: closed, the lines a low window has no room for are the old ones. */}
        <ol role="log" aria-live="polite" tabIndex={open ? 0 : undefined}>
          {[...shown].reverse().map(({ event, text }) => (
            <li key={event.id} className={!open && event.kind === "move" ? "tt-sr" : undefined}>
              {event.seat >= 0 && <SeatBadge seat={event.seat} size={20} />}
              <span>{text}</span>
            </li>
          ))}
        </ol>
      </section>
      <div className="tth-corner">
        {!brief && lines.length > 1 && (
          <button
            type="button"
            className="tth-button"
            aria-expanded={open}
            aria-label="Olan bitenlerin hepsi"
            title={open ? "Listeyi kapat" : "Olan bitenlerin hepsi"}
            onClick={() => setOpen(!open)}
          >
            <Icon name={open ? "close" : "list"} />
          </button>
        )}
        {children}
      </div>
    </>
  );
}
