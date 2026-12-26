// The title screen: what the window shows while this account is at no table.
import { useEffect, useRef, useState, type ReactNode } from "react";
import logo from "@/assets/turkiye/logo.svg";
import { isTableOpen, type MinigameTable } from "@shared/minigames";
import type { SceneQuality } from "../contract";
import { useGameKeys } from "../game-window";
import type { TurkiyeSounds } from "../sounds";
import type { TurkiyeTheme } from "../theme";
import { HowTo } from "../hud/how-to";
import { Icon } from "../hud/icons";
import { Button, useAdoptFocus } from "../hud/parts";
import { press } from "../press";
import { ELSEWHERE } from "../use-turkiye-table";
import { SoundLevelControl } from "./sound-level-control";
import { TableList } from "./table-list";

type Page = "home" | "tables" | "rules" | "settings";

const QUALITIES: { id: SceneQuality; name: string; text: string }[] = [
  { id: "auto", name: "Otomatik", text: "Oyun yavaşlarsa kendi düşürür." },
  { id: "high", name: "Yüksek", text: "Gölgeler açık, en net görüntü." },
  { id: "low", name: "Düşük", text: "Gölgeler kapalı, en akıcı oyun." },
];

const THEMES: { id: TurkiyeTheme; name: string; text: string }[] = [
  { id: "light", name: "Açık", text: "Krem kâğıt, aydınlık paneller." },
  { id: "dark", name: "Koyu", text: "Lacivert paneller; harita gündüz kalır." },
];

interface Props {
  tables: MinigameTable[];
  loading: boolean;
  busy: boolean;
  /** This account sits at another game, which a seat here would end. */
  elsewhere: boolean;
  /** This account's own table, left waiting while another one was watched. */
  seat: { myTurn: boolean } | null;
  quality: SceneQuality;
  onQuality: (quality: SceneQuality) => void;
  theme: TurkiyeTheme;
  onTheme: (theme: TurkiyeTheme) => void;
  sounds: TurkiyeSounds;
  onReturn: () => void;
  onOpen: () => void;
  onJoin: (tableId: string) => void;
  onWatch: (tableId: string) => void;
  onExit: () => void;
}

export function StartScreen(props: Props) {
  const { tables, loading, busy, elsewhere, seat, quality, theme, sounds } = props;
  const { onQuality, onTheme, onReturn, onOpen, onJoin, onWatch, onExit } = props;
  const [page, setPage] = useState<Page>("home");
  /** The page just left: its button gets the keyboard back. */
  const [from, setFrom] = useState<Page>("home");
  const rootRef = useRef<HTMLDivElement>(null);
  const go = (next: Page): void => {
    setFrom(page);
    setPage(next);
  };

  useGameKeys((event) => {
    const doc = (event.target as Element).ownerDocument;
    if (event.defaultPrevented || doc.querySelector("dialog[open]")) return;
    if (event.key === "Escape" && page !== "home") {
      event.preventDefault();
      setFrom(page);
      setPage("home");
    }
    const step = event.key === "ArrowUp" ? -1 : event.key === "ArrowDown" ? 1 : 0;
    // The rules are long: there the arrows scroll.
    if (!step || page === "rules") return;
    event.preventDefault();
    const buttons = [...(rootRef.current?.querySelectorAll("button") ?? [])];
    const at = buttons.findIndex((button) => button === doc.activeElement);
    buttons[at < 0 ? 0 : (at + step + buttons.length) % buttons.length]?.focus();
  });

  const open = tables.filter(isTableOpen).length;
  const playing = tables.length - open;
  const back = (): void => go("home");

  return (
    <div ref={rootRef} className="tth-lobby ttm">
      {page === "home" ? (
        <div className="ttm-home">
          <h1>
            <img src={logo} alt="Türkiye Turu" draggable={false} />
          </h1>
          <nav aria-label="Ana ekran">
            {seat ? (
              <Item tone="go" focus={from === "home"} onPress={onReturn} detail={seat.myTurn ? "Sıra sende" : ""}>
                Masaya dön
              </Item>
            ) : (
              <Item
                tone={elsewhere ? "off" : "go"}
                focus={from === "home"}
                off={busy || loading || elsewhere}
                onPress={onOpen}
                detail={elsewhere ? "Başka bir masadasın" : "Yeni masa aç"}
              >
                Oyna
              </Item>
            )}
            <Item
              tone="sign"
              focus={from === "tables"}
              onPress={() => go("tables")}
              detail={open > 0 ? `${open} masa açık` : playing > 0 ? `${playing} oyun sürüyor` : ""}
            >
              {seat || elsewhere ? "Masalar" : "Katıl"}
            </Item>
            <Item focus={from === "rules"} onPress={() => go("rules")}>
              Nasıl oynanır
            </Item>
            <Item focus={from === "settings"} onPress={() => go("settings")}>
              Ayarlar
            </Item>
            <Item onPress={onExit}>Oyundan çık</Item>
          </nav>
        </div>
      ) : page === "rules" ? (
        <Sheet title="Nasıl oynanır" onBack={back}>
          <HowTo className="ttm-rules" onClose={back} />
        </Sheet>
      ) : page === "settings" ? (
        <Sheet title="Ayarlar" onBack={back}>
          <h2>Görüntü kalitesi</h2>
          <div className="ttm-choices" role="group" aria-label="Görüntü kalitesi">
            {QUALITIES.map(({ id, name, text }) => (
              <button
                key={id}
                type="button"
                className="tth-choice"
                aria-pressed={quality === id}
                onClick={() => onQuality(id)}
              >
                <b>{name}</b>
                <span>{text}</span>
              </button>
            ))}
          </div>
          <h2>Görünüm</h2>
          <div className="ttm-choices" role="group" aria-label="Görünüm">
            {THEMES.map(({ id, name, text }) => (
              <button
                key={id}
                type="button"
                className="tth-choice"
                aria-pressed={theme === id}
                onClick={() => onTheme(id)}
              >
                <b>{name}</b>
                <span>{text}</span>
              </button>
            ))}
          </div>
          <SoundLevelControl sounds={sounds} />
        </Sheet>
      ) : (
        <Sheet title="Masalar" onBack={back} focusKey={tables.map(({ id }) => id).join()}>
          {elsewhere ? <p className="ttm-elsewhere">{ELSEWHERE}</p> : null}
          <TableList
            {...{ tables, loading, busy, onOpen, onJoin, onWatch }}
            seated={seat !== null || elsewhere}
          />
        </Sheet>
      )}
    </div>
  );
}

function Item({
  tone,
  focus = false,
  off = false,
  detail = "",
  onPress,
  children,
}: {
  tone?: "go" | "sign" | "off";
  focus?: boolean;
  off?: boolean;
  detail?: string;
  onPress: () => void;
  children: ReactNode;
}) {
  const ref = useAdoptFocus<HTMLButtonElement>(focus);
  return (
    <button ref={focus ? ref : undefined} type="button" data-tone={tone} {...press(off, onPress)}>
      <b>{children}</b>
      {detail ? <span>{detail}</span> : null}
    </button>
  );
}

/** One of the pages behind the title screen, with the way back in its sign.
 *  `focusKey` changes when the button that holds the keyboard may have gone. */
function Sheet({
  title,
  focusKey = "",
  onBack,
  children,
}: {
  title: string;
  focusKey?: string;
  onBack: () => void;
  children: ReactNode;
}) {
  const back = useAdoptFocus<HTMLButtonElement>(focusKey);
  return (
    <section className="ttm-sheet tth-paper" aria-labelledby="ttm-title">
      <header className="tth-sign">
        <Button ref={back} tone="quiet" onPress={onBack}>
          <Icon name="back" />
          Geri
        </Button>
        <h1 id="ttm-title">{title}</h1>
      </header>
      <div className="tth-scroll">{children}</div>
    </section>
  );
}
