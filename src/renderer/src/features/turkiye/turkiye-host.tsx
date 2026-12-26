import { lazy, Suspense, useEffect } from "react";
import { closeTurkiye, useTurkiyeView } from "@/store/turkiye-view";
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
  const open = useTurkiyeView(({ place }) => place === "here" || place === "window");
  // Signing out takes the window with it.
  useEffect(() => closeTurkiye, []);

  return open ? (
    <Suspense fallback={<div className="tt-root tt-shell" aria-busy="true" />}>
      <TurkiyeShell currentUserId={currentUserId} voice={voice} />
    </Suspense>
  ) : null;
}
