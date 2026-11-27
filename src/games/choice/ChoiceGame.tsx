import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { choiceOptions } from "../../learning/select";
import type { TermId } from "../../content/types";
import type { SessionConfig } from "../session";
import { content, useGame } from "../useGame";
import { PlayLayout, type SegmentState } from "../../ui/PlayLayout";
import { Icon } from "../../ui/Icon";
import { burst, countUp, flyTo, pulse } from "../../ui/motion";
import { speak } from "../../ui/speak";

type QType = "def-term" | "term-vn" | "term-def";
interface Question {
  termId: TermId;
  type: QType;
  options: TermId[];
}

/** Mixed mode rotates the three question types; term → meaning falls back to definition → term without a translation. */
function buildQuestions(words: TermId[], cfg: SessionConfig, lang: string): Question[] {
  const rotation: QType[] = ["def-term", "term-vn", "term-def"];
  return words.map((termId, i) => {
    let type: QType = cfg.choiceType && cfg.choiceType !== "mixed" ? cfg.choiceType : rotation[i % 3]!;
    if (type === "term-vn" && (lang === "none" || !content.translation(lang, termId))) type = "def-term";
    return { termId, type, options: choiceOptions(content, termId) };
  });
}

export function ChoiceGame({ cfg }: { cfg: SessionConfig }) {
  const { t } = useTranslation();
  const game = useGame(cfg);
  const { session, lang } = game;
  const questions = useMemo(() => buildQuestions(session.words, cfg, lang), [session.words, cfg, lang]);
  const [index, setIndex] = useState(0);
  const [picked, setPicked] = useState<TermId | null>(null);
  const [answered, setAnswered] = useState<null | { ok: boolean; xp: number; bonus: number }>(null);
  const [results, setResults] = useState<boolean[]>([]);
  const [error, setError] = useState("");
  const [combo, setCombo] = useState(0);
  const [xpShown, setXpShown] = useState(0);
  const [busy, setBusy] = useState(false);
  const xpRef = useRef<HTMLElement>(null);
  const optionsRef = useRef<HTMLDivElement>(null);

  const q = questions[index];
  const term = q ? content.byId[q.termId]! : undefined;
  const meaning = (id: TermId) => (lang === "none" ? undefined : content.translation(lang, id)?.text);
  const optionText = (id: TermId) => {
    const x = content.byId[id]!;
    if (!q) return "";
    if (q.type === "def-term") return x.term;
    if (q.type === "term-vn") return meaning(id) ?? x.en;
    return x.en;
  };

  const check = useCallback(async (skip = false) => {
    if (!q || answered || busy) return;
    if (!picked && !skip) {
      setError(t("choice.pickFirst"));
      return;
    }
    setBusy(true);
    const ok = !skip && picked === q.termId;
    const outcome = await session.answer(q.termId, { game: "choice", correct: ok });
    setBusy(false);
    const base = ok ? 10 : 0;
    setAnswered({ ok, xp: outcome.xp, bonus: Math.max(0, outcome.xp - base) });
    setResults((r) => [...r, ok]);
    setCombo(session.combo);
    if (ok && outcome.xp > 0) {
      const target = optionsRef.current?.querySelector(".opt.is-correct");
      if (target && xpRef.current) {
        void flyTo(target, xpRef.current, `+${outcome.xp}`).then(() => {
          if (xpRef.current) {
            countUp(xpRef.current, session.xp, { duration: 450 });
            pulse(xpRef.current.parentElement!);
          }
          setXpShown(session.xp);
        });
      } else setXpShown(session.xp);
      if (session.combo >= 3) {
        const el = document.querySelector(".combo");
        if (el) setTimeout(() => burst(el), 120);
      }
    }
  }, [q, answered, busy, picked, session, t]);

  const next = useCallback(async () => {
    if (!answered) return;
    if (index >= questions.length - 1) {
      await game.end();
      return;
    }
    setIndex((i) => i + 1);
    setPicked(null);
    setAnswered(null);
    setError("");
  }, [answered, index, questions.length, game]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!q) return;
      const n = Number(e.key);
      if (n >= 1 && n <= 4 && !answered) {
        setPicked(q.options[n - 1] ?? null);
        setError("");
      }
      if (e.key === "Enter" && (document.activeElement?.tagName ?? "") !== "A") {
        e.preventDefault();
        void (answered ? next() : check());
      }
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [q, answered, check, next]);

  if (!q || !term) return null;

  const segments: SegmentState[] = questions.map((_, i) => (i < results.length ? (results[i] ? "ok" : "bad") : i === index ? "now" : "todo"));
  const pickedTerm = picked ? content.byId[picked] : undefined;
  const footState = answered ? (answered.ok ? "correct" : "wrong") : "idle";
  const last = index >= questions.length - 1;

  return (
    <PlayLayout
      ref={xpRef}
      segments={segments}
      combo={combo}
      xp={xpShown}
      footer={
        <footer className="play-foot" data-state={footState}>
          <div className="foot-inner">
            {answered && (
              <div className="feedback" aria-live="assertive">
                <span className="fb-badge">
                  <Icon name={answered.ok ? "check" : "x"} />
                </span>
                <div className="fb-text">
                  {answered.ok ? (
                    <>
                      <p className="fb-title">{t("choice.correct")}</p>
                      <p className="fb-line">
                        <strong>{term.term}</strong> <span className="ipa">{term.ipa}</span>
                      </p>
                      {meaning(term.id) && (
                        <p className="fb-line" lang={lang}>
                          {meaning(term.id)}
                        </p>
                      )}
                    </>
                  ) : (
                    <>
                      <p className="fb-title">{t("choice.notQuite", { term: term.term })}</p>
                      <p className="fb-line">
                        <span className="ipa">{term.ipa}</span> <span lang={lang}>{meaning(term.id) ?? term.en}</span>
                      </p>
                      {pickedTerm && (
                        <p className="fb-line fb-vs">{t("choice.youPicked", { term: pickedTerm.term, meaning: meaning(pickedTerm.id) ?? pickedTerm.en })}</p>
                      )}
                    </>
                  )}
                </div>
                {answered.ok && (
                  <p className="fb-xp">
                    {t("choice.xpGain", { count: answered.xp })}
                    {answered.bonus > 0 && <span>{t("choice.comboBonus", { count: answered.bonus })}</span>}
                  </p>
                )}
              </div>
            )}
            <div className="foot-actions">
              {!answered && (
                <button className="btn btn-ghost foot-skip" type="button" disabled={busy} onClick={() => void check(true)}>
                  {t("play.skip")}
                </button>
              )}
              <button className="btn btn-lg foot-main" type="button" disabled={busy} onClick={() => void (answered ? next() : check())}>
                {answered ? (last ? t("play.seeResults") : t("play.continue")) : t("play.check")}
              </button>
            </div>
          </div>
        </footer>
      }
    >
      <div className="q" key={index}>
        <p className="q-type" id="q-type">
          {t(`choice.type.${q.type}`)}
        </p>
        <div className="q-prompt">
          {q.type === "def-term" ? (
            <p className="prompt-def">{term.en}</p>
          ) : (
            <div className="prompt-term">
              <h1 className="display">{term.term}</h1>
              <span className="ipa">{term.ipa}</span>
              <button className="icon-btn" type="button" aria-label={t("common.play", { term: term.term })} onClick={() => speak(term.term)}>
                <Icon name="volume" />
              </button>
            </div>
          )}
        </div>
        <div className="options" ref={optionsRef} role="radiogroup" aria-labelledby="q-type" data-long={q.type === "term-def"}>
          {q.options.map((id, k) => {
            const cls = answered ? (id === q.termId ? "is-correct" : id === picked ? "is-wrong" : "is-dim") : "";
            return (
              <button
                key={id}
                type="button"
                role="radio"
                className={`opt ${cls}`}
                aria-checked={picked === id}
                disabled={!!answered}
                onClick={() => {
                  setPicked(id);
                  setError("");
                }}
              >
                <kbd>{k + 1}</kbd>
                <span className={q.type === "def-term" ? "opt-term" : undefined} lang={q.type === "term-vn" ? lang : undefined}>
                  {optionText(id)}
                </span>
                <span className="opt-mark" aria-hidden="true">
                  <svg viewBox="0 0 24 24">
                    <path d={id === q.termId ? "M6 12l4 4 8-8" : "M7 7l10 10M17 7L7 17"} />
                  </svg>
                </span>
              </button>
            );
          })}
        </div>
        <p className="q-error" role="alert">
          {error}
        </p>
      </div>
    </PlayLayout>
  );
}
