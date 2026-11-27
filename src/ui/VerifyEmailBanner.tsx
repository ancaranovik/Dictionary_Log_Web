import { useState } from "react";
import { useTranslation } from "react-i18next";
import { useAuth } from "../auth/AuthProvider";
import { AuthError, authErrorKey, resendVerification } from "../firebase/auth";
import { useSession } from "../session/SessionProvider";
import { Icon } from "./Icon";

/** Signed in with an unverified email: nothing syncs until the learner opens the link. */
export function VerifyEmailBanner() {
  const { t } = useTranslation();
  const auth = useAuth();
  const session = useSession();
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<string | null>(null);

  if (auth.status !== "signed-in" || auth.verified) return null;

  const check = async () => {
    setBusy(true);
    setNote(null);
    try {
      if (!(await session.checkVerified())) setNote("verify.notYet");
    } catch (err) {
      setNote(authErrorKey(err instanceof AuthError ? err.code : "unknown"));
    } finally {
      setBusy(false);
    }
  };

  const resend = async () => {
    setNote(null);
    try {
      await resendVerification();
      setNote("verify.resent");
    } catch (err) {
      setNote(authErrorKey(err instanceof AuthError ? err.code : "unknown"));
    }
  };

  return (
    <section className="verify-banner" aria-labelledby="verify-title">
      <span className="verify-icon" aria-hidden="true">
        <Icon name="mail" />
      </span>
      <div className="verify-text">
        <h2 id="verify-title">{t("verify.title")}</h2>
        <p className="muted">{t("verify.body", { email: auth.user?.email ?? "" })}</p>
        <p className="verify-note" role="status">
          {note ? t(note) : ""}
        </p>
      </div>
      <div className="verify-actions">
        <button className="btn" type="button" disabled={busy} aria-busy={busy} onClick={() => void check()}>
          {t("verify.done")}
        </button>
        <button className="link-btn" type="button" onClick={() => void resend()}>
          {t("verify.resend")}
        </button>
      </div>
    </section>
  );
}
