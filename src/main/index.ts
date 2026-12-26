import {
  app,
  BrowserWindow,
  Menu,
  Tray,
  nativeImage,
  powerMonitor,
  screen,
  session,
  shell,
} from "electron";
import { join } from "node:path";
import * as Sentry from "@sentry/electron/main";
import { devServerUrl, isDev } from "./utils/is-dev";
import { isTrustedAppUrl } from "./utils/trusted-app-url";
import {
  AUTOSTART_FLAG,
  getDesktopAppPreferences,
  onDesktopAppPreferencesChanged,
  peekDesktopAppPreferences,
  peekSavedWindowState,
  refreshSystemLaunchOnStartup,
  saveWindowState,
} from "./app-preferences";
import { restoreWindowState } from "./window-state";
import { gameWindowResponse, installGameWindow } from "./game-window";
import { installPageRecovery } from "./page-recovery";
import { fixPinnedTaskbarShortcuts } from "./taskbar-pins";
import {
  applyMediaEngineSwitches,
  logMediaEngineStatus,
} from "./media-engine-flags";
import { backendConfig } from "./config";
import { KLIPY_API_HOSTNAME } from "./clients/klipy-client";
import { SENTRY_DATA_COLLECTION } from "../shared/sentry-data-collection";

// Initialize Sentry for main process after env files are resolved by config
if (process.env.SENTRY_DSN && !isDev) {
  Sentry.init({
    dsn: process.env.SENTRY_DSN,
    dataCollection: SENTRY_DATA_COLLECTION,
    // The GIF provider takes its API key as a URL PATH SEGMENT, and Sentry's
    // HTTP/fetch integrations record request URLs verbatim as breadcrumbs --
    // which then ride along on every unrelated error report. Dropping the
    // provider's breadcrumbs is what keeps the key out of Sentry; the fetch
    // living in main only keeps it out of the renderer.
    beforeBreadcrumb: (breadcrumb) => {
      const url = breadcrumb.data?.url;
      if (typeof url === "string" && url.includes(KLIPY_API_HOSTNAME)) {
        return null;
      }
      return breadcrumb;
    },
  });
}
import { cleanupBeforeAppQuit, registerIpcHandlers } from "./ipc";
import { streamHub } from "./ipc/context";
import { scheduleCapabilityProbe, screenFeature } from "./ekran-engine/instance";
import { startVoiceEngine } from "./ses-engine/instance";
import { installPageSound } from "./ses-engine/page-sound";
import { installPictureProtocol, registerPictureScheme } from "./picture-protocol";
import {
  startFreeGamesPoller,
  stopFreeGamesPoller,
} from "./free-games-poller";
import {
  startGameActivityPoller,
  stopGameActivityPoller,
} from "./game-activity-poller";
import { disposeGlobalHotkeys, installGlobalHotkeys } from "./global-hotkeys";
import { clearDesktopNotifications } from "./notifications";
import { createAppMenu } from "./menu";

import {
  registerStreamingIpcHandlers,
  unregisterStreamingIpcHandlers,
} from "./streaming/ipc";
import {
  checkForAppUpdates,
  destroyModularUpdater,
  initializeModularUpdater,
  installDownloadedAppUpdate,
  requireAppUpdate,
} from "./update";
import { setClientOutdatedHandler } from "./clients/base-client";

let mainWindow: BrowserWindow | null = null;
let quittingWithCleanup = false;
let tray: Tray | null = null;
let unsubscribePreferencesListener: (() => void) | null = null;
// Started by the login item with tray mode on: the first window loads (and
// signs in, so friends see the user online) without being shown, and the tray
// icon is the way in. Narrowed to tray mode once the preferences can be read.
let startHiddenInTray = process.argv.includes(AUTOSTART_FLAG);

// Windows matches toasts, the taskbar button and the Start menu shortcut to an
// app by this ID. Unset, Electron used "electron.app.Connect", which matches
// nothing the installer creates (it stamps the shortcut with the appId): toasts
// could carry a generic name and icon, and a pinned shortcut sat apart from the
// running window. It has to stay equal to appId in electron-builder.yml.
const APP_USER_MODEL_ID = "com.nightdevx.connect-desktop";
if (process.platform === "win32") {
  app.setAppUserModelId(APP_USER_MODEL_ID);
}

const WINDOW_STATE_EVENT_CHANNEL = "desktop:window-state-changed";
// Whether the window is on screen: shown and not minimised. The page cannot
// tell by itself: with backgroundThrottling off, document.visibilityState can
// stay "visible" while the window is minimised or in the tray. The screen
// engine's pictures (own preview, watched shares) stop or shrink on it.
const WINDOW_SHOWN_EVENT_CHANNEL = "desktop:window-shown-changed";
// Waking from sleep and moving between networks both leave every socket dead
// with nothing to notice it: the renderer's only OS signal is window
// online/offline, which does not fire for either. Recovery was incidental — a
// parked watchdog and whatever timer happened to be next — against a 45s
// server-side member TTL, so a laptop lid reopened at the wrong moment cost the
// user their seat in the room.
const SYSTEM_RESUMED_EVENT_CHANNEL = "desktop:system-resumed";
// macOS cannot decode .ico: the menu-bar item would be there, but invisible.
const APP_ICON_PATH = join(
  __dirname,
  process.platform === "win32" ? "../../public/images/logo.ico" : "../../public/images/logo.png"
);
const APP_DISPLAY_NAME = "Connect";

// Development-only. It exists so `dev:dual` can run two instances with separate
// profiles; honouring it in a packaged build would let anyone who can set an
// environment variable choose where session.json is read from and written to.
const applyUserDataOverride = (): void => {
  if (!isDev) {
    return;
  }

  const overridePath = process.env.CT_USER_DATA_DIR?.trim();
  if (!overridePath) {
    return;
  }

  const absoluteUserDataPath = join(process.cwd(), overridePath);
  app.setPath("userData", absoluteUserDataPath);
  app.setPath("sessionData", join(absoluteUserDataPath, "session-data"));
};

applyUserDataOverride();

// Privileged schemes are fixed before the app is ready.
registerPictureScheme();

// Must run after the userData override (the preference file lives there) and
// before app.whenReady() — command-line switches are read at GPU process spawn.
// peek* is used instead of get* on purpose: get* touches app.getLoginItemSettings(),
// which is not safe this early.
applyMediaEngineSwitches(peekDesktopAppPreferences().hardwareAcceleration);

const hasSingleInstanceLock = app.requestSingleInstanceLock();

if (!hasSingleInstanceLock) {
  app.quit();
}

const emitSystemResumed = (): void => {
  if (!mainWindow || mainWindow.isDestroyed()) {
    return;
  }

  mainWindow.webContents.send(SYSTEM_RESUMED_EVENT_CHANNEL, {
    at: Date.now(),
  });
};

const emitWindowState = (win: BrowserWindow): void => {
  if (win.isDestroyed()) {
    return;
  }

  win.webContents.send(WINDOW_STATE_EVENT_CHANNEL, {
    isMaximized: win.isMaximized(),
    isVisible: win.isVisible(),
  });
};

const emitWindowShown = (win: BrowserWindow): void => {
  if (win.isDestroyed()) {
    return;
  }

  win.webContents.send(WINDOW_SHOWN_EVENT_CHANNEL, win.isVisible() && !win.isMinimized());
};

const showMainWindowFromTray = (): void => {
  if (!mainWindow || mainWindow.isDestroyed()) {
    mainWindow = createMainWindow();
    return;
  }

  if (!mainWindow.isVisible()) {
    mainWindow.show();
  }

  if (mainWindow.isMinimized()) {
    mainWindow.restore();
  }

  mainWindow.focus();
};

const destroyTray = (): void => {
  if (!tray) {
    return;
  }

  tray.destroy();
  tray = null;
};

const buildTrayMenu = (): Menu => {
  return Menu.buildFromTemplate([
    {
      label: "Connect'i Aç",
      click: () => {
        showMainWindowFromTray();
      },
    },
    {
      type: "separator",
    },
    {
      label: "Çıkış",
      click: () => {
        app.quit();
      },
    },
  ]);
};

const ensureTray = (): void => {
  if (tray) {
    return;
  }

  let icon = nativeImage.createFromPath(APP_ICON_PATH);
  if (process.platform === "darwin") {
    // The menu bar draws an image at its own size: the 512 px logo would fill
    // it. 16 pt, with a sharp copy for Retina screens.
    const source = icon;
    icon = source.resize({ width: 16, height: 16, quality: "best" });
    icon.addRepresentation({
      scaleFactor: 2,
      buffer: source.resize({ width: 32, height: 32, quality: "best" }).toPNG(),
    });
  }
  tray = new Tray(icon);
  tray.setToolTip(APP_DISPLAY_NAME);
  tray.setContextMenu(buildTrayMenu());
  tray.on("click", () => {
    showMainWindowFromTray();
  });
  tray.on("double-click", () => {
    showMainWindowFromTray();
  });
};

const hasTrayBehaviorEnabled = (): boolean => {
  const preferences = getDesktopAppPreferences();
  return preferences.minimizeToTray || preferences.closeToTray;
};

const syncTrayWithPreferences = (): void => {
  if (hasTrayBehaviorEnabled()) {
    ensureTray();
    return;
  }

  if (!tray) {
    return;
  }

  if (mainWindow && !mainWindow.isDestroyed() && !mainWindow.isVisible()) {
    return;
  }

  destroyTray();
};

const hideWindowToTray = (win: BrowserWindow): void => {
  ensureTray();
  win.hide();
};

// Nothing stopped the renderer from navigating away from the app bundle. Any
// XSS in a render path, or a hijacked dev-server URL, would have given an
// attacker a persistent privileged origin: the preload re-attaches to the new
// page, and because the window is frameless there is no address bar to show
// the swap.
const installNavigationGuards = (win: BrowserWindow): void => {
  win.webContents.setWindowOpenHandler(({ url, frameName }) => {
    const game = gameWindowResponse({ url, frameName }, APP_ICON_PATH);
    if (game) {
      return game;
    }
    // Hand real links to the OS browser; never open a second privileged window.
    if (url.startsWith("https://") || url.startsWith("http://")) {
      void shell.openExternal(url);
    }
    return { action: "deny" };
  });

  win.webContents.on("will-navigate", (event, url) => {
    if (!isTrustedAppUrl(url)) {
      event.preventDefault();
      console.warn(`[security] blocked navigation to ${url}`);
    }
  });
};

// Electron approves every permission request when no handler is installed.
// The app legitimately needs mic, camera and screen capture, but only from its
// own page.
const installPermissionHandlers = (): void => {
  // "fullscreen" is what Electron asks for when the renderer calls
  // Element.requestFullscreen(). Leaving it out silently rejected every
  // request, so the tile fullscreen buttons did nothing at all.
  // "display-capture" is how Electron 45+ reports a screen or window capture
  // (getUserMedia with chromeMediaSource). It used to arrive as "media", so
  // without it every screen share fails on the permission prompt.
  const allowed = new Set([
    "media",
    "display-capture",
    "clipboard-sanitized-write",
    "notifications",
    "fullscreen",
  ]);

  session.defaultSession.setPermissionRequestHandler(
    (webContents, permission, callback) => {
      const url = webContents?.getURL() ?? "";
      callback(isTrustedAppUrl(url) && allowed.has(permission));
    },
  );

  session.defaultSession.setPermissionCheckHandler(
    (_webContents, permission, requestingOrigin) =>
      allowed.has(permission) &&
      (requestingOrigin.startsWith("file://") ||
        Boolean(devServerUrl && requestingOrigin.startsWith(devServerUrl))),
  );
};

// A <webview> would get its own webContents outside every guard above.
app.on("web-contents-created", (_event, contents) => {
  contents.on("will-attach-webview", (event) => {
    event.preventDefault();
  });
});

const MIN_WINDOW_SIZE = { width: 720, height: 480 };

function createMainWindow(): BrowserWindow {
  // Where the user left it, unless that spot is no longer on any screen.
  const restored = restoreWindowState(
    peekSavedWindowState(),
    screen.getAllDisplays().map((display) => display.workArea),
    MIN_WINDOW_SIZE,
  );

  const win = new BrowserWindow({
    ...(restored?.bounds ?? { width: 1280, height: 800 }),
    minWidth: MIN_WINDOW_SIZE.width,
    minHeight: MIN_WINDOW_SIZE.height,
    // The page draws its own minimise, maximise and close buttons. macOS keeps
    // its traffic lights at the left end of the bar instead (centred on the
    // 48 px bar; the buttons are 12 px tall); App.tsx leaves that corner empty.
    ...(process.platform === "darwin"
      ? { titleBarStyle: "hidden" as const, trafficLightPosition: { x: 16, y: 18 } }
      : { frame: false }),
    show: false,
    icon: nativeImage.createFromPath(APP_ICON_PATH),
    // Matches --ct-surface-0. It was a navy that appears nowhere in the app, so
    // the window opened on a blue frame before the first paint replaced it.
    backgroundColor: "#040404",
    webPreferences: {
      preload: join(__dirname, "../preload/index.js"),
      contextIsolation: true,
      nodeIntegration: false,
      // Electron's default since 20, written out so a later webPreferences
      // change cannot drop it quietly. The preload imports only "electron"
      // at run time (its other imports are types), which is all a sandboxed
      // preload may load.
      sandbox: true,
      // Chromium throttles a hidden window's timers to about one tick a second,
      // then to roughly one a minute after a few minutes. Every lobby timer
      // lives in the renderer — the membership heartbeat and the whole
      // reconnect backoff chain — so minimising the app while sitting in voice
      // starved the heartbeat until the server reaped the member as stale.
      // Sitting in a room with the window in the background is the normal way
      // to use this app, not an edge case.
      backgroundThrottling: false,
    },
  });

  installNavigationGuards(win);
  installGameWindow(win);
  installPageRecovery(win);
  // The macOS build's start check waits for this line
  // (scripts/check-mac-release.sh).
  win.webContents.once("did-finish-load", () => {
    console.info("[window] main page loaded");
  });

  if (devServerUrl) {
    void win.loadURL(devServerUrl);
  } else {
    void win.loadFile(join(__dirname, "../renderer/index.html"));
  }

  if (isDev) {
    win.webContents.on("before-input-event", (event, input) => {
      if (input.type === "keyDown" && input.key === "F12") {
        win.webContents.toggleDevTools();
        event.preventDefault();
      }
    });
  }

  win.once("ready-to-show", () => {
    scheduleCapabilityProbe();
    startVoiceEngine(() => streamHub.refreshFeatures());
    if (startHiddenInTray) {
      startHiddenInTray = false;
      // maximize() would show it, so that waits for the first show.
      if (restored?.isMaximized) {
        win.once("show", () => win.maximize());
      }
      // Hidden from the start: the page readies the intro for the first show
      // (App.tsx), as it does on every hide.
      emitWindowState(win);
      return;
    }
    if (restored?.isMaximized) {
      win.maximize();
    }
    win.show();
    emitWindowState(win);
  });

  // Un-minimising does not always come as "restore" (a window minimised while
  // maximised comes back maximised): these resend the shown signal too.
  win.on("maximize", () => {
    emitWindowState(win);
    emitWindowShown(win);
  });
  win.on("unmaximize", () => {
    emitWindowState(win);
    emitWindowShown(win);
  });
  win.on("focus", () => emitWindowShown(win));

  // The system minimise button, a taskbar click or Win+Down: with the tray
  // option on, the window leaves the taskbar instead of staying there minimised.
  // showMainWindowFromTray restores it.
  win.on("minimize", () => {
    if (getDesktopAppPreferences().minimizeToTray) {
      hideWindowToTray(win);
    }
    emitWindowShown(win);
  });
  win.on("restore", () => emitWindowShown(win));

  win.on("close", (event) => {
    // Saved on every close, including the one that only hides it to the tray.
    // A window that is already hidden is skipped: quitting from the tray would
    // otherwise record a window that was never shown as not maximized.
    if (win.isVisible()) {
      saveWindowState({
        bounds: win.getNormalBounds(),
        isMaximized: win.isMaximized(),
      });
    }

    if (quittingWithCleanup) {
      return;
    }

    const preferences = getDesktopAppPreferences();
    if (!preferences.closeToTray) {
      return;
    }

    event.preventDefault();
    hideWindowToTray(win);
  });

  win.on("show", () => {
    syncTrayWithPreferences();
    emitWindowState(win);
    emitWindowShown(win);
  });

  // The page puts the intro up while the window is hidden and plays it when
  // it shows again (App.tsx).
  win.on("hide", () => {
    emitWindowState(win);
    emitWindowShown(win);
  });

  return win;
}

if (hasSingleInstanceLock) {
  app.on("second-instance", () => {
    if (!mainWindow || mainWindow.isDestroyed()) {
      return;
    }

    if (!mainWindow.isVisible()) {
      mainWindow.show();
    }

    if (mainWindow.isMinimized()) {
      mainWindow.restore();
    }

    mainWindow.focus();
  });

  app.whenReady().then(() => {
    const envPathLabel = backendConfig.envFilePath ?? "not-found";
    console.info(
      `[Connect] Backend: ${backendConfig.url} (source=${backendConfig.source}, env=${envPathLabel})`,
    );

    logMediaEngineStatus(peekDesktopAppPreferences().hardwareAcceleration);

    installPermissionHandlers();
    installPictureProtocol();

    // Every socket the renderer holds is dead after a suspend, and nothing in
    // the page can tell: window "online" does not fire on wake, and neither does
    // it on a wifi-to-LTE handoff. Hand the renderer the one signal only the
    // main process gets, and let its existing reconnect scheduler decide what to
    // do with it.
    powerMonitor.on("resume", emitSystemResumed);
    // The stream sockets are the app's own (in the stream host): ask them
    // directly whether they survived the suspend rather than waiting for the
    // renderer to.
    powerMonitor.on("resume", () => streamHub.probe());
    // The sockets announce the client's features at connect: when the screen
    // probe adds or drops `ekran-share`, open ones reconnect with the new list.
    screenFeature.onChange(() => streamHub.refreshFeatures());

    initializeModularUpdater({
      beforeInstall: cleanupBeforeAppQuit,
    });
    setClientOutdatedHandler(requireAppUpdate);
    registerIpcHandlers();
    registerStreamingIpcHandlers();
    installPageSound();
    installGlobalHotkeys();
    // Runs for the whole session, not only while the page is open: a
    // giveaway that starts while the app sits in the tray is exactly the one
    // worth a toast.
    startFreeGamesPoller();
    startGameActivityPoller();

    if (!unsubscribePreferencesListener) {
      unsubscribePreferencesListener = onDesktopAppPreferencesChanged(() => {
        syncTrayWithPreferences();
      });
    }

    createAppMenu({
      checkForUpdates: async () => {
        await checkForAppUpdates();
      },
      installDownloadedUpdate: async () => {
        await installDownloadedAppUpdate();
      },
    });

    // macOS starts a login item without its arguments, so the flag never
    // arrives there; it says so itself.
    if (process.platform === "darwin") {
      startHiddenInTray ||= app.getLoginItemSettings().wasOpenedAtLogin;
    }
    startHiddenInTray &&= hasTrayBehaviorEnabled();
    refreshSystemLaunchOnStartup();
    if (process.platform === "win32" && app.isPackaged) {
      fixPinnedTaskbarShortcuts(APP_USER_MODEL_ID);
    }

    mainWindow = createMainWindow();
    syncTrayWithPreferences();

    app.on("activate", () => {
      if (BrowserWindow.getAllWindows().length === 0) {
        mainWindow = createMainWindow();
      }

      showMainWindowFromTray();
    });
  });

  app.on("before-quit", (event) => {
    if (quittingWithCleanup) {
      return;
    }

    event.preventDefault();
    quittingWithCleanup = true;

    const maxWaitMs = 1200;
    const timeout = new Promise<void>((resolve) => {
      setTimeout(resolve, maxWaitMs);
    });

    void Promise.race([cleanupBeforeAppQuit(), timeout]).finally(() => {
      unregisterStreamingIpcHandlers();
      disposeGlobalHotkeys();
      clearDesktopNotifications();
      stopFreeGamesPoller();
      stopGameActivityPoller();
      streamHub.dispose();
      destroyModularUpdater();
      if (unsubscribePreferencesListener) {
        unsubscribePreferencesListener();
        unsubscribePreferencesListener = null;
      }
      destroyTray();
      app.quit();
    });
  });

  app.on("window-all-closed", () => {
    if (process.platform !== "darwin") {
      app.quit();
    }
  });
}
