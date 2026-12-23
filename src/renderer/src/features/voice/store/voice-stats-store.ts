import { create } from "zustand";
import { EMPTY_VOICE_STATS, type VoiceStats } from "../voice-session";

interface VoiceStatsState {
  stats: VoiceStats;
  setStats: (stats: VoiceStats) => void;
}

/** The latest voice sample. A store for the reason given at useMediaStatsStore. */
export const useVoiceStatsStore = create<VoiceStatsState>((set) => ({
  stats: EMPTY_VOICE_STATS,
  setStats: (stats) => set({ stats }),
}));

/** Subscribing re-renders the caller on every sample. */
export const useVoiceStats = (): VoiceStats => useVoiceStatsStore((state) => state.stats);
