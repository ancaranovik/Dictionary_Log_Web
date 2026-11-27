import { useEffect, useRef, useState } from "react";
import type { FormEvent, KeyboardEvent } from "react";
import { Link, Navigate, useSearchParams } from "react-router";
import { Trans, useTranslation } from "react-i18next";
import { useAuth } from "../../auth/AuthProvider";
import { AuthError, authErrorKey, resetPassword, signInEmail, signInGoogle, signUpEmail } from "../../firebase/auth";
import type { AuthErrorCode } from "../../firebase/auth";
import { Icon } from "../../ui/Icon";
import { useBodyClass } from "../../ui/useBodyClass";
import { passwordStrength, validateAuth } from "./validate";
import type { AuthField, AuthMode, AuthValues } from "./validate";

type Errors = Partial<Record<AuthField | "form", string>>;

const TABS = ["signin", "signup"] as const;

/** Server errors that belong next to a field; the rest show above the submit button. */
const FIELD_OF: Partial<Record<AuthErrorCode, AuthField>> = {
  "email-in-use": "email",
  "invalid-email": "email",
  "weak-password": "password",
};

function initialMode(param: string | null): AuthMode {
  return param === "signup" ? "signup" : "signin";
}

/** Sign in, create an account, or reset a password (port of mockups/auth.html). */
export function AuthScreen() {
  const { t } = useTranslation();
  const auth = useAuth();
  const [params, setParams] = useSearchParams();
  const [mode, setModeState] = useState<AuthMode>(() => initialMode(params.get("mode")));
  const [values, setValues] = useState<AuthValues>({ name: "", email: "", password: "" });
  const [errors, setErrors] = useState<Errors>({});
  const [reveal, setReveal] = useState(false);
  const [busy, setBusy] = useState(false);
  const [sentTo, setSentTo] = useState<string | null>(null);
  const refs = {
    name: useRef<HTMLInputElement>(null),
    email: useRef<HTMLInputElement>(null),
    password: useRef<HTMLInputElement>(null),
  };
  const tabRefs = useRef<Partial<Record<(typeof TABS)[number], HTMLButtonElement | null>>>({});
  useBodyClass("auth-page");

  // Focus the first invalid field after a failed submit.
  const [focusField, setFocusField] = useState<AuthField | null>(null);
  useEffect(() => {
    if (focusField) refs[focusField].current?.focus();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- refs are stable
  }, [focusField]);

  if (auth.status === "signed-in") return <Navigate to="/" replace />;

  const setMode = (m: AuthMode) => {
    setModeState(m);
    setErrors({});
    setSentTo(null);
    setFocusField(null);
    if (m !== "forgot") setParams({ mode: m }, { replace: true });
  };

  const change = (field: AuthField) => (e: { target: { value: string } }) => {
    setValues((v) => ({ ...v, [field]: e.target.value }));
    if (errors[field] || errors.form) setErrors((er) => ({ ...er, [field]: undefined, form: undefined }));
  };

  const showError = (err: unknown) => {
    const code: AuthErrorCode = err instanceof AuthError ? err.code : "unknown";
    const field = FIELD_OF[code];
    setErrors(field ? { [field]: authErrorKey(code) } : { form: authErrorKey(code) });
    if (field) setFocusField(field);
  };

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (busy) return;
    const found = validateAuth(mode, values);
    setErrors(found);
    const first = (["name", "email", "password"] as const).find((f) => found[f]);
    setFocusField(first ?? null);
    if (first) return;
    setBusy(true);
    try {
      if (mode === "signin") await signInEmail(values.email, values.password);
      else if (mode === "signup") await signUpEmail(values.name, values.email, values.password);
      else {
        await resetPassword(values.email);
        setSentTo(values.email.trim());
      }
      // Signing in changes the auth state; this screen then redirects home (or to onboarding).
    } catch (err) {
      showError(err);
    } finally {
      setBusy(false);
    }
  };

  const google = async () => {
    if (busy) return;
    setBusy(true);
    setErrors({});
    try {
      await signInGoogle();
    } catch (err) {
      showError(err);
    } finally {
      setBusy(false);
    }
  };

  const fieldProps = (field: AuthField) => ({
    id: field,
    name: field,
    ref: refs[field],
    value: values[field],
    onChange: change(field),
    "aria-invalid": errors[field] ? (true as const) : undefined,
    "aria-describedby": errors[field] ? `${field}-error` : undefined,
  });
  const fieldError = (field: AuthField) => (
    <p className="field-error" id={`${field}-error`}>
      {errors[field] ? t(errors[field]) : ""}
    </p>
  );

  // "Forgot password" belongs to the Sign in tab.
  const tab: (typeof TABS)[number] = mode === "signup" ? "signup" : "signin";
  const onTabKey = (e: KeyboardEvent<HTMLDivElement>) => {
    const i = TABS.indexOf(tab);
    const next = e.key === "ArrowRight" ? TABS[(i + 1) % TABS.length] : e.key === "ArrowLeft" ? TABS[(i - 1 + TABS.length) % TABS.length] : e.key === "Home" ? TABS[0] : e.key === "End" ? TABS[TABS.length - 1] : undefined;
    if (!next) return;
    e.preventDefault();
    setMode(next);
    tabRefs.current[next]?.focus();
  };

  const score = passwordStrength(values.password);
  const base = import.meta.env.BASE_URL;

  return (
    <div className="auth">
      <section className="auth-brand" aria-hidden="true">
        <Link className="auth-logo" to="/" tabIndex={-1}>
          <img src={`${base}favicon.svg`} alt="" width={40} height={40} />
          <span>LGX</span>
        </Link>
        <img className="auth-art" src={`${base}art/port-hero.svg`} alt="" width={504} height={470} />
        <p className="display auth-quote">{t("auth.brandQuote")}</p>
        <p className="auth-sub">{t("auth.brandSub")}</p>
      </section>

      <main className="auth-panel" id="main">
        <div className="auth-card swap">
          <div className="seg auth-tabs" role="tablist" aria-label={t("auth.tabs")} onKeyDown={onTabKey}>
            {TABS.map((m) => (
              <button
                key={m}
                type="button"
                role="tab"
                id={`auth-tab-${m}`}
                aria-selected={tab === m}
                aria-controls="auth-tabpanel"
                tabIndex={tab === m ? 0 : -1}
                ref={(el) => void (tabRefs.current[m] = el)}
                onClick={() => setMode(m)}
              >
                {t(`auth.${m}.tab`)}
              </button>
            ))}
          </div>

          <div role="tabpanel" id="auth-tabpanel" aria-labelledby={`auth-tab-${tab}`}>
            {sentTo === null ? (
              <form className="auth-form" key={mode} noValidate onSubmit={(e) => void submit(e)}>
                <h1 className="auth-title">{t(`auth.${mode}.title`)}</h1>
                <p className="muted">{t(`auth.${mode}.lede`)}</p>

                {mode === "signup" && (
                  <div className="form-field">
                    <label htmlFor="name">{t("auth.name")}</label>
                    <input className="input" autoComplete="name" placeholder={t("auth.namePlaceholder")} {...fieldProps("name")} />
                    {fieldError("name")}
                  </div>
                )}
                <div className="form-field">
                  <label htmlFor="email">{t("auth.email")}</label>
                  <input className="input" type="email" autoComplete="email" inputMode="email" placeholder={t("auth.emailPlaceholder")} {...fieldProps("email")} />
                  {fieldError("email")}
                </div>
                {mode !== "forgot" && (
                  <div className="form-field">
                    <div className="label-row">
                      <label htmlFor="password">{t("auth.password")}</label>
                      {mode === "signin" && (
                        <button className="link-btn" type="button" onClick={() => setMode("forgot")}>
                          {t("auth.forgot.link")}
                        </button>
                      )}
                    </div>
                    <div className="input-wrap">
                      <input
                        className="input"
                        type={reveal ? "text" : "password"}
                        autoComplete={mode === "signup" ? "new-password" : "current-password"}
                        placeholder={t("auth.passwordPlaceholder")}
                        {...fieldProps("password")}
                      />
                      <button
                        className="reveal"
                        type="button"
                        aria-label={t(reveal ? "auth.hidePassword" : "auth.showPassword")}
                        aria-pressed={reveal}
                        onClick={() => setReveal((r) => !r)}
                      >
                        <Icon name="eye" />
                      </button>
                    </div>
                    {mode === "signup" && (
                      <div className="strength" data-score={values.password ? score : ""} aria-live="polite">
                        <span className="strength-bar">
                          <i />
                          <i />
                          <i />
                        </span>
                        <span>{t(values.password ? `auth.strength.s${score}` : "auth.strength.empty")}</span>
                      </div>
                    )}
                    {fieldError("password")}
                  </div>
                )}

                {errors.form && (
                  <p className="field-error form-error" role="alert">
                    {t(errors.form)}
                  </p>
                )}

                <button className="btn btn-lg btn-block" type="submit" disabled={busy} aria-busy={busy}>
                  {busy ? t("auth.working") : t(`auth.${mode}.submit`)}
                </button>

                {mode !== "forgot" ? (
                  <>
                    <div className="or">
                      <span>{t("auth.or")}</span>
                    </div>
                    <button className="btn btn-secondary btn-lg btn-block" type="button" disabled={busy} onClick={() => void google()}>
                      <Icon name="globe" />
                      {t("auth.google")}
                    </button>
                  </>
                ) : (
                  <button className="link-btn back-link" type="button" onClick={() => setMode("signin")}>
                    {t("auth.forgot.back")}
                  </button>
                )}
              </form>
            ) : (
              <div className="sent" role="status">
                <span className="sent-icon" aria-hidden="true">
                  <Icon name="mail" size="lg" />
                </span>
                <h1 className="auth-title">{t("auth.sent.title")}</h1>
                <p className="muted">
                  <Trans i18nKey="auth.sent.body" values={{ email: sentTo }} components={[<span key="0" />, <strong key="1" />]} />
                </p>
                <button className="btn btn-secondary btn-block" type="button" onClick={() => setMode("signin")}>
                  {t("auth.sent.back")}
                </button>
              </div>
            )}
          </div>
        </div>
        <p className="auth-foot">
          {t("auth.footPrefix")} <Link to="/dictionary">{t("auth.footLink")}</Link> {t("auth.footSuffix")}
        </p>
      </main>
    </div>
  );
}
