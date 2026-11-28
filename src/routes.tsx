import { createHashRouter, Outlet, ScrollRestoration } from "react-router";
import { Shell } from "./ui/Shell";
import { Placeholder } from "./screens/Placeholder";
import { ToastHost } from "./ui/Toast";
import { SessionGate } from "./session/SessionGate";
import { DictionaryScreen } from "./screens/Dictionary/DictionaryScreen";
import { PracticeScreen } from "./screens/Practice/PracticeScreen";
import { PlayRoute } from "./screens/Play/PlayRoute";
import { HomeScreen } from "./screens/Home/HomeScreen";
import { ProgressScreen } from "./screens/Progress/ProgressScreen";
import { SummaryScreen } from "./screens/Summary/SummaryScreen";

/** Hash routing: GitHub Pages has no server-side rewrites, so deep links must live after "#". */
export const routes = [
  {
    // New pages start at the top; Back restores the previous scroll position.
    element: (
      <>
        <ScrollRestoration />
        <SessionGate />
        <Outlet />
        <ToastHost />
      </>
    ),
    children: [
      {
        element: <Shell />,
        children: [
          { index: true, element: <HomeScreen /> },
          { path: "dictionary", element: <DictionaryScreen /> },
          { path: "dictionary/:termId", element: <DictionaryScreen /> },
          { path: "practice", element: <PracticeScreen /> },
          { path: "progress", element: <ProgressScreen /> },
          // Lazy: Settings (zod, export/import) stays out of the entry chunk.
          { path: "settings", lazy: () => import("./screens/Settings/SettingsScreen").then((m) => ({ Component: m.SettingsScreen })) },
        ],
      },
      { path: "play/:game", element: <PlayRoute /> },
      { path: "summary", element: <SummaryScreen /> },
      // Lazy: sign-in and onboarding are visited once per account, so they stay out of the entry chunk.
      { path: "auth", lazy: () => import("./screens/Auth/AuthScreen").then((m) => ({ Component: m.AuthScreen })) },
      { path: "onboarding", lazy: () => import("./screens/Onboarding/OnboardingScreen").then((m) => ({ Component: m.OnboardingScreen })) },
      { path: "*", element: <Placeholder title="Page not found" /> },
    ],
  },
];

export function createAppRouter() {
  return createHashRouter(routes);
}
