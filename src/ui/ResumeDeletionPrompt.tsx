import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useNavigate } from "react-router";
import { useTranslation } from "react-i18next";
import { useAuth } from "../auth/AuthProvider";
import { AuthError, authErrorKey, signOut } from "../firebase/auth";
import { useSession } from "../session/SessionProvider";
import { showToast } from "./Toast";
import { useModal } from "./useModal";

type Phase = "working" | "needs-auth" | "error";

/**
 * An account deletion started on this browser and was interrupted (tab closed, offline). At the next
 * start, signed in as that account, it is finished before anything syncs. Deleting the auth user may
 * need a fresh sign-in: then the learner confirms with the password (or Google). No Escape: the
 * account is half-deleted, so the only ways out are finishing or signing out (it asks again later).
 */
export function ResumeDeletionPrompt() {
  const { t } = useTranslation();
  const auth = useAuth();
  const session = useSession();
  const navigate = useNavigate();
  const dialog = useRef<HTMLDivElement>(null);
  const first = useRef<HTMLButtonElement>(null);
  const passwordRef = useRef<HTMLInputElement>(null);
  const [phase, setPhase] = useState<Phase>("working");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  // While working the buttons are disabled: the dialog itself holds focus (never a disabled button).
  const onKeyDown = useModal(dialog, dialog);
  const providers = auth.user?.providers ?? [];
  const google = providers.includes("google.com") && !providers.includes("password");

  const attempt = async (opts: { password?: string; reauth?: boolean } = {}) => {
    setPhase("working");
    setError(null);
    try {
      await session.resumeDeletion(opts);
      showToast(t("settings.delete.done"));
      void navigate("/");
    } catch (err) {
      console.warn("finishing the account deletion failed", err);
      if (err instanceof AuthError && err.code === "requires-recent-login") {
        setPhase("needs-auth");
        return;
      }
      setPhase(opts.password !== undefined || opts.reauth ? "needs-auth" : "error");
      setError(err instanceof AuthError ? t(err.code === "network" ? "settings.delete.offline" : authErrorKey(err.code)) : t("settings.delete.failed"));
    }
  };

  const started = useRef(false);
  useEffect(() => {
    if (started.current) return;
    started.current = true;
    void attempt();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (phase === "needs-auth") (passwordRef.current ?? first.current)?.focus();
    if (phase === "error") first.current?.focus(); // "Try again"
  }, [phase]);

  const finish = () => {
    if (phase === "error") return void attempt();
    if (google) return void attempt({ reauth: true });
    if (!password) {
      setError(t("auth.errors.password-required"));
      return;
    }
    void attempt({ password });
  };

  return createPortal(
    <div className="dialog-backdrop">
      <div className="dialog" role="alertdialog" aria-modal="true" aria-labelledby="resume-t" aria-describedby="resume-d" aria-busy={phase === "working"} tabIndex={-1} ref={dialog} onKeyDown={onKeyDown}>
        <h2 id="resume-t">{t("settings.resume.title")}</h2>
        <p id="resume-d">{t("settings.resume.body")}</p>
        {phase === "needs-auth" && !google && (
          <div className="form-field">
            <label htmlFor="resume-password">{t("settings.delete.password")}</label>
            <input
              className="input"
              id="resume-password"
              type="password"
              ref={passwordRef}
              autoComplete="current-password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") finish();
              }}
            />
            <p className="field-help">{t("settings.resume.needsAuth")}</p>
          </div>
        )}
        {phase === "needs-auth" && google && <p className="field-help">{t("settings.resume.needsAuth")}</p>}
        {error && (
          <p className="field-error" role="alert">
            {error}
          </p>
        )}
        <div className="dialog-actions">
          <button className="btn btn-secondary" type="button" disabled={phase === "working"} onClick={() => void signOut()}>
            {t("account.signOut")}
          </button>
          <button className="btn btn-danger" type="button" ref={first} disabled={phase === "working"} aria-busy={phase === "working"} onClick={finish}>
            {phase === "working" ? t("settings.resume.working") : phase === "error" ? t("settings.resume.retry") : t("settings.resume.finish")}
          </button>
        </div>
      </div>
    </div>,
    document.body,
  );
}
