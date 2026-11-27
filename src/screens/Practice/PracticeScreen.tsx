import { useMemo, useState, type CSSProperties, type KeyboardEvent } from "react";
import { Link, useLocation, useNavigate } from "react-router";
import { useTranslation } from "react-i18next";
import { loadContent } from "../../content/load";
import type { TopicId } from "../../content/types";
import { useLearning } from "../../local/LearningProvider";
import { isDue, isWeak, selectWords, type Source } from "../../learning/select";
import type { GameId } from "../../learning/types";
import { encodeConfig, type ChoiceType, type SessionConfig, type SessionCount } from "../../games/session";
import { Icon, type IconName } from "../../ui/Icon";

const content = loadContent();

const GAMES: { id: GameId; icon: IconName; color: string; impact: 1 | 2 | 3 }[] = [
  { id: "flashcards", icon: "cards", color: "sky", impact: 1 },
  { id: "choice", icon: "choice", color: "violet", impact: 2 },
  { id: "matching", icon: "match", color: "lime", impact: 1 },
  { id: "typing", icon: "keyboard", color: "magenta", impact: 3 },
];
const COUNTS: SessionCount[] = [5, 10, 20, "all"];
const CHOICE_TYPES: ChoiceType[] = ["mixed", "term-vn", "def-term", "term-def"];
type SrcKind = "all" | "smart" | "weak" | "saved";

/** Matching board size suited to the screen. */
function defaultPairs(): 4 | 6 | 8 {
  return typeof window !== "undefined" && window.innerWidth < 480 ? 4 : 6;
}

export function PracticeScreen() {
  const { t, i18n } = useTranslation();
  const snap = useLearning();
  const navigate = useNavigate();
  const location = useLocation();
  const params = new URLSearchParams(location.search);
  const initialTopic = (params.get("topic") as TopicId | null) ?? "";

  const [game, setGame] = useState<GameId>((params.get("game") as GameId) || "choice");
  const [srcKind, setSrcKind] = useState<SrcKind | null>(initialTopic ? null : "smart");
  const [topic, setTopic] = useState<TopicId | "">(initialTopic);
  const [count, setCount] = useState<SessionCount>(10);
  const [choiceType, setChoiceType] = useState<ChoiceType>("mixed");
  const [flashFront, setFlashFront] = useState<"term" | "meaning">("term");
  const [pairs, setPairs] = useState<4 | 6 | 8>(defaultPairs);
  const [sheetOpen, setSheetOpen] = useState(false);
  const [error, setError] = useState("");

  const words = snap.state.words;
  const dueCount = useMemo(() => content.terms.filter((x) => isDue(words[x.id], snap.today)).length, [words, snap.today]);
  const weakCount = useMemo(() => content.terms.filter((x) => isWeak(words[x.id])).length, [words]);
  const source: Source = useMemo(() => (topic ? { kind: "topic", topic } : { kind: srcKind ?? "smart" }), [topic, srcKind]);
  const available = useMemo(() => selectWords(content, snap.state, snap.today, source, "all").length, [snap.state, snap.today, source]);
  const topicName = (id: TopicId) => content.topics.find((x) => x.id === id)?.name[i18n.language] ?? id;

  const hint = topic
    ? t("practice.hint.topic", { count: available, topic: topicName(topic) })
    : srcKind === "weak"
      ? t("practice.hint.weak", { count: weakCount })
      : srcKind === "saved"
        ? t("practice.hint.saved", { count: snap.state.bookmarks.length })
        : srcKind === "all"
          ? t("practice.hint.all", { count: content.terms.length })
          : t("practice.hint.smart");

  const start = () => {
    if (available === 0) {
      setError(t("practice.empty"));
      return;
    }
    const cfg: SessionConfig = {
      game,
      source,
      // Matching takes the first `matchingPairs` words of the selection order.
      count: game === "matching" ? "all" : count,
      ...(game === "choice" ? { choiceType } : {}),
      ...(game === "flashcards" ? { flashFront } : {}),
      ...(game === "matching" ? { matchingPairs: pairs } : {}),
    };
    navigate(`/play/${game}?cfg=${encodeConfig(cfg)}`, { viewTransition: true });
  };

  const pickGame = (g: GameId) => {
    setGame(g);
    setError("");
    setSheetOpen(true);
  };
  const onGamesKey = (e: KeyboardEvent<HTMLDivElement>) => {
    if (e.key !== "ArrowDown" && e.key !== "ArrowUp") return;
    e.preventDefault();
    const i = GAMES.findIndex((g) => g.id === game);
    const next = GAMES[(i + (e.key === "ArrowDown" ? 1 : GAMES.length - 1)) % GAMES.length]!;
    setGame(next.id);
    requestAnimationFrame(() => document.querySelector<HTMLElement>(`[data-game="${next.id}"]`)?.focus());
  };

  const quickCfg = encodeConfig({ game: "choice", source: { kind: "smart" }, count: 10, choiceType: "mixed" });

  return (
    <div className={sheetOpen ? "sheet-open" : ""} onKeyDown={(e) => e.key === "Escape" && setSheetOpen(false)}>
      <div className="page-head">
        <div>
          <h1>{t("practice.title")}</h1>
          <p className="muted">{t("practice.subtitle")}</p>
        </div>
      </div>

      <Link className="quick" to={`/play/choice?cfg=${quickCfg}`} viewTransition>
        <span className="quick-icon" aria-hidden="true">
          <Icon name="shuffle" size="lg" />
        </span>
        <span className="quick-text">
          <strong>{dueCount + weakCount > 0 ? t("practice.quickTitle") : t("practice.quickEmptyTitle")}</strong>
          <span>{dueCount + weakCount > 0 ? t("practice.quickBody", { due: dueCount, weak: weakCount }) : t("practice.quickEmptyBody")}</span>
        </span>
        <span className="btn quick-btn">{t("common.start")}</span>
      </Link>

      <div className="practice">
        <section aria-label={t("practice.gamesLabel")}>
          <div className="games" role="radiogroup" aria-label={t("practice.gamesLabel")} onKeyDown={onGamesKey}>
            {GAMES.map((g) => (
              <button
                key={g.id}
                type="button"
                role="radio"
                className="game"
                data-game={g.id}
                aria-checked={g.id === game}
                tabIndex={g.id === game ? 0 : -1}
                style={{ "--gc": `var(--${g.color})` } as CSSProperties}
                onClick={() => pickGame(g.id)}
              >
                <span className="game-icon" aria-hidden="true">
                  <Icon name={g.icon} size="lg" />
                </span>
                <span className="game-body">
                  <span className="game-name">{t(`practice.games.${g.id}`)}</span>
                  <span className="game-desc">{t(`practice.desc.${g.id}`)}</span>
                </span>
                <span className="impact" title={t("practice.impactLabel")}>
                  <span className="impact-bars" aria-hidden="true">
                    {[1, 2, 3].map((i) => (
                      <i key={i} className={i <= g.impact ? "on" : ""} />
                    ))}
                  </span>
                  <span className="impact-label">{t(`practice.impact.${g.id}`)}</span>
                </span>
              </button>
            ))}
          </div>
        </section>

        <aside className="setup" aria-labelledby="setup-title">
          <div className="setup-sheet">
            <div className="setup-head">
              <h2 id="setup-title">{t(`practice.games.${game}`)}</h2>
              <button className="icon-btn setup-close" type="button" aria-label={t("practice.closeSetup")} onClick={() => setSheetOpen(false)}>
                <Icon name="x" />
              </button>
            </div>

            <fieldset className="setup-group">
              <legend>{t("practice.wordsFrom")}</legend>
              <div className="seg seg-wrap">
                {(["all", "smart", "weak", "saved"] as SrcKind[]).map((k) => (
                  <button
                    key={k}
                    type="button"
                    aria-pressed={!topic && srcKind === k}
                    onClick={() => {
                      setSrcKind(k);
                      setTopic("");
                      setError("");
                    }}
                  >
                    {t(`practice.src.${k}`)}
                  </button>
                ))}
              </div>
              <label className="sr-only" htmlFor="setup-topic">
                {t("practice.topicPick")}
              </label>
              <select
                className="select setup-topic"
                id="setup-topic"
                value={topic}
                onChange={(e) => {
                  setTopic(e.target.value as TopicId | "");
                  setSrcKind(e.target.value ? null : "smart");
                  setError("");
                }}
              >
                <option value="">{t("practice.topicPick")}</option>
                {content.topics.map((x) => (
                  <option key={x.id} value={x.id}>
                    {topicName(x.id)}
                  </option>
                ))}
              </select>
              <p className="setup-hint">{hint}</p>
            </fieldset>

            {game !== "matching" && (
              <fieldset className="setup-group">
                <legend>{t("practice.howMany")}</legend>
                <div className="seg">
                  {COUNTS.map((c) => (
                    <button key={c} type="button" aria-pressed={count === c} onClick={() => setCount(c)}>
                      {c === "all" ? t("practice.all") : c}
                    </button>
                  ))}
                </div>
              </fieldset>
            )}

            {game === "choice" && (
              <fieldset className="setup-group">
                <legend>{t("practice.questionType")}</legend>
                <div className="seg seg-wrap">
                  {CHOICE_TYPES.map((c) => (
                    <button key={c} type="button" aria-pressed={choiceType === c} onClick={() => setChoiceType(c)}>
                      {t(`practice.types.${c}`)}
                    </button>
                  ))}
                </div>
              </fieldset>
            )}
            {game === "flashcards" && (
              <fieldset className="setup-group">
                <legend>{t("practice.cardFront")}</legend>
                <div className="seg">
                  {(["term", "meaning"] as const).map((f) => (
                    <button key={f} type="button" aria-pressed={flashFront === f} onClick={() => setFlashFront(f)}>
                      {t(`practice.front.${f}`)}
                    </button>
                  ))}
                </div>
              </fieldset>
            )}
            {game === "matching" && (
              <fieldset className="setup-group">
                <legend>{t("practice.pairs")}</legend>
                <div className="seg">
                  {([4, 6, 8] as const).map((n) => (
                    <button key={n} type="button" aria-pressed={pairs === n} onClick={() => setPairs(n)}>
                      {n}
                    </button>
                  ))}
                </div>
              </fieldset>
            )}

            {error && (
              <p className="field-error" role="alert">
                {error}
              </p>
            )}
            <button className="btn btn-lg btn-block" type="button" onClick={start}>
              {t("practice.startGame", { game: t(`practice.games.${game}`) })}
            </button>
          </div>
        </aside>
      </div>
      <div className="sheet-backdrop" onClick={() => setSheetOpen(false)} />
    </div>
  );
}
