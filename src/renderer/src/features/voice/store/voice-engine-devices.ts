import { useEffect } from "react";
import { create } from "zustand";
import type { VoiceBridgeEvent, VoiceEngineSnapshot } from "@shared/voice-engine-bridge";
import type { VoiceDevicesEvent, VoiceDeviceStateEvent } from "@shared/voice-engine-protocol";

/** The voice engine's sound devices, as the settings screen and the device menus show them. */
export interface VoiceEngineDevicesState {
  /** False: LiveKit carries every room's voice and nothing below counts. */
  available: boolean;
  /** The engine is in a room, or on its way into one. */
  inRoom: boolean;
  /** The system that carries the voice of the room this page is in; null outside a room. */
  carrier: "ses" | "livekit" | null;
  devices: Pick<VoiceDevicesEvent, "inputs" | "outputs"> | null;
  /** Of the open devices; null while closed since the start. */
  input: VoiceDeviceStateEvent | null;
  output: VoiceDeviceStateEvent | null;
}

export const useVoiceEngineDevicesStore = create<VoiceEngineDevicesState>(() => ({
  available: false,
  inRoom: false,
  carrier: null,
  devices: null,
  input: null,
  output: null,
}));

export const fromVoiceEngineSnapshot = (
  snapshot: VoiceEngineSnapshot,
): Omit<VoiceEngineDevicesState, "carrier"> => ({
  available: snapshot.available,
  inRoom: snapshot.room !== null,
  devices: snapshot.devices,
  input: snapshot.input,
  output: snapshot.output,
});

/** What an event changes here; null for the ones that change nothing. */
export const applyVoiceEngineEvent = (
  event: VoiceBridgeEvent,
): Partial<VoiceEngineDevicesState> | null => {
  switch (event.type) {
    case "available":
      return { available: event.available };
    case "devices":
      return { devices: event };
    case "deviceState":
      return event.direction === "input" ? { input: event } : { output: event };
    case "connection":
      return { inRoom: event.state !== "idle" };
    case "ended":
    case "roomLost":
      return { inRoom: false };
    default:
      return null;
  }
};

let attached = false;

const attachOnce = (): void => {
  if (attached) {
    return;
  }
  attached = true;
  const { setState } = useVoiceEngineDevicesStore;
  // Listening first: what happens while the answer is on its way is not missed,
  // and the answer is never older than an event that came before it.
  window.desktopApi.onVoiceEngineEvent((event) => {
    const change = applyVoiceEngineEvent(event);
    if (change) {
      setState(change);
    }
  });
  void window.desktopApi
    .voiceEngineAttach()
    .then((result) => {
      if (result.ok && result.data) {
        setState(fromVoiceEngineSnapshot(result.data));
      }
    })
    .catch(() => {
      // Without an answer the app stays as it is without the engine.
    });
};

export const useVoiceEngineDevices = (): VoiceEngineDevicesState => {
  useEffect(attachOnce, []);
  return useVoiceEngineDevicesStore();
};
