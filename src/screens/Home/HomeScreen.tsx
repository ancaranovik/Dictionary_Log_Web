import { runtimeTimeZone } from "../../learning/day";
import { useEffect, useRef, useState, type CSSProperties, type FormEvent } from "react";
import { Link, useNavigate } from "react-router";
import { useTranslation } from "react-i18next";
import { loadContent } from "../../content/load";
import { useLearning } from "../../local/LearningProvider";
import { isDue } from "../../learning/select";
import { displayStreak, masteryCounts } from "../../learning/stats";
import type { Status } from "../../learning/types";
import { encodeConfig } from "../../games/session";
import { Icon } from "../../ui/Icon";
import { StatusChip } from "../../ui/StatusGlyph";

const content = loadContent();
const ORDER: Status[] = ["mastered", "familiar", "learning", "new"];

export function HomeScreen() {
  const { t, i18n } = useTranslation();
  const snap = useLearning();
  const navigate = useNavigate();
  const { state, today } = snap;
  const [q, setQ] = useState("");
  const searchRef = useRef<HTMLInputElement>(null);
  const due = content.terms.filter((x) => isDue(state.words[x.id], today)).length;
  const counts = masteryCounts(state, content.terms.map((x) => x.id));
  const lang = snap.translationLanguage;
  const smart = encodeConfig({ game: "choice", source: { kind: "smart" }, count: 10, choiceType: "mixed" });
  const fresh = encodeConfig({ game: "flashcards", source: { kind: "smart" }, count: 10, flashFront: "term" });
  const weakCfg = encodeConfig({ game: "choice", source: { kind: "weak" }, count: 10, choiceType: "mixed" });

  const missed = content.terms
    .filter((x) => state.words[x.id]?.recent.at(-1) === 0)
    .sort((a, b) => (state.words[b.id]?.lastSeen ?? 0) - (state.words[a.id]?.lastSeen ?? 0))
    .slice(0, 3);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const tag = (document.activeElement?.tagName ?? "").toUpperCase();
      if (e.key === "/" && !["INPUT", "SELECT", "TEXTAREA"].includes(tag)) {
        e.preventDefault();
        searchRef.current?.focus();
      }
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, []);

  const submit = (e: FormEvent) => {
    e.preventDefault();
    navigate(`/dictionary${q.trim() ? `?q=${encodeURIComponent(q.trim())}` : ""}`, { viewTransition: true });
  };
  const dateText = new Intl.DateTimeFormat(i18n.language === "en" ? "en-GB" : i18n.language, { weekday: "long", day: "numeric", month: "long", timeZone: runtimeTimeZone(snap.timeZone) }).format(new Date());

  return (
    <div>
      <div className="home-top">
        <form className="field home-search" role="search" onSubmit={submit}>
          <Icon name="search" />
          <label className="sr-only" htmlFor="home-q">
            {t("home.searchLabel")}
          </label>
          <input id="home-q" ref={searchRef} type="search" value={q} placeholder={t("home.searchPlaceholder")} autoComplete="off" onChange={(e) => setQ(e.target.value)} />
          <kbd>/</kbd>
        </form>
        <p className="eyebrow">{dateText}</p>
      </div>

      <section className="hero" aria-labelledby="hero-title">
        <div className="hero-copy">
          <h1 id="hero-title" className="display hero-title enter" style={{ "--i": 0 } as CSSProperties}>
            {due > 0 ? t("home.heroDue", { count: due }) : t("home.heroClear")}
          </h1>
          <p className="hero-lede enter" style={{ "--i": 1 } as CSSProperties}>
            {due > 0 ? t("home.ledeDue") : t("home.ledeClear")}
          </p>
          <div className="hero-actions enter" style={{ "--i": 2 } as CSSProperties}>
            {due > 0 ? (
              <Link className="btn btn-lg" to={`/play/choice?cfg=${smart}`} viewTransition>
                {t("home.startReview")}
              </Link>
            ) : (
              <Link className="btn btn-lg" to={`/play/flashcards?cfg=${fresh}`} viewTransition>
                {t("home.learnNew")}
              </Link>
            )}
            <Link className="btn btn-secondary btn-lg" to="/practice" viewTransition>
              {t("home.chooseGame")}
            </Link>
          </div>
          <dl className="hero-stats enter" style={{ "--i": 3 } as CSSProperties}>
            <div>
              <dt>{t("home.dayStreak")}</dt>
              <dd className="stencil">{displayStreak(state, today)}</dd>
            </div>
            <div>
              <dt>{t("home.xpToday")}</dt>
              <dd className="stencil">{snap.days[today]?.xp ?? 0}</dd>
            </div>
            <div>
              <dt>{t("home.mastered")}</dt>
              <dd>
                <span className="stencil">{counts.mastered}</span>
                <span className="of">/ {content.terms.length}</span>
              </dd>
            </div>
          </dl>
        </div>
        <div className="hero-art enter" style={{ "--i": 1 } as CSSProperties}>
          <img src={`${import.meta.env.BASE_URL}art/port-hero.svg`} alt="" width={620} height={520} />
        </div>
      </section>

      <div className="home-grid">
        <section aria-labelledby="topics-title">
          <div className="section-head">
            <h2 id="topics-title">{t("home.topics")}</h2>
            <div className="legend">
              {ORDER.map((s) => (
                <StatusChip key={s} status={s} />
              ))}
            </div>
          </div>
          <ul className="topic-list">
            {content.topics.map((topic) => {
              const ids = content.terms.filter((x) => x.topic === topic.id).map((x) => x.id);
              const c = masteryCounts(state, ids);
              const name = topic.name[i18n.language] ?? topic.name.en;
              return (
                <li key={topic.id} className="topic-row" style={{ "--tc": `var(--t-${topic.id})` } as CSSProperties}>
                  <span className="topic-swatch" aria-hidden="true" />
                  <div className="topic-name">
                    <strong>{name}</strong>
                    <span className="muted">{t("common.terms", { count: ids.length })}</span>
                  </div>
                  <div className="mbar topic-bar" role="img" aria-label={ORDER.map((s) => `${c[s]} ${t(`status.${s}`)}`).join(", ")}>
                    {ORDER.map((s) => (c[s] ? <span key={s} className={`m-${s}`} style={{ flex: c[s] }} /> : null))}
                  </div>
                  <span className="topic-pct">
                    <strong>{Math.round((c.mastered / ids.length) * 100)}%</strong> {t("home.pctLabel")}
                  </span>
                  <Link className="btn btn-ghost topic-go" to={`/practice?topic=${topic.id}`} aria-label={t("home.practiseTopic", { topic: name })} viewTransition>
                    {t("home.practise")}
                  </Link>
                </li>
              );
            })}
          </ul>
        </section>

        <section className="missed" aria-labelledby="missed-title">
          <div className="section-head">
            <h2 id="missed-title">{t("home.missed")}</h2>
          </div>
          {missed.length === 0 ? (
            <p className="muted">{t("home.noMissed")}</p>
          ) : (
            <>
              <ul className="missed-list">
                {missed.map((x) => {
                  const other = content.pairOf[x.id]?.[0];
                  return (
                    <li key={x.id}>
                      <Link className="missed-item" to={`/dictionary/${x.id}`} viewTransition>
                        <span className="missed-term">
                          <strong>{x.term}</strong> <span className="ipa">{x.ipa}</span>
                        </span>
                        {lang !== "none" && (
                          <span className="missed-vn" lang={lang}>
                            {content.translation(lang, x.id)?.text}
                          </span>
                        )}
                        {other && (
                          <span className="missed-pair">
                            <Icon name="alert" size="sm" /> {t("home.mixedWith", { term: content.byId[other]!.term })}
                          </span>
                        )}
                      </Link>
                    </li>
                  );
                })}
              </ul>
              <Link className="btn btn-secondary btn-block" to={`/play/choice?cfg=${weakCfg}`} viewTransition>
                {t("home.reviewWeak")}
              </Link>
            </>
          )}
        </section>
      </div>
    </div>
  );
}
