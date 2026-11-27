import { createHashRouter, Outlet, ScrollRestoration } from "react-router";
import { Shell } from "./ui/Shell";
import { Placeholder } from "./screens/Placeholder";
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
          { path: "settings", element: <Placeholder title="Settings" /> },
        ],
      },
      { path: "play/:game", element: <PlayRoute /> },
      { path: "summary", element: <SummaryScreen /> },
      { path: "auth", element: <Placeholder title="Sign in" /> },
      { path: "onboarding", element: <Placeholder title="Get started" /> },
      { path: "*", element: <Placeholder title="Page not found" /> },
    ],
  },
];

export function createAppRouter() {
  return createHashRouter(routes);
}
