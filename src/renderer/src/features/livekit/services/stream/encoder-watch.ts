import { Track, type VideoCodec } from "livekit-client";
import { logLiveKitDebug } from "@/services/debug-log";
import { mediaDiagnostics } from "@/services/media-diagnostics";
import { findQualityLimitation } from "@shared/media-stats";
import {
  initialEncoderGuard,
  initialHardwareFallback,
  stepEncoderGuard,
  stepHardwareFallback,
  type EncoderGuardState,
  type HardwareFallbackState,
} from "./link-guards";
import type { SessionContext } from "./session-context";
import type { MediaStatsSnapshot } from "./stats-collector";
import { probeEncodeCapabilities, resolveHardwareSvcCodec } from "./video-profiles";

/**
 * The video encoder's health: what the machine's encoders can do, whether the
 * share is limited by the CPU or the uplink (stepEncoderGuard), and a share
 * that fell from the GPU encoder to software mid-way (stepHardwareFallback).
 */
export class EncoderWatch {
  private encoderGuard: EncoderGuardState = initialEncoderGuard();
  private hardwareFallback: HardwareFallbackState = initialHardwareFallback();
  private svcCodec: VideoCodec | null = null;
  private hardwareSvcProbe: Promise<void> | null = null;
  private encoderOverloadHandler: (() => void) | null = null;
  private encoderRecoveryHandler: (() => void) | null = null;

  public constructor(
    private readonly ctx: SessionContext,
    private readonly resolveScreenCodec: () => VideoCodec,
  ) {}

  /** What the hardware SVC probe found (warmUpVideoEncoders); null until it has run. */
  public get hardwareSvcCodec(): VideoCodec | null {
    return this.svcCodec;
  }

  /** A new room or a new share starts with a clean record, the bandwidth note included. */
  public resetGuards(): void {
    this.encoderGuard = initialEncoderGuard();
    this.hardwareFallback = initialHardwareFallback();
  }

  // Video quality problems are invisible to the person causing them: their own
  // preview looks fine. This turns "why is your stream blurry" into a concrete,
  // actionable message — and distinguishes a saturated uplink from a software
  // encoder that cannot keep up, which look identical to a viewer. What it acts
  // on is stepEncoderGuard's call (link-guards.ts): a CPU limit steps a screen
  // share down a preset; a bandwidth limit is the encoder's to handle.
  public evaluateQualityLimitation(snapshot: MediaStatsSnapshot): void {
    const limitation = findQualityLimitation(snapshot.outbound);
    const step = stepEncoderGuard(
      this.encoderGuard,
      limitation?.kind ?? null,
      // Recovery credit only while a share is actually publishing video, so an
      // idle session does not earn a step-up it never needed.
      this.ctx.desiredScreenEnabled && this.hasOutboundVideo(snapshot),
    );
    this.encoderGuard = step.state;

    if (step.action === null) {
      return;
    }

    if (step.action === "step-up") {
      this.encoderRecoveryHandler?.();
      return;
    }

    // The measurements that made this decision, recorded at the moment it was
    // made. Reading the old logs, a "quality-step-down" event said only what it
    // changed — reconstructing WHY meant finding the neighbouring stats samples
    // by timestamp and hoping the interesting one had not been dropped.
    const culprit = limitation
      ? snapshot.outbound.find((entry) => entry.trackKey === limitation.trackKey)
      : undefined;
    logLiveKitDebug("stream-manager", "quality-limitation-detected", {
      reason: limitation?.kind ?? null,
      action: step.action,
      trackKey: limitation?.trackKey ?? null,
      ticks:
        step.action === "bandwidth-notice"
          ? step.state.bandwidthTicks
          : step.state.cpuTicks,
      rttMs: snapshot.rttMs,
      availableOutgoingBitrateBps: snapshot.availableOutgoingBitrateBps,
      softwareEncoderAtFault: limitation?.softwareEncoderAtFault ?? false,
      encoderImplementation: culprit?.encoderImplementation ?? null,
      fps: culprit?.framesPerSecond ?? null,
      sourceFps: culprit?.sourceFramesPerSecond ?? null,
      encodeMsPerFrame: culprit?.encodeMsPerFrame ?? null,
      framesDroppedPct: culprit?.framesDroppedPct ?? null,
      bitrateBps: culprit?.bitrateBps ?? null,
      resolution:
        culprit?.frameWidth && culprit?.frameHeight
          ? `${culprit.frameWidth}x${culprit.frameHeight}`
          : null,
    });

    if (step.action === "bandwidth-notice") {
      this.ctx.callbacks.onWarning?.(
        "Yükleme hızın seçilen yayın kalitesine yetmiyor; görüntü bağlantına göre kendiliğinden ayarlanıyor.",
      );
      return;
    }

    if (step.action === "step-down" && this.encoderOverloadHandler) {
      this.encoderOverloadHandler();
      return;
    }

    if (limitation?.softwareEncoderAtFault) {
      this.ctx.callbacks.onWarning?.(
        "Video yazılımla kodlanıyor ve işlemci yetişemiyor. Ayarlar → Uygulama'dan donanım hızlandırmayı açın.",
      );
      return;
    }

    this.ctx.callbacks.onWarning?.(
      "İşlemci yayın kalitesini karşılayamıyor; daha düşük bir yayın kalitesi seçin.",
    );
  }

  private hasOutboundVideo(snapshot: MediaStatsSnapshot): boolean {
    return snapshot.outbound.some(
      (entry) => entry.kind === "video" && entry.bitrateBps !== null,
    );
  }

  /**
   * A share that ran on the GPU encoder and dropped to software mid-share (see
   * stepHardwareFallback). AV1 and VP9 are evaluateScreenEncoderCodec's: it
   * moves those to H.264 instead.
   */
  public evaluateHardwareFallback(snapshot: MediaStatsSnapshot): void {
    if (!this.ctx.desiredScreenEnabled) {
      return;
    }
    const codec = this.resolveScreenCodec();
    if (codec === "av1" || codec === "vp9") {
      return;
    }
    const screen = snapshot.outbound.find(
      (entry) =>
        entry.kind === "video" &&
        entry.trackKey === `local:${Track.Source.ScreenShare}`,
    );
    if (!screen) {
      return;
    }

    const step = stepHardwareFallback(
      this.hardwareFallback,
      screen.hardwareEncoder,
      screen.frameWidth,
      screen.frameHeight,
    );
    this.hardwareFallback = step.state;
    if (!step.fellBack) {
      return;
    }

    logLiveKitDebug("stream-manager", "encoder-fallback", {
      codec: screen.codec,
      implementation: screen.encoderImplementation,
      resolution: `${screen.frameWidth}x${screen.frameHeight}`,
    });
    this.ctx.callbacks.onWarning?.(
      "Yayın artık işlemciyle kodlanıyor. Ekran kartı sürücüsünü güncellemek ya da OBS gibi programları kapatmak yardımcı olabilir.",
    );
  }

  /** Called when a screen share has been CPU-limited long enough to step down. */
  public setEncoderOverloadHandler(handler: (() => void) | null): void {
    this.encoderOverloadHandler = handler;
  }

  public setEncoderRecoveryHandler(handler: (() => void) | null): void {
    this.encoderRecoveryHandler = handler;
    this.encoderGuard = { ...this.encoderGuard, healthyTicks: 0 };
  }

  public resetEncoderOverloadNotice(): void {
    // A swap just replaced the track; the encoder's health record starts over
    // with it, in both directions. The bandwidth note stays said: it is once
    // per share, not once per preset.
    this.encoderGuard = {
      ...initialEncoderGuard(),
      bandwidthNoticed: this.encoderGuard.bandwidthNoticed,
    };
  }

  public warmUpVideoEncoders(): Promise<void> {
    if (this.hardwareSvcProbe) {
      return this.hardwareSvcProbe;
    }

    this.hardwareSvcProbe = resolveHardwareSvcCodec()
      .then(async (codec) => {
        this.svcCodec = codec;
        const encodeCapabilities = await probeEncodeCapabilities().catch(() => null);
        mediaDiagnostics.setClientContext({ hardwareSvcCodec: codec, encodeCapabilities });
        logLiveKitDebug("stream-manager", "hardware-svc-probe", {
          codec: codec ?? "none",
        });
      })
      .catch(() => {
        this.svcCodec = null;
      });

    return this.hardwareSvcProbe;
  }
}
