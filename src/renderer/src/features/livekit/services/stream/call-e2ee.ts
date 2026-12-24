import {
  ExternalE2EEKeyProvider,
  RoomEvent,
  type Participant,
  type Room,
} from "livekit-client";
import E2EEWorker from "livekit-client/e2ee-worker?worker";
import { CALL_E2EE_ATTRIBUTE, createCallKeys, type CallEncryptionState, type CallKeys } from "./call-keys";

/**
 * End-to-end encryption for 1:1 calls.
 *
 * Every frame of a call room's audio, video and screen share is encrypted in
 * the sender's browser and decrypted only in the other party's: the media
 * server forwards bytes it cannot read. The key never travels. Each side makes
 * a fresh X25519 key pair for the call and publishes only the public half, as a
 * LiveKit participant attribute (or a member attribute, when the own voice
 * server carries the call: voice-switch.ts); both sides derive the same 256-bit key from
 * their own private key and the other's public one (ECDH, then HKDF-SHA-256
 * with the call id as salt).
 *
 * A server that swapped the public keys in transit could sit in the middle; the
 * safety code (a hash of both public keys, the same on both screens) is what
 * lets two people rule that out by reading it to each other.
 *
 * Encryption is switched on right after connecting, before anything is
 * published: publishing first and enabling later makes LiveKit republish every
 * track. Until the key exists the sender's frames are dropped, never sent in
 * the clear. Both sides must run a build with this; that is why the release
 * that ships it raises the minimum version.
 */

/** What a call room is created with: the key slot and the worker that uses it. */
export const createCallEncryptionOptions = (): {
  keyProvider: ExternalE2EEKeyProvider;
  worker: Worker;
} => ({
  keyProvider: new ExternalE2EEKeyProvider(),
  worker: new E2EEWorker(),
});

export interface CallEncryptionOptions {
  callId: string;
  /**
   * The keys of a call whose voice is or was on the own voice server: one pair
   * for the call, so one safety code. Whoever made them hears of the state.
   */
  shared: CallKeys | null;
  /** The voice is elsewhere, and so is the key exchange: only that room knows who is in the call now. */
  videoOnly: boolean;
  onState: (state: CallEncryptionState) => void;
  // The same key, base64, for the screen engine's DM shares (it derives its
  // own SFrame key from it). Never for the backend, the screen server or logs.
  onKey: (keyBase64: string) => void;
}

/**
 * Turns encryption on for a freshly connected call room and runs the key
 * exchange: publishes this side's public key and derives the media key when the
 * other side's appears -- again whenever it changes (they rejoined). Returns
 * the cleanup.
 */
export const startCallEncryption = async (
  room: Room,
  keyProvider: ExternalE2EEKeyProvider,
  { callId, shared, videoOnly, onState, onKey }: CallEncryptionOptions,
): Promise<() => void> => {
  await room.setE2EEEnabled(true);
  if (!shared) {
    onState({ encrypted: false, safetyCode: null });
  }
  const keys =
    shared ??
    (await createCallKeys(callId, (key, safetyCode) => {
      onKey(key);
      onState({ encrypted: true, safetyCode });
    }));
  const unfollow = await keys.follow((key) => keyProvider.setKey(key));

  const adopt = (participant: Participant): void => {
    if (participant !== room.localParticipant) {
      keys.peerTold(participant.attributes?.[CALL_E2EE_ATTRIBUTE]);
    }
  };
  const onAttributes = (_changed: Record<string, string>, participant: Participant): void =>
    adopt(participant);
  if (!videoOnly) {
    room.on(RoomEvent.ParticipantAttributesChanged, onAttributes);
    room.on(RoomEvent.ParticipantConnected, adopt);

    await room.localParticipant.setAttributes({ [CALL_E2EE_ATTRIBUTE]: keys.publicKey });
    room.remoteParticipants.forEach(adopt);
  }

  return () => {
    unfollow();
    if (!shared) {
      keys.dispose();
    }
    room.off(RoomEvent.ParticipantAttributesChanged, onAttributes);
    room.off(RoomEvent.ParticipantConnected, adopt);
  };
};
