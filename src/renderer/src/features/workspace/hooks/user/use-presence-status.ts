import { useCallback, useEffect, useRef, useState } from "react";
import type { SelectablePresenceStatus } from "@shared/auth-contracts";
import { useTurkiyeView } from "@/store/turkiye-view";
import workspaceService from "../../services";

// Away after five minutes with no keyboard, mouse or focus activity. Short
// enough that "idle" means something, long enough that reading a long message
// does not flip you.
const IDLE_AFTER_MS = 5 * 60 * 1000;
const IDLE_CHECK_INTERVAL_MS = 30 * 1000;

export interface PresenceStatusController {
  // What the user picked. Idle is applied on top of it and never overwrites it,
  // so coming back from idle restores "dnd" rather than resetting to "online".
  selectedStatus: SelectablePresenceStatus;
  effectiveStatus: SelectablePresenceStatus;
  setSelectedStatus: (status: SelectablePresenceStatus) => void;
}

// The pick survives a restart (F4.2), per account, as the open conversations
// do. Main remembers what was last published and restores it before a socket
// opens (presence-memory.ts); this is only what the menu shows and publishes.
const storageKey = (userId: string): string => `connect.presence.${userId}`;
const SELECTABLE: ReadonlySet<string> = new Set(["online", "idle", "dnd", "offline"]);

const readStoredStatus = (userId: string): SelectablePresenceStatus => {
  try {
    const stored = localStorage.getItem(storageKey(userId));
    return stored && SELECTABLE.has(stored) ? (stored as SelectablePresenceStatus) : "online";
  } catch {
    return "online";
  }
};

export const usePresenceStatus = (
  enabled: boolean,
  userId: string,
): PresenceStatusController => {
  // Read before the first publish, so a restart never announces "online" on
  // its way back to the stored pick.
  const [selectedStatus, setSelected] = useState<SelectablePresenceStatus>(() =>
    readStoredStatus(userId),
  );
  const [isIdle, setIsIdle] = useState(false);
  const lastActivityRef = useRef(Date.now());
  const publishedRef = useRef<SelectablePresenceStatus | null>(null);

  // Do-not-disturb and invisible are both deliberate statements; going idle
  // must not silently downgrade either of them. "Boşta" on top of "Çevrimdışı"
  // would be worse than wrong — it would put the user back on the map.
  const effectiveStatus: SelectablePresenceStatus =
    selectedStatus === "dnd" || selectedStatus === "offline"
      ? selectedStatus
      : isIdle
        ? "idle"
        : selectedStatus;

  // Whoever plays in the game's own window is not away.
  const gameWindow = useTurkiyeView((state) => state.own);
  useEffect(() => {
    if (!enabled) {
      return;
    }

    const windows = [window, gameWindow];
    const markActive = (): void => {
      lastActivityRef.current = Date.now();
      setIsIdle((previous) => (previous ? false : previous));
    };

    const events: Array<keyof WindowEventMap> = [
      "mousemove",
      "mousedown",
      "keydown",
      "wheel",
      "focus",
    ];
    for (const event of events) {
      windows.forEach((win) => win?.addEventListener(event, markActive, { passive: true }));
    }

    const interval = window.setInterval(() => {
      if (Date.now() - lastActivityRef.current >= IDLE_AFTER_MS) {
        setIsIdle(true);
      }
    }, IDLE_CHECK_INTERVAL_MS);

    return () => {
      for (const event of events) {
        windows.forEach((win) => win?.removeEventListener(event, markActive));
      }
      window.clearInterval(interval);
    };
  }, [enabled, gameWindow]);

  useEffect(() => {
    if (!enabled || publishedRef.current === effectiveStatus) {
      return;
    }

    publishedRef.current = effectiveStatus;
    void workspaceService.setPresence({ status: effectiveStatus });
  }, [effectiveStatus, enabled]);

  const setSelectedStatus = useCallback(
    (status: SelectablePresenceStatus): void => {
      // Choosing a status is itself activity.
      lastActivityRef.current = Date.now();
      setIsIdle(false);
      setSelected(status);
      try {
        localStorage.setItem(storageKey(userId), status);
      } catch {
        // Storage locked down: the pick still holds for this run.
      }
    },
    [userId],
  );

  return { selectedStatus, effectiveStatus, setSelectedStatus };
};
