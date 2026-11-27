import { useMemo } from "react";
import { Link, useLocation } from "react-router";
import { useTranslation } from "react-i18next";
import { loadContent } from "../../content/load";
import { useLearning } from "../../local/LearningProvider";
import { statusOf } from "../../learning/engine";
import { isWeak } from "../../learning/select";
import { displayStreak, masteryCounts } from "../../learning/stats";
import { addDays } from "../../learning/day";
import type { Status } from "../../learning/types";
import { encodeConfig } from "../../games/session";
import { previewFlag } from "../../preview";
import { StatusGlyph } from "../../ui/StatusGlyph";
import { Skeleton } from "../../ui/Skeleton";

const content = loadContent();
const ORDER: Status[] = ["mastered", "familiar", "learning", "new"];
const RANK: Record<Status, number> = { mastered: 0, familiar: 1, learning: 2, new: 3 };
const WEEKS = 18;

/** Heat level from a day's XP (0 = no practice). */
const level = (xp: number) => (xp <= 0 ? 0 : xp < 30 ? 1 : xp < 60 ? 2 : xp < 120 ? 3 : 4);

export function ProgressScreen() {
  const { t, i18n } = useTranslation();
  const snap = useLearning();
  const location = useLocation();
  const skeleton = previewFlag(location.search, "skeleton");
  const { state, today } = snap;
  const allIds = content.terms.map((x) => x.id);
  const counts = masteryCounts(state, allIds);
  const statusFor = (id: string): Status => (state.words[id] ? statusOf(state.words[id]!) : "new");

  const yard = useMemo(
    () =>
      [...content.terms].sort(
        (a, b) => RANK[statusFor(a.id)] - RANK[statusFor(b.id)] || (state.words[b.id]?.score ?? 0) - (state.words[a.id]?.score ?? 0),
      ),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [state.words],
  );

  // Heatmap: WEEKS columns ending with the current week (columns are weeks, rows are days).
  const start = addDays(today, -(WEEKS * 7 - 1));
  const cells = Array.from({ length: WEEKS * 7 }, (_, i) => {
    const day = addDays(start, i);
    return { day, xp: state.activity[day] ?? 0 };
  });

  const forecast = Array.from({ length: 7 }, (_, i) => {
    const day = addDays(today, i);
    const n = content.terms.filter((x) => {
      const due = state.words[x.id]?.due;
      return due != null && (i === 0 ? due <= day : due === day);
    }).length;
    return { day, n };
  });
  const maxDue = Math.max(1, ...forecast.map((f) => f.n));
  const weak = content.terms.filter((x) => isWeak(state.words[x.id]));
  const weakCfg = encodeConfig({ game: "choice", source: { kind: "weak" }, count: 10, choiceType: "mixed" });
  const lang = snap.translationLanguage;
  const dayName = (day: string, i: number) =>
    i === 0 ? t("progress.today") : new Intl.DateTimeFormat(i18n.language, { weekday: "short", timeZone: "UTC" }).format(new Date(`${day}T12:00:00Z`));

  return (
    <div>
      <div className="page-head">
        <div>
          <h1>{t("progress.title")}</h1>
          <p className="muted">{t("progress.subtitle")}</p>
        </div>
      </div>

      <section className="yard-section" aria-labelledby="yard-title">
        <div className="yard-copy">
          <h2 id="yard-title">{t("progress.yardTitle")}</h2>
          <p className="muted">{t("progress.yardBody")}</p>
          <ul className="yard-counts">
            {ORDER.map((s) =>
              skeleton ? (
                <li key={s}>
                  <Skeleton width={70} height={12} />
                  <Skeleton width={44} height={34} style={{ marginTop: 8 }} />
                </li>
              ) : (
                <li key={s} className="status" data-s={s}>
                  <StatusGlyph status={s} />
                  <span className="yc-label">{t(`status.${s}`)}</span>
                  <strong className="stencil">{counts[s]}</strong>
                </li>
              ),
            )}
          </ul>
        </div>
        <div className="yard" role="list" aria-label={t("progress.yardLabel")} aria-busy={skeleton || undefined}>
          {skeleton
            ? Array.from({ length: 80 }, (_, i) => <span key={i} className="skel" style={{ aspectRatio: "1.25", borderRadius: 5 }} />)
            : yard.map((term) => {
                const s = statusFor(term.id);
                const score = state.words[term.id]?.score ?? 0;
                return (
                  <Link
                    key={term.id}
                    className="box"
                    role="listitem"
                    data-s={s}
                    to={`/dictionary/${term.id}`}
                    title={`${term.term}: ${t(`status.${s}`)}, ${score}/100`}
                    aria-label={`${term.term}, ${t(`status.${s}`)}`}
                  >
                    <span style={{ height: `${score}%` }} />
                  </Link>
                );
              })}
        </div>
      </section>

      <section className="activity" aria-labelledby="act-title">
        <div className="section-head">
          <h2 id="act-title">{t("progress.activity")}</h2>
          <dl className="act-stats">
            <div>
              <dt>{t("progress.current")}</dt>
              <dd>
                <span className="stencil">{displayStreak(state, today)}</span> {t("progress.days", { count: displayStreak(state, today) }).replace(/^\d+\s*/, "")}
              </dd>
            </div>
            <div>
              <dt>{t("progress.best")}</dt>
              <dd>
                <span className="stencil">{state.streak.best}</span> {t("progress.days", { count: state.streak.best }).replace(/^\d+\s*/, "")}
              </dd>
            </div>
            <div>
              <dt>{t("progress.totalXp")}</dt>
              <dd>
                <span className="stencil">{state.xpTotal.toLocaleString("en")}</span>
              </dd>
            </div>
          </dl>
        </div>
        <div className="heat-wrap">
          <div className="heat" role="img" aria-label={t("progress.heatLabel")}>
            {cells.map((c) => (
              <i key={c.day} className={`l${level(c.xp)}`} title={`${c.day}: ${c.xp} XP`} />
            ))}
          </div>
        </div>
        <div className="heat-legend" aria-hidden="true">
          {t("progress.less")} <i className="l0" />
          <i className="l1" />
          <i className="l2" />
          <i className="l3" />
          <i className="l4" /> {t("progress.more")}
        </div>
      </section>

      <div className="progress-grid">
        <section aria-labelledby="topic-title">
          <div className="section-head">
            <h2 id="topic-title">{t("progress.byTopic")}</h2>
          </div>
          <table className="topic-table">
            <thead>
              <tr>
                <th scope="col">{t("progress.topic")}</th>
                <th scope="col" className="num">
                  {t("progress.terms")}
                </th>
                <th scope="col">{t("progress.mastery")}</th>
                <th scope="col" className="num">
                  {t("progress.mastered")}
                </th>
              </tr>
            </thead>
            <tbody>
              {content.topics.map((topic) => {
                const ids = content.terms.filter((x) => x.topic === topic.id).map((x) => x.id);
                const c = masteryCounts(state, ids);
                return (
                  <tr key={topic.id}>
                    <th scope="row">
                      <span className="tag" data-topic={topic.id}>
                        {topic.name[i18n.language] ?? topic.name.en}
                      </span>
                    </th>
                    <td className="num">{ids.length}</td>
                    <td>
                      <div className="mbar" role="img" aria-label={ORDER.map((s) => `${c[s]} ${t(`status.${s}`)}`).join(", ")}>
                        {ORDER.map((s) => (c[s] ? <span key={s} className={`m-${s}`} style={{ flex: c[s] }} /> : null))}
                      </div>
                    </td>
                    <td className="num">
                      <strong>{Math.round((c.mastered / ids.length) * 100)}%</strong>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </section>

        <section aria-labelledby="due-title">
          <div className="section-head">
            <h2 id="due-title">{t("progress.comingUp")}</h2>
          </div>
          {forecast.every((f) => f.n === 0) ? (
            <p className="muted">{t("progress.forecastEmpty")}</p>
          ) : (
          <div className="forecast" role="img" aria-label={`${t("progress.forecastLabel")}: ${forecast.map((f) => f.n).join(", ")}`}>
            {forecast.map((f, i) => (
              <div key={f.day} className={`fc${i === 0 ? " today" : ""}`}>
                <span className="fc-n">{f.n}</span>
                <span className="fc-bar" style={{ height: `${Math.round((f.n / maxDue) * 100)}%` }} />
                <span className="fc-d">{dayName(f.day, i)}</span>
              </div>
            ))}
          </div>
          )}
          <div className="weak">
            <p className="weak-head">
              <strong>{weak.length > 0 ? t("progress.weakTitle", { count: weak.length }) : t("progress.weakEmptyTitle")}</strong>
              <span className="muted">{t("progress.weakBody")}</span>
            </p>
            {weak.length === 0 ? (
              <p className="muted">{t("progress.weakNone")}</p>
            ) : (
              <>
                <ul className="weak-list">
                  {weak.slice(0, 5).map((x) => (
                    <li key={x.id}>
                      <Link to={`/dictionary/${x.id}`}>
                        <strong>{x.term}</strong>
                        {lang !== "none" && <span lang={lang}>{content.translation(lang, x.id)?.text}</span>}
                      </Link>
                    </li>
                  ))}
                </ul>
                <Link className="btn btn-block" to={`/play/choice?cfg=${weakCfg}`} viewTransition>
                  {t("progress.reviewWeak")}
                </Link>
              </>
            )}
          </div>
        </section>
      </div>
    </div>
  );
}
