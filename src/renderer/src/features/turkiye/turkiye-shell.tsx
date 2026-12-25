import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import {
  AudioMutedOutlined,
  AudioOutlined,
  CloseOutlined,
  CustomerServiceOutlined,
  LogoutOutlined,
  MenuOutlined,
  MinusOutlined,
} from "@ant-design/icons";
import { isTableFinished } from "@shared/minigames";
import { TURKIYE_PAWNS, turkiyeMove, type TurkiyeBoard, type TurkiyeDeck } from "@shared/turkiye";
import { TURKIYE_RULES } from "@shared/turkiye-rules";
import { closeTurkiye, takeTurkiyeIntent } from "@/store/turkiye-view";
import { asText } from "./as-text";
import type { SceneFocus, SceneQuality, TurkiyePanelProps, TurkiyeScene } from "./contract";
import { HowTo } from "./hud/how-to";
import { Confirm } from "./hud/parts";
import { OWN_PAWN, SeatPawns, useOwnFigure } from "./hud/seat-pawns";
import { TurkiyeHud } from "./hud/turkiye-hud";
import { TurkiyeLobby } from "./lobby/turkiye-lobby";
import { TurkiyePick } from "./lobby/turkiye-pick";
import { createPlayback, type Playback } from "./playback";
import { press } from "./press";
import { TurkiyeResult } from "./result/turkiye-result";
import { TurkiyeTrade } from "./trade/turkiye-trade";
import { useTurkiyeTable } from "./use-turkiye-table";
import { multiplayerService } from "@/features/minigames";
import { onWindowShownChange, windowShown } from "@/features/screen-engine";

/** The app's own microphone and deafen state; null outside a voice room. */
export interface TurkiyeVoice {
  micEnabled: boolean;
  /** A moderator mute stands. */
  micLocked: boolean;
  headphoneEnabled: boolean;
  onToggleMic: () => void;
  onToggleHeadphone: () => void;
}

const QUALITY_KEY = "ct.turkiye.quality";
const ERROR_MS = 6000;

function readQuality(): SceneQuality {
  const stored = localStorage.getItem(QUALITY_KEY);
  return stored === "high" || stored === "low" ? stored : "auto";
}

export function TurkiyeShell({
  currentUserId,
  voice,
}: {
  currentUserId: string;
  voice: TurkiyeVoice | null;
}) {
  const game = useTurkiyeTable(currentUserId);
  const { table, mySeat, act, open, join, dismissError, error } = game;
  const rootRef = useRef<HTMLDivElement>(null);
  const [confirming, setConfirming] = useState(false);
  const [menu, setMenu] = useState(false);
  const [rules, setRules] = useState(false);
  const [offline, setOffline] = useState(false);
  const busy = game.busy || offline;

  // --- what the window was opened to do --------------------------------------
  useEffect(() => {
    const intent = takeTurkiyeIntent();
    if (intent?.kind === "open") open();
    if (intent?.kind === "join") join(intent.tableId);
  }, [open, join]);

  useEffect(() => {
    if (!error) return;
    const timer = window.setTimeout(dismissError, ERROR_MS);
    return () => window.clearTimeout(timer);
  }, [error, dismissError]);

  // Leaving ends with the seat gone from the table, which is when to close.
  const leaving = useRef(false);
  useEffect(() => {
    if (leaving.current && mySeat < 0) closeTurkiye();
  }, [mySeat]);
  useEffect(() => {
    if (error) leaving.current = false;
  }, [error]);
  const stopAndClose = (): void => {
    game.stopWatching();
    closeTurkiye();
  };
  const leave = (): void => {
    setConfirming(false);
    // The server's leave names no table: from the audience it would end this
    // account's own game somewhere else.
    if (mySeat < 0) {
      stopAndClose();
      return;
    }
    leaving.current = true;
    game.leave();
  };

  // --- the characters --------------------------------------------------------
  const tableId = table?.id ?? "";
  const ownFigure = useOwnFigure();
  // One this version does not know plays as the first.
  const pawnKey = table?.turkiye?.seats.map(({ pawn }) => (TURKIYE_PAWNS[pawn] ? pawn : 0)).join() ?? "";
  const pawns = useMemo(() => (pawnKey ? pawnKey.split(",").map(Number) : []), [pawnKey]);
  const held = pawns[mySeat] ?? 0;
  const waiting = table ? !table.started : false;
  /** The table whose character screen has been answered. */
  const [chosen, setChosen] = useState("");
  const choosing = waiting && mySeat >= 0 && chosen !== tableId;
  const [browsed, setBrowsed] = useState<{ tableId: string; pawn: number } | null>(null);
  const shown = browsed?.tableId === tableId ? browsed.pawn : ownFigure.on ? OWN_PAWN : held;
  /** On the character screen the figure being looked at stands there alone. */
  const onStage = useMemo(
    () => (choosing ? [shown === OWN_PAWN ? held : shown] : pawns),
    [choosing, shown, held, pawns],
  );
  const ownAt = choosing ? (shown === OWN_PAWN ? 0 : -1) : ownFigure.on ? mySeat : -1;
  const show = (pawn: number): void => {
    setBrowsed({ tableId, pawn });
    ownFigure.choose(pawn === OWN_PAWN);
  };
  const choose = (done: boolean): void => {
    setChosen(done ? tableId : "");
    setBrowsed(null);
    // The button that was pressed goes with its screen.
    rootRef.current?.focus();
  };

  // --- the scene -------------------------------------------------------------
  const [canvas, setCanvas] = useState<HTMLCanvasElement | null>(null);
  const [scene, setScene] = useState<TurkiyeScene | null>(null);
  const [sceneFailed, setSceneFailed] = useState(false);
  const [quality, setQuality] = useState(readQuality);
  const [reducedMotion] = useState(() => window.matchMedia("(prefers-reduced-motion: reduce)").matches);
  const sceneRef = useRef<TurkiyeScene | null>(null);
  const qualityRef = useRef(quality);
  const [selectedTile, selectTile] = useState<number | null>(null);
  const [reveal, setReveal] = useState<{ card: string; seat: number } | null>(null);
  const [view, setView] = useState<{ tableId: string; board: TurkiyeBoard; settled: boolean } | null>(null);

  /** Set only while the deck asks for a draw and nothing is on its way. */
  const deckDraw = useRef<(() => void) | null>(null);

  /** A broken scene must not take the screens over it down. */
  const onScene = useCallback((call: (live: TurkiyeScene) => void) => {
    if (!sceneRef.current) return;
    try {
      call(sceneRef.current);
    } catch (failure) {
      console.warn("turkiye: scene call failed", asText(failure));
    }
  }, []);

  useEffect(() => {
    if (!canvas || !tableId) return;
    let cancelled = false;
    let made: TurkiyeScene | null = null;
    void import("./scene")
      .then(({ createTurkiyeScene }) => {
        if (cancelled) return;
        made = createTurkiyeScene({
          canvas,
          quality: qualityRef.current,
          reducedMotion,
          onTile: selectTile,
          onDeck: () => {
            // Spent at once: a double click must not send a second draw.
            const draw = deckDraw.current;
            deckDraw.current = null;
            draw?.();
          },
          onLost: setSceneFailed,
        });
        sceneRef.current = made;
        setScene(made);
        setSceneFailed(false);
      })
      .catch((failure) => {
        console.warn("turkiye: no 3D scene", asText(failure));
        if (!cancelled) setSceneFailed(true);
      });
    return () => {
      cancelled = true;
      sceneRef.current = null;
      setScene(null);
      try {
        made?.dispose();
      } catch (failure) {
        console.warn("turkiye: scene dispose failed", asText(failure));
      }
    };
  }, [canvas, tableId, reducedMotion]);

  // --- playback --------------------------------------------------------------
  const playback = useRef<Playback | null>(null);
  /** Where the pieces stand, for a scene that is made later. */
  const placed = useRef<TurkiyeBoard | null>(null);
  useLayoutEffect(() => {
    if (!tableId) return;
    const made = createPlayback({
      play: (event) => sceneRef.current?.play(event) ?? Promise.resolve(),
      skip: () => onScene((live) => live.skip()),
      show: (board, settled) => setView({ tableId, board, settled }),
      place: (board) => {
        placed.current = board;
        onScene((live) => live.setBoard(board));
      },
      reveal: setReveal,
      hidden: () => !windowShown(),
    });
    playback.current = made;
    return () => {
      made.dispose();
      playback.current = null;
      placed.current = null;
      setView(null);
      setReveal(null);
      selectTile(null);
    };
  }, [tableId, onScene]);

  const live = table?.turkiye;
  useLayoutEffect(() => {
    if (live) playback.current?.push(live);
  }, [live, tableId]);

  const board = view?.tableId === tableId ? view.board : null;
  const settled = board !== null && view !== null && view.settled;

  // What happened while the socket was down is not replayed.
  useEffect(
    () =>
      multiplayerService.onLobbyStreamEvent((event) => {
        if (event.type !== "stream-status") return;
        setOffline(event.status === "closed");
        if (event.status === "closed") playback.current?.resync();
      }),
    [],
  );

  useEffect(() => {
    const sync = (): void => {
      const shown = windowShown();
      onScene((current) => current.setActive(shown));
      if (!shown) playback.current?.jump();
    };
    sync();
    return onWindowShownChange(sync);
  }, [scene, onScene]);

  const covered = useRef({ right: 0, bottom: 0 });
  const cover = useCallback(
    (right: number, bottom: number) => {
      covered.current = { right, bottom };
      onScene((current) => current.cover(right, bottom));
    },
    [onScene],
  );

  // A new scene knows nothing yet; before the start, players come and go.
  useEffect(() => {
    onScene((current) => {
      current.seat(onStage, ownAt);
      if (placed.current) current.setBoard(placed.current);
      current.cover(covered.current.right, covered.current.bottom);
    });
  }, [scene, onStage, ownAt, onScene]);

  // Before the start everybody lines up on the first corner, right of the lobby's
  // panel; the figure being chosen stands there alone, over the row of faces.
  useEffect(() => {
    if (!waiting) return;
    const makeRoom = (): void => {
      const root = rootRef.current;
      const panel = root?.querySelector(".tth-lobby-main");
      const faces = root?.querySelector<HTMLElement>(".tth-pick-row");
      cover(
        panel ? -panel.getBoundingClientRect().right : 0,
        root && faces ? root.clientHeight - faces.offsetTop : 0,
      );
    };
    makeRoom();
    onScene((current) => current.focus({ kind: choosing ? "pick" : "start" }));
    window.addEventListener("resize", makeRoom);
    return () => {
      window.removeEventListener("resize", makeRoom);
      cover(0, 0);
      onScene((current) => current.focus({ kind: "overview" }));
    };
  }, [scene, waiting, choosing, onScene, cover]);

  const invited: TurkiyeDeck | null =
    board && settled && board.phase === "draw" && mySeat >= 0 && table?.turn === mySeat
      ? TURKIYE_RULES.tiles[board.seats[mySeat]?.pos ?? 0]?.deck || null
      : null;
  useEffect(() => {
    onScene((current) => current.invite(invited));
  }, [scene, invited, onScene]);
  useEffect(() => {
    deckDraw.current = invited !== null && !busy ? () => act(turkiyeMove.draw()) : null;
  }, [invited, busy, act]);

  const focus = useCallback((target: SceneFocus) => onScene((current) => current.focus(target)), [onScene]);
  const highlight = useCallback((tiles: number[]) => onScene((current) => current.highlight(tiles)), [onScene]);
  const viewRef = useRef<HTMLDivElement>(null);
  const closeMenu = useCallback((): void => {
    setMenu(false);
    viewRef.current?.querySelector("button")?.focus();
  }, []);
  const look = (target: SceneFocus): void => {
    closeMenu();
    focus(target);
  };
  const revealDone = useCallback(() => playback.current?.dismissCard(), []);

  const chooseQuality = (next: SceneQuality): void => {
    qualityRef.current = next;
    setQuality(next);
    localStorage.setItem(QUALITY_KEY, next);
    onScene((current) => current.setQuality(next));
  };

  // --- keyboard and focus ----------------------------------------------------
  useEffect(() => {
    const root = rootRef.current;
    const parent = root?.parentElement;
    if (!root || !parent) return;
    // Keep the keyboard out of the app underneath, including what mounts while
    // the game is open. The call card stays usable.
    const covered = new Set<Element>();
    const cover = (): void => {
      for (const element of parent.children) {
        if (element === root || element.matches(".ct-call-dock") || element.hasAttribute("inert")) continue;
        element.setAttribute("inert", "");
        covered.add(element);
      }
    };
    cover();
    const watcher = new MutationObserver(cover);
    watcher.observe(parent, { childList: true });
    root.focus();
    return () => {
      watcher.disconnect();
      covered.forEach((element) => element.removeAttribute("inert"));
    };
  }, []);

  useEffect(() => {
    if (!menu && !rules && selectedTile === null) return;
    const onKey = (event: KeyboardEvent): void => {
      // An open dialog closes itself.
      if (event.key !== "Escape" || document.querySelector("dialog[open]")) return;
      event.preventDefault();
      event.stopPropagation();
      if (menu) closeMenu();
      else if (rules) setRules(false);
      else selectTile(null);
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [menu, rules, selectedTile, closeMenu]);

  useEffect(() => {
    if (!menu) return;
    const onPointer = (event: PointerEvent): void => {
      if (!viewRef.current?.contains(event.target as Node)) setMenu(false);
    };
    window.addEventListener("pointerdown", onPointer, true);
    return () => window.removeEventListener("pointerdown", onPointer, true);
  }, [menu]);

  // --- drawing ---------------------------------------------------------------
  const finished = table ? isTableFinished(table) : false;
  const running = Boolean(table?.started) && !finished;
  // The server names the winner of a walkover without an event to play.
  const champion = finished && settled ? (table?.winner ?? -1) : -1;
  useEffect(() => {
    onScene((current) => current.crown(champion));
  }, [scene, champion, onScene]);
  // Whose turn it is belongs to the story too: the next player must not light up
  // while the last one's piece is still on its way.
  const turn = settled ? undefined : board?.events.filter((event) => event.kind === "turn").at(-1)?.seat;
  const panel: TurkiyePanelProps | null =
    table && board
      ? {
          table: turn === undefined ? table : { ...table, turn },
          board,
          settled,
          mySeat,
          deadline: game.deadline,
          busy,
          act,
          selectedTile,
          selectTile,
        }
      : null;

  const ended = finished && settled;
  const micOn = voice !== null && voice.micEnabled && !voice.micLocked;
  const micLabel = micOn ? "Mikrofonu kapat" : "Mikrofonu aç";
  const soundLabel = voice?.headphoneEnabled ? "Sesi kapat" : "Sesi aç";

  return (
    <div ref={rootRef} className="tt-root tt-shell" role="dialog" aria-label="Türkiye Turu" tabIndex={-1}>
      {/* A new table is a new scene, on a canvas no old context has held. */}
      <canvas key={tableId} ref={setCanvas} className="tt-shell-canvas" aria-hidden="true" />

      <SeatPawns value={{ pawns, own: ownFigure.on ? mySeat : -1 }}>
        {table && choosing ? (
          <TurkiyePick
            table={table}
            mySeat={mySeat}
            pawns={pawns}
            own={ownFigure.here}
            shown={shown}
            busy={busy}
            onShow={show}
            onPick={game.pick}
            onDone={() => choose(true)}
          />
        ) : table && !table.started ? (
          <TurkiyeLobby
            table={table}
            mySeat={mySeat}
            busy={busy}
            isHost={table.hostUserId === currentUserId}
            onConfigure={game.configure}
            onTeam={game.team}
            onStart={game.start}
            onChange={() => choose(false)}
          />
        ) : panel ? (
          ended ? (
            <TurkiyeResult {...panel} onRestart={game.restart} onLeave={leave} />
          ) : (
            <>
              <TurkiyeHud {...panel} reveal={reveal} onRevealDone={revealDone} focus={focus} cover={cover} rules={rules} />
              {panel.board.phase === "trade" ? <TurkiyeTrade {...panel} highlight={highlight} /> : null}
            </>
          )
        ) : (
          <div className="tt-shell-empty">
            {table || game.loading || game.busy ? (
              <p role="status">Masa hazırlanıyor</p>
            ) : (
              <>
                <p role="status">Açık bir masan yok.</p>
                <button type="button" className="tt-shell-button is-go" onClick={game.open}>
                  Masa aç
                </button>
                <button type="button" className="tt-shell-button" onClick={closeTurkiye}>
                  Kapat
                </button>
              </>
            )}
          </div>
        )}
      </SeatPawns>

      <div className="tt-shell-strip" role="toolbar" aria-label="Oyun penceresi">
        {voice ? (
          <>
            <button
              type="button"
              className={`tt-shell-button is-icon${micOn ? "" : " is-bad"}`}
              aria-label={micLabel}
              title={voice.micLocked ? "Yetkili susturdu" : micLabel}
              {...press(voice.micLocked, voice.onToggleMic)}
            >
              {micOn ? <AudioOutlined /> : <AudioMutedOutlined />}
            </button>
            <button
              type="button"
              className={`tt-shell-button is-icon${voice.headphoneEnabled ? "" : " is-bad"}`}
              aria-label={soundLabel}
              title={soundLabel}
              onClick={voice.onToggleHeadphone}
            >
              <CustomerServiceOutlined />
            </button>
          </>
        ) : null}
        <div className="tt-shell-view" ref={viewRef}>
          <button
            type="button"
            className="tt-shell-button is-short"
            title="Menü"
            aria-expanded={menu}
            onClick={() => setMenu(!menu)}
          >
            <MenuOutlined /> <b>Menü</b>
          </button>
          {menu ? (
            <div className="tt-shell-menu" role="group" aria-label="Menü">
              {scene && board && table?.started ? (
                <div className="tt-shell-looks" role="group" aria-label="Görünüm">
                  <button type="button" className="tt-shell-button" onClick={() => look({ kind: "overview" })}>
                    Genel
                  </button>
                  <button type="button" className="tt-shell-button" onClick={() => look({ kind: "top" })}>
                    Üstten
                  </button>
                  {mySeat >= 0 ? (
                    <button type="button" className="tt-shell-button" onClick={() => look({ kind: "seat", seat: mySeat })}>
                      Piyonum
                    </button>
                  ) : null}
                </div>
              ) : null}
              <label>
                Görüntü kalitesi
                <select
                  className="tt-shell-button"
                  value={quality}
                  onChange={(event) => chooseQuality(event.target.value as SceneQuality)}
                >
                  <option value="auto">Otomatik</option>
                  <option value="high">Yüksek</option>
                  <option value="low">Düşük</option>
                </select>
              </label>
              {table?.started ? (
                <button
                  type="button"
                  className="tt-shell-button"
                  onClick={() => {
                    closeMenu();
                    setRules(true);
                  }}
                >
                  Nasıl oynanır
                </button>
              ) : null}
            </div>
          ) : null}
        </div>
        <button type="button" className="tt-shell-button is-icon" aria-label="Küçült" title="Küçült" onClick={closeTurkiye}>
          <MinusOutlined />
        </button>
        {/* The result screen has its own way out. */}
        {ended ? null : mySeat >= 0 ? (
          <button type="button" className="tt-shell-button is-short" title="Masadan ayrıl" onClick={() => setConfirming(true)}>
            <LogoutOutlined /> <b>Masadan ayrıl</b>
          </button>
        ) : table ? (
          <button type="button" className="tt-shell-button is-short" title="İzlemeyi bırak" onClick={stopAndClose}>
            <LogoutOutlined /> <b>İzlemeyi bırak</b>
          </button>
        ) : null}
      </div>

      {rules && table?.started ? (
        <div className="tth-hud">
          <HowTo className="tth-panel" onClose={() => setRules(false)} />
        </div>
      ) : null}

      <div className="tt-shell-notes">
        {offline ? <p role="alert">Bağlantı koptu, yeniden bağlanılıyor.</p> : null}
        {sceneFailed ? <p role="alert">3B sahne açılamadı. Oyuna buradaki ekranlardan devam edebilirsin.</p> : null}
        {error ? (
          <p role="alert" className="is-error">
            {error}
            <button type="button" className="tt-shell-button is-icon" aria-label="Uyarıyı kapat" onClick={dismissError}>
              <CloseOutlined />
            </button>
          </p>
        ) : null}
      </div>

      {confirming ? (
        <Confirm
          label="Masadan ayrıl"
          text={
            running
              ? "Oyun sürüyor. Ayrılırsan bu oyuna geri dönemezsin."
              : "Masadan ayrılmak istiyor musun?"
          }
          yes="Ayrıl"
          off={offline}
          onYes={leave}
          onClose={() => setConfirming(false)}
        />
      ) : null}
    </div>
  );
}
