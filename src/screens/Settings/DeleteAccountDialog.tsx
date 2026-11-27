import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useTranslation } from "react-i18next";
import { AuthError, authErrorKey } from "../../firebase/authErrors";
import { useSession } from "../../session/SessionProvider";
import { useModal } from "../../ui/useModal";

export const CONFIRM_WORD = "DELETE";

/**
 * Port of the mockup's delete dialog. The learner types DELETE and re-authenticates (password for an
 * email account; a Google pop-up otherwise). Modal like MergePrompt: the app is inert, Tab stays
 * inside, focus returns to the Delete button. Escape (or "Keep my account") closes it.
 */
export function DeleteAccountDialog({ google, onClose, onDeleted }: { google: boolean; onClose(): void; onDeleted(): void }) {
  const { t } = useTranslation();
  const session = useSession();
  const dialog = useRef<HTMLDivElement>(null);
  const confirmRef = useRef<HTMLInputElement>(null);
  const [word, setWord] = useState("");
  const [password, setPassword] = useState("");
  const [wordError, setWordError] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const onKeyDown = useModal(dialog, confirmRef, busy ? undefined : onClose);

  // Failed after the point of no return: the resume prompt (SessionGate) takes over.
  useEffect(() => {
    if (session.pendingDeletion) onClose();
  }, [session.pendingDeletion, onClose]);

  const submit = async () => {
    if (word.trim() !== CONFIRM_WORD) {
      setWordError(true);
      confirmRef.current?.focus();
      return;
    }
    if (!google && !password) {
      setError(t("auth.errors.password-required"));
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await session.deleteAccount(google ? undefined : password);
      onDeleted();
    } catch (err) {
      console.warn("account deletion failed", err);
      setError(err instanceof AuthError ? t(err.code === "network" ? "settings.delete.offline" : authErrorKey(err.code)) : t("settings.delete.failed"));
      setBusy(false);
    }
  };

  return createPortal(
    <div className="dialog-backdrop">
      <div
        className="dialog"
        role="alertdialog"
        aria-modal="true"
        aria-labelledby="dlg-t"
        aria-describedby="dlg-d"
        ref={dialog}
        onKeyDown={onKeyDown}
      >
        <h2 id="dlg-t">{t("settings.delete.title")}</h2>
        <p id="dlg-d">{t("settings.delete.body")}</p>
        <form
          className="auth-form"
          noValidate
          onSubmit={(e) => {
            e.preventDefault();
            void submit();
          }}
        >
          <div className="form-field">
            <label htmlFor="confirm">{t("settings.delete.confirmLabel", { word: CONFIRM_WORD })}</label>
            <input
              className="input"
              id="confirm"
              ref={confirmRef}
              autoComplete="off"
              autoCapitalize="characters"
              spellCheck={false}
              value={word}
              aria-invalid={wordError || undefined}
              aria-describedby={wordError ? "confirm-error" : undefined}
              onChange={(e) => {
                setWord(e.target.value);
                setWordError(false);
              }}
            />
            <p className="field-error" id="confirm-error">
              {wordError ? t("settings.delete.confirmError", { word: CONFIRM_WORD }) : ""}
            </p>
          </div>
          {google ? (
            <p className="field-help">{t("settings.delete.google")}</p>
          ) : (
            <div className="form-field">
              <label htmlFor="delete-password">{t("settings.delete.password")}</label>
              <input
                className="input"
                id="delete-password"
                type="password"
                autoComplete="current-password"
                value={password}
                onChange={(e) => {
                  setPassword(e.target.value);
                  setError(null);
                }}
              />
              <p className="field-help">{t("settings.delete.passwordHelp")}</p>
            </div>
          )}
          {error && (
            <p className="field-error" role="alert">
              {error}
            </p>
          )}
          <div className="dialog-actions">
            <button className="btn btn-secondary" type="button" disabled={busy} onClick={onClose}>
              {t("settings.delete.cancel")}
            </button>
            <button className="btn btn-danger" type="submit" disabled={busy} aria-busy={busy}>
              {busy ? t("settings.delete.working") : t("settings.delete.confirm")}
            </button>
          </div>
        </form>
      </div>
    </div>,
    document.body,
  );
}
