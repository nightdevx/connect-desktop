import { WarningFilled } from "@ant-design/icons";
import {
  useVoiceNetTestStore,
  type VoiceNetTestStep,
  type VoiceNetTestStepId,
} from "@/features/voice";
import { NETWORK_TEST_FAILED, NetworkTestGroup } from "./network-test-group";

// The network test while the voice engine carries the voice: the engine tries
// its own way to the server.

const TITLES: Record<VoiceNetTestStepId, string> = {
  control: "Sunucuya bağlantı",
  udp: "Doğrudan yol (UDP)",
  voice: "Ses gidiş dönüşü",
  tunnel: "Yedek yol (tünel)",
  reconnect: "Kopan bağlantıyı toparlama",
};

const PASSED: Record<VoiceNetTestStepId, string> = {
  control: "Sunucuya ulaşılıyor.",
  udp: "Açık; ses en kısa yoldan gidiyor.",
  voice: "Ses paketleri sunucuya ulaşıyor.",
  tunnel: "Çalışıyor; doğrudan yol kapanırsa ses buradan gider.",
  reconnect: "Bağlantı koparsa kendini topluyor.",
};

const WARNED: Record<VoiceNetTestStepId, string> = {
  control: "Sunucuya ulaşılıyor ama yanıt geç geliyor.",
  udp: "Ağın UDP'yi engelliyor; ses yedek yoldan gider, gecikme biraz artabilir.",
  voice: "Ses sunucuya ulaşıyor ama bağlantı zayıf; konuşmada kesilme ya da gecikme olabilir.",
  tunnel: "Zayıf ya da kapalı; doğrudan yol açık kaldıkça sorun olmaz.",
  reconnect: "Bağlantı kendini topluyor ama yavaş.",
};

const FAILED: Record<VoiceNetTestStepId, string> = {
  control:
    "Sunucuya ulaşılamıyor. Güvenlik duvarı, VPN ya da kurumsal ağ bağlantıyı engelliyor olabilir.",
  udp: "Kapalı. Güvenlik duvarı ya da VPN ses trafiğini engelliyor olabilir.",
  voice: "Ses paketleri sunucuya ulaşmıyor. Güvenlik duvarı ya da VPN ses trafiğini kesiyor olabilir.",
  tunnel: "Yedek yol da çalışmıyor. VPN'i kapatıp ya da başka bir ağda dene.",
  reconnect: "Kopan bağlantı geri gelmedi.",
};

const number = (value: number): string =>
  value.toLocaleString("tr-TR", { maximumFractionDigits: 1 });

const describe = (
  step: VoiceNetTestStep,
  controlFailed: boolean,
  udpBlocked: boolean,
): string | undefined => {
  const measured = [
    step.rttMs === null ? null : `gidiş dönüş ${Math.round(step.rttMs)} ms`,
    step.lossPct === null ? null : `kayıp %${number(step.lossPct)}`,
    step.jitterMs === null ? null : `titreşim ${number(step.jitterMs)} ms`,
  ].filter((part) => part !== null);
  const withNumbers = (text: string): string =>
    measured.length > 0 ? `${text} (${measured.join(", ")})` : text;

  switch (step.status) {
    case "pending":
      return undefined;
    case "running":
      return "Deneniyor…";
    case "skipped":
      return controlFailed
        ? "Sunucuya ulaşılamadığı için denenmedi."
        : "Doğrudan yol kapalı olduğu için yedek yolda denenir.";
    case "failed":
      return FAILED[step.id];
    case "warned":
      return withNumbers(WARNED[step.id]);
    case "passed":
      return withNumbers(
        step.id === "tunnel" && udpBlocked ? "Çalışıyor; ses buradan gidiyor." : PASSED[step.id],
      );
  }
};

export function EngineNetworkTest() {
  const { steps, running, error, start } = useVoiceNetTestStore();
  const has = (status: VoiceNetTestStep["status"], id?: VoiceNetTestStepId): boolean =>
    steps?.some((step) => step.status === status && (!id || step.id === id)) ?? false;

  return (
    <NetworkTestGroup
      description="Sunucuya ulaşma, sesin gittiği doğrudan ve yedek yol, sesin gidiş dönüşü ve kopan bağlantıyı toparlama adım adım denenir."
      footerHint="Ses çalmaz ve mikrofonunu açmaz; konuşurken de çalıştırabilirsin."
      steps={
        steps?.map((step) => ({
          title: TITLES[step.id],
          status: step.status,
          content: describe(step, has("failed", "control"), has("warned", "udp")),
          icon:
            step.status === "warned" ? (
              <WarningFilled className="ct-net-test-warned" aria-label="Uyarı" />
            ) : undefined,
        })) ?? null
      }
      running={running}
      error={error}
      verdict={
        has("failed")
          ? { type: "warning", title: NETWORK_TEST_FAILED }
          : has("warned")
            ? { type: "warning", title: "Ses çalışıyor ama bağlantın en iyi durumda değil." }
            : { type: "success", title: "Bağlantın sunucuyla sorunsuz çalışıyor." }
      }
      onStart={() => void start()}
    />
  );
}
