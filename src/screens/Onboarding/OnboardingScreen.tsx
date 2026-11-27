import { useEffect, useMemo, useRef, useState } from "react";
import type { KeyboardEvent } from "react";
import { Navigate } from "react-router";
import { useTranslation } from "react-i18next";
import { useAuth } from "../../auth/AuthProvider";
import { useLearning } from "../../local/LearningProvider";
import type { TranslationLanguage, UiLanguage } from "../../local/store";
import { LANGUAGES } from "../../i18n/languages";
import { TZ_ALIASES, canonicalTimeZone } from "../../learning/day";
import { useSession } from "../../session/SessionProvider";
import { useBodyClass } from "../../ui/useBodyClass";

const GOALS = [
  { xp: 30, level: 1 },
  { xp: 60, level: 2 },
  { xp: 120, level: 3 },
  { xp: 200, level: 4 },
] as const;
const STEPS = 3;

const tzLabel = (z: string): string => (TZ_ALIASES[z] ?? z).replace(/_/g, " ");

function tzOffset(tz: string, at: Date): string {
  try {
    return new Intl.DateTimeFormat("en", { timeZone: tz, timeZoneName: "shortOffset" }).formatToParts(at).find((p) => p.type === "timeZoneName")?.value ?? "";
  } catch {
    return "";
  }
}

/** The browser's zone as an entry of `zones` (legacy aliases such as Edge's "Asia/Saigon" map to it). */
function detectZones(): { zones: string[]; detected: string } {
  const raw = new Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";
  const intl = Intl as unknown as { supportedValuesOf?: (k: string) => string[] };
  const zones = [...(intl.supportedValuesOf?.("timeZone") ?? [])];
  const detected = canonicalTimeZone(raw, zones);
  if (!zones.includes(detected)) zones.push(detected); // e.g. "UTC", which the list may omit
  return { zones, detected };
}

/** Roving selection for a radiogroup of buttons: arrows move and select. */
function radioKeys<T>(options: readonly T[], current: T, select: (v: T) => void, isEnabled: (v: T) => boolean = () => true) {
  return (e: KeyboardEvent<HTMLDivElement>) => {
    const dir = e.key === "ArrowRight" || e.key === "ArrowDown" ? 1 : e.key === "ArrowLeft" || e.key === "ArrowUp" ? -1 : 0;
    if (!dir) return;
    e.preventDefault();
    const enabled = options.filter(isEnabled);
    const i = enabled.indexOf(current);
    const next = enabled[(i + dir + enabled.length) % enabled.length];
    if (next === undefined) return;
    select(next);
    const btn = (e.currentTarget.querySelectorAll<HTMLButtonElement>('[role="radio"]'))[options.indexOf(next)];
    btn?.focus();
  };
}

/** Languages → time zone → daily goal, then writes the account profile (port of mockups/onboarding.html). */
export function OnboardingScreen() {
  const { t } = useTranslation();
  const auth = useAuth();
  const session = useSession();
  const snap = useLearning();
  useBodyClass("onb-page");

  const { zones, detected } = useMemo(() => detectZones(), []);
  const [step, setStep] = useState(0);
  const [dir, setDir] = useState(0);
  const [ui, setUi] = useState<UiLanguage>(snap.uiLanguage);
  const [tr, setTr] = useState<TranslationLanguage>("vi");
  const [tz, setTz] = useState(detected);
  const [goal, setGoal] = useState<number>(GOALS.some((g) => g.xp === snap.dailyGoalXp) ? snap.dailyGoalXp : 60);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const [now, setNow] = useState(() => new Date());
  const headings = useRef<(HTMLHeadingElement | null)[]>([]);
  const firstRender = useRef(true);

  useEffect(() => {
    const id = setInterval(() => setNow(new Date()), 15_000);
    return () => clearInterval(id);
  }, []);

  useEffect(() => {
    if (firstRender.current) {
      firstRender.current = false;
      return;
    }
    headings.current[step]?.focus({ preventScroll: true });
  }, [step]);

  if (auth.status !== "signed-in") return <Navigate to="/auth" replace />;
  if (!auth.verified || !session.needsOnboarding) return <Navigate to="/" replace />;

  const go = (next: number) => {
    setDir(next > step ? 1 : -1);
    setStep(next);
  };

  const finish = async () => {
    setBusy(true);
    setFailed(false);
    try {
      await session.completeOnboarding({ uiLanguage: ui, translationLanguage: tr, timeZone: TZ_ALIASES[tz] ?? tz, dailyGoalXp: goal });
    } catch (err) {
      console.warn("onboarding: profile write failed", err);
      setFailed(true);
      setBusy(false);
    }
  };

  const stepClass = (i: number) => `onb-step${i === step && dir ? (dir > 0 ? " in-next" : " in-prev") : ""}`;
  const uiCodes = LANGUAGES.map((l) => l.code);
  const trList = LANGUAGES.filter((l) => l.code !== "en");

  const langButtons = (group: "ui" | "tr") => {
    const list = group === "ui" ? LANGUAGES : trList;
    const current = group === "ui" ? ui : tr;
    return list.map((l) => {
      const ok = group === "ui" ? l.ui : l.translation;
      const on = current === l.code;
      return (
        <button
          key={l.code}
          type="button"
          className="choice"
          role="radio"
          aria-checked={on}
          aria-disabled={ok ? undefined : true}
          tabIndex={on ? 0 : -1}
          lang={l.code}
          onClick={() => {
            if (!ok) return;
            if (group === "ui") setUi(l.code as UiLanguage);
            else setTr(l.code as TranslationLanguage);
          }}
        >
          <strong>{l.native}</strong>
          <span>{ok ? l.english : <span className="soon">{t("onboarding.lang.soon", { lang: l.english })}</span>}</span>
        </button>
      );
    });
  };

  const clock = (() => {
    try {
      return {
        time: new Intl.DateTimeFormat("en-GB", { timeZone: tz, hour: "2-digit", minute: "2-digit" }).format(now),
        date: new Intl.DateTimeFormat(ui === "vi" ? "vi-VN" : "en-GB", { timeZone: tz, weekday: "long", day: "numeric", month: "long" }).format(now),
      };
    } catch {
      return { time: "", date: "" };
    }
  })();

  return (
    <div className="onb">
      <div className="onb-top">
        <img src={`${import.meta.env.BASE_URL}favicon.svg`} alt="" width={36} height={36} />
        <ol className="onb-steps" aria-label={t("onboarding.progress")}>
          {Array.from({ length: STEPS }, (_, i) => (
            <li key={i} className={i < step ? "done" : i === step ? "now" : ""}>
              <span />
            </li>
          ))}
        </ol>
        <span className="onb-count" aria-live="polite">
          {t("onboarding.step", { n: step + 1, total: STEPS })}
        </span>
      </div>

      <main className="onb-card" id="main">
        {step === 0 && (
          <section className={stepClass(0)} aria-labelledby="onb-s0">
            <h1 id="onb-s0" tabIndex={-1} ref={(el) => void (headings.current[0] = el)}>
              {t("onboarding.lang.title")}
            </h1>
            <p className="muted">{t("onboarding.lang.lede")}</p>
            <fieldset className="choice-group">
              <legend>{t("onboarding.lang.ui")}</legend>
              <div
                className="lang-grid"
                role="radiogroup"
                aria-label={t("onboarding.lang.ui")}
                onKeyDown={radioKeys(uiCodes, ui as string, (c) => setUi(c as UiLanguage), (c) => LANGUAGES.some((l) => l.code === c && l.ui))}
              >
                {langButtons("ui")}
              </div>
            </fieldset>
            <fieldset className="choice-group">
              <legend>{t("onboarding.lang.tr")}</legend>
              <p className="field-help">{t("onboarding.lang.trHelp")}</p>
              <div
                className="lang-grid"
                role="radiogroup"
                aria-label={t("onboarding.lang.tr")}
                onKeyDown={radioKeys(trList.map((l) => l.code), tr as string, (c) => setTr(c as TranslationLanguage), (c) => trList.some((l) => l.code === c && l.translation))}
              >
                {langButtons("tr")}
              </div>
            </fieldset>
          </section>
        )}

        {step === 1 && (
          <section className={stepClass(1)} aria-labelledby="onb-s1">
            <h1 id="onb-s1" tabIndex={-1} ref={(el) => void (headings.current[1] = el)}>
              {t("onboarding.tz.title")}
            </h1>
            <p className="muted">{t("onboarding.tz.lede")}</p>
            <div className="tz-now">
              <span className="tz-clock">{clock.time}</span>
              <span className="tz-meta">
                <strong data-testid="tz-name">{`${tzLabel(tz)} (${tzOffset(tz, now)})`}</strong>
                <span>{clock.date}</span>
                {tz === detected && <span className="detected">{t("onboarding.tz.detected")}</span>}
              </span>
            </div>
            <div className="form-field">
              <label htmlFor="tz">{t("onboarding.tz.label")}</label>
              <select className="input" id="tz" value={tz} onChange={(e) => setTz(e.target.value)}>
                {zones.map((z) => (
                  <option key={z} value={z}>{`${tzLabel(z)} (${tzOffset(z, now)})`}</option>
                ))}
              </select>
              <p className="field-help">{t("onboarding.tz.help")}</p>
            </div>
          </section>
        )}

        {step === 2 && (
          <section className={stepClass(2)} aria-labelledby="onb-s2">
            <h1 id="onb-s2" tabIndex={-1} ref={(el) => void (headings.current[2] = el)}>
              {t("onboarding.goal.title")}
            </h1>
            <p className="muted">{t("onboarding.goal.lede")}</p>
            <div
              className="goal-grid"
              role="radiogroup"
              aria-label={t("onboarding.goal.label")}
              onKeyDown={radioKeys(GOALS.map((g) => g.xp), goal as (typeof GOALS)[number]["xp"], (xp) => setGoal(xp))}
            >
              {GOALS.map((g) => (
                <button
                  key={g.xp}
                  type="button"
                  className="choice goal-choice"
                  role="radio"
                  aria-checked={goal === g.xp}
                  tabIndex={goal === g.xp ? 0 : -1}
                  onClick={() => setGoal(g.xp)}
                >
                  <span className="goal-bars" aria-hidden="true">
                    {[1, 2, 3, 4].map((i) => (
                      <i key={i} className={i <= g.level ? "on" : ""} style={{ height: `${6 + i * 5}px` }} />
                    ))}
                  </span>
                  <strong>{t(`onboarding.goal.g${g.xp}`)}</strong>
                  <span className="stencil">{`${g.xp} XP`}</span>
                  <span>{t(`onboarding.goal.n${g.xp}`)}</span>
                </button>
              ))}
            </div>
            {failed && (
              <p className="field-error" role="alert">
                {t("onboarding.failed")}
              </p>
            )}
          </section>
        )}

        <div className="onb-actions">
          <button className="btn btn-ghost" type="button" style={{ visibility: step === 0 ? "hidden" : "visible" }} onClick={() => go(step - 1)}>
            {t("onboarding.back")}
          </button>
          <button
            className="btn btn-lg"
            type="button"
            disabled={busy}
            aria-busy={busy}
            onClick={() => (step === STEPS - 1 ? void finish() : go(step + 1))}
          >
            {busy ? t("onboarding.saving") : step === STEPS - 1 ? t("onboarding.finish") : t("onboarding.next")}
          </button>
        </div>
      </main>
    </div>
  );
}
