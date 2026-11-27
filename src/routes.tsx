import { createHashRouter, Outlet } from "react-router";
import { Shell } from "./ui/Shell";
import { Placeholder } from "./screens/Placeholder";
import { DictionaryScreen } from "./screens/Dictionary/DictionaryScreen";
import { PracticeScreen } from "./screens/Practice/PracticeScreen";
import { PlayRoute } from "./screens/Play/PlayRoute";

/** Hash routing: GitHub Pages has no server-side rewrites, so deep links must live after "#". */
export const routes = [
  {
    element: <Outlet />,
    children: [
      {
        element: <Shell />,
        children: [
          { index: true, element: <Placeholder title="Home" /> },
          { path: "dictionary", element: <DictionaryScreen /> },
          { path: "dictionary/:termId", element: <DictionaryScreen /> },
          { path: "practice", element: <PracticeScreen /> },
          { path: "progress", element: <Placeholder title="Progress" /> },
          { path: "settings", element: <Placeholder title="Settings" /> },
        ],
      },
      { path: "play/:game", element: <PlayRoute /> },
      { path: "summary", element: <Placeholder title="Session summary" /> },
      { path: "auth", element: <Placeholder title="Sign in" /> },
      { path: "onboarding", element: <Placeholder title="Get started" /> },
      { path: "*", element: <Placeholder title="Page not found" /> },
    ],
  },
];

export function createAppRouter() {
  return createHashRouter(routes);
}
