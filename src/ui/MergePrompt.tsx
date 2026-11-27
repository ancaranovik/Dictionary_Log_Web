import { useEffect, useRef, useState } from "react";
import type { KeyboardEvent } from "react";
import { createPortal } from "react-dom";
import { useTranslation } from "react-i18next";
import { useSession } from "../session/SessionProvider";

/**
 * Asks before adding this browser's guest progress to an account that already has progress.
 * Never merges silently. Play is never blocked: the prompt waits outside game screens.
 *
 * Modal: the app behind it is `inert`, Tab cycles inside the dialog, and focus returns to where it
 * was. Escape does not dismiss it: the guest events need an answer (Add or Discard), and closing
 * without one would leave them waiting with no way back to this choice.
 */
export function MergePrompt() {
  const { t } = useTranslation();
  const { merge, resolveMerge } = useSession();
  const [busy, setBusy] = useState<"add" | "discard" | null>(null);
  const [failed, setFailed] = useState(false);
  const dialogRef = useRef<HTMLDivElement>(null);
  const addRef = useRef<HTMLButtonElement>(null);
  const open = merge !== null;

  useEffect(() => {
    if (!open) return;
    const returnTo = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const app = document.getElementById("root");
    app?.setAttribute("inert", "");
    addRef.current?.focus();
    return () => {
      app?.removeAttribute("inert");
      if (returnTo?.isConnected) returnTo.focus();
    };
  }, [open]);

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

  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    if (e.key === "Escape") {
      e.preventDefault(); // an answer is required; see above
      return;
    }
    if (e.key !== "Tab") return;
    const focusable = [...(dialogRef.current?.querySelectorAll<HTMLElement>("button:not([disabled])") ?? [])];
    const first = focusable[0];
    const last = focusable[focusable.length - 1];
    if (!first || !last) return;
    if (e.shiftKey && document.activeElement === first) {
      e.preventDefault();
      last.focus();
    } else if (!e.shiftKey && document.activeElement === last) {
      e.preventDefault();
      first.focus();
    }
  };

  // Rendered outside #root, so making the app inert leaves the dialog usable.
  return createPortal(
    <div className="dialog-backdrop">
      <div
        className="dialog merge-dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby="merge-title"
        aria-describedby="merge-body"
        ref={dialogRef}
        onKeyDown={onKeyDown}
      >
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
    </div>,
    document.body,
  );
}
