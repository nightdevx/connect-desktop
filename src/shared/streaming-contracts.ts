// Process-exclude system-audio loopback (Windows). Captures system audio minus
// this app's own output so screen-share audio never echoes remote voices.
//
// The screen/camera capture planning contracts that used to live here are gone:
// the renderer captures directly via getUserMedia with chromeMediaSource, and
// the main-process CaptureEngine that produced "capture plans" was never wired
// to anything — its game detection and encoder plan were computed and dropped.
export const STREAMING_LOOPBACK_START_CHANNEL = "streaming:loopback-start";
export const STREAMING_LOOPBACK_STOP_CHANNEL = "streaming:loopback-stop";
// Main hands the page a MessagePort for the PCM on every start, and the page
// moves it into the AudioWorklet: the samples go from main straight to the
// audio thread, and a busy page thread (React, the stage) no longer stalls
// them. The preload forwards the port to the page with window.postMessage and
// this message type.
export const STREAMING_LOOPBACK_PORT_CHANNEL = "streaming:loopback-port";
export const LOOPBACK_PORT_MESSAGE_TYPE = "connect:loopback-port";

export interface LoopbackStartResult {
  ok: boolean;
  sampleRate?: number;
  channels?: number;
  error?: string;
}

export interface StreamingApi {
  startSystemAudioLoopback: () => Promise<LoopbackStartResult>;
  stopSystemAudioLoopback: () => Promise<void>;
}

// macOS gives screen capture only to an app the user has allowed under Screen
// Recording; until then every source is blank. The main process answers the
// source list with this message, and the share dialog recognises it to offer
// the way to the setting. A changed permission only applies after a restart.
export const SCREEN_RECORDING_PERMISSION_MESSAGE =
  "Ekran paylaşımı için macOS'ta izin gerekiyor: Sistem Ayarları › Gizlilik ve Güvenlik › Ekran Kaydı'nda Connect'i aç, sonra Connect'i kapatıp yeniden başlat.";
