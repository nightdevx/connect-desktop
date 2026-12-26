import { app } from "electron";
import fs from "node:fs";
import path from "node:path";
import type { DesktopAppPreferences } from "../shared/desktop-api-types";
import {
  clearUnusedLegacyKey,
  parsePushToTalkKeys,
} from "../shared/push-to-talk-keys";
import { writeFileAtomic } from "./utils/atomic-write";
import type { SavedWindowState } from "./window-state";

/** The main window's place, and that of the game's own window. */
type WindowStateKey = "windowState" | "gameWindowState";

const defaultAppPreferences: DesktopAppPreferences = {
  launchOnStartup: false,
  minimizeToTray: false,
  closeToTray: false,
  hardwareAcceleration: true,
  desktopNotifications: true,
  // Unbound by default: a global shortcut is taken from every other app on the
  // machine, so claiming one without being asked is rude.
  hotkeyToggleMute: "",
  hotkeyToggleDeafen: "",
  pushToTalk: false,
  // Unbound, like the toggles above: the key is heard system-wide.
  pushToTalkKey: "",
  freeGameNotifications: true,
  shareGameActivity: true,
};

// An accelerator arrives from the renderer, so it is untrusted input that ends
// up in globalShortcut.register. Electron throws on a malformed string, and an
// absurdly long one is never a real binding.
const sanitizeAccelerator = (value: unknown, fallback: string): string => {
  if (typeof value !== "string") {
    return fallback;
  }
  const trimmed = value.trim();
  if (trimmed === "") {
    return "";
  }
  if (trimmed.length > 64 || !/^[A-Za-z0-9+ ]+$/.test(trimmed)) {
    return fallback;
  }
  return trimmed;
};

// Ends up in the keyboard hook, so only keys it knows, in canonical form. ""
// is a binding the user cleared on purpose and stays cleared: falling back to
// Space would arm a key they just removed.
const sanitizePushToTalkKey = (value: unknown, fallback: string): string => {
  if (typeof value === "string" && value.trim() === "") {
    return "";
  }
  const codes = parsePushToTalkKeys(value);
  return codes.length > 0 ? codes.join("+") : fallback;
};

type PreferencesListener = (preferences: DesktopAppPreferences) => void;

const listeners = new Set<PreferencesListener>();

const notifyPreferencesChanged = (preferences: DesktopAppPreferences): void => {
  for (const listener of listeners) {
    listener(preferences);
  }
};

const sanitizeLoadedPreferences = (payload: unknown): DesktopAppPreferences => {
  if (!payload || typeof payload !== "object") {
    return { ...defaultAppPreferences };
  }

  const source = payload as Record<string, unknown>;

  return {
    launchOnStartup:
      typeof source.launchOnStartup === "boolean"
        ? source.launchOnStartup
        : defaultAppPreferences.launchOnStartup,
    minimizeToTray:
      typeof source.minimizeToTray === "boolean"
        ? source.minimizeToTray
        : defaultAppPreferences.minimizeToTray,
    closeToTray:
      typeof source.closeToTray === "boolean"
        ? source.closeToTray
        : defaultAppPreferences.closeToTray,
    hardwareAcceleration:
      typeof source.hardwareAcceleration === "boolean"
        ? source.hardwareAcceleration
        : defaultAppPreferences.hardwareAcceleration,
    desktopNotifications:
      typeof source.desktopNotifications === "boolean"
        ? source.desktopNotifications
        : defaultAppPreferences.desktopNotifications,
    hotkeyToggleMute: sanitizeAccelerator(
      source.hotkeyToggleMute,
      defaultAppPreferences.hotkeyToggleMute,
    ),
    hotkeyToggleDeafen: sanitizeAccelerator(
      source.hotkeyToggleDeafen,
      defaultAppPreferences.hotkeyToggleDeafen,
    ),
    pushToTalk:
      typeof source.pushToTalk === "boolean"
        ? source.pushToTalk
        : defaultAppPreferences.pushToTalk,
    pushToTalkKey: sanitizePushToTalkKey(
      source.pushToTalkKey,
      defaultAppPreferences.pushToTalkKey,
    ),
    freeGameNotifications:
      typeof source.freeGameNotifications === "boolean"
        ? source.freeGameNotifications
        : defaultAppPreferences.freeGameNotifications,
    shareGameActivity:
      typeof source.shareGameActivity === "boolean"
        ? source.shareGameActivity
        : defaultAppPreferences.shareGameActivity,
  };
};

class AppPreferencesStore {
  private readonly filePath: string;

  private currentPreferences: DesktopAppPreferences = {
    ...defaultAppPreferences,
  };

  // Where the main window was, kept in the same file. Main-only: it is not part
  // of DesktopAppPreferences, so the renderer never sees or sends it. It is
  // checked against the attached screens when it is used, not here.
  private readonly windowStates: Record<WindowStateKey, unknown> = {
    windowState: null,
    gameWindowState: null,
  };

  public constructor() {
    this.filePath = path.join(app.getPath("userData"), "app-preferences.json");
    this.loadFromDisk();
  }

  public get(): DesktopAppPreferences {
    return { ...this.currentPreferences };
  }

  public set(preferences: DesktopAppPreferences): void {
    this.currentPreferences = { ...preferences };
    this.persist();
  }

  public getWindowState(key: WindowStateKey): unknown {
    return this.windowStates[key];
  }

  public setWindowState(state: SavedWindowState, key: WindowStateKey): void {
    this.windowStates[key] = state;
    this.persist();
  }

  private loadFromDisk(): void {
    try {
      if (!fs.existsSync(this.filePath)) {
        return;
      }

      const raw: unknown = JSON.parse(fs.readFileSync(this.filePath, "utf-8"));
      const loaded = sanitizeLoadedPreferences(raw);
      loaded.pushToTalkKey = clearUnusedLegacyKey(
        loaded.pushToTalk,
        loaded.pushToTalkKey,
      );
      this.currentPreferences = loaded;
      if (raw && typeof raw === "object") {
        const saved = raw as Record<string, unknown>;
        this.windowStates.windowState = saved.windowState ?? null;
        this.windowStates.gameWindowState = saved.gameWindowState ?? null;
      }
    } catch {
      this.currentPreferences = { ...defaultAppPreferences };
    }
  }

  private persist(): void {
    try {
      fs.mkdirSync(path.dirname(this.filePath), { recursive: true });
      writeFileAtomic(
        this.filePath,
        JSON.stringify(
          { ...this.currentPreferences, ...this.windowStates },
          null,
          2,
        ),
      );
    } catch {
      // no-op
    }
  }
}

let sharedStore: AppPreferencesStore | null = null;

const getStore = (): AppPreferencesStore => {
  if (!sharedStore) {
    sharedStore = new AppPreferencesStore();
  }

  return sharedStore;
};

// Windows keeps login items as values under HKCU\...\Run, and Electron names
// the value after the AppUserModelID unless told otherwise. Every build from
// before index.ts set that ID wrote "electron.app.Connect". Keeping the name
// means turning the setting off removes the entry those builds left, and
// turning it on overwrites it, instead of adding a second entry that would
// start the app twice at sign-in.
const WINDOWS_LOGIN_ITEM_NAME = "electron.app.Connect";

// Passed by the login item, so a launch at sign-in can be told apart from the
// user opening the app (index.ts starts the former in the tray).
export const AUTOSTART_FLAG = "--autostart";

const readSystemLaunchOnStartup = (): boolean | null => {
  if (process.platform === "linux") {
    return null;
  }

  try {
    const settings = app.getLoginItemSettings();
    // openAtLogin only reads the value named after the current AppUserModelID,
    // so the entry under the old name would read as off.
    // executableWillLaunchAtLogin matches any entry that starts this
    // executable, and is false when the user disabled it in Task Manager.
    return process.platform === "win32"
      ? settings.executableWillLaunchAtLogin
      : settings.openAtLogin;
  } catch {
    return null;
  }
};

const applySystemLaunchOnStartup = (enabled: boolean): void => {
  if (process.platform === "linux") {
    return;
  }

  try {
    app.setLoginItemSettings({
      openAtLogin: enabled,
      name: WINDOWS_LOGIN_ITEM_NAME,
      args: [AUTOSTART_FLAG],
    });
  } catch {
    // no-op
  }
};

const syncLaunchOnStartupWithSystem = (
  preferences: DesktopAppPreferences,
): DesktopAppPreferences => {
  const systemValue = readSystemLaunchOnStartup();
  if (systemValue == null || preferences.launchOnStartup === systemValue) {
    return preferences;
  }

  const synced = {
    ...preferences,
    launchOnStartup: systemValue,
  };

  getStore().set(synced);
  return synced;
};

// Reads the stored preferences without touching app.getLoginItemSettings(),
// so it is safe to call before app.whenReady() — used by the startup GPU/WebRTC
// switch setup, which must run before the GPU process spawns.
export const peekDesktopAppPreferences = (): DesktopAppPreferences => {
  return getStore().get();
};

// Unvalidated: index.ts checks it against the screens attached at the time.
export const peekSavedWindowState = (key: WindowStateKey = "windowState"): unknown =>
  getStore().getWindowState(key);

export const saveWindowState = (
  state: SavedWindowState,
  key: WindowStateKey = "windowState",
): void => {
  getStore().setWindowState(state, key);
};

export const getDesktopAppPreferences = (): DesktopAppPreferences => {
  const current = getStore().get();
  return syncLaunchOnStartupWithSystem(current);
};

// Rewrites an enabled login item so it carries the current arguments: the
// entries written before AUTOSTART_FLAG existed have none, and would keep
// opening the window at sign-in. Cheap enough to do on every launch.
export const refreshSystemLaunchOnStartup = (): void => {
  if (getDesktopAppPreferences().launchOnStartup) {
    applySystemLaunchOnStartup(true);
  }
};

export const updateDesktopAppPreferences = (
  patch: Partial<DesktopAppPreferences>,
): DesktopAppPreferences => {
  const current = getDesktopAppPreferences();
  // Re-sanitize: the patch comes from the renderer, and the accelerators reach
  // globalShortcut.register from here.
  const next: DesktopAppPreferences = sanitizeLoadedPreferences({
    ...current,
    ...patch,
  });

  if (next.launchOnStartup !== current.launchOnStartup) {
    applySystemLaunchOnStartup(next.launchOnStartup);
  }

  const synced = syncLaunchOnStartupWithSystem(next);
  getStore().set(synced);
  notifyPreferencesChanged(synced);
  return synced;
};

export const onDesktopAppPreferencesChanged = (
  listener: PreferencesListener,
): (() => void) => {
  listeners.add(listener);

  return () => {
    listeners.delete(listener);
  };
};
