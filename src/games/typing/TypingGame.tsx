import { useCallback, useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import type { SessionConfig } from "../session";
import { content, useGame } from "../useGame";
import { judge, letterPattern } from "./normalize";
import { PlayLayout, type SegmentState } from "../../ui/PlayLayout";
import { Icon } from "../../ui/Icon";
import { burst, countUp, flyTo, pulse } from "../../ui/motion";

type Outcome = "first-try" | "after-fix" | "after-hint" | "wrong";

export function TypingGame({ cfg }: { cfg: SessionConfig }) {
  const { t } = useTranslation();
  const game = useGame(cfg);
  const { session, lang } = game;
  const words = session.words;
  const [index, setIndex] = useState(0);
  const [text, setText] = useState("");
  const [hintLevel, setHintLevel] = useState(0);
  const [almost, setAlmost] = useState(false);
  const [error, setError] = useState("");
  const [answered, setAnswered] = useState<null | { outcome: Outcome; typed: string; xp: number }>(null);
  const [results, setResults] = useState<boolean[]>([]);
  const [combo, setCombo] = useState(0);
  const [xp, setXp] = useState(0);
  const [busy, setBusy] = useState(false);
  const xpRef = useRef<HTMLElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const fieldRef = useRef<HTMLDivElement>(null);

  const term = content.byId[words[index]!]!;
  const meaning = lang === "none" ? undefined : content.translation(lang, term.id)?.text;
  // Hint tiers: Vietnamese meaning → first letter → letter count (the meaning tier is skipped without a translation).
  const tiers: ("meaning" | "first" | "count")[] = meaning ? ["meaning", "first", "count"] : ["first", "count"];

  const finishQuestion = useCallback(
    async (outcome: Outcome, typed: string) => {
      setBusy(true);
      const res = await session.answer(term.id, { game: "typing", outcome });
      setBusy(false);
      setAnswered({ outcome, typed, xp: res.xp });
      setResults((r) => [...r, outcome !== "wrong"]);
      setCombo(session.combo);
      if (res.xp > 0 && fieldRef.current && xpRef.current) {
        void flyTo(fieldRef.current, xpRef.current, `+${res.xp}`).then(() => {
          if (xpRef.current) {
            countUp(xpRef.current, session.xp, { duration: 450 });
            pulse(xpRef.current.parentElement!);
          }
          setXp(session.xp);
        });
        if (session.combo >= 3) {
          const el = document.querySelector(".combo");
          if (el) setTimeout(() => burst(el), 120);
        }
      }
    },
    [session, term.id],
  );

  const check = useCallback(() => {
    if (answered || busy) return;
    if (!text.trim()) {
      setError(t("typing.typeFirst"));
      return;
    }
    const verdict = judge(text, term.term);
    if (verdict === "correct") {
      void finishQuestion(hintLevel > 0 ? "after-hint" : almost ? "after-fix" : "first-try", text);
    } else if (verdict === "almost" && !almost) {
      setAlmost(true);
      inputRef.current?.focus();
      inputRef.current?.select();
    } else {
      void finishQuestion("wrong", text);
    }
  }, [answered, busy, text, term.term, hintLevel, almost, finishQuestion, t]);

  const next = useCallback(async () => {
    if (!answered) return;
    if (index >= words.length - 1) {
      await game.end();
      return;
    }
    setIndex((i) => i + 1);
    setText("");
    setHintLevel(0);
    setAlmost(false);
    setError("");
    setAnswered(null);
    requestAnimationFrame(() => inputRef.current?.focus());
  }, [answered, index, words.length, game]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Enter") {
        e.preventDefault();
        void (answered ? next() : check());
      }
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [answered, check, next]);

  const segments: SegmentState[] = words.map((_, i) => (i < results.length ? (results[i] ? "ok" : "bad") : i === index ? "now" : "todo"));
  const foot = answered ? (answered.outcome === "wrong" ? "wrong" : "correct") : "idle";
  const last = index >= words.length - 1;
  const shownTiers = tiers.slice(0, hintLevel);
  const titleFor = (o: Outcome) => (o === "after-fix" ? t("typing.withFix") : o === "after-hint" ? t("typing.withHint") : t("typing.correct"));

  return (
    <PlayLayout
      ref={xpRef}
      segments={segments}
      combo={combo}
      xp={xp}
      footer={
        <footer className="play-foot" data-state={foot}>
          <div className="foot-inner">
            {answered && (
              <div className="feedback" aria-live="assertive">
                <span className="fb-badge">
                  <Icon name={answered.outcome === "wrong" ? "x" : "check"} />
                </span>
                <div className="fb-text">
                  <p className="fb-title">{answered.outcome === "wrong" ? t("typing.answerWas", { term: term.term }) : titleFor(answered.outcome)}</p>
                  <p className="fb-line">
                    <strong>{term.term}</strong> <span className="ipa">{term.ipa}</span>
                  </p>
                  {meaning && (
                    <p className="fb-line" lang={lang}>
                      {meaning}
                    </p>
                  )}
                  {answered.outcome === "wrong" && answered.typed.trim() && <p className="fb-line fb-vs">{t("typing.youTyped", { text: answered.typed.trim() })}</p>}
                </div>
                {answered.xp > 0 && <p className="fb-xp">{t("choice.xpGain", { count: answered.xp })}</p>}
              </div>
            )}
            <div className="foot-actions">
              {!answered && (
                <button className="btn btn-ghost foot-skip" type="button" disabled={busy} onClick={() => void finishQuestion("wrong", "")}>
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
        <p className="q-type">{t("typing.prompt")}</p>
        <div className="q-prompt">
          <p className="prompt-def">{term.en}</p>
        </div>
        <div className={`field typing-field${almost && !answered ? " is-almost" : ""}`} ref={fieldRef}>
          <label className="sr-only" htmlFor="typing-input">
            {t("typing.answer")}
          </label>
          <input
            id="typing-input"
            ref={inputRef}
            autoFocus
            autoComplete="off"
            autoCapitalize="off"
            autoCorrect="off"
            spellCheck={false}
            placeholder={t("typing.placeholder")}
            value={text}
            disabled={!!answered}
            aria-describedby="typing-msg"
            onChange={(e) => {
              setText(e.target.value);
              setError("");
            }}
          />
        </div>
        {!answered && (
          <div className="typing-tools">
            <button className="btn btn-ghost" type="button" disabled={hintLevel >= tiers.length} onClick={() => setHintLevel((h) => Math.min(h + 1, tiers.length))}>
              <Icon name="sparkle" size="sm" /> {t("typing.hintsLeft", { count: tiers.length - hintLevel })}
            </button>
          </div>
        )}
        {shownTiers.length > 0 && (
          <ul className="hints" aria-live="polite">
            {shownTiers.map((tier) => (
              <li key={tier}>
                <Icon name="sparkle" size="sm" />
                <span lang={tier === "meaning" ? lang : undefined}>
                  {tier === "meaning"
                    ? t("typing.hintMeaning", { meaning })
                    : tier === "first"
                      ? t("typing.hintFirst", { letter: term.term[0] })
                      : t("typing.hintCount", { pattern: letterPattern(term.term, 1), count: term.term.replace(/\s/g, "").length })}
                </span>
              </li>
            ))}
          </ul>
        )}
        <p id="typing-msg" className={almost && !answered ? "almost-note" : "q-error"} role="alert">
          {almost && !answered ? t("typing.almost") : error}
        </p>
      </div>
    </PlayLayout>
  );
}
