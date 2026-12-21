import { useEffect, useState } from "react";
import { Modal, Button, Segmented, Switch, Tooltip } from "antd";
import {
  CheckOutlined,
  DesktopOutlined,
  ReloadOutlined,
  SoundOutlined,
  TeamOutlined,
  WarningOutlined,
  WindowsOutlined,
} from "@ant-design/icons";
import { MODAL_WIDTH, ModalHeading } from "@/ui/modal-heading";
import type { ScreenCaptureSourceDescriptor } from "@shared/desktop-api-types";
import { SCREEN_RECORDING_PERMISSION_MESSAGE } from "@shared/streaming-contracts";
import { useMediaStatsStore } from "@/features/livekit";
import { estimateScreenShareUplinkBps } from "../constants";
import type {
  ScreenShareContentMode,
  ScreenShareQualityOption,
  ScreenShareQualityPreset,
  ScreenShareSourceKind,
} from "../types";

interface ScreenShareModalProps {
  isOpen: boolean;
  isLoadingSources: boolean;
  isStarting: boolean;
  error: string | null;
  sourceKind: ScreenShareSourceKind;
  monitorSources: ScreenCaptureSourceDescriptor[];
  windowSources: ScreenCaptureSourceDescriptor[];
  activeSources: ScreenCaptureSourceDescriptor[];
  selectedSourceId: string | null;
  selectedQuality: string;
  qualityOptions: ScreenShareQualityOption[];
  contentMode: ScreenShareContentMode;
  captureSystemAudio: boolean;
  onChangeContentMode: (mode: ScreenShareContentMode) => void;
  onClose: () => void;
  onRefreshSources: () => void;
  onStart: () => void;
  onSelectSource: (sourceId: string) => void;
  onChangeKind: (kind: ScreenShareSourceKind) => void;
  onChangeQuality: (quality: ScreenShareQualityPreset) => void;
  onToggleCaptureSystemAudio: (enabled: boolean) => void;
  /** Who will see it: one person in a call, a whole room in a lobby. */
  audience?: string;
}

// System audio comes from the Windows-only loopback addon; macOS has no switch
// for it.
const supportsSystemAudio = window.desktopApi.platform !== "darwin";

const mbps = (bps: number): string => {
  return (bps / 1_000_000).toFixed(1);
};

const describeSource = (source: ScreenCaptureSourceDescriptor): string => {
  if (source.kind !== "screen") {
    return "Pencere";
  }
  return source.displayId ? `Monitör • Ekran ${source.displayId}` : "Monitör";
};

/**
 * "Yayını başlat": pick what to share, then how to send it.
 *
 * Laid out as two steps down the dialog rather than two columns beside it. The
 * old version put the source list and every encoder setting side by side, which
 * read as one wall of controls: the thing being chosen (a screen) was a 96x56
 * thumbnail wedged next to a radio button, while five quality presets each got
 * a full-width row of their own. The picture is the decision — it gets the
 * space — and the settings under it are a single row of compact fields.
 */
export function ScreenShareModal({
  isOpen,
  isLoadingSources,
  isStarting,
  error,
  sourceKind,
  monitorSources,
  windowSources,
  activeSources,
  selectedSourceId,
  selectedQuality,
  qualityOptions,
  contentMode,
  captureSystemAudio,
  onChangeContentMode,
  onClose,
  onRefreshSources,
  onStart,
  onSelectSource,
  onChangeKind,
  onChangeQuality,
  onToggleCaptureSystemAudio,
  audience,
}: ScreenShareModalProps) {
  // Congestion control's current estimate of the uplink, or null before it has
  // one. A floor rather than a ceiling — send-side BWE only probes above what
  // is already being sent — so this marks presets as risky, never blocks them.
  //
  // Read here rather than passed down: the estimate is resampled every second,
  // and threading it through the shell re-rendered the whole workspace for a
  // number that is only on screen while this dialog is open. The selector
  // returns null when it is closed, so a closed dialog never re-renders.
  const uplinkHeadroomBps = useMediaStatsStore((state) =>
    isOpen ? state.snapshot.availableOutgoingBitrateBps : null,
  );

  // A game running next to the share pays for it in frame rate, and how much
  // depends on the quality picked here (measured in a League match: 720p30
  // cost it 11%, 1080p at 60 frames 30-40%). Asked once per opening.
  const [runningGame, setRunningGame] = useState<string | null>(null);
  useEffect(() => {
    if (!isOpen || typeof window.desktopApi.getRunningGame !== "function") {
      setRunningGame(null);
      return;
    }
    let cancelled = false;
    void window.desktopApi.getRunningGame().then((result) => {
      if (!cancelled) {
        setRunningGame(result.ok ? (result.data?.name ?? null) : null);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [isOpen]);

  const selectedSource =
    activeSources.find((source) => source.id === selectedSourceId) ?? null;

  const selectedQualityOption =
    qualityOptions.find((option) => option.id === selectedQuality) ?? null;

  // 0.85 rather than 1.0: audio, retransmits and BWE's own probing all come out
  // of the same uplink, and an estimate that is exactly met is one that gets
  // missed the first time anything else moves.
  const isOverBudget = (option: ScreenShareQualityOption): boolean => {
    return (
      uplinkHeadroomBps !== null &&
      estimateScreenShareUplinkBps(option) > uplinkHeadroomBps * 0.85
    );
  };

  return (
    <Modal
      rootClassName="ct-modal"
      title={
        <ModalHeading
          icon={<DesktopOutlined />}
          title="Ekran paylaş"
          description="Ne paylaşacağını seç, sonra nasıl gönderileceğini ayarla."
        />
      }
      open={isOpen}
      onCancel={onClose}
      footer={
        <div className="ct-share-footer">
          {/* What is about to happen, in one line. The dialog used to answer
              this only by which radio button happened to be filled in. */}
          <span className="ct-share-footer-summary">
            {selectedSource ? (
              <>
                <CheckOutlined className="ct-icon-success" />
                <strong>{selectedSource.name}</strong>
                {selectedQualityOption ? ` · ${selectedQualityOption.description}` : ""}
                {captureSystemAudio ? " · ses açık" : ""}
              </>
            ) : (
              "Paylaşmak için bir kaynak seç."
            )}
          </span>

          <div className="ct-share-footer-actions">
            <Button onClick={onClose} disabled={isStarting}>
              Vazgeç
            </Button>
            <Button
              type="primary"
              loading={isStarting}
              onClick={onStart}
              // Not held for a refresh: the list on screen is the one picked
              // from, and a source that has gone since says so on start.
              disabled={isStarting || !selectedSourceId}
            >
              {isStarting ? "Başlatılıyor…" : "Yayını başlat"}
            </Button>
          </div>
        </div>
      }
      // L, the widest dialog: three previews across (the grid is narrowed to
      // fit in odak-katman-pencere.css).
      width={MODAL_WIDTH.l}
    >
      <div className="ct-share-body">
        {audience && (
          <p className="ct-modal-note">
            <TeamOutlined /> {audience}
          </p>
        )}
        <section className="ct-share-step">
          <header className="ct-share-step-head">
            <h5>
              <span className="ct-share-step-index">1</span>Ne paylaşılacak?
            </h5>

            <div className="ct-share-step-tools">
              <Segmented
                value={sourceKind}
                onChange={(value) => onChangeKind(value as ScreenShareSourceKind)}
                disabled={isLoadingSources}
                options={[
                  {
                    value: "screen",
                    label: (
                      <span className="ct-segmented-option">
                        <DesktopOutlined />
                        Monitör
                        <span className="ct-segmented-count">
                          {monitorSources.length}
                        </span>
                      </span>
                    ),
                  },
                  {
                    value: "window",
                    label: (
                      <span className="ct-segmented-option">
                        <WindowsOutlined />
                        Pencere
                        <span className="ct-segmented-count">
                          {windowSources.length}
                        </span>
                      </span>
                    ),
                  },
                ]}
              />

              {/* Refreshing the list is about the list, so it lives with it
                  rather than in the footer beside "Yayını Başlat" — where it
                  was one of three buttons the user had to read before finding
                  the one that starts the share. */}
              <Tooltip title="Kaynakları yenile">
                <Button
                  icon={<ReloadOutlined />}
                  onClick={onRefreshSources}
                  loading={isLoadingSources}
                  disabled={isStarting}
                  aria-label="Kaynakları yenile"
                />
              </Tooltip>
            </div>
          </header>

          {/* The first load shows placeholder cards. After that the last list
              stays up while it refreshes, with a sheen over its previews:
              listing the sources takes the OS about half a second whatever we
              ask for, and the dialog no longer waits on it a second time. */}
          {isLoadingSources && activeSources.length === 0 && (
            <div className="ct-share-source-grid" role="status" aria-busy="true" aria-label="Kaynaklar yükleniyor">
              {[0, 1, 2].map((slot) => (
                <div key={slot} className="ct-share-source-card skeleton" aria-hidden="true">
                  <span className="ct-share-source-thumb" />
                  <span className="ct-share-source-skeleton-line" />
                </div>
              ))}
            </div>
          )}

          {!isLoadingSources && activeSources.length === 0 && (
            <div className="ct-list-state error">
              <p>
                {error ??
                  (sourceKind === "screen"
                    ? "Paylaşılabilir monitör bulunamadı."
                    : "Paylaşılabilir pencere bulunamadı.")}
              </p>
              {error === SCREEN_RECORDING_PERMISSION_MESSAGE && (
                <Button
                  onClick={() => {
                    void window.desktopApi.openScreenRecordingSettings();
                  }}
                >
                  Sistem Ayarları'nı aç
                </Button>
              )}
            </div>
          )}

          {activeSources.length > 0 && (
            <div
              className="ct-share-source-grid"
              role="radiogroup"
              aria-label="Yayın kaynağı"
              aria-busy={isLoadingSources}
            >
              {activeSources.map((source) => {
                const isSelected = selectedSourceId === source.id;

                return (
                  <button
                    key={source.id}
                    type="button"
                    role="radio"
                    aria-checked={isSelected}
                    className={`ct-share-source-card ${isSelected ? "active" : ""}`}
                    onClick={() => onSelectSource(source.id)}
                    title={source.name}
                  >
                    <span className="ct-share-source-thumb">
                      {source.previewDataUrl ? (
                        <img
                          src={source.previewDataUrl}
                          alt={`${source.name} önizleme`}
                        />
                      ) : (
                        <span className="ct-share-source-thumb-empty">
                          Önizleme yok
                        </span>
                      )}

                      {isSelected && (
                        <span className="ct-share-source-check">
                          <CheckOutlined />
                        </span>
                      )}
                    </span>

                    <span className="ct-share-source-name">{source.name}</span>
                    <span className="ct-share-source-kind">
                      {describeSource(source)}
                    </span>
                  </button>
                );
              })}
            </div>
          )}
        </section>

        <section className="ct-share-step">
          <header className="ct-share-step-head">
            <h5>
              <span className="ct-share-step-index">2</span>Nasıl gönderilsin?
            </h5>

            {uplinkHeadroomBps !== null && (
              <span className="ct-share-headroom">
                Ölçülen yükleme payı: {mbps(uplinkHeadroomBps)} Mbps
              </span>
            )}
          </header>

          <div
            className="ct-share-quality-row"
            data-many={qualityOptions.length > 6 ? "" : undefined}
            role="radiogroup"
            aria-label="Kalite"
          >
            {qualityOptions.map((option) => {
              // ponytail: marks the preset, does not switch it. Auto-downgrade
              // needs a headroom reading taken while video is actually flowing;
              // this one is measured against audio only and would under-pick.
              const overBudget = isOverBudget(option);
              const isSelected = selectedQuality === option.id;

              return (
                <button
                  key={option.id}
                  type="button"
                  role="radio"
                  aria-checked={isSelected}
                  className={`ct-share-quality-card ${isSelected ? "active" : ""} ${overBudget ? "over-budget" : ""}`}
                  onClick={() => onChangeQuality(option.id)}
                >
                  <strong>{option.label}</strong>
                  <span>{option.description}</span>
                  <span className="ct-share-quality-cost">
                    ~{mbps(estimateScreenShareUplinkBps(option))} Mbps
                    {overBudget && <WarningOutlined />}
                  </span>
                </button>
              );
            })}
          </div>

          {selectedQualityOption && isOverBudget(selectedQualityOption) && (
            <p className="ct-inline-note">
              Bu profil ölçülen bağlantına ağır gelebilir; yayın sırasında
              düşürülebilir.
            </p>
          )}

          {runningGame && selectedQualityOption && selectedQualityOption.id !== "light" && (
            <p className="ct-inline-note">
              {runningGame} açık: yayın oyunun FPS'ini düşürür. Oyunu en az
              Hafif (720p • 30 FPS) etkiler, en çok 60 FPS ve yüksek
              çözünürlük.
            </p>
          )}

          <div className="ct-share-options">
            {/* Content mode: decides what the encoder protects when bandwidth
                runs short — frame rate or sharpness. */}
            <div className="ct-share-option">
              <div className="ct-share-option-head">
                <strong>İçerik Türü</strong>
                <span>Bağlantı zayıflarsa neyin korunacağını seçer.</span>
              </div>

              <Segmented
                block
                value={contentMode}
                onChange={(value) =>
                  onChangeContentMode(value as ScreenShareContentMode)
                }
                options={[
                  { label: "Otomatik", value: "auto" },
                  { label: "Hareket", value: "motion" },
                  { label: "Metin", value: "detail" },
                ]}
              />

              <p className="ct-field-hint">
                Otomatik ve Hareket: oyun/video, akıcılık korunur; bağlantı
                yetmezse çözünürlük düşer. Metin: sunum/kod, yazı net kalır;
                bağlantı yetmezse kare hızı düşer.
              </p>
            </div>

            {supportsSystemAudio && (
              <div
                className={`ct-share-option ct-share-audio-toggle ${captureSystemAudio ? "on" : ""}`}
              >
                <div className="ct-share-audio-toggle-main">
                  <SoundOutlined />
                  <div className="ct-share-option-head">
                    <strong>Yayın Sesi</strong>
                    <span>Ekrandaki sistem sesi karşı tarafa iletilir.</span>
                  </div>
                </div>

                <Switch
                  checked={captureSystemAudio}
                  onChange={onToggleCaptureSystemAudio}
                />
              </div>
            )}
          </div>
        </section>

        {error && activeSources.length > 0 && (
          <p className="ct-form-error">{error}</p>
        )}
      </div>
    </Modal>
  );
}
