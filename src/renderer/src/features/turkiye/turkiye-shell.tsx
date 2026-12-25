import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import {
  AudioMutedOutlined,
  AudioOutlined,
  CloseOutlined,
  CustomerServiceOutlined,
  MinusOutlined,
} from "@ant-design/icons";
import { isTableFinished } from "@shared/minigames";
import { turkiyeMove, type TurkiyeBoard, type TurkiyeDeck } from "@shared/turkiye";
import { TURKIYE_RULES } from "@shared/turkiye-rules";
import { closeTurkiye, takeTurkiyeIntent } from "@/store/turkiye-view";
import type { SceneFocus, SceneQuality, TurkiyePanelProps, TurkiyeScene } from "./contract";
import { TurkiyeHud } from "./hud/turkiye-hud";
import { TurkiyeLobby } from "./lobby/turkiye-lobby";
import { createPlayback, type Playback } from "./playback";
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
  const [confirming, setConfirming] = useState(false);
  const [menu, setMenu] = useState(false);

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
  const seatCount = table?.players.length ?? 0;
  const tableId = table?.id ?? "";

  /** Set only while the deck asks for a draw and nothing is on its way. */
  const deckDraw = useRef<(() => void) | null>(null);

  /** A broken scene must not take the screens over it down. */
  const onScene = useCallback((call: (live: TurkiyeScene) => void) => {
    if (!sceneRef.current) return;
    try {
      call(sceneRef.current);
    } catch (failure) {
      console.warn("turkiye: scene call failed", failure);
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
        console.warn("turkiye: no 3D scene", failure);
        if (!cancelled) setSceneFailed(true);
      });
    return () => {
      cancelled = true;
      sceneRef.current = null;
      setScene(null);
      try {
        made?.dispose();
      } catch (failure) {
        console.warn("turkiye: scene dispose failed", failure);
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
        if (event.type === "stream-status" && event.status === "closed") playback.current?.resync();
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

  // A new scene knows nothing yet; before the start, players come and go.
  useEffect(() => {
    onScene((current) => {
      current.seat(seatCount);
      if (placed.current) current.setBoard(placed.current);
    });
  }, [scene, seatCount, onScene]);

  // Before the start everybody stands on the first corner, which the lobby covers.
  const waiting = table ? !table.started : false;
  useEffect(() => {
    if (!waiting) return;
    onScene((current) => current.focus({ kind: "start" }));
    return () => onScene((current) => current.focus({ kind: "overview" }));
  }, [scene, waiting, onScene]);

  const invited: TurkiyeDeck | null =
    board && settled && board.phase === "draw" && mySeat >= 0 && table?.turn === mySeat
      ? TURKIYE_RULES.tiles[board.seats[mySeat]?.pos ?? 0]?.deck || null
      : null;
  useEffect(() => {
    onScene((current) => current.invite(invited));
  }, [scene, invited, onScene]);
  useEffect(() => {
    deckDraw.current = invited !== null && !game.busy ? () => act(turkiyeMove.draw()) : null;
  }, [invited, game.busy, act]);

  const focus = useCallback((target: SceneFocus) => onScene((current) => current.focus(target)), [onScene]);
  const highlight = useCallback((tiles: number[]) => onScene((current) => current.highlight(tiles)), [onScene]);
  const look = (target: SceneFocus): void => {
    setMenu(false);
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
  const rootRef = useRef<HTMLDivElement>(null);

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
    if (!confirming && !menu && selectedTile === null) return;
    const onKey = (event: KeyboardEvent): void => {
      if (event.key !== "Escape") return;
      event.preventDefault();
      event.stopPropagation();
      if (confirming) setConfirming(false);
      else if (menu) setMenu(false);
      else selectTile(null);
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [confirming, menu, selectedTile]);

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
          busy: game.busy,
          act,
          selectedTile,
          selectTile,
        }
      : null;

  return (
    <div ref={rootRef} className="tt-root tt-shell" role="dialog" aria-label="Türkiye Turu" tabIndex={-1}>
      {/* A new table is a new scene, on a canvas no old context has held. */}
      <canvas key={tableId} ref={setCanvas} className="tt-shell-canvas" aria-hidden="true" />

      {table && !table.started ? (
        <TurkiyeLobby
          table={table}
          mySeat={mySeat}
          busy={game.busy}
          isHost={table.hostUserId === currentUserId}
          onConfigure={game.configure}
          onStart={game.start}
          onLeave={mySeat >= 0 ? () => setConfirming(true) : game.stopWatching}
        />
      ) : panel ? (
        finished && settled ? (
          <TurkiyeResult {...panel} onRestart={game.restart} onLeave={leave} />
        ) : (
          <>
            <TurkiyeHud {...panel} reveal={reveal} onRevealDone={revealDone} focus={focus} />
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

      <div className="tt-shell-strip" role="toolbar" aria-label="Oyun penceresi">
        {voice ? (
          <>
            <button
              type="button"
              className="tt-shell-button is-icon"
              aria-label={voice.micEnabled && !voice.micLocked ? "Mikrofonu kapat" : "Mikrofonu aç"}
              aria-pressed={!voice.micEnabled || voice.micLocked}
              disabled={voice.micLocked}
              title={voice.micLocked ? "Yetkili susturdu" : undefined}
              onClick={voice.onToggleMic}
            >
              {voice.micEnabled && !voice.micLocked ? <AudioOutlined /> : <AudioMutedOutlined />}
            </button>
            <button
              type="button"
              className="tt-shell-button is-icon"
              aria-label={voice.headphoneEnabled ? "Sesi kapat" : "Sesi aç"}
              aria-pressed={!voice.headphoneEnabled}
              onClick={voice.onToggleHeadphone}
            >
              <CustomerServiceOutlined />
            </button>
          </>
        ) : null}
        <div className="tt-shell-view">
          <button
            type="button"
            className="tt-shell-button"
            aria-expanded={menu}
            onClick={() => setMenu(!menu)}
          >
            Görünüm
          </button>
          {menu ? (
            <div className="tt-shell-menu" role="group" aria-label="Görünüm">
              {scene && board && table?.started ? (
                <>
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
                </>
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
            </div>
          ) : null}
        </div>
        <button type="button" className="tt-shell-button is-icon" aria-label="Küçült" title="Küçült" onClick={closeTurkiye}>
          <MinusOutlined />
        </button>
        {mySeat >= 0 ? (
          <button type="button" className="tt-shell-button" onClick={() => setConfirming(true)}>
            Masadan ayrıl
          </button>
        ) : table ? (
          <button type="button" className="tt-shell-button" onClick={stopAndClose}>
            İzlemeyi bırak
          </button>
        ) : null}
      </div>

      <div className="tt-shell-notes">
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
        <div className="tt-shell-scrim">
          <div className="tt-shell-confirm" role="alertdialog" aria-modal="true" aria-label="Masadan ayrıl">
            <p>
              {running
                ? "Oyun sürüyor. Ayrılırsan bu oyuna geri dönemezsin."
                : "Masadan ayrılmak istiyor musun?"}
            </p>
            <button type="button" className="tt-shell-button" autoFocus onClick={() => setConfirming(false)}>
              Vazgeç
            </button>
            <button type="button" className="tt-shell-button is-bad" onClick={leave}>
              Ayrıl
            </button>
          </div>
        </div>
      ) : null}
    </div>
  );
}
