import type { WebContents } from "electron";
import type { MediaSession, VoiceBridgeEvent, VoiceEngineSnapshot } from "../../../shared/voice-engine-bridge";
import { getVoiceControl, setVoiceEventListener } from "../../ses-engine/instance";
import { requestMediaSession } from "../../ses-engine/request-session";
import { voiceEngineUnavailable, type VoiceControl } from "../../ses-engine/voice-control";
import { waitForVoiceEngine } from "../../ses-engine/voice-engine";
import { fail, ok } from "../context";
import { handle } from "../handle";
import { mediaSessionSchema, voicePageCommandSchema, voiceRoomSchema } from "../validators";

// The page's way to the voice (ses-engine/voice-control.ts), and which system
// carries a room's. No payload is logged: they carry keys and room messages.

export const VOICE_ENGINE_EVENT_CHANNEL = "desktop:voice-engine-event";

export interface VoiceEngineHandlerDeps {
  getControl: () => VoiceControl | null;
  setEventListener: (listener: (event: VoiceBridgeEvent) => void) => void;
  requestSession: typeof requestMediaSession;
}

const NO_ENGINE: VoiceEngineSnapshot = {
  available: false,
  room: null,
  muted: false,
  deafened: false,
  connection: null,
  members: null,
  speakers: null,
  devices: null,
  input: null,
  output: null,
};

// Module state, not per registration: registerIpcHandlers runs again after a
// reload. The page that attached last; the events go to it alone.
let owner: WebContents | null = null;
let releaseOwner: (() => void) | null = null;
const closeWatched = new WeakSet<WebContents>();

const setOwner = (page: WebContents, getControl: () => VoiceControl | null): void => {
  if (page === owner) {
    return;
  }
  releaseOwner?.();
  owner = page;
  const disown = (): void => {
    releaseOwner?.();
    releaseOwner = null;
    owner = null;
  };
  // Unlike a screen share, the voice goes on: the next page takes it over.
  const onGone = (): void => {
    disown();
    getControl()?.pageGone();
  };
  const onNavigation = (details: { isMainFrame: boolean; isSameDocument: boolean }): void => {
    if (details.isMainFrame && !details.isSameDocument) {
      onGone();
    }
  };
  page.on("render-process-gone", onGone);
  page.on("did-start-navigation", onNavigation);
  releaseOwner = () => {
    page.off("render-process-gone", onGone);
    page.off("did-start-navigation", onNavigation);
  };
  // Outlives disown(): a page that crashed for good can still be closed.
  if (!closeWatched.has(page)) {
    closeWatched.add(page);
    page.once("destroyed", () => {
      if (owner === page) {
        releaseOwner = null;
        owner = null;
      }
      if (!owner) {
        getControl()?.windowClosed();
      }
    });
  }
};

const deliver = (event: VoiceBridgeEvent): void => {
  if (owner && !owner.isDestroyed()) {
    owner.send(VOICE_ENGINE_EVENT_CHANNEL, event);
  }
};

export function registerVoiceEngineHandlers(
  { getControl, setEventListener, requestSession }: VoiceEngineHandlerDeps = {
    getControl: getVoiceControl,
    setEventListener: setVoiceEventListener,
    requestSession: requestMediaSession,
  },
): void {
  setEventListener(deliver);

  const requireControl = (): VoiceControl => {
    const control = getControl();
    if (!control) {
      throw voiceEngineUnavailable();
    }
    return control;
  };

  handle("desktop:media-session", async (_event, payload: unknown) => {
    try {
      const { room, withoutVoiceEngine } = mediaSessionSchema.parse(payload);
      if (!withoutVoiceEngine) {
        // The request tells the backend whether this client has a voice engine.
        await waitForVoiceEngine();
      }
      const session = await requestSession(room, withoutVoiceEngine);
      if (session.voiceProvider === "livekit") {
        getControl()?.keepTicket(room, null);
        return ok<MediaSession>({ provider: "livekit", livekit: session.livekit });
      }
      requireControl().keepTicket(room, session);
      return ok<MediaSession>({ provider: "ses", canSpeak: session.canSpeak });
    } catch (error) {
      return fail(error);
    }
  });

  handle("desktop:voice-engine-attach", async (event) => {
    try {
      const control = getControl();
      setOwner(event.sender, getControl);
      control?.pageAttached();
      return ok<VoiceEngineSnapshot>(control?.snapshot() ?? NO_ENGINE);
    } catch (error) {
      return fail(error);
    }
  });

  handle("desktop:voice-engine-join", async (_event, payload: unknown) => {
    try {
      await requireControl().join(voiceRoomSchema.parse(payload));
      return ok({ sent: true });
    } catch (error) {
      return fail(error);
    }
  });

  handle("desktop:voice-engine-leave", async () => {
    try {
      getControl()?.leave();
      return ok({ sent: true });
    } catch (error) {
      return fail(error);
    }
  });

  handle("desktop:voice-engine-command", async (_event, payload: unknown) => {
    try {
      await requireControl().command(voicePageCommandSchema.parse(payload));
      return ok({ sent: true });
    } catch (error) {
      return fail(error);
    }
  });

  handle("desktop:voice-engine-net-test", async () => {
    try {
      await requireControl().netTest();
      return ok({ sent: true });
    } catch (error) {
      return fail(error);
    }
  });
}
