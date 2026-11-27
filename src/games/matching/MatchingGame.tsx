import { useCallback, useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import type { TermId } from "../../content/types";
import type { SessionConfig } from "../session";
import { content, useGame } from "../useGame";
import { attempt, createBoard, isComplete, type Board } from "./board";
import { PlayLayout, type SegmentState } from "../../ui/PlayLayout";
import { useLearning } from "../../local/LearningProvider";
import { countUp, flyTo, pulse } from "../../ui/motion";

export function formatTime(ms: number): string {
  const s = ms / 1000;
  const m = Math.floor(s / 60);
  const rest = s - m * 60;
  return m > 0 ? `${m}:${rest.toFixed(1).padStart(4, "0")}` : `${rest.toFixed(1)}s`;
}

/** Best times are kept per word source and board size. */
export function matchingKey(cfg: SessionConfig): string {
  const src = cfg.source.kind === "topic" ? `topic:${cfg.source.topic}` : cfg.source.kind;
  return `${src}:${cfg.matchingPairs ?? 6}`;
}

export function MatchingGame({ cfg }: { cfg: SessionConfig }) {
  const { t } = useTranslation();
  const pairs = cfg.matchingPairs ?? 6;
  const game = useGame(cfg, pairs);
  const { session, lang } = game;
  const snap = useLearning();
  const key = matchingKey(cfg);
  const best = snap.state.matchingBest[key];
  const [board, setBoard] = useState<Board>(() => createBoard(session.words));
  const [left, setLeft] = useState<TermId | null>(null);
  const [shake, setShake] = useState<TermId | null>(null);
  const [flash, setFlash] = useState<TermId | null>(null);
  const [combo, setCombo] = useState(0);
  const [xp, setXp] = useState(0);
  const [elapsed, setElapsed] = useState(0);
  const startRef = useRef(0);
  const doneRef = useRef(false);
  const xpRef = useRef<HTMLElement>(null);

  useEffect(() => {
    startRef.current = performance.now();
    let raf = 0;
    const tick = () => {
      if (!doneRef.current) setElapsed(performance.now() - startRef.current);
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, []);

  const meaning = (id: TermId) => (lang === "none" ? content.byId[id]!.en : (content.translation(lang, id)?.text ?? content.byId[id]!.en));

  const pickRight = useCallback(
    async (rightId: TermId, el: HTMLElement) => {
      if (!left || doneRef.current) return;
      const r = attempt(board, left, rightId);
      setBoard(r.board);
      setLeft(null);
      if (r.correct) {
        setFlash(rightId);
        setTimeout(() => setFlash(null), 260);
      } else {
        setShake(left);
        setTimeout(() => setShake(null), 380);
      }
      if (r.event) {
        const outcome = await session.answer(r.correct ? rightId : left, { game: "matching", ...r.event });
        setCombo(session.combo);
        if (outcome.xp > 0 && xpRef.current) {
          void flyTo(el, xpRef.current, `+${outcome.xp}`).then(() => {
            if (xpRef.current) {
              countUp(xpRef.current, session.xp, { duration: 300 });
              pulse(xpRef.current.parentElement!);
            }
            setXp(session.xp);
          });
        }
      } else if (!r.correct) setCombo(0);
      if (isComplete(r.board)) {
        doneRef.current = true;
        const ms = Math.round(performance.now() - startRef.current);
        setElapsed(ms);
        await game.end({ matchingTimeMs: ms, matchingKey: key });
      }
    },
    [left, board, session, game, key],
  );

  const segments: SegmentState[] = board.left.map((id) => (board.matched.has(id) ? (board.missed.has(id) ? "bad" : "ok") : "todo"));

  return (
    <PlayLayout ref={xpRef} segments={segments} combo={combo} xp={xp}>
      <div className="match-head">
        <h1>{t("match.prompt")}</h1>
        <div>
          <p className="match-timer" role="timer" aria-label={t("match.time")}>
            {formatTime(elapsed)}
          </p>
          <p className="match-best">{best !== undefined ? t("match.best", { time: formatTime(best) }) : t("match.noBest")}</p>
        </div>
      </div>
      <div className="match-board">
        <div className="match-col" role="group" aria-label={t("match.terms")}>
          <h2 aria-hidden="true">{t("match.terms")}</h2>
          {board.left.map((id) => (
            <button
              key={id}
              type="button"
              data-term={id}
              className={`opt tile term${board.matched.has(id) ? " is-matched" : ""}${shake === id ? " is-wrong" : ""}`}
              aria-pressed={left === id}
              disabled={board.matched.has(id)}
              onClick={() => setLeft(left === id ? null : id)}
            >
              {content.byId[id]!.term}
            </button>
          ))}
        </div>
        <div className="match-col" role="group" aria-label={t("match.meanings")}>
          <h2 aria-hidden="true">{t("match.meanings")}</h2>
          {board.right.map((id) => (
            <button
              key={id}
              type="button"
              data-meaning={id}
              className={`opt tile${board.matched.has(id) ? " is-matched" : ""}${flash === id ? " is-flash" : ""}`}
              disabled={board.matched.has(id)}
              lang={lang === "none" ? undefined : lang}
              onClick={(e) => void pickRight(id, e.currentTarget)}
            >
              {meaning(id)}
            </button>
          ))}
        </div>
      </div>
      <p className="q-error" aria-live="polite">
        {!left && board.matched.size === 0 ? t("match.pickTerm") : ""}
      </p>
    </PlayLayout>
  );
}
