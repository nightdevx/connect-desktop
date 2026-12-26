import { useEffect, useState } from "react";
import { useVoiceEngineDevicesStore } from "@/features/voice";
import type { VoicePageCommand } from "@shared/voice-engine-bridge";
import { toast } from "@/services/toast";
import type { AudioPreferences } from "../../components/settings/settings-main-panel-types";
import { meterPercent, microphoneCommands } from "../../voice-engine-preferences";

const SILENT = { raw: 0, processed: 0 };
/** Levels come 20 times a second; a Bluetooth microphone may take seconds to open. */
const NO_LEVELS_MS = 8_000;

const send = async (command: VoicePageCommand): Promise<boolean> => {
  try {
    return (await window.desktopApi.voiceEngineCommand(command)).ok;
  } catch {
    return false;
  }
};

/**
 * The microphone through the engine's real chain into the own speaker. Off when
 * the screen closes, the window goes away or the page does: until then the room
 * hears nothing of this user.
 */
export function useVoiceEngineMicTest(audioPreferences: AudioPreferences) {
  const [active, setActive] = useState(false);
  const [levels, setLevels] = useState<typeof SILENT | null>(null);

  // Before the test itself, and again on every change while it runs: without a
  // room nothing else has told the engine these.
  const setup = JSON.stringify(microphoneCommands(audioPreferences));
  useEffect(() => {
    if (active) {
      (JSON.parse(setup) as VoicePageCommand[]).forEach((command) => void send(command));
    }
  }, [active, setup]);

  useEffect(() => {
    if (!active) {
      return;
    }
    let timer: number | undefined;
    const stop = (): void => setActive(false);
    // An engine that was restarted no longer runs the test; the screen must not
    // go on saying that the room cannot hear this user.
    const waitForLevels = (): void => {
      window.clearTimeout(timer);
      timer = window.setTimeout(() => {
        if (useVoiceEngineDevicesStore.getState().input?.state === "failed") {
          // The screen shows why, and the engine keeps trying.
          waitForLevels();
          return;
        }
        toast.error("Mikrofon testi durdu. Yeniden başlatmayı dene.");
        stop();
      }, NO_LEVELS_MS);
    };
    const switchOff = (): void => void send({ type: "micTest", on: false });

    const unsubscribe = window.desktopApi.onVoiceEngineEvent((event) => {
      if (event.type === "levels") {
        setLevels({ raw: meterPercent(event.raw), processed: meterPercent(event.processed) });
        waitForLevels();
      }
    });
    const unsubscribeShown = window.desktopApi.onWindowShownChanged?.((shown) => {
      if (!shown) {
        stop();
      }
    });
    window.addEventListener("pagehide", switchOff);
    waitForLevels();

    let ended = false;
    void send({ type: "micTest", on: true }).then((sent) => {
      if (!sent && !ended) {
        toast.error("Mikrofon testi başlatılamadı.");
        stop();
      }
    });

    return () => {
      ended = true;
      window.clearTimeout(timer);
      window.removeEventListener("pagehide", switchOff);
      unsubscribe();
      unsubscribeShown?.();
      switchOff();
      setLevels(null);
    };
  }, [active]);

  return {
    active,
    /** Before the first level: the microphone is still being opened. */
    starting: active && levels === null,
    levels: levels ?? SILENT,
    toggle: () => setActive((on) => !on),
  };
}
