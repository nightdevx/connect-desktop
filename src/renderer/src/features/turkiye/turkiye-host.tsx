import { lazy, Suspense, useEffect } from "react";
import { createPortal } from "react-dom";
import { closeTurkiye, useTurkiyeView } from "@/store/turkiye-view";
import { dropCarried } from "./carried";
import { GameWindowProvider, type GameWindow } from "./game-window";
import type { TurkiyeVoice } from "./turkiye-shell";

// The window, its screens and the 3D scene load the first time it is opened.
const TurkiyeShell = lazy(() => import("./turkiye-shell").then((module) => ({ default: module.TurkiyeShell })));

export function TurkiyeHost({
  currentUserId,
  voice,
}: {
  currentUserId: string;
  voice: TurkiyeVoice | null;
}) {
  const open = useTurkiyeView(({ place }) => place !== "closed");
  const own = useTurkiyeView((state) => state.own) as GameWindow | null;
  // Signing out takes the window with it.
  useEffect(() => closeTurkiye, []);
  useEffect(() => () => own?.close(), [own]);
  useEffect(() => (open ? dropCarried : undefined), [open]);

  if (!open) return null;
  const shell = (
    <GameWindowProvider value={own ?? window}>
      <Suspense fallback={<div className="tt-root tt-shell" aria-busy="true" />}>
        <TurkiyeShell currentUserId={currentUserId} voice={voice} />
      </Suspense>
    </GameWindowProvider>
  );
  return own ? createPortal(shell, own.document.body) : shell;
}
