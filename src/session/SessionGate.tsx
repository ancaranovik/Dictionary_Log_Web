import { Navigate, useLocation } from "react-router";
import { useSession } from "./SessionProvider";
import { MergePrompt } from "../ui/MergePrompt";

/** Routes that must never be interrupted: a running game and its summary. */
function isPlay(path: string): boolean {
  return path.startsWith("/play") || path.startsWith("/summary");
}

/** Sends a verified account without a profile to onboarding, and shows the guest-merge prompt. */
export function SessionGate() {
  const { pathname } = useLocation();
  const { needsOnboarding, merge } = useSession();
  if (isPlay(pathname)) return null;
  if (needsOnboarding && pathname !== "/onboarding") return <Navigate to="/onboarding" replace />;
  if (merge && pathname !== "/onboarding") return <MergePrompt />;
  return null;
}
