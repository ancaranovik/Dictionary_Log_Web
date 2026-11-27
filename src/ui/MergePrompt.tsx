import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { useSession } from "../session/SessionProvider";

/**
 * Asks before adding this browser's guest progress to an account that already has progress.
 * Never merges silently. Play is never blocked: the prompt waits outside game screens.
 */
export function MergePrompt() {
  const { t } = useTranslation();
  const { merge, resolveMerge } = useSession();
  const [busy, setBusy] = useState<"add" | "discard" | null>(null);
  const [failed, setFailed] = useState(false);
  const addRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (merge) addRef.current?.focus();
  }, [merge]);

  if (!merge) return null;

  const choose = async (decision: "add" | "discard") => {
    setBusy(decision);
    setFailed(false);
    try {
      await resolveMerge(decision);
    } catch (err) {
      console.warn("guest merge failed", err);
      setFailed(true);
    } finally {
      setBusy(null);
    }
  };

  return (
    <div className="dialog-backdrop">
      <div className="dialog merge-dialog" role="dialog" aria-modal="true" aria-labelledby="merge-title" aria-describedby="merge-body">
        <h2 id="merge-title">{t("merge.title")}</h2>
        <p id="merge-body">{t("merge.body", { count: merge.count })}</p>
        <p className="field-help">{t("merge.note")}</p>
        {failed && (
          <p className="field-error" role="alert">
            {t("merge.failed")}
          </p>
        )}
        <div className="dialog-actions">
          <button className="btn btn-secondary" type="button" disabled={busy !== null} onClick={() => void choose("discard")}>
            {t("merge.discard")}
          </button>
          <button className="btn" type="button" ref={addRef} disabled={busy !== null} aria-busy={busy === "add"} onClick={() => void choose("add")}>
            {t("merge.add")}
          </button>
        </div>
      </div>
    </div>
  );
}
