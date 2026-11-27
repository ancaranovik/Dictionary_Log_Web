import { useCallback, useEffect, useRef, useState, type PointerEvent } from "react";
import { useLocation } from "react-router";
import { useTranslation } from "react-i18next";
import type { TermId } from "../../content/types";
import type { SessionConfig } from "../session";
import { content, useGame } from "../useGame";
import { findTerm } from "../../content/highlight";
import { showDrafts } from "../../preview";
import { PlayLayout, type SegmentState } from "../../ui/PlayLayout";
import { Icon } from "../../ui/Icon";
import { countUp, flyTo, prefersReducedMotion, pulse } from "../../ui/motion";
import { speak } from "../../ui/speak";

type Rating = "again" | "hard" | "good";
const RATINGS: Rating[] = ["again", "hard", "good"];
const SWIPE_PX = 90;

function Highlight({ text, term }: { text: string; term: string }) {
  const r = findTerm(text, term);
  if (!r) return <>{text}</>;
  return (
    <>
      {text.slice(0, r.start)}
      <mark>{text.slice(r.start, r.end)}</mark>
      {text.slice(r.end)}
    </>
  );
}

function Card({ id, layer, flipped, meaningFirst, lang, drafts, onFlip, dragX, lean }: {
  id: TermId;
  layer: 0 | 1 | 2;
  flipped: boolean;
  meaningFirst: boolean;
  lang: string;
  drafts: boolean;
  onFlip?: () => void;
  dragX?: number;
  lean?: Rating | "";
}) {
  const { t, i18n } = useTranslation();
  const term = content.byId[id]!;
  const tr = lang === "none" ? undefined : content.translation(lang, id)?.text;
  const ex = content.examples(id, { includeDrafts: drafts })[0];
  const exTr = ex && lang !== "none" ? content.exampleTranslation(ex.id, lang, { includeDrafts: drafts })?.text : undefined;
  const topicName = content.topics.find((x) => x.id === term.topic)?.name[i18n.language] ?? term.topic;
  const top = layer === 0;

  const termFace = (
    <>
      <div className="card-top">
        <span className="code-plate">{term.code}</span>
        <span className="tag" data-topic={term.topic}>
          {topicName}
        </span>
      </div>
      <div className="card-center">
        <h1 className="display card-term">{term.term}</h1>
        <span className="ipa card-ipa">{term.ipa}</span>
      </div>
    </>
  );
  const meaningFace = (
    <>
      {!meaningFirst ? (
        <div className="card-top">
          <span className="card-back-term">{term.term}</span>
          <span className="ipa">{term.ipa}</span>
        </div>
      ) : (
        <div className="card-top">
          <span className="code-plate">{term.code}</span>
        </div>
      )}
      <p className="card-en">{term.en}</p>
      {tr && (
        <p className="card-vn" lang={lang}>
          {tr}
        </p>
      )}
      {ex && !meaningFirst && (
        <div className="card-ex">
          <p className="card-ex-label">
            {t("flash.example")} {ex.status === "draft" && <span className="draft">{t("common.draft")}</span>}
          </p>
          <p>
            <Highlight text={ex.en} term={term.term} />
          </p>
          {exTr && (
            <p className="card-ex-vi" lang={lang}>
              {exTr}
            </p>
          )}
        </div>
      )}
    </>
  );

  const front = meaningFirst ? meaningFace : termFace;
  const back = meaningFirst ? termFace : meaningFace;
  const cls = ["card", top ? "top" : `under under-${layer}`, flipped && top ? "flipped" : "", dragX !== undefined ? "dragging" : ""].filter(Boolean).join(" ");

  return (
    <div
      className={cls}
      data-lean={lean || undefined}
      style={dragX !== undefined ? { transform: `translateX(${dragX}px) rotate(${dragX / 22}deg)` } : undefined}
      role={top ? "button" : undefined}
      tabIndex={top ? 0 : undefined}
      aria-label={top ? (meaningFirst ? t("flash.cardLabelMeaning") : t("flash.cardLabel", { term: term.term })) : undefined}
      aria-hidden={top ? undefined : true}
      onClick={top ? onFlip : undefined}
    >
      <div className="card-inner">
        <div className="card-face card-front" aria-hidden={flipped}>
          {front}
          {top && !meaningFirst && (
            <button
              className="icon-btn card-say"
              type="button"
              aria-label={t("common.play", { term: term.term })}
              onClick={(e) => {
                e.stopPropagation();
                speak(term.term);
              }}
            >
              <Icon name="volume" />
            </button>
          )}
        </div>
        <div className="card-face card-back" aria-hidden={!flipped}>
          {back}
        </div>
      </div>
    </div>
  );
}

export function FlashcardsGame({ cfg }: { cfg: SessionConfig }) {
  const { t } = useTranslation();
  const location = useLocation();
  const game = useGame(cfg);
  const { session, lang } = game;
  const words = session.words;
  const drafts = showDrafts(location.search);
  const meaningFirst = cfg.flashFront === "meaning";
  const [index, setIndex] = useState(0);
  const [flipped, setFlipped] = useState(false);
  const [busy, setBusy] = useState(false);
  const [xp, setXp] = useState(0);
  const [dragX, setDragX] = useState<number | undefined>(undefined);
  const drag = useRef({ x0: 0, moved: false, active: false });
  const xpRef = useRef<HTMLElement>(null);
  const deckRef = useRef<HTMLDivElement>(null);

  const rate = useCallback(
    async (r: Rating, fromEl?: Element | null) => {
      if (!flipped || busy) return;
      setBusy(true);
      const id = words[index]!;
      const outcome = await session.answer(id, { game: "flashcards", rating: r });
      if (fromEl && xpRef.current) {
        void flyTo(fromEl, xpRef.current, `+${outcome.xp}`).then(() => {
          if (xpRef.current) {
            countUp(xpRef.current, session.xp, { duration: 300 });
            pulse(xpRef.current.parentElement!);
          }
          setXp(session.xp);
        });
      } else setXp(session.xp);

      // Throw the card off-screen in the rating's direction, then reveal the next one.
      const card = deckRef.current?.querySelector<HTMLElement>(".card.top");
      const dir = r === "good" ? 1 : r === "again" ? -1 : 0;
      if (card && !prefersReducedMotion()) {
        const to = dir === 0 ? "translate(0, -120%) scale(0.9)" : `translate(${dir * 130}%, -6%) rotate(${dir * 14}deg)`;
        await card.animate([{ transform: card.style.transform || "none", opacity: 1 }, { transform: to, opacity: 0 }], {
          duration: 420,
          easing: "cubic-bezier(0.55, 0, 1, 0.45)",
        }).finished.catch(() => undefined);
      }
      setDragX(undefined);
      if (index >= words.length - 1) {
        await game.end();
        return;
      }
      setIndex((i) => i + 1);
      setFlipped(false);
      setBusy(false);
    },
    [flipped, busy, words, index, session, game],
  );

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === " " || (e.key === "Enter" && !(document.activeElement instanceof HTMLButtonElement))) {
        e.preventDefault();
        if (!busy) setFlipped((f) => !f);
      }
      const n = Number(e.key);
      if (flipped && n >= 1 && n <= 3) void rate(RATINGS[n - 1]!, document.querySelector(`.rate-btn.${n === 3 ? "good" : RATINGS[n - 1]}`));
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [flipped, busy, rate]);

  // Swipe (touch or mouse) on the flipped card: right = Got it, left = Again.
  const onPointerDown = (e: PointerEvent<HTMLDivElement>) => {
    if (!flipped || busy || (e.target as HTMLElement).closest(".card-say")) return;
    drag.current = { x0: e.clientX, moved: false, active: true };
    (e.currentTarget as HTMLElement).setPointerCapture?.(e.pointerId);
  };
  const onPointerMove = (e: PointerEvent<HTMLDivElement>) => {
    if (!drag.current.active) return;
    const dx = e.clientX - drag.current.x0;
    if (Math.abs(dx) > 6) drag.current.moved = true;
    setDragX(dx);
  };
  const onPointerUp = () => {
    if (!drag.current.active) return;
    drag.current.active = false;
    const dx = dragX ?? 0;
    if (dx > SWIPE_PX) void rate("good", document.querySelector(".rate-btn.good"));
    else if (dx < -SWIPE_PX) void rate("again", document.querySelector(".rate-btn.again"));
    else setDragX(undefined);
    setTimeout(() => (drag.current.moved = false), 0);
  };

  const segments: SegmentState[] = words.map((_, i) => (i < index ? "ok" : i === index ? "now" : "todo"));
  const lean: Rating | "" = dragX === undefined ? "" : dragX > 40 ? "good" : dragX < -40 ? "again" : "";
  const visible = words.slice(index, index + 3);

  return (
    <PlayLayout ref={xpRef} segments={segments} combo={0} xp={xp} mainClass="fc-main">
      <div className="deck" ref={deckRef} onPointerDown={onPointerDown} onPointerMove={onPointerMove} onPointerUp={onPointerUp} onPointerCancel={onPointerUp}>
        {visible
          .map((id, k) => (
            <Card
              key={`${index + k}-${id}`}
              id={id}
              layer={k as 0 | 1 | 2}
              flipped={k === 0 && flipped}
              meaningFirst={meaningFirst}
              lang={lang}
              drafts={drafts}
              onFlip={() => !drag.current.moved && !busy && setFlipped((f) => !f)}
              dragX={k === 0 ? dragX : undefined}
              lean={k === 0 ? lean : ""}
            />
          ))
          .reverse()}
      </div>
      {!flipped ? (
        <p className="fc-hint">
          {t("flash.hint").split("Space")[0]}
          <kbd>Space</kbd>
          {t("flash.hint").split("Space")[1]}
        </p>
      ) : (
        <div className="rate" role="group" aria-label={t("flash.rateGroup")}>
          {RATINGS.map((r, k) => (
            <button key={r} type="button" className={`rate-btn ${r}`} disabled={busy} onClick={(e) => void rate(r, e.currentTarget)}>
              <kbd>{k + 1}</kbd>
              <strong>{t(`flash.${r}`)}</strong>
              <span>{t(`flash.${r}Sub`)}</span>
            </button>
          ))}
        </div>
      )}
    </PlayLayout>
  );
}
