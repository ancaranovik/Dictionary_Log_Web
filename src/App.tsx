import { useEffect, useState } from "react";
import { RouterProvider } from "react-router";
import { createAppRouter } from "./routes";
import { BootScreen } from "./ui/BootScreen";

const router = createAppRouter();

/** Real readiness only: fonts now; content, learning store and auth state join in later milestones. */
function useAppReady(): boolean {
  const [ready, setReady] = useState(false);
  useEffect(() => {
    let alive = true;
    const fonts = typeof document !== "undefined" && "fonts" in document ? document.fonts.ready : Promise.resolve();
    fonts.then(
      () => alive && setReady(true),
      () => alive && setReady(true),
    );
    return () => {
      alive = false;
    };
  }, []);
  return ready;
}

export function App() {
  const ready = useAppReady();
  return (
    <>
      <BootScreen ready={ready} />
      <RouterProvider router={router} />
    </>
  );
}
