// The stylesheet must be evaluated before design-tokens reads :root back off
// the document, so this import stays first.
import "./styles/global.css";

import React, { useMemo, useSyncExternalStore } from "react";
import ReactDOM from "react-dom/client";
import * as Sentry from "@sentry/electron/renderer";
import { QueryClientProvider } from "@tanstack/react-query";
import { ConfigProvider, theme } from "antd";
import trTR from "antd/locale/tr_TR";
import App from "./App";
import { AppErrorBoundary } from "./app/AppErrorBoundary";
import { queryClient } from "./services/query-client";
import { readTokens } from "./styles/design-tokens";
import { applyThemeMode, readThemeMode } from "./styles/theme-mode";
import { useUiStore } from "./store/ui-store";
import { SENTRY_DATA_COLLECTION } from "@shared/sentry-data-collection";

// Before the first paint, not in an effect: React's first frame would otherwise
// render the default (dark) palette and swap a frame later, which on a light
// theme is a full-screen black flash on every launch.
applyThemeMode(readThemeMode());

// Initialize Sentry for renderer process. It automatically tunnels events to main process.
if (!import.meta.env.DEV) {
  Sentry.init({ dataCollection: SENTRY_DATA_COLLECTION });
}

// An error boundary cannot see these. Without them a rejected promise in a
// websocket callback or a throw inside a setTimeout vanished into the devtools
// console, which nobody has open in a packaged build.
window.addEventListener("unhandledrejection", (event) => {
  console.error("[renderer] unhandled promise rejection:", event.reason);
});
window.addEventListener("error", (event) => {
  console.error("[renderer] uncaught error:", event.error ?? event.message);
});

// Under Odak antd moves on the Odak motion tokens (odak-hareket.css). Written
// as CSS variables, so prefers-reduced-motion stops antd's transitions with
// everything else.
const ODAK_MOTION = {
  motionDurationFast: "var(--odak-dur-1)",
  motionDurationMid: "var(--odak-dur-2)",
  motionDurationSlow: "var(--odak-dur-3)",
  motionEaseInOut: "var(--odak-ease-out)",
  motionEaseOut: "var(--odak-ease-out)",
  motionEaseInOutCirc: "var(--odak-ease-out)",
  motionEaseOutCirc: "var(--odak-ease-out)",
  motionEaseOutQuint: "var(--odak-ease-out)",
  motionEaseInQuint: "var(--odak-ease-in)",
  motionEaseInBack: "var(--odak-ease-in)",
  motionEaseOutBack: "var(--odak-ease-spring)",
};

// Windows' "Show animations" switch reaches Chromium as prefers-reduced-motion.
// With it on, the Odak tokens above are 0 ms, and antd's modals, drawers and
// image previews wait for a transition-end that never comes: a closed one kept
// its full-screen wrapper, which swallowed every click until the app was
// restarted. antd's own `motion: false` takes those components out of the
// animation path altogether.
const REDUCED_MOTION_QUERY = "(prefers-reduced-motion: reduce)";
const subscribeReducedMotion = (onChange: () => void): (() => void) => {
  const query = window.matchMedia(REDUCED_MOTION_QUERY);
  query.addEventListener("change", onChange);
  return () => query.removeEventListener("change", onChange);
};
const readReducedMotion = (): boolean => window.matchMedia(REDUCED_MOTION_QUERY).matches;

// Every value here comes from the design tokens, so Ant Design components and
// the hand-written .ct-* classes cannot drift apart. Rebuilt whenever the theme
// changes: the CSS custom properties have already been swapped by then, so
// reading them back is what keeps the two halves of the palette in step.
function ThemedApp() {
  // Out of the React Compiler: it cached readTokens() as a value with no
  // inputs, so antd kept the palette of the first render through every theme
  // change (light/dark, and the workspace's Odak palette).
  "use no memo";
  const themeMode = useUiStore((state) => state.themeMode);
  const reducedMotion = useSyncExternalStore(subscribeReducedMotion, readReducedMotion);

  const antdTheme = useMemo(() => {
    const tokens = readTokens();

    return {
      algorithm: theme.darkAlgorithm,
      token: {
        colorPrimary: tokens.accent,
        colorBgBase: tokens.surface0,
        colorBgContainer: tokens.surface1,
        colorBgElevated: tokens.surface3,
        colorBorder: tokens.alpha08,
        colorBorderSecondary: tokens.alpha08,
        colorTextBase: tokens.textPrimary,
        colorSuccess: tokens.success,
        colorWarning: tokens.warning,
        colorError: tokens.danger,
        colorInfo: tokens.info,
        borderRadius: tokens.radiusMd,
        borderRadiusSM: tokens.radiusSm,
        borderRadiusLG: tokens.radiusLg,
        controlHeight: tokens.controlMd,
        controlHeightSM: tokens.controlSm,
        controlHeightLG: tokens.controlLg,
        fontFamily: tokens.fontSans,
        fontSize: 13,
        ...ODAK_MOTION,
        motion: !reducedMotion,
      },
      components: {
        Button: {
          colorTextLightSolid: tokens.textInverse,
          primaryShadow: "none",
        },
        Input: {
          colorBgContainer: tokens.surface1,
          activeBorderColor: tokens.accent,
          hoverBorderColor: tokens.alpha20,
          activeShadow: "none",
        },
        Select: {
          optionSelectedBg: tokens.alpha08,
        },
        Tabs: {
          itemColor: tokens.textSecondary,
          itemSelectedColor: tokens.textPrimary,
          itemHoverColor: tokens.textPrimary,
          inkBarColor: tokens.accent,
        },
        Segmented: {
          itemSelectedBg: tokens.accent,
          itemSelectedColor: tokens.textInverse,
          itemColor: tokens.textMuted,
          itemHoverColor: tokens.textPrimary,
        },
        Modal: {
          contentBg: tokens.surface2,
          headerBg: tokens.surface2,
          titleColor: tokens.textPrimary,
        },
        Switch: {
          colorPrimary: tokens.accent,
          colorPrimaryHover: tokens.accent,
        },
        Tooltip: {
          colorBgSpotlight: tokens.surface3,
          colorTextLightSolid: tokens.textPrimary,
        },
        Card: {
          colorBgContainer: tokens.surface2,
        },
      },
    };
    // themeMode is not read inside: it swaps data-theme on <html>, and that
    // changes what readTokens() reads back, so the theme must be rebuilt.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [themeMode, reducedMotion]);

  return (
    // Turkish defaults for antd's own words ("Veri yok", the pager, the
    // date pickers): every other string in the app is Turkish.
    // No click ripple: a 2 s fade outside Odak's motion language.
    <ConfigProvider theme={antdTheme} locale={trTR} wave={{ disabled: true }}>
      <AppErrorBoundary>
        <App />
      </AppErrorBoundary>
    </ConfigProvider>
  );
}

ReactDOM.createRoot(document.getElementById("root") as HTMLElement).render(
  <React.StrictMode>
    <QueryClientProvider client={queryClient}>
      <ThemedApp />
    </QueryClientProvider>
  </React.StrictMode>,
);
