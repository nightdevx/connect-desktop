// Headless look at the whole way through the game's window, on a stand-in server.
// ?tables=0..10 &names=long &me=seated|waiting|guest &phase=trade &page=game|games &old (a guest
// whose app knows no teams) &voice &strict=0 ; window.fake drives the others.
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import "../../../styles/global.css";
import { MinigamesMainPanel, useGameActivitySync } from "@/features/minigames";
import type { TurkiyePhase } from "@shared/turkiye";
import { closeTurkiye, openTurkiye } from "@/store/turkiye-view";
import { TurkiyeHost } from "../turkiye-host";
import { ME, installFakeServer } from "./fake-server";

const query = new URLSearchParams(location.search);
const fake = installFakeServer({
  tables: Number(query.get("tables") ?? 3),
  long: query.get("names") === "long",
  me: query.get("me") ?? "",
  phase: (query.get("phase") as TurkiyePhase | null) ?? undefined,
});
const games = query.get("page") === "games";

function Preview() {
  useGameActivitySync(true);
  return (
    <div id="app" style={{ position: "fixed", inset: 0, background: "#0d0e10" }}>
      {games ? (
        <div style={{ position: "absolute", inset: "24px 24px 24px 116px" }}>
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
Object.assign(window, { fake, press, walk, openTurkiye, closeTurkiye });

document.documentElement.style.setProperty("--ct-titlebar-height", "0px");
const root = createRoot(document.getElementById("root")!);
// The app starts signed in, with the tables already known.
root.render(query.get("strict") === "0" ? <Preview /> : <StrictMode><Preview /></StrictMode>);
if (!games) window.setTimeout(() => openTurkiye(query.get("join")), 300);
