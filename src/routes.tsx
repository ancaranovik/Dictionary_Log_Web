import { createHashRouter, Outlet, ScrollRestoration } from "react-router";
import { Shell } from "./ui/Shell";
import { Placeholder, SettingsPlaceholder } from "./screens/Placeholder";
import { AuthScreen } from "./screens/Auth/AuthScreen";
import { OnboardingScreen } from "./screens/Onboarding/OnboardingScreen";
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
          { path: "settings", element: <SettingsPlaceholder /> },
        ],
      },
      { path: "play/:game", element: <PlayRoute /> },
      { path: "summary", element: <SummaryScreen /> },
      { path: "auth", element: <AuthScreen /> },
      { path: "onboarding", element: <OnboardingScreen /> },
      { path: "*", element: <Placeholder title="Page not found" /> },
    ],
  },
];

export function createAppRouter() {
  return createHashRouter(routes);
}
