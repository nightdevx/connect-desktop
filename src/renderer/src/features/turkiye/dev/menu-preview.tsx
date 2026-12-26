// Headless look at the whole way through the game's window, on a stand-in server.
// ?tables=0..10 &names=long &me=seated|waiting|guest &phase=trade &page=game|games &old (a guest
// whose app knows no teams) &voice &strict=0 &bar=1 (the title bar; &update=1 &mac=1 with it) ; window.fake drives the others.
import {
  CloseOutlined,
  ExpandOutlined,
  MinusOutlined,
  QuestionCircleOutlined,
} from "@ant-design/icons";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import "../../../styles/global.css";
import { AuthLogoMark } from "@/features/auth";
import { MinigamesMainPanel, useGameActivitySync } from "@/features/minigames";
import type { TurkiyePhase } from "@shared/turkiye";
import { closeTurkiye, openTurkiye, useTurkiyeView } from "@/store/turkiye-view";
import { TurkiyeHost } from "../turkiye-host";
import { TurkiyeTabs } from "../turkiye-tabs";
import { ME, installFakeServer } from "./fake-server";

const query = new URLSearchParams(location.search);
const fake = installFakeServer({
  tables: Number(query.get("tables") ?? 3),
  long: query.get("names") === "long",
  me: query.get("me") ?? "",
  phase: (query.get("phase") as TurkiyePhase | null) ?? undefined,
});
const games = query.get("page") === "games";
const bar = query.has("bar");
const mac = query.has("mac");

/** App.tsx's title bar, without what its buttons do. */
function TitleBar() {
  return (
    <header className={mac ? "ct-titlebar ct-titlebar--traffic-lights" : "ct-titlebar"}>
      <div className="ct-titlebar-brand">
        <AuthLogoMark className="ct-titlebar-logo" />
        <span className="ct-titlebar-name">Connect</span>
      </div>
      <TurkiyeTabs currentUserId={ME} />
      <div className="ct-titlebar-actions">
        {query.has("update") ? (
          <>
            <span className="ct-update-chip ready">v0.10.10 hazır</span>
            <button type="button" className="ct-update-install">Güncelle</button>
          </>
        ) : null}
        <span className="ct-titlebar-version">v0.10.9</span>
        <button type="button" className="ct-titlebar-notes" aria-label="Yenilikler">
          <QuestionCircleOutlined />
        </button>
        {mac ? null : (
          <div className="ct-window-controls">
            {[MinusOutlined, ExpandOutlined, CloseOutlined].map((Icon, index) => (
              <button key={index} type="button" className="ct-window-control">
                <Icon />
              </button>
            ))}
          </div>
        )}
      </div>
    </header>
  );
}

function Preview() {
  useGameActivitySync(true);
  return (
    <div id="app" style={{ position: "fixed", inset: 0, background: "#0d0e10" }}>
      {bar ? <TitleBar /> : null}
      {games ? (
        <div style={{ position: "absolute", inset: `${bar ? 72 : 24}px 24px 24px 116px` }}>
          <MinigamesMainPanel currentUserId={ME} />
        </div>
      ) : null}
      <TurkiyeHost
        currentUserId={ME}
        voice={
          query.has("voice")
            ? { micEnabled: true, micLocked: false, headphoneEnabled: true, onToggleMic: () => undefined, onToggleHeadphone: () => undefined }
            : null
        }
      />
    </div>
  );
}

const press = (text: string): string => {
  const button = [...document.querySelectorAll("button")].find((entry) =>
    (entry.ariaLabel ?? entry.textContent ?? "").includes(text),
  );
  button?.focus();
  button?.click();
  return button ? "ok" : `yok: ${text}`;
};
const wait = (ms: number) => new Promise((resolve) => window.setTimeout(resolve, ms));
/** Presses one after the other; a string of its own waits for the server between. */
const walk = async (...steps: string[]): Promise<string> => {
  const said: string[] = [];
  for (const step of steps) {
    said.push(step.startsWith("!") ? String(await new Function("fake", `return ${step.slice(1)}`)(fake)) : press(step));
    await wait(260);
  }
  return said.join(" | ");
};
Object.assign(window, { fake, press, walk, openTurkiye, closeTurkiye, useTurkiyeView });

if (!bar) document.documentElement.style.setProperty("--ct-titlebar-height", "0px");
const root = createRoot(document.getElementById("root")!);
// The app starts signed in, with the tables already known.
root.render(query.get("strict") === "0" ? <Preview /> : <StrictMode><Preview /></StrictMode>);
if (!games) window.setTimeout(() => openTurkiye(query.get("join")), 300);
