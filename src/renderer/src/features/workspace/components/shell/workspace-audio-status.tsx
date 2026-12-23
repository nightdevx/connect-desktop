import { useEffect, useRef, useState } from "react";
import { Switch, Tooltip } from "antd";
import {
  ApiOutlined,
  CloseOutlined,
  DashboardOutlined,
  DisconnectOutlined,
  ExclamationCircleOutlined,
  FieldTimeOutlined,
  LineChartOutlined,
  ThunderboltOutlined,
  WifiOutlined,
} from "@ant-design/icons";
import type { IcePathKind, MouthToEarEstimate } from "@shared/media-stats";
import { useMediaStats } from "@/features/livekit";
import { useVoiceStats, type VoiceConnectionState } from "@/features/voice";
import { useVideoQuality } from "../../hooks/lobby/use-video-quality";
import {
  JITTER_WARN_MS,
  useWorkspaceAudioConnection,
  type AudioConnectionReason,
  type AudioConnectionTone,
} from "../../hooks/lobby/use-workspace-audio-connection";

// Past roughly this much, people start talking over each other (ITU-T G.114
// puts the comfortable limit for conversation lower, at 150 ms one way).
const MOUTH_TO_EAR_WARN_MS = 300;

const describeLatency = (estimate: MouthToEarEstimate | null | undefined): string => {
  if (!estimate) {
    return "Başka birinin sesi gelmeye başlayınca hesaplanır.";
  }
  return [
    `Konuşanın ağzından senin kulağına, tahmini:`,
    `ağ ${estimate.networkMs} ms (iki yön; karşı tarafın bağlantısı seninkine benzer varsayılır)`,
    `titreşim tamponu ${estimate.jitterBufferMs} ms`,
    `ses kartı ${estimate.outputMs} ms`,
    `ses işleme ~${estimate.processingMs} ms.`,
  ].join(" · ");
};

interface WorkspaceAudioStatusProps {
  activeLobbyId: string | null;
  /**
   * Admins get the whole diagnostic panel. Everyone else sees the status and
   * the two latency figures: loss, jitter, transport path, stream quality and
   * the latency breakdown are for whoever is fixing the call, not in it.
   */
  isAdmin: boolean;
  voiceConnectionState?: VoiceConnectionState;
  audioProcessingProps: {
    enhancedNoiseSuppressionEnabled: boolean;
    micEnabled: boolean;
    /** Gerçek aktif mod: "none" (devre dışı) | "browser" (tarayıcı NS) | "processor" (RNNoise) */
    activeNoiseMode: "none" | "browser" | "processor";
    onToggleEnhancedNoiseSuppression: () => void;
  };
}

const TONE_LABELS: Record<AudioConnectionTone, string> = {
  ok: "Gecikme düşük",
  warn: "Bağlantı zayıf",
  error: "Bağlantı sorunlu",
  idle: "Bağlanıyor",
};

// Names the reading that raised the warning. One label for every warning sent
// people looking at a 23 ms ping while jitter was what had tripped it.
const REASON_LABELS: Record<AudioConnectionReason, string> = {
  ping: "Yüksek ping",
  loss: "Paket kaybı",
  jitter: "Bağlantı dalgalı",
  path: "Yedek bağlantı yolu",
  reconnecting: "Yeniden bağlanıyor",
  disconnected: "Bağlantı kesildi",
};

// Reasons a non-admin sees by name: the ones that need no diagnostic vocabulary.
// Loss, jitter and the transport path read as a plain "weak/troubled" instead.
const PLAIN_REASONS: ReadonlySet<AudioConnectionReason> = new Set([
  "ping",
  "reconnecting",
  "disconnected",
]);

const TRANSPORT_PATH_LABELS: Record<IcePathKind, string> = {
  udp: "UDP · doğrudan",
  tcp: "TCP · yedek yol",
  relay: "TURN · aktarma",
};

/**
 * The connection card at the foot of the sidebar, and the detail popover it
 * opens.
 *
 * Its own component because it is the only thing on screen that reads the
 * once-a-second media stats sample. Derived in the shell and threaded down as
 * props, that sample re-rendered the whole workspace every second; subscribing
 * here confines it to these ~180 lines, most of which are behind a popover that
 * is usually closed.
 */
export function WorkspaceAudioStatus({
  activeLobbyId,
  isAdmin,
  voiceConnectionState,
  audioProcessingProps,
}: WorkspaceAudioStatusProps) {
  const [isAudioPopupOpen, setIsAudioPopupOpen] = useState(false);
  const audioAnchorRef = useRef<HTMLDivElement | null>(null);
  const mediaStats = useMediaStats();
  const voiceStats = useVoiceStats();

  const audioConnectionProps = useWorkspaceAudioConnection({
    activeLobbyId,
    voiceConnectionState,
    voiceStats,
  });

  const videoQualityProps = useVideoQuality(mediaStats);

  const { reason, pingMs } = audioConnectionProps;
  const statusLabel =
    reason !== null && (isAdmin || PLAIN_REASONS.has(reason))
      ? REASON_LABELS[reason]
      : TONE_LABELS[audioConnectionProps.tone];
  // The card's own line names TCP and TURN for a fallback path; for everyone
  // else that is just a weak connection.
  const cardText =
    !isAdmin && reason === "path"
      ? `Ses bağlantısı zayıf${pingMs !== null ? ` (${pingMs} ms)` : ""}`
      : audioConnectionProps.statusText;

  // Full row under the admin's four tiles; beside the ping tile otherwise.
  const latencyTile = (
    <div className={`ct-metric-tile${isAdmin ? " wide" : ""}`}>
      <span>
        <FieldTimeOutlined /> Tahmini Gecikme
      </span>
      <strong
        className={
          (voiceStats.latency?.totalMs ?? 0) > MOUTH_TO_EAR_WARN_MS
            ? "alarm"
            : undefined
        }
      >
        {voiceStats.latency ? `~${voiceStats.latency.totalMs} ms` : "-"}
      </strong>
    </div>
  );

  const audioStatusIcon =
    audioConnectionProps.tone === "error" ? (
      <ExclamationCircleOutlined aria-hidden="true" />
    ) : audioConnectionProps.tone === "warn" ? (
      <ThunderboltOutlined aria-hidden="true" />
    ) : (
      <WifiOutlined aria-hidden="true" />
    );

  useEffect(() => {
    if (!isAudioPopupOpen) {
      return;
    }

    const handlePointerDown = (event: MouseEvent): void => {
      if (!audioAnchorRef.current) {
        return;
      }

      if (!audioAnchorRef.current.contains(event.target as Node)) {
        setIsAudioPopupOpen(false);
      }
    };

    const handleEscape = (event: KeyboardEvent): void => {
      if (event.key === "Escape") {
        setIsAudioPopupOpen(false);
      }
    };

    window.addEventListener("pointerdown", handlePointerDown);
    window.addEventListener("keydown", handleEscape);

    return () => {
      window.removeEventListener("pointerdown", handlePointerDown);
      window.removeEventListener("keydown", handleEscape);
    };
  }, [isAudioPopupOpen]);

  return (
    <div className="ct-audio-connection-anchor" ref={audioAnchorRef}>
      <button
        type="button"
        className={`ct-audio-connection-card ${audioConnectionProps.tone}`}
        onClick={() => setIsAudioPopupOpen((previous) => !previous)}
        aria-expanded={isAudioPopupOpen}
        aria-label="Ses bağlantı detaylarını aç"
      >
        <span className="ct-audio-connection-icon">
          {audioStatusIcon}
        </span>
        <div className="ct-audio-connection-content">
          <span className="ct-audio-connection-text">{cardText}</span>
        </div>
      </button>

      {isAudioPopupOpen && (
        <section
          className="ct-audio-popover ct-stagger-entry"
          role="dialog"
          aria-modal="false"
          aria-label="Ses bağlantı detayları"
        >
          <header className="ct-audio-popover-header">
            <h4>Ses bağlantısı</h4>
            <button
              type="button"
              className="ct-audio-popover-close"
              onClick={() => setIsAudioPopupOpen(false)}
              aria-label="Detay penceresini kapat"
            >
              <CloseOutlined aria-hidden="true" />
            </button>
          </header>

          <p
            className={`ct-audio-popover-status ${audioConnectionProps.tone}`}
          >
            {statusLabel}
          </p>

          <div className="ct-audio-details-grid">
            <div className="ct-metric-tile">
              <span>
                <DashboardOutlined /> Gecikme (Ping)
              </span>
              <strong>
                {audioConnectionProps.pingMs !== null
                  ? `${audioConnectionProps.pingMs} ms`
                  : "-"}
              </strong>
            </div>

            {isAdmin && (
              <>
                <div className="ct-metric-tile">
                  <span>
                    <DisconnectOutlined /> Paket kaybı
                  </span>
                  <strong
                    className={
                      (audioConnectionProps.packetLossPct ?? 0) > 1
                        ? "alarm"
                        : undefined
                    }
                  >
                    {audioConnectionProps.packetLossPct !== null
                      ? `${audioConnectionProps.packetLossPct.toFixed(1)}%`
                      : "%0.0"}
                  </strong>
                </div>

                <div className="ct-metric-tile">
                  <span>
                    <LineChartOutlined /> Titreşim (Jitter)
                  </span>
                  <strong
                    className={
                      (audioConnectionProps.jitterMs ?? 0) >= JITTER_WARN_MS
                        ? "alarm"
                        : undefined
                    }
                  >
                    {audioConnectionProps.jitterMs !== null
                      ? `${audioConnectionProps.jitterMs} ms`
                      : "-"}
                  </strong>
                </div>

                <div className="ct-metric-tile">
                  <span>
                    <ApiOutlined /> Bağlantı yolu
                  </span>
                  <strong
                    className={
                      audioConnectionProps.transportPath !== null &&
                      audioConnectionProps.transportPath !== "udp"
                        ? "alarm"
                        : undefined
                    }
                  >
                    {audioConnectionProps.transportPath !== null
                      ? TRANSPORT_PATH_LABELS[audioConnectionProps.transportPath]
                      : "-"}
                  </strong>
                </div>
              </>
            )}

            {isAdmin ? (
              <Tooltip title={describeLatency(voiceStats.latency)}>
                {latencyTile}
              </Tooltip>
            ) : (
              latencyTile
            )}
          </div>

          {isAdmin && videoQualityProps.active && (
            <section
              className={`ct-video-quality ${videoQualityProps.tone}`}
              aria-label="Yayın kalitesi"
            >
              <h5>Yayın Kalitesi</h5>

              {videoQualityProps.problem && (
                <p className="ct-video-quality-problem">
                  {videoQualityProps.problem}
                </p>
              )}

              {videoQualityProps.outgoing && (
                <dl className="ct-video-quality-rows">
                  <div>
                    <dt>Gönderilen</dt>
                    <dd>
                      {videoQualityProps.outgoing.resolution}
                      {videoQualityProps.outgoing.fps !== null &&
                        ` · ${videoQualityProps.outgoing.fps} fps`}
                      {videoQualityProps.outgoing.bitrateMbps !== null &&
                        ` · ${videoQualityProps.outgoing.bitrateMbps} Mbps`}
                    </dd>
                  </div>
                  <div>
                    <dt>Kodlayıcı</dt>
                    <dd>
                      {videoQualityProps.outgoing.codec ?? "-"}
                      {videoQualityProps.outgoing.hardware === true
                        ? " · donanım"
                        : videoQualityProps.outgoing.hardware === false
                          ? " · yazılım"
                          : ""}
                      {` · ${videoQualityProps.outgoing.layerCount} katman`}
                      {videoQualityProps.outgoing.implementation !== null &&
                        ` · ${videoQualityProps.outgoing.implementation}`}
                    </dd>
                  </div>
                  {videoQualityProps.headroomMbps !== null && (
                    <div>
                      <dt>Yükleme başlık payı</dt>
                      <dd>{videoQualityProps.headroomMbps} Mbps</dd>
                    </div>
                  )}
                </dl>
              )}

              {videoQualityProps.incoming && (
                <dl className="ct-video-quality-rows">
                  <div>
                    <dt>Alınan</dt>
                    <dd>
                      {videoQualityProps.incoming.resolution}
                      {videoQualityProps.incoming.fps !== null &&
                        ` · ${videoQualityProps.incoming.fps} fps`}
                      {videoQualityProps.incoming.bitrateMbps !== null &&
                        ` · ${videoQualityProps.incoming.bitrateMbps} Mbps`}
                    </dd>
                  </div>
                  <div>
                    <dt>Donma</dt>
                    <dd
                      className={
                        (videoQualityProps.incoming.freezeCount ?? 0) > 0
                          ? "alarm"
                          : undefined
                      }
                    >
                      {videoQualityProps.incoming.freezeCount ?? 0} kez
                      {videoQualityProps.incoming.jitterBufferMs !== null &&
                        ` · ${videoQualityProps.incoming.jitterBufferMs} ms tampon`}
                    </dd>
                  </div>
                </dl>
              )}

              {videoQualityProps.audioConcealmentPct !== null && (
                <dl className="ct-video-quality-rows">
                  <div>
                    <dt>Ses kaybı</dt>
                    <dd
                      className={
                        videoQualityProps.audioConcealmentPct >= 3
                          ? "alarm"
                          : undefined
                      }
                    >
                      %{videoQualityProps.audioConcealmentPct} tamamlanan örnek
                    </dd>
                  </div>
                </dl>
              )}
            </section>
          )}

          <div className="ct-audio-popover-actions">
            <div className="ct-audio-toggle-row">
              <div>
                <strong>RNNoise Gürültü Bastırma</strong>
                <span>Arka plan seslerini temizler.</span>
              </div>
              <Switch
                checked={
                  audioProcessingProps.enhancedNoiseSuppressionEnabled
                }
                onChange={
                  audioProcessingProps.onToggleEnhancedNoiseSuppression
                }
                size="small"
              />
            </div>

            {isAdmin && audioProcessingProps.enhancedNoiseSuppressionEnabled && (
              <div
                className={`ct-ns-mode-badge ct-ns-mode-badge--${audioProcessingProps.activeNoiseMode}`}
                role="status"
                aria-live="polite"
                title="Aktif gürültü bastırma modu"
              >
                <span className="ct-ns-mode-dot" aria-hidden="true" />
                {audioProcessingProps.activeNoiseMode === "processor"
                  ? "RNNoise Filtresi Aktif"
                  : audioProcessingProps.activeNoiseMode === "browser"
                    ? "Tarayıcı Filtresi (Geri Dönüş)"
                    : audioProcessingProps.micEnabled
                      ? "Başlatılıyor..."
                      : "Mikrofon açılınca etkinleşecek"}
              </div>
            )}
          </div>
        </section>
      )}
    </div>
  );
}
