import { useEffect, useRef, useState, type CSSProperties } from "react";
import { Link, Navigate, useLocation } from "react-router";
import { useTranslation } from "react-i18next";
import { loadContent } from "../../content/load";
import { useLearning } from "../../local/LearningProvider";
import { displayStreak } from "../../learning/stats";
import { encodeConfig, type SessionResult } from "../../games/session";
import { formatTime } from "../../games/matching/MatchingGame";
import { StatusChip } from "../../ui/StatusGlyph";
import { countUp } from "../../ui/motion";

const content = loadContent();

/** Inline the ship scene so its CSS animation (#ship) can be driven by the page. Static, same-origin asset. */
function ShipScene() {
  const [svg, setSvg] = useState("");
  const [sail, setSail] = useState(false);
  useEffect(() => {
    let alive = true;
    fetch(`${import.meta.env.BASE_URL}art/ship-departure.svg`)
      .then((r) => (r.ok ? r.text() : ""))
      .then((text) => {
        if (!alive) return;
        setSvg(text);
        requestAnimationFrame(() => setSail(true));
      })
      .catch(() => undefined);
    return () => {
      alive = false;
    };
  }, []);
  return <div className={`sum-art${sail ? " sail" : ""}`} aria-hidden="true" dangerouslySetInnerHTML={{ __html: svg }} />;
}

function Count({ value, prefix = "", suffix = "" }: { value: number; prefix?: string; suffix?: string }) {
  const ref = useRef<HTMLElement>(null);
  useEffect(() => {
    if (ref.current) countUp(ref.current, value, { prefix, suffix, duration: 900, delay: 450 });
  }, [value, prefix, suffix]);
  return (
    <dd className="stencil" ref={ref as never} data-value={0}>
      {`${prefix}0${suffix}`}
    </dd>
  );
}

export function SummaryScreen() {
  const { t, i18n } = useTranslation();
  const location = useLocation();
  const snap = useLearning();
  const result = (location.state as { result?: SessionResult } | null)?.result;
  if (!result) return <Navigate to="/practice" replace />;

  const cfg = result.config;
  const streak = displayStreak(snap.state, snap.today);
  const ups = result.moves.filter((m) => m.from !== m.to && m.delta > 0).length;
  const accuracy = result.answered ? Math.round((result.correct / result.answered) * 100) : 0;
  const sourceText =
    cfg.source.kind === "topic"
      ? t("source.topic", { topic: content.topics.find((x) => x.id === (cfg.source as { topic: string }).topic)?.name[i18n.language] })
      : t(`source.${cfg.source.kind}`);
  const isFlash = cfg.game === "flashcards";
  const isMatching = cfg.game === "matching";
  const lang = snap.translationLanguage;

  return (
    <div className="summary-screen">
      <main className="sum">
        <ShipScene />
        <div className="sum-head enter" style={{ "--i": 2 } as CSSProperties}>
          <p className="sum-kicker">{t("summary.kicker", { game: t(`practice.games.${cfg.game}`), source: sourceText })}</p>
          <h1 className="display sum-title">
            {isFlash ? t("summary.scoreFlash", { total: result.answered }) : t("summary.score", { correct: result.correct, total: result.answered })}
          </h1>
          <p className="sum-lede">
            {ups > 0 ? t("summary.ledeUp", { count: ups }) : t("summary.ledeNone")} {t("summary.streak", { count: streak })}
          </p>
        </div>

        <dl className="sum-stats enter" style={{ "--i": 4 } as CSSProperties}>
          <div>
            <dt>{t("summary.xp")}</dt>
            <Count value={result.xp} prefix="+" />
          </div>
          {isMatching && result.matchingTimeMs !== undefined ? (
            <div>
              <dt>{result.newBest ? t("summary.newBest") : t("summary.time")}</dt>
              <dd className="stencil">{formatTime(result.matchingTimeMs)}</dd>
            </div>
          ) : (
            <div>
              <dt>{t("summary.accuracy")}</dt>
              <Count value={accuracy} suffix="%" />
            </div>
          )}
          <div>
            <dt>{t("summary.bestCombo")}</dt>
            <Count value={result.bestCombo} prefix="×" />
          </div>
          <div>
            <dt>{t("summary.streakLabel")}</dt>
            <Count value={streak} />
          </div>
        </dl>

        <section className="moved enter" style={{ "--i": 6 } as CSSProperties} aria-labelledby="moved-title">
          <h2 id="moved-title">{t("summary.moved")}</h2>
          {result.moves.length === 0 ? (
            <p className="muted">{t("summary.noMoves")}</p>
          ) : (
            <ul className="moved-list">
              {result.moves.map((m, r) => {
                const term = content.byId[m.termId]!;
                const tr = lang === "none" ? undefined : content.translation(lang, m.termId)?.text;
                return (
                  <li key={m.termId} className="moved-row" style={{ "--r": r } as CSSProperties}>
                    <span className="moved-term">
                      <strong>{term.term}</strong>
                      {tr && <span lang={lang}>{tr}</span>}
                    </span>
                    <span className="moved-status">
                      {m.from === m.to ? (
                        <StatusChip status={m.to} />
                      ) : (
                        <>
                          <StatusChip status={m.from} />
                          <span className="arrow" aria-label={t("summary.to")}>
                            →
                          </span>
                          <StatusChip status={m.to} />
                        </>
                      )}
                    </span>
                    <span className={`delta ${m.delta > 0 ? "up" : "down"}`}>{`${m.delta > 0 ? "+" : "−"}${Math.abs(m.delta)}`}</span>
                  </li>
                );
              })}
            </ul>
          )}
        </section>

        {snap.syncStatus === "guest" && (
          <aside className="guest-prompt enter" style={{ "--i": 7 } as CSSProperties}>
            <div>
              <strong>{t("summary.guestTitle")}</strong>
              <p className="muted">{t("summary.guestBody")}</p>
            </div>
            <Link className="btn btn-secondary" to="/auth?mode=signup">
              {t("summary.guestCta")}
            </Link>
          </aside>
        )}

        <div className="sum-actions enter" style={{ "--i": 8 } as CSSProperties}>
          <Link className="btn btn-secondary btn-lg" to={`/play/${cfg.game}?cfg=${encodeConfig(cfg)}`} viewTransition>
            {t("summary.again")}
          </Link>
          <Link className="btn btn-lg" to="/practice" viewTransition>
            {t("summary.back")}
          </Link>
        </div>
      </main>
    </div>
  );
}
