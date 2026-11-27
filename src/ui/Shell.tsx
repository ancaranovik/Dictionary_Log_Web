import { Link, NavLink, Outlet } from "react-router";
import { useTranslation } from "react-i18next";
import { useLearning, useLearningStore } from "../local/LearningProvider";
import { displayStreak } from "../learning/stats";
import { LANGUAGES, isSelectable } from "../i18n/languages";
import { useAuth } from "../auth/AuthProvider";
import { BrandMark, Icon, type IconName } from "./Icon";
import { VerifyEmailBanner } from "./VerifyEmailBanner";

const NAV: { to: string; key: string; icon: IconName }[] = [
  { to: "/", key: "nav.home", icon: "home" },
  { to: "/dictionary", key: "nav.dictionary", icon: "book" },
  { to: "/practice", key: "nav.practice", icon: "target" },
  { to: "/progress", key: "nav.progress", icon: "chart" },
];

function NavLinks() {
  const { t } = useTranslation();
  return NAV.map((n) => (
    <NavLink key={n.to} to={n.to} end={n.to === "/"} aria-label={t(n.key)} viewTransition>
      <Icon name={n.icon} />
      <span>{t(n.key)}</span>
    </NavLink>
  ));
}

function Brand({ withSub }: { withSub: boolean }) {
  const { t } = useTranslation();
  return (
    <Link className="brand" to="/" aria-label={t("nav.brandHome")} viewTransition>
      <BrandMark />
      <span className="brand-text">
        <span className="brand-name">LGX</span>
        {withSub && <span className="brand-sub">Logistics Glossary</span>}
      </span>
    </Link>
  );
}

function useStats() {
  const snap = useLearning();
  return {
    streak: displayStreak(snap.state, snap.today),
    xpTotal: snap.state.xpTotal,
    xpToday: snap.days[snap.today]?.xp ?? 0,
    goal: snap.dailyGoalXp,
  };
}

function SidebarStats() {
  const { t } = useTranslation();
  const s = useStats();
  return (
    <div className="sidebar-foot">
      <div className="stat-inline">
        <Icon name="flame" className="flame" />
        <strong>{s.streak}</strong> {t("common.dayStreak")}
      </div>
      <div className="stat-inline">
        <Icon name="bolt" className="bolt" />
        <strong>{s.xpTotal.toLocaleString("en")}</strong> XP
      </div>
      <div className="goal">
        <div className="goal-head">
          <span>{t("common.dailyGoal")}</span>
          <span>{`${Math.min(s.xpToday, s.goal)} / ${s.goal} XP`}</span>
        </div>
        <div className="goal-track">
          <span style={{ transform: `scaleX(${Math.min(1, s.xpToday / s.goal)})` }} />
        </div>
      </div>
    </div>
  );
}

/** Up to two initials from the display name (or the email's local part). */
export function initials(name: string | null | undefined, email?: string | null): string {
  const source = (name?.trim() || email?.split("@")[0] || "").trim();
  const words = source.split(/[\s._-]+/).filter(Boolean);
  const letters = words.length > 1 ? [words[0], words[words.length - 1]] : words.slice(0, 1);
  return letters.map((w) => [...(w ?? "")][0] ?? "").join("").toLocaleUpperCase() || "?";
}

/** Identity entry: always visible, so guests can reach Settings and sign-in. */
function AccountRow() {
  const { t } = useTranslation();
  const { user } = useAuth();
  return (
    <NavLink className={({ isActive }) => `account${isActive ? " is-active" : ""}`} to="/settings" aria-label={t("nav.account")} viewTransition>
      {user ? (
        <span className="avatar" aria-hidden="true">
          {initials(user.displayName, user.email)}
        </span>
      ) : (
        <span className="avatar guest" aria-hidden="true">
          <Icon name="settings" size="sm" />
        </span>
      )}
      <span className="account-text">
        <strong>{user ? user.displayName || user.email : t("nav.guest")}</strong>
        <span>{t(user ? "nav.signedInSub" : "nav.guestSub")}</span>
      </span>
    </NavLink>
  );
}

function MobileStats() {
  const { t } = useTranslation();
  const s = useStats();
  const { user } = useAuth();
  return (
    <div className="mobile-stats">
      <span className="stat-inline" aria-label={`${s.streak} ${t("common.dayStreak")}`}>
        <Icon name="flame" className="flame" />
        <strong>{s.streak}</strong>
      </span>
      <span className="stat-inline" aria-label={`${s.xpTotal} XP`}>
        <Icon name="bolt" className="bolt" />
        <strong>{s.xpTotal.toLocaleString("en")}</strong>
      </span>
      <Link className={`avatar avatar-link${user ? "" : " guest"}`} to="/settings" aria-label={t("nav.account")} viewTransition>
        {user ? initials(user.displayName, user.email) : <Icon name="settings" size="sm" />}
      </Link>
    </div>
  );
}

/** First-run interface-language choice. Dismissing it keeps the detected language. */
function LanguagePrompt() {
  const { t } = useTranslation();
  const { uiLanguage, languageChosen } = useLearning();
  const store = useLearningStore();
  const { status } = useAuth();
  if (languageChosen) return null;
  const current = LANGUAGES.find((l) => l.code === uiLanguage)!;
  return (
    <section className="lang-prompt" aria-labelledby="lang-prompt-title">
      <div>
        <h2 id="lang-prompt-title">{t("langPrompt.title")}</h2>
        <p className="muted">{t("langPrompt.body")}</p>
        {status === "guest" && (
          <p className="lang-prompt-account">
            {t("langPrompt.haveAccount")} <Link to="/auth?mode=signin">{t("langPrompt.signIn")}</Link>
          </p>
        )}
      </div>
      <div className="lang-prompt-actions">
        {LANGUAGES.filter((l) => isSelectable(l.code, "ui")).map((l) => (
          <button
            key={l.code}
            type="button"
            className={`btn ${l.code === uiLanguage ? "" : "btn-secondary"}`}
            lang={l.code}
            onClick={() => void store.setPrefs({ uiLanguage: l.code as "en" | "vi", languageChosen: true })}
          >
            {l.code === uiLanguage ? t("langPrompt.keep", { lang: current.native }) : l.native}
          </button>
        ))}
      </div>
    </section>
  );
}

/** App chrome for browsing screens: sidebar on desktop, icon rail on tablet, top bar + bottom nav on mobile. */
export function Shell() {
  const { t } = useTranslation();
  return (
    <>
      <div className="app">
        <aside className="sidebar">
          <Brand withSub />
          <nav className="nav" aria-label={t("nav.main")}>
            <NavLinks />
          </nav>
          <SidebarStats />
          <AccountRow />
        </aside>
        <div className="content">
          <header className="mobile-bar">
            <Brand withSub={false} />
            <MobileStats />
          </header>
          <main className="main" id="main">
            <VerifyEmailBanner />
            <LanguagePrompt />
            <Outlet />
          </main>
        </div>
      </div>
      <nav className="bottom-nav" aria-label={t("nav.main")}>
        <NavLinks />
      </nav>
    </>
  );
}
