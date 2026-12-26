import { nativeImage, screen, type BrowserWindow } from "electron";
import { peekSavedWindowState, saveWindowState } from "./app-preferences";
import { isGameWindowRequest, restoreWindowState, type SavedWindowState } from "./window-state";

// Türkiye Turu in a window of its own. The page opens it with window.open and
// draws into it from its own process, so the window has no preload, no address
// and nothing to load: it lives and dies with the page that opened it.
const MIN_SIZE = { width: 720, height: 480 };

let gameWindow: BrowserWindow | null = null;

export const isGameWindow = (win: BrowserWindow): boolean => win === gameWindow;

export const showWindow = (win: BrowserWindow): void => {
  if (!win.isVisible()) {
    win.show();
  }
  if (win.isMinimized()) {
    win.restore();
  }
  win.focus();
};

export const showGameWindow = (): boolean => {
  if (!gameWindow) {
    return false;
  }
  showWindow(gameWindow);
  return true;
};

/** Kept up to date while it is open: the page closing it sends no "close". */
const rememberPlace = (win: BrowserWindow): void => {
  let place: SavedWindowState | null = null;
  const note = (): void => {
    if (!win.isMinimized()) {
      place = { bounds: win.getNormalBounds(), isMaximized: win.isMaximized() };
    }
  };
  win.on("move", note);
  win.on("resize", note);
  win.on("maximize", note);
  win.on("unmaximize", note);
  win.on("closed", () => {
    if (place) {
      saveWindowState(place, "gameWindowState");
    }
  });
};

// Not close(): a page that is gone cannot answer it.
const closeGameWindow = (): void => gameWindow?.destroy();

const savedPlace = () =>
  restoreWindowState(
    peekSavedWindowState("gameWindowState"),
    screen.getAllDisplays().map((display) => display.workArea),
    MIN_SIZE,
  );

/** What the main window's open handler answers for the game; null for any other request. */
export const gameWindowResponse = (
  request: { url: string; frameName: string },
  iconPath: string,
): Electron.WindowOpenHandlerResponse | null =>
  isGameWindowRequest(request)
    ? {
        action: "allow",
        overrideBrowserWindowOptions: {
          ...(savedPlace()?.bounds ?? { width: 1280, height: 800 }),
          minWidth: MIN_SIZE.width,
          minHeight: MIN_SIZE.height,
          title: "Türkiye Turu",
          icon: nativeImage.createFromPath(iconPath),
          // The backdrop of the game's own scene.
          backgroundColor: "#fbcba4",
          show: false,
          webPreferences: {
            contextIsolation: true,
            nodeIntegration: false,
            sandbox: true,
            // Unlike the main window: the game stops drawing by this window's
            // own visibility, which only a throttled window reports.
            backgroundThrottling: true,
          },
        },
      }
    : null;

export const installGameWindow = (owner: BrowserWindow): void => {
  owner.webContents.on("did-create-window", (win) => {
    gameWindow = win;
    win.removeMenu();
    win.webContents.setWindowOpenHandler(() => ({ action: "deny" }));
    win.webContents.on("will-navigate", (event) => event.preventDefault());
    rememberPlace(win);
    win.on("closed", () => {
      if (gameWindow === win) {
        gameWindow = null;
      }
    });
    if (savedPlace()?.isMaximized) {
      win.maximize();
    }
    win.show();
  });

  // The page that draws it is gone: it would stay as a dead picture.
  owner.webContents.on("did-start-navigation", (details) => {
    if (details.isMainFrame && !details.isSameDocument) {
      closeGameWindow();
    }
  });
  owner.webContents.on("render-process-gone", closeGameWindow);
  owner.on("closed", closeGameWindow);
};
