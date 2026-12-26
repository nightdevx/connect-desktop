import { useEffect, useRef, useState } from "react";
import {
  INITIAL_HELD_READINGS,
  stepHeldReadings,
  type HeldReadingsState,
  type IcePathKind,
} from "@shared/media-stats";
import type { VoiceConnectionState, VoiceStats } from "@/features/voice";

export type AudioConnectionTone = "ok" | "warn" | "error" | "idle";

/**
 * Which reading put the card in warn or error, so the panel can name it.
 * Calling every warning "high ping" sent people looking at a 23 ms ping.
 */
export type AudioConnectionReason =
  | "ping"
  | "loss"
  | "jitter"
  | "path"
  | "reconnecting"
  | "disconnected";

export interface AudioConnectionSnapshot {
  statusText: string;
  tone: AudioConnectionTone;
  /** Null while the tone is ok or idle. */
  reason: AudioConnectionReason | null;
  pingMs: number | null;
  packetLossPct: number | null;
  jitterMs: number | null;
  /**
   * The worst path either connection is on. Anything but "udp" means the
   * audio is not on the direct path the server is built for: TCP holds every
   * packet behind a lost one, and a relay adds a hop.
   */
  transportPath: IcePathKind | null;
  successfulSamples: number;
  failedSamples: number;
  networkType: string | null;
  networkRttMs: number | null;
  downlinkMbps: number | null;
  lastMeasuredAt: string | null;
}

interface NavigatorConnectionLike {
  effectiveType?: string;
  rtt?: number;
  downlink?: number;
}

interface UseWorkspaceAudioConnectionParams {
  activeLobbyId: string | null;
  voiceConnectionState?: VoiceConnectionState;
  voiceStats: VoiceStats;
}

const PING_EMA_ALPHA = 0.35;

// Thresholds are on the real media path now, so they can be tighter than the
// old backend-HTTP-derived ones.
const PING_WARN_MS = 120;
const PING_ERROR_MS = 250;
const LOSS_WARN_PCT = 3;
const LOSS_ERROR_PCT = 10;
// Exported for the detail panel, which marks the same value it is judged by.
export const JITTER_WARN_MS = 30;

const getNetworkSnapshot = (): Pick<
  AudioConnectionSnapshot,
  "networkType" | "networkRttMs" | "downlinkMbps"
> => {
  if (typeof navigator === "undefined") {
    return { networkType: null, networkRttMs: null, downlinkMbps: null };
  }

  const navigatorWithConnection = navigator as Navigator & {
    connection?: NavigatorConnectionLike;
    mozConnection?: NavigatorConnectionLike;
    webkitConnection?: NavigatorConnectionLike;
  };

  const connection =
    navigatorWithConnection.connection ??
    navigatorWithConnection.mozConnection ??
    navigatorWithConnection.webkitConnection;

  const networkRttMs =
    typeof connection?.rtt === "number" && Number.isFinite(connection.rtt)
      ? Math.round(connection.rtt)
      : null;

  const downlinkMbps =
    typeof connection?.downlink === "number" &&
    Number.isFinite(connection.downlink)
      ? Number(connection.downlink.toFixed(1))
      : null;

  return {
    networkType: connection?.effectiveType ?? null,
    networkRttMs,
    downlinkMbps,
  };
};

const createIdleAudioSnapshot = (): AudioConnectionSnapshot => {
  return {
    statusText: "Ses bağlantısı: Lobiye bağlı değil",
    tone: "idle",
    reason: null,
    pingMs: null,
    packetLossPct: null,
    jitterMs: null,
    transportPath: null,
    successfulSamples: 0,
    failedSamples: 0,
    lastMeasuredAt: null,
    ...getNetworkSnapshot(),
  };
};

/**
 * Connection quality derived from real WebRTC stats.
 *
 * This used to time a `/lobby/state` REST round trip and call it "ping", which
 * measured backend reachability and told the user nothing about the media path
 * — a healthy backend with a collapsing audio stream still read as green.
 */
export const useWorkspaceAudioConnection = ({
  activeLobbyId,
  voiceConnectionState,
  voiceStats,
}: UseWorkspaceAudioConnectionParams): AudioConnectionSnapshot => {
  const [audioConnection, setAudioConnection] =
    useState<AudioConnectionSnapshot>(createIdleAudioSnapshot);

  const smoothedPingRef = useRef<number | null>(null);
  const previousReadingsRef = useRef<HeldReadingsState>(INITIAL_HELD_READINGS);
  const successfulSamplesRef = useRef(0);
  const failedSamplesRef = useRef(0);

  useEffect(() => {
    smoothedPingRef.current = null;
    previousReadingsRef.current = INITIAL_HELD_READINGS;
    successfulSamplesRef.current = 0;
    failedSamplesRef.current = 0;
    if (!activeLobbyId) {
      setAudioConnection(createIdleAudioSnapshot());
    }
  }, [activeLobbyId]);

  useEffect(() => {
    if (!activeLobbyId) {
      return;
    }

    const { rttMs, packetLossPct, jitterMs, transportPath } = voiceStats;
    if (rttMs !== null) {
      successfulSamplesRef.current += 1;
      smoothedPingRef.current =
        smoothedPingRef.current === null
          ? rttMs
          : smoothedPingRef.current * (1 - PING_EMA_ALPHA) +
            rttMs * PING_EMA_ALPHA;
    } else if (voiceStats.at > 0) {
      failedSamplesRef.current += 1;
    }

    const effectivePingMs = smoothedPingRef.current;
    // Judged on the raw round trip, not the smoothed one shown: the smoothing
    // is for a steady number on screen, and it drags a spike out.
    const step = stepHeldReadings(previousReadingsRef.current, voiceStats.at, {
      rttMs,
      packetLossPct,
      jitterMs,
    });
    previousReadingsRef.current = step.state;
    const { rttMs: heldRttMs, packetLossPct: heldLossPct, jitterMs: heldJitterMs } =
      step.held;

    const pingDisplay =
      effectivePingMs !== null ? ` (${Math.round(effectivePingMs)} ms)` : "";

    let tone: AudioConnectionTone = "ok";
    let reason: AudioConnectionReason | null = null;
    let statusText = `Ses bağlantısı iyi${pingDisplay}`;

    const lossErrors = heldLossPct !== null && heldLossPct >= LOSS_ERROR_PCT;
    const pingErrors = heldRttMs !== null && heldRttMs >= PING_ERROR_MS;
    const lossWarns = heldLossPct !== null && heldLossPct >= LOSS_WARN_PCT;
    const pingWarns = heldRttMs !== null && heldRttMs >= PING_WARN_MS;
    const jitterWarns = heldJitterMs !== null && heldJitterMs >= JITTER_WARN_MS;

    if (lossErrors || pingErrors) {
      tone = "error";
      reason = lossErrors ? "loss" : "ping";
      statusText = `Ses bağlantısı sorunlu${pingDisplay}`;
    } else if (lossWarns || pingWarns || jitterWarns) {
      tone = "warn";
      reason = lossWarns ? "loss" : pingWarns ? "ping" : "jitter";
      statusText = `Ses bağlantısı zayıf${pingDisplay}`;
    } else if (effectivePingMs === null) {
      statusText = "Ses bağlantısı ölçülüyor";
    }

    // Not an error on its own — the call works — but not the path the server
    // is built for, and the numbers above can look fine right up to the first
    // lost packet, which on TCP stalls everything queued behind it.
    if (transportPath && transportPath !== "udp" && tone === "ok") {
      tone = "warn";
      reason = "path";
      statusText =
        transportPath === "tcp"
          ? `Ses yedek yoldan (TCP) akıyor${pingDisplay}`
          : `Ses aktarma sunucusundan (TURN) akıyor${pingDisplay}`;
    }

    // Transport state wins over the numbers: stats go stale the moment the
    // peer connection drops, and stale-but-good numbers must not read as green.
    if (voiceConnectionState === "closed") {
      // Ended deliberately by the server, so nothing is retrying behind this.
      tone = "error";
      reason = "disconnected";
      statusText = "Ses bağlantısı sonlandırıldı";
    } else if (voiceConnectionState === "disconnected") {
      tone = "error";
      reason = "disconnected";
      statusText = `Ses bağlantısı yok${pingDisplay}`;
    } else if (
      voiceConnectionState === "reconnecting" ||
      voiceConnectionState === "connecting"
    ) {
      if (tone !== "error") {
        tone = "warn";
      }
      reason = "reconnecting";
      statusText = "Ses bağlantısı yeniden kuruluyor";
    }

    setAudioConnection({
      statusText,
      tone,
      reason,
      pingMs:
        effectivePingMs === null ? null : Math.max(1, Math.round(effectivePingMs)),
      packetLossPct,
      jitterMs,
      transportPath,
      successfulSamples: successfulSamplesRef.current,
      failedSamples: failedSamplesRef.current,
      lastMeasuredAt:
        voiceStats.at > 0 ? new Date(voiceStats.at).toISOString() : null,
      ...getNetworkSnapshot(),
    });
  }, [activeLobbyId, voiceConnectionState, voiceStats]);

  return audioConnection;
};
