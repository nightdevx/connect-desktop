import {
  SCREEN_WATCH_TOPIC,
  buildWatcherMap,
  decodeWatchState,
  encodeWatchState,
  watcherMapsEqual,
  type ScreenWatcherMap,
} from "@/features/livekit";
import type { VoiceRoomEvent, VoiceRoomMessageEvent } from "@shared/voice-engine-protocol";

// Who is watching whose screen, in a room on the own voice server. The payload
// and its rules are screen-watchers.ts'; only the way it travels differs: a room
// message instead of LiveKit's data channel, and the voice room's members
// instead of LiveKit's participants.

export interface WatchPresenceDeps {
  /** Whose shares this user watches now. */
  watched: () => string[];
  /** To the user ids in `to`, or to everyone. */
  send: (topic: string, data: string, to?: string[]) => void;
  onChanged: (watchers: ScreenWatcherMap) => void;
}

export interface WatchPresence {
  /** Forgets the room before; also how a room is left. */
  reset: () => void;
  onRoom: (event: VoiceRoomEvent) => void;
  onMessage: (event: VoiceRoomMessageEvent) => void;
  /** This user started or stopped watching somebody. */
  watchedChanged: () => void;
}

export const createWatchPresence = ({ watched, send, onChanged }: WatchPresenceDeps): WatchPresence => {
  const viewers = new Map<string, string[]>();
  let you = "";
  // Null before the first word about the room.
  let present: Set<string> | null = null;
  let last: ScreenWatcherMap = {};

  const announce = (to?: string[]): void =>
    send(SCREEN_WATCH_TOPIC, new TextDecoder().decode(encodeWatchState(watched())), to);

  const emit = (): void => {
    const next = buildWatcherMap(viewers, you, watched());
    if (!watcherMapsEqual(next, last)) {
      last = next;
      onChanged(next);
    }
  };

  return {
    reset: () => {
      viewers.clear();
      you = "";
      present = null;
      last = {};
      onChanged({});
    },
    onRoom: (event) => {
      const before = present;
      you = event.you;
      present = new Set(event.members.map((member) => member.userId));
      for (const viewer of [...viewers.keys()]) {
        if (!present.has(viewer)) {
          viewers.delete(viewer);
        }
      }
      if (!before) {
        announce();
      } else if (watched().length > 0) {
        // A room message is not kept for later: newcomers have to be told.
        const arrived = [...present].filter((userId) => userId !== you && !before.has(userId));
        if (arrived.length > 0) {
          announce(arrived);
        }
      }
      emit();
    },
    onMessage: (event) => {
      if (event.topic !== SCREEN_WATCH_TOPIC || event.from === you) {
        return;
      }
      const targets = decodeWatchState(new TextEncoder().encode(event.data));
      if (targets) {
        viewers.set(event.from, targets);
        emit();
      }
    },
    watchedChanged: () => {
      announce();
      emit();
    },
  };
};
