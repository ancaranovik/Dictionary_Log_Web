import { useCallback, useState } from "react";
import { Link, useNavigate } from "react-router";
import { useTranslation } from "react-i18next";
import { useAuth } from "../../auth/AuthProvider";
import { MAX_DISPLAY_NAME, signOut, updateDisplayName } from "../../firebase/auth";
import { useLearning } from "../../local/LearningProvider";
import type { Prefs, TranslationLanguage, UiLanguage } from "../../local/store";
import { SCORING } from "../../learning/scoring.config";
import { initials } from "../../ui/Shell";
import { showToast } from "../../ui/Toast";
import { DataSection } from "./DataSection";
import { DeleteAccountDialog } from "./DeleteAccountDialog";
import { TimeZoneSection } from "./TimeZoneSection";
import { TimeZoneLockedError, TimeZoneOfflineError, useSettingsSaver } from "./useSettingsSaver";

/** Port of mockups/settings.html: profile, daily goal, languages, time zone, data, account. */
export function SettingsScreen() {
  const { t } = useTranslation();
  const snap = useLearning();
  const auth = useAuth();
  const navigate = useNavigate();
  const { save, changeTimeZone, profile, account, loading, loadError, retry } = useSettingsSaver();
  const user = auth.status === "signed-in" ? auth.user : null;
  const owner = user?.uid ?? "guest";

  // The name last saved here wins until the profile is read again.
  const [lastSavedName, setLastSavedName] = useState<string | null>(null);
  const savedName = lastSavedName ?? profile?.displayName ?? user?.displayName ?? "";
  // null while not editing: the field shows the saved name.
  const [draft, setDraft] = useState<string | null>(null);
  const name = draft ?? savedName;

  const [deleting, setDeleting] = useState(false);
  const [signingOut, setSigningOut] = useState(false);

  const run = useCallback(
    async (patch: Partial<Prefs>, message: string, opts: { displayName?: string } = {}) => {
      try {
        const res = await save(patch, opts);
        showToast(res === "pending" ? t("settings.savedOffline") : message);
      } catch (err) {
        console.warn("settings save failed", err);
        showToast(t("settings.saveFailed"));
      }
    },
    [save, t],
  );

  const [zoneBusy, setZoneBusy] = useState(false);
  const onZone = async (tz: string) => {
    setZoneBusy(true);
    try {
      await changeTimeZone(tz);
      showToast(t("settings.tz.saved"));
    } catch (err) {
      console.warn("time zone change failed", err);
      showToast(err instanceof TimeZoneLockedError ? t("settings.tz.rejected") : err instanceof TimeZoneOfflineError ? t("settings.tz.offline") : t("settings.saveFailed"));
    } finally {
      setZoneBusy(false);
    }
  };

  const saveName = async () => {
    if (draft === null) return;
    const next = draft.trim().slice(0, MAX_DISPLAY_NAME);
    if (!user || next === savedName) {
      setDraft(null);
      return;
    }
    try {
      setLastSavedName(next);
      const res = await save({}, { displayName: next });
      // The auth profile (sidebar name) follows; offline it fails and the profile doc still has it.
      void updateDisplayName(next).catch((err: unknown) => console.warn("auth display name update failed", err));
      showToast(res === "pending" ? t("settings.savedOffline") : t("settings.saved"));
    } catch (err) {
      console.warn("display name save failed", err);
      showToast(t("settings.saveFailed"));
    } finally {
      setDraft(null);
    }
  };

  const goals = SCORING.dailyGoalOptions as readonly number[];
  const google = !!user && user.providers.includes("google.com") && !user.providers.includes("password");

  return (
    <>
      <div className="page-head">
        <div>
          <h1>{t("settings.title")}</h1>
          <p className="muted">{account ? t("settings.lede") : t("settings.ledeLocal")}</p>
        </div>
      </div>

      <div className="settings">
        {user && (
          <section className="set-section" aria-labelledby="h-profile">
            <header>
              <h2 id="h-profile">{t("settings.profile.title")}</h2>
              <p>{t("settings.profile.lede")}</p>
            </header>
            <div className="set-body">
              <div className="profile">
                <span className="avatar" aria-hidden="true">
                  {initials(name, user.email)}
                </span>
                <div>
                  <strong>{name || user.email}</strong>
                  <span className="muted">{user.email}</span>
                </div>
              </div>
              <div className="form-field">
                <label htmlFor="name">{t("settings.profile.name")}</label>
                <input
                  className="input"
                  id="name"
                  autoComplete="name"
                  maxLength={MAX_DISPLAY_NAME}
                  value={name}
                  onChange={(e) => setDraft(e.target.value)}
                  onBlur={() => void saveName()}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") void saveName();
                  }}
                />
              </div>
            </div>
          </section>
        )}

        <section className="set-section" aria-labelledby="h-goal">
          <header>
            <h2 id="h-goal">{t("settings.goal.title")}</h2>
            <p>{t("settings.goal.lede")}</p>
          </header>
          <div className="set-body">
            <div className="seg" role="group" aria-label={t("settings.goal.title")}>
              {goals.map((xp) => (
                <button
                  key={xp}
                  type="button"
                  aria-pressed={snap.dailyGoalXp === xp}
                  onClick={() => {
                    if (snap.dailyGoalXp !== xp) void run({ dailyGoalXp: xp }, t("settings.goal.saved", { xp }));
                  }}
                >
                  {`${xp} XP`}
                </button>
              ))}
            </div>
          </div>
        </section>

        <section className="set-section" aria-labelledby="h-lang">
          <header>
            <h2 id="h-lang">{t("settings.lang.title")}</h2>
            <p>{t("settings.lang.lede")}</p>
          </header>
          <div className="set-body">
            <div className="form-field">
              <label htmlFor="ui-lang">{t("settings.lang.ui")}</label>
              <select
                className="input"
                id="ui-lang"
                value={snap.uiLanguage}
                onChange={(e) => void run({ uiLanguage: e.target.value as UiLanguage, languageChosen: true }, t("settings.saved", { lng: e.target.value }))}
              >
                <option value="en">English</option>
                <option value="vi">Tiếng Việt</option>
              </select>
            </div>
            <div className="form-field">
              <label htmlFor="tr-lang">{t("settings.lang.tr")}</label>
              <select
                className="input"
                id="tr-lang"
                value={snap.translationLanguage}
                aria-describedby="tr-help"
                onChange={(e) => void run({ translationLanguage: e.target.value as TranslationLanguage }, t("settings.saved"))}
              >
                <option value="vi">{t("settings.lang.trVi")}</option>
                <option value="none">{t("settings.lang.trNone")}</option>
              </select>
              <p className="field-help" id="tr-help">
                {t("settings.lang.soon")}
              </p>
            </div>
          </div>
        </section>

        <TimeZoneSection
          timeZone={snap.timeZone}
          uiLanguage={snap.uiLanguage}
          changedAt={account ? (profile?.timezoneChangedAt ?? null) : null}
          loading={loading || zoneBusy}
          loadError={loadError}
          onRetry={retry}
          onChange={(tz) => void onZone(tz)}
        />

        <DataSection owner={owner} synced={account} />

        <section className="set-section" aria-labelledby="h-acct">
          <header>
            <h2 id="h-acct">{t("settings.account.title")}</h2>
            <p>{user ? t("settings.account.signedInAs", { email: user.email ?? user.displayName ?? "" }) : t("settings.account.guest")}</p>
          </header>
          <div className="set-body">
            {user ? (
              <>
                <div className="danger-row">
                  <span>{t("settings.account.signOutText")}</span>
                  <button
                    className="btn btn-secondary"
                    type="button"
                    disabled={signingOut}
                    onClick={() => {
                      setSigningOut(true);
                      void signOut().finally(() => setSigningOut(false));
                    }}
                  >
                    {t("account.signOut")}
                  </button>
                </div>
                <div className="danger-row">
                  <span>{t("settings.account.deleteText")}</span>
                  <button className="btn btn-danger" type="button" onClick={() => setDeleting(true)}>
                    {t("settings.account.delete")}
                  </button>
                </div>
              </>
            ) : (
              <div className="danger-row">
                <span>{t("account.guestBody")}</span>
                <span className="account-bridge-actions">
                  <Link className="btn" to="/auth?mode=signin">
                    {t("nav.signIn")}
                  </Link>
                  <Link className="btn btn-secondary" to="/auth?mode=signup">
                    {t("account.createAccount")}
                  </Link>
                </span>
              </div>
            )}
          </div>
        </section>
      </div>

      {deleting && (
        <DeleteAccountDialog
          google={google}
          onClose={() => setDeleting(false)}
          onDeleted={() => {
            setDeleting(false);
            showToast(t("settings.delete.done"));
            void navigate("/");
          }}
        />
      )}
    </>
  );
}
