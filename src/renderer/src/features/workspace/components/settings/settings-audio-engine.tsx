import type { ReactNode } from "react";
import { Alert, Button, Segmented, Select, Switch } from "antd";
import {
  AudioOutlined,
  StopOutlined,
  SwapOutlined,
  WindowsOutlined,
} from "@ant-design/icons";
import { useVoiceEngineDevices } from "@/features/voice";
import type {
  SetProcessingCommand,
  VoiceDevice,
  VoiceDeviceError,
  VoiceDeviceStateEvent,
} from "@shared/voice-engine-protocol";
import { useVoiceEngineMicTest } from "../../hooks/media/use-voice-engine-mic-test";
import {
  currentMicrophone,
  describeEffects,
  engineDeviceLabel,
  enginePreferencesOf,
  withEngineDevice,
  type AudioDirection,
} from "../../voice-engine-preferences";
import type { AudioPreferences } from "./settings-main-panel-types";
import { SettingsGroup, SettingsRow } from "./settings-layout";

// The parts of Ayarlar > Ses that differ while the voice engine carries the
// voice (settings-audio.tsx shows them instead of the browser's).

interface EngineSettingsProps {
  audioPreferences: AudioPreferences;
  onSave: (next: AudioPreferences) => void;
}

interface EngineDevicesGroupProps extends EngineSettingsProps {
  /** The browser's lists: a choice here is made there too. */
  audioInputDevices: MediaDeviceInfo[];
  audioOutputDevices: MediaDeviceInfo[];
  /** The test tone button, which is the same with and without the engine. */
  testTone: ReactNode;
}

const MICROPHONE_ERRORS: Record<VoiceDeviceError, { title: string; description: string }> = {
  "permission-denied": {
    title: "Windows mikrofona izin vermiyor",
    description:
      "Windows Ayarları > Gizlilik ve güvenlik > Mikrofon bölümünde mikrofon erişimini ve masaüstü uygulamalarının erişimini aç.",
  },
  "device-busy": {
    title: "Mikrofonu başka bir uygulama kullanıyor",
    description: "O uygulamayı kapat ya da başka bir mikrofon seç.",
  },
  "no-device": {
    title: "Mikrofon bulunamadı",
    description: "Bir mikrofon tak; takınca kendiliğinden açılır.",
  },
  "device-lost": {
    title: "Mikrofonun bağlantısı koptu",
    description: "Çıkarıp yeniden tak ya da başka bir mikrofon seç.",
  },
  "service-down": {
    title: "Windows'un ses hizmeti çalışmıyor",
    description: "Bilgisayarı yeniden başlatmak genelde düzeltir.",
  },
  "unsupported-format": {
    title: "Bu mikrofon kullanılamıyor",
    description: "Connect bu mikrofonun ses biçimini açamıyor. Başka bir mikrofon seç.",
  },
  other: {
    title: "Mikrofon açılamadı",
    description: "Çıkarıp yeniden tak ya da başka bir mikrofon seç.",
  },
};

/** Another device could help; the system's is one click away. */
const DEVICE_AT_FAULT = new Set<VoiceDeviceError>([
  "device-busy",
  "device-lost",
  "unsupported-format",
  "other",
]);

export function EngineDevicesGroup({
  audioPreferences,
  onSave,
  audioInputDevices,
  audioOutputDevices,
  testTone,
}: EngineDevicesGroupProps) {
  const { devices, input, output, inRoom } = useVoiceEngineDevices();
  const engine = enginePreferencesOf(audioPreferences);
  const test = useVoiceEngineMicTest(audioPreferences);

  const select = (direction: AudioDirection, id: string | null): void =>
    onSave(
      withEngineDevice(
        audioPreferences,
        direction,
        id,
        devices,
        direction === "input" ? audioInputDevices : audioOutputDevices,
      ),
    );

  const error = input?.state === "failed" ? (input.error ?? "other") : null;
  const openMicrophoneSettings = window.desktopApi.openMicrophoneSettings;

  let errorAction: ReactNode;
  if (error === "permission-denied" && openMicrophoneSettings) {
    errorAction = (
      <Button size="small" onClick={() => void openMicrophoneSettings()}>
        Windows ayarlarını aç
      </Button>
    );
  } else if (error && DEVICE_AT_FAULT.has(error) && engine.inputDeviceId) {
    errorAction = (
      <Button size="small" onClick={() => select("input", null)}>
        Sistem varsayılanını kullan
      </Button>
    );
  }

  return (
    <SettingsGroup
      title="Cihazlar"
      description="Sistem varsayılanı, Windows'ta görüşmeler için seçili olan cihazdır."
    >
      <div className="ct-settings-block">
        <div className="ct-settings-devices">
          <EngineDeviceField
            id="settings-audio-input"
            label="Mikrofon"
            devices={devices?.inputs ?? []}
            selectedId={engine.inputDeviceId}
            state={input}
            onSelect={(id) => select("input", id)}
          />
          <EngineDeviceField
            id="settings-audio-output"
            label="Hoparlör veya kulaklık"
            devices={devices?.outputs ?? []}
            selectedId={engine.outputDeviceId}
            state={output}
            onSelect={(id) => select("output", id)}
          />
        </div>

        {error ? (
          <Alert
            className="ct-alert"
            type="error"
            showIcon
            title={MICROPHONE_ERRORS[error].title}
            description={MICROPHONE_ERRORS[error].description}
            action={errorAction}
          />
        ) : null}

        <div className="ct-settings-mic-test">
          <div className="ct-settings-mic-levels">
            <LevelMeter label="Mikrofondan gelen" percent={test.levels.raw} live={test.active} />
            <LevelMeter label="İşlendikten sonra" percent={test.levels.processed} live={test.active} />
          </div>

          {testTone}
          <Button
            type={test.active ? "default" : "primary"}
            icon={test.active ? <StopOutlined /> : <AudioOutlined />}
            onClick={test.toggle}
            danger={test.active}
          >
            {test.active ? "Durdur" : "Testi başlat"}
          </Button>
        </div>

        <small className="ct-field-hint" role="status">
          {test.active
            ? test.starting
              ? "Mikrofon açılıyor…"
              : inRoom
                ? "Konuş: sesini odaya gittiği hâliyle duyuyorsun. Test sürerken odadakiler seni duymaz."
                : "Konuş: sesini odaya gideceği hâliyle duyuyorsun."
            : inRoom
              ? "Testi başlatıp konuş: sesini işlenmiş hâliyle duyarsın. Bu sırada odadakiler seni duymaz."
              : "Testi başlatıp konuş: sesini seçili çıkıştan, odaya gideceği hâliyle duyarsın."}
        </small>
      </div>
    </SettingsGroup>
  );
}

interface EngineDeviceFieldProps {
  id: string;
  label: string;
  devices: VoiceDevice[];
  selectedId: string | null;
  state: VoiceDeviceStateEvent | null;
  onSelect: (id: string | null) => void;
}

function EngineDeviceField({
  id,
  label,
  devices,
  selectedId,
  state,
  onSelect,
}: EngineDeviceFieldProps) {
  const selected = devices.find((device) => device.id === selectedId);
  const unplugged = selectedId !== null && !selected;
  const open =
    state?.state === "open" ? devices.find((device) => device.id === state.device) : undefined;

  const notes: string[] = [];
  if (unplugged) {
    notes.push(
      `Seçtiğin cihaz bağlı değil; takılana kadar ${open ? open.name : "sistem varsayılanı"} kullanılır.`,
    );
  } else if (open && open.id !== selectedId) {
    notes.push(`Kullanılan: ${open.name}`);
  }
  if ((open ?? selected)?.handsFree) {
    notes.push("Bluetooth görüşme modunda ses telefon kalitesine iner.");
  }

  return (
    <div className="ct-settings-field">
      <label className="ct-field-label" htmlFor={id}>
        {label}
      </label>
      <Select
        id={id}
        aria-describedby={`${id}-note`}
        value={selectedId ?? ""}
        onChange={(value) => onSelect(value || null)}
        options={[
          { value: "", label: "Sistem varsayılanı" },
          ...devices.map((device) => ({ value: device.id, label: engineDeviceLabel(device) })),
          ...(unplugged ? [{ value: selectedId, label: "Seçtiğin cihaz (bağlı değil)" }] : []),
        ]}
      />
      <small id={`${id}-note`} className="ct-field-hint">
        {notes.join(" ")}
      </small>
    </div>
  );
}

function LevelMeter({ label, percent, live }: { label: string; percent: number; live: boolean }) {
  return (
    <>
      <span className="ct-field-label" aria-hidden="true">
        {label}
      </span>
      <div
        className={`ct-mic-meter${live ? " live" : ""}`}
        role="meter"
        aria-label={`Ses seviyesi: ${label.toLocaleLowerCase("tr")}`}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={percent}
      >
        <span style={{ clipPath: `inset(0 ${100 - percent}% 0 0)` }} />
      </div>
    </>
  );
}

const ECHO_OPTIONS: Array<{ value: SetProcessingCommand["echo"]; label: string; title: string }> = [
  { value: "auto", label: "Otomatik", title: "Yalnızca yankı olduğunda devreye girer." },
  { value: "always", label: "Her zaman", title: "Yankı olmasa da çalışır." },
  { value: "off", label: "Kapalı", title: "Hiç çalışmaz." },
];

export function EngineEchoRow({ audioPreferences, onSave }: EngineSettingsProps) {
  const engine = enginePreferencesOf(audioPreferences);
  return (
    <SettingsRow
      icon={<SwapOutlined />}
      title="Yankı iptali"
      description="Hoparlörden çıkan sesin mikrofona geri dönmesini engeller. Otomatik, yankı yokken (örneğin kulaklıkta) sesine dokunmaz."
    >
      <Segmented
        aria-label="Yankı iptali"
        value={engine.echo}
        onChange={(echo) =>
          onSave({
            ...audioPreferences,
            echoCancellationEnabled: echo !== "off",
            engine: { ...engine, echo },
          })
        }
        options={ECHO_OPTIONS}
        className="ct-segmented-premium"
      />
    </SettingsRow>
  );
}

export function EngineWindowsProcessingRow({ audioPreferences, onSave }: EngineSettingsProps) {
  const { devices, input } = useVoiceEngineDevices();
  const engine = enginePreferencesOf(audioPreferences);
  const microphone = currentMicrophone(engine, devices?.inputs ?? []);
  const enabled = microphone !== null && engine.windowsProcessing.includes(microphone.id);
  // Asked for they are no news; left over they are.
  const leftOver =
    !enabled && microphone && input?.state === "open" && input.device === microphone.id
      ? describeEffects(input.effects)
      : "";

  return (
    <SettingsRow
      icon={<WindowsOutlined />}
      title="Windows ses işlemesi"
      htmlFor="settings-audio-windows-processing"
      description={
        <>
          {microphone ? `${microphone.name} için: sesin` : "Sesin"} Windows&apos;un kendi ayarlarıyla daha iyi geliyorsa aç.
          {leftOver ? ` Windows bu mikrofonda şunları kapatmıyor: ${leftOver}.` : ""}
        </>
      }
    >
      <Switch
        id="settings-audio-windows-processing"
        checked={enabled}
        disabled={!microphone}
        onChange={(on) => {
          if (!microphone) {
            return;
          }
          const others = engine.windowsProcessing.filter((id) => id !== microphone.id);
          onSave({
            ...audioPreferences,
            engine: { ...engine, windowsProcessing: on ? [...others, microphone.id] : others },
          });
        }}
      />
    </SettingsRow>
  );
}
