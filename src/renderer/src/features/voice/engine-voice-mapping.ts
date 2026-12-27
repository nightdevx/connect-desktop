import { EKRAN_SHARE_ATTRIBUTE, SESSION_END_TEXT } from "@/features/livekit";
import { isMusicBotIdentity, musicBotIdentity } from "@shared/music";
import { VOICE_ATTRIBUTE, type VoicePageCommand } from "@shared/voice-engine-bridge";
import type {
  VoiceDeviceError,
  VoiceEndReason,
  VoiceEngineStatsEvent,
  VoiceRoomEvent,
  VoiceRoomMember,
} from "@shared/voice-engine-protocol";
import type {
  VoiceAudioPreferences,
  VoiceConnectionQuality,
  VoiceMemberMap,
  VoiceParticipantAudio,
  VoiceStats,
} from "./voice-session";

// The engine's words in the UI's (voice-session.ts), and the other way round.

/** The UI finds the music bot by the identity it has in LiveKit. */
export const memberId = (roomId: string, member: VoiceRoomMember): string =>
  member.music ? musicBotIdentity(roomId) : member.userId;

export const toVoiceMembers = (
  roomId: string,
  room: VoiceRoomEvent,
  own: { micEnabled: boolean; deafened: boolean },
): VoiceMemberMap =>
  Object.fromEntries(
    room.members.map((member) => {
      const isLocal = member.userId === room.you;
      const published = member.canSpeak || member.music;
      return [
        memberId(roomId, member),
        {
          isLocal,
          microphone: {
            published,
            subscribed: published && (isLocal || !own.deafened),
            // The own one at once, not after the round trip to the server.
            muted: isLocal ? !own.micEnabled : member.attributes[VOICE_ATTRIBUTE.muted] === "1",
          },
          cameraEnabled: member.attributes[VOICE_ATTRIBUTE.camera] === "1",
          screenAvailable: false,
          ekranShareId: member.attributes[EKRAN_SHARE_ATTRIBUTE] || null,
        },
      ];
    }),
  );

const QUALITY: Record<NonNullable<VoiceRoomMember["quality"]>, VoiceConnectionQuality> = {
  good: "excellent",
  fair: "good",
  poor: "poor",
  lost: "lost",
};

export const toVoiceQuality = (quality: VoiceRoomMember["quality"]): VoiceConnectionQuality =>
  quality === null ? "unknown" : QUALITY[quality];

/**
 * This machine's own line. `down` is the lowest over the voices that arrive, so
 * with one voice it may all be its speaker's uplink: only two or more count.
 */
const ownJitterMs = ({ up, down, talkers }: VoiceEngineStatsEvent): number | null => {
  const legs = [up, talkers.length > 1 ? down : null].filter((leg) => leg !== null);
  return legs.length > 0 ? Math.max(...legs.map((leg) => leg.jitterMs)) : null;
};

export const toVoiceStats = (stats: VoiceEngineStatsEvent): VoiceStats => ({
  at: Date.now(),
  rttMs: stats.rttMs,
  packetLossPct:
    stats.up || stats.down ? Math.max(stats.up?.lossPct ?? 0, stats.down?.lossPct ?? 0) : null,
  jitterMs: ownJitterMs(stats),
  // The card's word for "UDP is blocked".
  transportPath: stats.path === "tunnel" ? "tcp" : stats.path,
  latency: stats.latency && {
    totalMs: Math.round(stats.latency.totalMs),
    networkMs: Math.round(stats.latency.networkMs),
    jitterBufferMs: Math.round(stats.latency.jitterBufferMs),
    outputMs: Math.round(stats.latency.outputMs),
    processingMs: Math.round(stats.latency.processingMs),
  },
});

const toPercent = (value: number): number =>
  Number.isFinite(value) ? Math.min(200, Math.max(0, Math.round(value))) : 100;

export interface VoiceWishes {
  micEnabled: boolean;
  deafened: boolean;
  /** Null until the UI has said them. */
  preferences: VoiceAudioPreferences | null;
  participants: Map<string, VoiceParticipantAudio>;
}

/** Everything the user wants, as commands; at most one of a kind (and person). */
export const toCommands = (
  wishes: VoiceWishes,
  roomId: string,
  room: VoiceRoomEvent | null,
): VoicePageCommand[] => {
  const commands: VoicePageCommand[] = [
    { type: "setMuted", on: !wishes.micEnabled },
    { type: "setDeafened", on: wishes.deafened },
  ];
  const { preferences } = wishes;
  if (preferences) {
    const { engine } = preferences;
    commands.push(
      { type: "setMasterVolume", percent: toPercent(preferences.masterVolume) },
      { type: "setLevelling", on: preferences.voiceLevellingEnabled },
      {
        type: "setProcessing",
        noise: preferences.enhancedNoiseSuppressionEnabled ? preferences.noiseSuppressionPreset : "off",
        echo: preferences.echoCancellationEnabled ? (engine?.echo ?? "auto") : "off",
        gain: true,
        microphonePercent: toPercent(preferences.microphoneVolume),
      },
      {
        type: "setDevices",
        input: engine?.inputDeviceId ?? null,
        output: engine?.outputDeviceId ?? null,
        windowsProcessing: engine?.windowsProcessing ?? [],
      },
    );
  }
  const bot = room?.members.find((member) => member.music);
  for (const [id, audio] of wishes.participants) {
    let userId = id;
    if (isMusicBotIdentity(id)) {
      // The engine knows a bot by another id, and only while it is in the room.
      if (!bot || id !== musicBotIdentity(roomId)) {
        continue;
      }
      userId = bot.userId;
    }
    commands.push({
      type: "setVolume",
      userId,
      percent: audio.muted ? 0 : toPercent(audio.volumePercent),
    });
  }
  return commands;
};

export const commandKey = (command: VoicePageCommand): string =>
  command.type === "setVolume" ? `setVolume:${command.userId}` : command.type;

/**
 * Ends the app must not come back from by itself, with what the user is told.
 * A move is not a removal: the lobby stream takes the user to the new room, and
 * a rejoin of the old one would undo it.
 */
export const FINAL_ENDS: Partial<Record<VoiceEndReason, string | null>> = {
  replaced: SESSION_END_TEXT.replaced,
  kicked: SESSION_END_TEXT.removed,
  banned: SESSION_END_TEXT.removed,
  roomDeleted: SESSION_END_TEXT.roomDeleted,
  moved: null,
};

export const MICROPHONE_ERROR_TEXT: Record<VoiceDeviceError, string> = {
  "permission-denied":
    "Windows mikrofona izin vermiyor. Windows ayarlarında Gizlilik ve güvenlik → Mikrofon bölümünden izin ver.",
  "device-busy": "Mikrofonu başka bir program kullanıyor. O programı kapat ya da başka bir mikrofon seç.",
  "no-device": "Mikrofon bulunamadı. Bir mikrofon takınca kendiliğinden açılır.",
  "device-lost": "Mikrofonun bağlantısı koptu. Geri gelince kendiliğinden açılır.",
  "service-down": "Windows ses hizmeti çalışmıyor, mikrofon açılamadı. Bilgisayarı yeniden başlatmayı dene.",
  "unsupported-format": "Bu mikrofonun ses biçimi desteklenmiyor. Ses ayarlarından başka bir mikrofon seç.",
  other: "Mikrofon açılamadı. Ses ayarlarından tekrar seç.",
};
