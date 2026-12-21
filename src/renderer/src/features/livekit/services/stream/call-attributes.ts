// What this client says about itself in a 1:1 call room, the only room whose
// token lets a participant set its own attributes. Kept here, not on the
// session object: use-livekit-session re-creates that, and every call room
// reads the current value when it connects and follows it while it is up.
//
// Nothing is sent while nothing is advertised, and a key is withdrawn only from
// a room that was really told it.

/**
 * In a 1:1 call, the share id of the own screen system share this client is
 * running: a call has no roster to say it, so the peer reads it from here.
 */
export const EKRAN_SHARE_ATTRIBUTE = "ct.ekran.share";

const advertised = new Map<string, string>();
const listeners = new Set<() => void>();

/** Sets a key (null takes it back); call rooms that are up hear it at once. */
export const setCallAttribute = (key: string, value: string | null): void => {
  if ((advertised.get(key) ?? null) === value) {
    return;
  }
  if (value === null) {
    advertised.delete(key);
  } else {
    advertised.set(key, value);
  }
  for (const listener of [...listeners]) {
    listener();
  }
};

interface AttributeRoom {
  localParticipant: { setAttributes: (attributes: Record<string, string>) => Promise<void> };
}

/**
 * Sends what is advertised to a call room that just connected and keeps it in
 * step until the returned cleanup runs. The server merges an update with what
 * the participant has (the encryption key stays); an empty value removes a key.
 */
export const followCallAttributes = (room: AttributeRoom): (() => void) => {
  let sent: Record<string, string> = {};
  const sync = (): void => {
    const wanted = Object.fromEntries(advertised);
    const update: Record<string, string> = {};
    for (const [key, value] of Object.entries(wanted)) {
      if (sent[key] !== value) {
        update[key] = value;
      }
    }
    for (const key of Object.keys(sent)) {
      if (!(key in wanted)) {
        update[key] = "";
      }
    }
    sent = wanted;
    if (Object.keys(update).length > 0) {
      // A failure only means the other side keeps using LiveKit for its shares.
      void room.localParticipant.setAttributes(update).catch(() => undefined);
    }
  };
  sync();
  listeners.add(sync);
  return () => {
    listeners.delete(sync);
  };
};
