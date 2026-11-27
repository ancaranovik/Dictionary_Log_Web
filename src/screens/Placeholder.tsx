import { useState } from "react";
import { Link } from "react-router";
import { useTranslation } from "react-i18next";
import { useAuth } from "../auth/AuthProvider";
import { signOut } from "../firebase/auth";

/* Temporary screen used until the real screen lands in Milestone 4/5. */
export function Placeholder({ title }: { title: string }) {
  return (
    <div className="page-head">
      <h1>{title}</h1>
    </div>
  );
}

/**
 * Stand-in for Settings (Task 5.5) that keeps the account reachable: guests get sign-in links,
 * a signed-in learner sees who is signed in and can sign out.
 */
export function SettingsPlaceholder() {
  const { t } = useTranslation();
  const auth = useAuth();
  const [busy, setBusy] = useState(false);
  const signedIn = auth.status === "signed-in" && auth.user;
  return (
    <>
      <Placeholder title={t("nav.settings")} />
      <section className="account-bridge">
        {signedIn ? (
          <>
            <p>
              <strong>{t("account.signedInAs", { name: auth.user?.displayName || auth.user?.email || "" })}</strong>
            </p>
            <button
              className="btn btn-secondary"
              type="button"
              disabled={busy}
              onClick={() => {
                setBusy(true);
                void signOut().finally(() => setBusy(false));
              }}
            >
              {t("account.signOut")}
            </button>
          </>
        ) : (
          <>
            <div>
              <strong>{t("account.guestTitle")}</strong>
              <p className="muted">{t("account.guestBody")}</p>
            </div>
            <div className="account-bridge-actions">
              <Link className="btn" to="/auth?mode=signin">
                {t("nav.signIn")}
              </Link>
              <Link className="btn btn-secondary" to="/auth?mode=signup">
                {t("account.createAccount")}
              </Link>
            </div>
          </>
        )}
      </section>
    </>
  );
}
