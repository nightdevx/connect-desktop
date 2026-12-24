// The key exchange of a 1:1 call, without a word about who carries the media:
// LiveKit's rooms (call-e2ee.ts) and the own voice server (voice-switch.ts) both
// use it. How it works and what it protects is told in call-e2ee.ts.

export const CALL_E2EE_ATTRIBUTE = "ct.e2ee";
const KEY_INFO = new TextEncoder().encode("connect call e2ee v1");

export interface CallEncryptionState {
  /** True once both sides hold the key and media is encrypted. */
  encrypted: boolean;
  /** Nine digits both parties see identically, in groups of three. */
  safetyCode: string | null;
}

const toBase64 = (buffer: ArrayBuffer): string =>
  btoa(String.fromCharCode(...new Uint8Array(buffer)));

const fromBase64 = (value: string): Uint8Array<ArrayBuffer> => {
  const binary = atob(value);
  const bytes = new Uint8Array(binary.length);
  for (let index = 0; index < binary.length; index += 1) {
    bytes[index] = binary.charCodeAt(index);
  }
  return bytes;
};

export const createCallKeyPair = async (): Promise<CryptoKeyPair> =>
  (await crypto.subtle.generateKey({ name: "X25519" }, false, ["deriveBits"])) as CryptoKeyPair;

export const exportCallPublicKey = async (pair: CryptoKeyPair): Promise<string> =>
  toBase64(await crypto.subtle.exportKey("raw", pair.publicKey));

/** The call's 256-bit media key, identical on both sides. */
export const deriveCallKey = async (
  privateKey: CryptoKey,
  peerPublicKey: string,
  callId: string,
): Promise<ArrayBuffer> => {
  const peer = await crypto.subtle.importKey(
    "raw",
    fromBase64(peerPublicKey),
    { name: "X25519" },
    false,
    [],
  );
  const shared = await crypto.subtle.deriveBits({ name: "X25519", public: peer }, privateKey, 256);
  const material = await crypto.subtle.importKey("raw", shared, "HKDF", false, ["deriveBits"]);
  return crypto.subtle.deriveBits(
    { name: "HKDF", hash: "SHA-256", salt: new TextEncoder().encode(callId), info: KEY_INFO },
    material,
    256,
  );
};

/** Order-independent, so both parties compute the same digits. */
export const callSafetyCode = async (publicA: string, publicB: string): Promise<string> => {
  const [first, second] = [publicA, publicB].sort();
  const digest = new Uint8Array(
    await crypto.subtle.digest("SHA-256", new TextEncoder().encode(`${first}|${second}`)),
  );
  const value = ((digest[0] << 24) | (digest[1] << 16) | (digest[2] << 8) | digest[3]) >>> 0;
  return String(value % 1_000_000_000)
    .padStart(9, "0")
    .replace(/(\d{3})(?=\d)/g, "$1 ");
};

/** This side's half of one call's key exchange, for every room that carries a part of the call. */
export interface CallKeys {
  /** The keys fit this call only: the media key is derived with it. */
  callId: string;
  publicKey: string;
  /** The call's media key, base64, once both sides hold it. Never for the backend or a log. */
  key: () => string | null;
  /** The other side's public key as a room has it; a new one means a new media key. */
  peerTold: (publicKey: string | undefined) => void;
  /** Gives a room's encryption the key: now if there is one, and every one after it. Returns the cleanup. */
  follow: (give: (key: ArrayBuffer) => Promise<void>) => Promise<() => void>;
  dispose: () => void;
}

/** A fresh key pair for the call. `onAgreed` runs after the rooms that follow have the key. */
export const createCallKeys = async (
  callId: string,
  onAgreed: (keyBase64: string, safetyCode: string) => void,
): Promise<CallKeys> => {
  const pair = await createCallKeyPair();
  const publicKey = await exportCallPublicKey(pair);
  const followers = new Set<(key: ArrayBuffer) => Promise<void>>();
  let peerPublicKey: string | null = null;
  let agreed: ArrayBuffer | null = null;
  let disposed = false;

  const adopt = async (value: string): Promise<void> => {
    peerPublicKey = value;
    const key = await deriveCallKey(pair.privateKey, value, callId);
    const safetyCode = await callSafetyCode(publicKey, value);
    if (disposed || peerPublicKey !== value) {
      return;
    }
    agreed = key;
    await Promise.all([...followers].map((give) => give(key)));
    if (!disposed && agreed === key) {
      onAgreed(toBase64(key), safetyCode);
    }
  };

  return {
    callId,
    publicKey,
    key: () => agreed && toBase64(agreed),
    peerTold: (value) => {
      if (!disposed && value && value !== peerPublicKey) {
        void adopt(value);
      }
    },
    follow: async (give) => {
      followers.add(give);
      if (agreed) {
        await give(agreed);
      }
      return () => {
        followers.delete(give);
      };
    },
    dispose: () => {
      disposed = true;
      agreed = null;
      followers.clear();
    },
  };
};
