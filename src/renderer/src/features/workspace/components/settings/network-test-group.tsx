import type { ReactNode } from "react";
import { Alert, Button, Steps } from "antd";
import { ApiOutlined, ExperimentOutlined } from "@ant-design/icons";
import type { NetworkTestStepStatus } from "@/features/livekit";
import { SettingsGroup } from "./settings-layout";

// "Ağ testi" as it looks, whichever system runs it.

export const NETWORK_TEST_FAILED = "Bağlantında sorun var: kırmızı olan adım nedenini söylüyor.";

const STEP_STATUS: Record<NetworkTestStepStatus, "wait" | "process" | "finish" | "error"> = {
  pending: "wait",
  skipped: "wait",
  running: "process",
  failed: "error",
  passed: "finish",
  warned: "finish",
};

interface NetworkTestGroupProps {
  description: string;
  footerHint: string;
  footer?: ReactNode;
  /** Null before the first test. */
  steps: { title: string; status: NetworkTestStepStatus; content?: string; icon?: ReactNode }[] | null;
  running: boolean;
  error: string | null;
  /** Shown once the test is over. */
  verdict: { type: "success" | "warning"; title: string };
  onStart: () => void;
}

export function NetworkTestGroup({
  description,
  footerHint,
  footer,
  steps,
  running,
  error,
  verdict,
  onStart,
}: NetworkTestGroupProps) {
  return (
    <SettingsGroup
      title="Ağ testi"
      description={description}
      action={
        <Button type="primary" icon={<ExperimentOutlined />} loading={running} onClick={onStart}>
          {steps ? "Yeniden çalıştır" : "Testi başlat"}
        </Button>
      }
      footerHint={footerHint}
      footer={footer}
    >
      {steps || error ? (
        <div className="ct-settings-block">
          {steps ? (
            <Steps
              orientation="vertical"
              size="small"
              items={steps.map((step) => ({ ...step, status: STEP_STATUS[step.status] }))}
            />
          ) : null}

          {error ? <Alert className="ct-alert" type="error" showIcon title={error} /> : null}

          {steps && !running && !error ? (
            <Alert className="ct-alert" type={verdict.type} showIcon title={verdict.title} />
          ) : null}
        </div>
      ) : (
        <div className="ct-settings-empty">
          <ApiOutlined />
          <strong>Test henüz çalıştırılmadı</strong>
          <span>Sonuçlar adım adım burada görünür.</span>
        </div>
      )}
    </SettingsGroup>
  );
}
