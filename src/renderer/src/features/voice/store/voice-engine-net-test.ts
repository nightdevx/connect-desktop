import { create } from "zustand";
import type { NetTestStepEvent } from "@shared/voice-engine-protocol";
import { toErrorMessage } from "@shared/error-message";
import {
  AUDIO_LOSS_WARN_PCT,
  AUDIO_RTT_WARN_MS,
  type NetworkTestStepStatus,
} from "@/features/livekit";

// The network test of the voice engine: main fetches the test ticket, the
// engine tries the way and reports each step. No sound, and a room goes on
// beside it. A store rather than the screen's own state, because the engine
// runs the test to its end whether or not the screen is still open.

export type VoiceNetTestStepId = NetTestStepEvent["step"];

export interface VoiceNetTestStep {
  id: VoiceNetTestStepId;
  status: NetworkTestStepStatus;
  rttMs: number | null;
  lossPct: number | null;
  jitterMs: number | null;
}

const ORDER: VoiceNetTestStepId[] = ["control", "udp", "voice", "tunnel", "reconnect"];

/**
 * The engine's plain passes and failures, weighed against each other: what is
 * left of a failed step while voice still finds a way is a warning.
 */
export const gradeVoiceNetTest = (
  events: ReadonlyMap<VoiceNetTestStepId, NetTestStepEvent>,
): VoiceNetTestStep[] => {
  const stateOf = (id: VoiceNetTestStepId) => events.get(id)?.state ?? "pending";
  const grade = (id: VoiceNetTestStepId): NetworkTestStepStatus => {
    const event = events.get(id);
    const state = stateOf(id);
    if (state === "failed") {
      if (id !== "control" && stateOf("control") === "failed") {
        return "skipped";
      }
      if (stateOf("udp") === "failed" && stateOf("tunnel") !== "failed") {
        if (id === "udp") return "warned";
        // Voice over UDP has nothing of its own to say then.
        if (id === "voice") return "skipped";
      }
      if (id === "tunnel" && stateOf("voice") === "passed") {
        return "warned";
      }
      return "failed";
    }
    if (
      state === "passed" &&
      ((event?.lossPct ?? 0) > AUDIO_LOSS_WARN_PCT || (event?.rttMs ?? 0) > AUDIO_RTT_WARN_MS)
    ) {
      return "warned";
    }
    return state;
  };
  return ORDER.map((id) => {
    const event = events.get(id);
    return {
      id,
      status: grade(id),
      rttMs: event?.rttMs ?? null,
      lossPct: event?.lossPct ?? null,
      jitterMs: event?.jitterMs ?? null,
    };
  });
};

// Longer than any one step takes; without it a crashed engine would leave the
// button spinning.
const SILENCE_MS = 30_000;

interface VoiceNetTestState {
  /** Null before the first test. */
  steps: VoiceNetTestStep[] | null;
  running: boolean;
  error: string | null;
  start: () => Promise<void>;
}

export const useVoiceNetTestStore = create<VoiceNetTestState>((set, get) => ({
  steps: null,
  running: false,
  error: null,
  start: async () => {
    if (get().running) {
      return;
    }
    const events = new Map<VoiceNetTestStepId, NetTestStepEvent>();
    set({ running: true, error: null, steps: null });

    let unsubscribe = (): void => {};
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      await new Promise<void>((resolve, reject) => {
        const waitOn = (): void => {
          clearTimeout(timer);
          timer = setTimeout(
            () => reject(new Error("Test yanıt vermedi. Birazdan yeniden dene.")),
            SILENCE_MS,
          );
        };
        unsubscribe = window.desktopApi.onVoiceEngineEvent((event) => {
          if (event.type !== "netTestStep") {
            return;
          }
          events.set(event.step, event);
          set({ steps: gradeVoiceNetTest(events) });
          waitOn();
          if (event.step === "reconnect" && event.state !== "running") {
            resolve();
          }
        });
        waitOn();
        window.desktopApi.voiceEngineNetTest().then((result) => {
          if (!result.ok) {
            reject(new Error(result.error?.message ?? "Test başlatılamadı"));
          } else if (get().steps === null) {
            set({ steps: gradeVoiceNetTest(events) });
          }
        }, reject);
      });
    } catch (error) {
      set({ error: toErrorMessage(error, "Ağ testi çalıştırılamadı") });
    } finally {
      clearTimeout(timer);
      unsubscribe();
      set({ running: false });
    }
  },
}));
