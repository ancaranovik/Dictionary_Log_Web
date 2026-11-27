import { useMemo, useState } from "react";
import { useNavigate } from "react-router";
import { loadContent } from "../content/load";
import { selectWords } from "../learning/select";
import { useLearningStore } from "../local/LearningProvider";
import { createSession, type SessionConfig, type SessionResult } from "./session";

export const content = loadContent();

/** Picks the words once per mount, owns the session, and navigates to the summary when it ends. */
export function useGame(cfg: SessionConfig, limit?: number) {
  const store = useLearningStore();
  const navigate = useNavigate();
  const [session] = useState(() => {
    const snap = store.getSnapshot();
    let words = selectWords(content, snap.state, snap.today, cfg.source, cfg.count);
    if (limit !== undefined) words = words.slice(0, limit);
    return createSession(store, cfg, words);
  });
  const lang = store.getSnapshot().translationLanguage;
  return useMemo(
    () => ({
      session,
      words: session.words,
      lang,
      async end(extra?: { matchingTimeMs?: number; matchingKey?: string }) {
        const result: SessionResult = await session.finish(extra);
        navigate("/summary", { state: { result }, viewTransition: true });
      },
    }),
    [session, lang, navigate],
  );
}
