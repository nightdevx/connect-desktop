import type { SesMotorSettings } from "@shared/auth-contracts";
import type { MediaDiagnosticsStat, MediaDiagnosticsSummary } from "@shared/media-diagnostics";
import type { VoiceEngineStatsEvent } from "@shared/voice-engine-protocol";

const PROTECTION_LABELS: Record<VoiceEngineStatsEvent["protection"], string> = {
  clean: "temiz",
  scattered: "dağınık kayıp",
  burst: "art arda kayıp",
  scatteredNarrow: "dağınık kayıp, dar bant",
  burstNarrow: "art arda kayıp, dar bant",
  congested: "tıkanık",
  starved: "bant yetersiz",
};

const span = (stat: MediaDiagnosticsStat | null): string =>
  stat ? `${stat.min} / ${stat.mean} / ${stat.max} ms` : "—";

/** Share of the samples spent at each protection stage, longest first. */
const stages = (counts: Record<string, number>): string => {
  const total = Object.values(counts).reduce((sum, count) => sum + count, 0);
  if (total <= 0) {
    return "—";
  }
  return Object.entries(counts)
    .sort(([, a], [, b]) => b - a)
    .map(([stage, count]) => {
      const label = PROTECTION_LABELS[stage as VoiceEngineStatsEvent["protection"]] ?? stage;
      return `${label} %${Math.round((count / total) * 100)}`;
    })
    .join(" · ");
};

/**
 * The rows a stored session's own-voice-server side adds to the admin summary.
 * Empty for a session that never touched it, so an older recording and a
 * LiveKit one read as before.
 */
export const voiceRows = (
  summary: MediaDiagnosticsSummary | null,
): { label: string; value: string }[] => {
  const voice = summary?.voice;
  if (!voice && summary?.voiceProvider !== "ses") {
    return [];
  }
  const provider = {
    label: "Ses sistemi",
    value: summary?.voiceProvider === "livekit" ? "LiveKit (sonradan geçildi)" : "Ses sunucusu",
  };
  if (!voice) {
    return [provider];
  }
  return [
    provider,
    { label: "Ses gecikmesi (min/ort/maks)", value: span(voice.latencyMs) },
    { label: "Ses tamponu (min/ort/maks)", value: span(voice.bufferMs) },
    { label: "Kayıp koruması (süre payı)", value: stages(voice.protection) },
    { label: "Geç gelen / atlanan kare", value: `${voice.late} / ${voice.skipped}` },
    { label: "Kaçan aygıt bloğu (mikrofon/çıkış)", value: `${voice.missedInput} / ${voice.missedOutput}` },
  ];
};

/** Whether the change turns a closed or limited voice engine loose on every room. */
export const opensToEveryone = (before: SesMotorSettings, patch: Partial<SesMotorSettings>): boolean => {
  const open = (s: SesMotorSettings): boolean =>
    s.enabled && s.lobbyIds.length + s.guildIds.length + s.userIds.length === 0;
  return !open(before) && open({ ...before, ...patch });
};
