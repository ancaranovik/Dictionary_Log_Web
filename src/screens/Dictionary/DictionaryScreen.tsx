import { useEffect, useMemo, useRef, useState, type KeyboardEvent } from "react";
import { Link, useLocation, useNavigate, useParams } from "react-router";
import { useTranslation } from "react-i18next";
import { loadContent } from "../../content/load";
import { searchTerms } from "../../content/search";
import { findTerm } from "../../content/highlight";
import type { Term, TopicId } from "../../content/types";
import { useLearning, useLearningStore } from "../../local/LearningProvider";
import { statusOf } from "../../learning/engine";
import { isDue } from "../../learning/select";
import { dayDiff } from "../../learning/day";
import type { Status } from "../../learning/types";
import { previewFlag, showDrafts } from "../../preview";
import { Icon } from "../../ui/Icon";
import { StatusChip, StatusGlyph } from "../../ui/StatusGlyph";
import { Skeleton } from "../../ui/Skeleton";
import { speak } from "../../ui/speak";

const content = loadContent();
const STATUSES: Status[] = ["new", "learning", "familiar", "mastered"];

function Highlighted({ text, term }: { text: string; term: string }) {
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

function Examples({ term, lang, drafts }: { term: Term; lang: string; drafts: boolean }) {
  const { t } = useTranslation();
  const [showTr, setShowTr] = useState(true);
  const list = content.examples(term.id, { includeDrafts: drafts });
  if (list.length === 0) {
    return (
      <div className="examples">
        <p className="examples-head">{t("dict.examples")}</p>
        <p className="muted examples-empty">{t("dict.examplesPending")}</p>
      </div>
    );
  }
  const hasDraft = list.some((e) => e.status === "draft");
  return (
    <div className={`examples${showTr ? "" : " no-vi"}`}>
      <div className="examples-head">
        <span>{t("dict.examples")}</span>
        {hasDraft && <span className="draft">{t("common.draft")}</span>}
        {lang !== "none" && (
          <button className="ex-toggle" type="button" aria-pressed={showTr} onClick={() => setShowTr((v) => !v)}>
            {showTr ? t("dict.hideTr") : t("dict.showTr")}
          </button>
        )}
      </div>
      <ol className="ex-list">
        {list.map((e) => {
          const tr = lang === "none" ? undefined : content.exampleTranslation(e.id, lang, { includeDrafts: drafts });
          return (
            <li key={e.id}>
              <p>
                <Highlighted text={e.en} term={term.term} />
              </p>
              {tr && (
                <p className="ex-vi" lang={lang}>
                  {tr.text}
                </p>
              )}
            </li>
          );
        })}
      </ol>
    </div>
  );
}

function Detail({ term, onBack }: { term: Term; onBack: () => void }) {
  const { t, i18n } = useTranslation();
  const snap = useLearning();
  const store = useLearningStore();
  const location = useLocation();
  const w = snap.state.words[term.id];
  const status: Status = w ? statusOf(w) : "new";
  const saved = snap.state.bookmarks.includes(term.id);
  const lang = snap.translationLanguage;
  const tr = lang === "none" ? undefined : content.translation(lang, term.id);
  const pairs = (content.pairOf[term.id] ?? []).map((id) => content.byId[id]!).filter(Boolean);
  const topicName = content.topics.find((x) => x.id === term.topic)?.name[i18n.language] ?? term.topic;

  let next: string;
  if (!w) next = t("dict.nextNew");
  else if (isDue(w, snap.today)) next = t("dict.nextDue");
  else {
    const d = w.due ? dayDiff(snap.today, w.due) : 0;
    next = d === 1 ? t("dict.nextTomorrow") : t("dict.nextIn", { count: d });
  }
  const showTypingNote = !!w && w.score >= 80 && !w.typedUnaided;

  return (
    <div className="detail-sheet">
      <div className="detail-top">
        <button className="icon-btn detail-back" type="button" aria-label={t("dict.backToList")} onClick={onBack}>
          <Icon name="arrowLeft" />
        </button>
        <span className="code-plate">{term.code}</span>
        <span className="tag" data-topic={term.topic}>
          {topicName}
        </span>
      </div>
      <div className="detail-title">
        <h2 className="display">{term.term}</h2>
        <div className="detail-say">
          <span className="ipa">{term.ipa}</span>
          <button className="icon-btn" type="button" aria-label={t("common.play", { term: term.term })} onClick={() => speak(term.term)}>
            <Icon name="volume" />
          </button>
          <button
            className="icon-btn"
            type="button"
            aria-pressed={saved}
            aria-label={t("dict.save", { term: term.term })}
            onClick={() => void store.record({ kind: "bookmark", termId: term.id, on: !saved, sessionId: "dictionary" })}
          >
            <Icon name="bookmark" />
          </button>
        </div>
      </div>
      <dl className="detail-defs">
        <div>
          <dt>{t("dict.definition")}</dt>
          <dd className="detail-en">{term.en}</dd>
        </div>
        {tr && (
          <div>
            <dt>{t(`lang.${lang}`)}</dt>
            <dd className="detail-vn" lang={lang}>
              {tr.text}
            </dd>
          </div>
        )}
      </dl>
      <Examples term={term} lang={lang} drafts={showDrafts(location.search)} />
      {pairs.length > 0 && (
        <div className="confuse">
          <p className="confuse-head">
            <Icon name="alert" size="sm" /> {t("dict.confuse")}
          </p>
          {pairs.map((p) => (
            <Link key={p.id} className="confuse-item" to={`/dictionary/${p.id}`} replace viewTransition>
              <strong>{p.term}</strong>
              {lang !== "none" && <span lang={lang}>{content.translation(lang, p.id)?.text}</span>}
            </Link>
          ))}
        </div>
      )}
      <div className="detail-mastery">
        <div className="detail-mastery-row">
          <StatusChip status={status} />
          <span className="muted">{t("dict.score", { score: w?.score ?? 0 })}</span>
        </div>
        <div className="score-track" style={{ ["--s-c" as string]: `var(--m-${status})` }}>
          <span style={{ width: `${w?.score ?? 0}%` }} />
        </div>
        <p className="muted detail-next">
          <Icon name="clock" size="sm" /> {next}
        </p>
        {showTypingNote && (
          <p className="detail-note">
            <Icon name="keyboard" size="sm" /> {t("dict.typingNote")}
          </p>
        )}
      </div>
      <div className="detail-actions">
        <Link className="btn btn-block" to={`/practice?topic=${term.topic}`} viewTransition>
          {t("dict.practise")}
        </Link>
      </div>
    </div>
  );
}

function SkeletonList() {
  const { t } = useTranslation();
  return (
    <>
      <ul aria-busy="true" aria-label={t("dict.loading")}>
        {Array.from({ length: 9 }, (_, i) => (
          <li className="dict-row" key={i} aria-hidden="true" style={{ cursor: "default" }}>
            <Skeleton width={14} height={14} radius={4} />
            <span className="dict-term">
              <Skeleton width={90 + ((i * 23) % 60)} height={14} />
              <Skeleton width={70} height={10} style={{ marginTop: 6 }} />
            </span>
            <Skeleton width={`${60 + ((i * 17) % 35)}%`} height={12} />
            <Skeleton width={110} height={20} />
            <span />
          </li>
        ))}
      </ul>
    </>
  );
}

export function DictionaryScreen() {
  const { t, i18n } = useTranslation();
  const snap = useLearning();
  const navigate = useNavigate();
  const location = useLocation();
  const { termId } = useParams();
  const params = new URLSearchParams(location.search);
  const [q, setQ] = useState(params.get("q") ?? "");
  const [topic, setTopic] = useState<TopicId | "">((params.get("topic") as TopicId) ?? "");
  const [status, setStatus] = useState<Status | "">("");
  const [savedOnly, setSavedOnly] = useState(false);
  const searchRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLUListElement>(null);
  const skeleton = previewFlag(location.search, "skeleton");
  const lang = snap.translationLanguage === "none" ? "none" : snap.translationLanguage;

  const rows = useMemo(
    () =>
      searchTerms(content, q, lang).filter((term) => {
        const w = snap.state.words[term.id];
        if (topic && term.topic !== topic) return false;
        if (status && (w ? statusOf(w) : "new") !== status) return false;
        if (savedOnly && !snap.state.bookmarks.includes(term.id)) return false;
        return true;
      }),
    [q, lang, topic, status, savedOnly, snap.state],
  );
  const selected = (termId && content.byId[termId]) || rows[0] || content.terms[0]!;

  useEffect(() => {
    const onKey = (e: globalThis.KeyboardEvent) => {
      const tag = (document.activeElement?.tagName ?? "").toUpperCase();
      if (e.key === "/" && !["INPUT", "SELECT", "TEXTAREA"].includes(tag)) {
        e.preventDefault();
        searchRef.current?.focus();
      }
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, []);

  // Deep links (and pair links) bring the selected row into view in the list.
  useEffect(() => {
    if (!termId) return;
    listRef.current?.querySelector<HTMLElement>(`[data-id="${termId}"]`)?.scrollIntoView?.({ block: "nearest" });
  }, [termId]);

  const open = (id: string) => navigate(`/dictionary/${id}${location.search}`, { replace: !!termId, viewTransition: true });
  const onListKey = (e: KeyboardEvent<HTMLUListElement>) => {
    if (e.key !== "ArrowDown" && e.key !== "ArrowUp") return;
    e.preventDefault();
    const i = rows.findIndex((r) => r.id === selected.id);
    const next = rows[Math.max(0, Math.min(rows.length - 1, i + (e.key === "ArrowDown" ? 1 : -1)))];
    if (next) {
      open(next.id);
      requestAnimationFrame(() => listRef.current?.querySelector<HTMLElement>(`[data-id="${next.id}"]`)?.focus());
    }
  };
  const clear = () => {
    setQ("");
    setTopic("");
    setStatus("");
    setSavedOnly(false);
  };
  const topicName = (id: TopicId) => content.topics.find((x) => x.id === id)?.name[i18n.language] ?? id;

  return (
    <div className={`dict-main${termId ? " detail-open" : ""}`}>
      <div className="page-head">
        <div>
          <h1>{t("dict.title")}</h1>
          <p className="muted" aria-live="polite">
            {rows.length === content.terms.length
              ? t("common.terms", { count: rows.length })
              : t("dict.countOf", { shown: rows.length, total: content.terms.length })}
          </p>
        </div>
      </div>

      <div className="dict-tools">
        <div className="field dict-search">
          <Icon name="search" />
          <label className="sr-only" htmlFor="dict-q">
            {t("dict.searchLabel")}
          </label>
          <input id="dict-q" ref={searchRef} type="search" value={q} placeholder={t("dict.searchPlaceholder")} autoComplete="off" onChange={(e) => setQ(e.target.value)} />
          <kbd>/</kbd>
        </div>
        <div className="dict-filters">
          <label className="sr-only" htmlFor="dict-topic">
            {t("dict.topicLabel")}
          </label>
          <select className="select" id="dict-topic" value={topic} onChange={(e) => setTopic(e.target.value as TopicId | "")}>
            <option value="">{t("dict.allTopics")}</option>
            {content.topics.map((x) => (
              <option key={x.id} value={x.id}>
                {topicName(x.id)}
              </option>
            ))}
          </select>
          <label className="sr-only" htmlFor="dict-status">
            {t("dict.statusLabel")}
          </label>
          <select className="select" id="dict-status" value={status} onChange={(e) => setStatus(e.target.value as Status | "")}>
            <option value="">{t("dict.anyStatus")}</option>
            {STATUSES.map((s) => (
              <option key={s} value={s}>
                {t(`status.${s}`)}
              </option>
            ))}
          </select>
          <button className="chip-toggle" type="button" aria-pressed={savedOnly} onClick={() => setSavedOnly((v) => !v)}>
            <Icon name="bookmark" size="sm" />
            {t("dict.saved")}
          </button>
        </div>
      </div>

      <div className="dict">
        <section className="dict-list" aria-label={t("dict.terms")}>
          <div className="dict-row dict-head" aria-hidden="true">
            <span />
            <span>{t("dict.colTerm")}</span>
            <span>{t("dict.colMeaning")}</span>
            <span>{t("dict.colTopic")}</span>
            <span />
          </div>
          {skeleton ? (
            <SkeletonList />
          ) : rows.length === 0 ? (
            <div className="dict-empty">
              <img src={`${import.meta.env.BASE_URL}art/container-stack.svg`} alt="" width={120} height={90} />
              <p>
                <strong>{t("dict.emptyTitle", { q: q || t("dict.emptyFilters") })}</strong>
              </p>
              <p className="muted">{t("dict.emptyBody")}</p>
              <button className="btn btn-secondary" type="button" onClick={clear}>
                {t("dict.clear")}
              </button>
            </div>
          ) : (
            <ul ref={listRef} role="listbox" aria-label={t("dict.terms")} onKeyDown={onListKey}>
              {rows.map((term) => {
                const w = snap.state.words[term.id];
                const st: Status = w ? statusOf(w) : "new";
                const sel = term.id === selected.id;
                const trText = lang === "none" ? "" : content.translation(lang, term.id)?.text ?? "";
                return (
                  <li
                    key={term.id}
                    className="dict-row"
                    role="option"
                    data-id={term.id}
                    aria-selected={sel}
                    tabIndex={sel ? 0 : -1}
                    onClick={() => open(term.id)}
                    onKeyDown={(e) => e.key === "Enter" && open(term.id)}
                  >
                    <span className="status" data-s={st} title={t(`status.${st}`)}>
                      <StatusGlyph status={st} />
                      <span className="sr-only">{t(`status.${st}`)}</span>
                    </span>
                    <span className="dict-term">
                      <strong>{term.term}</strong>
                      <span className="ipa">{term.ipa}</span>
                    </span>
                    <span className="dict-vn" lang={lang === "none" ? undefined : lang}>
                      {trText}
                    </span>
                    <span>
                      <span className="tag" data-topic={term.topic}>
                        {topicName(term.topic)}
                      </span>
                    </span>
                    <span className="dict-flags">
                      {snap.state.bookmarks.includes(term.id) && (
                        <span className="saved-dot" title={t("dict.saved")}>
                          <Icon name="bookmark" size="sm" />
                        </span>
                      )}
                      {w && isDue(w, snap.today) && <span className="due-dot">{t("dict.due")}</span>}
                    </span>
                  </li>
                );
              })}
            </ul>
          )}
        </section>
        <aside className="dict-detail" aria-live="polite">
          {skeleton ? (
            <div className="detail-sheet" aria-busy="true">
              <Skeleton width={120} height={16} />
              <Skeleton width="60%" height={38} />
              <Skeleton width="40%" height={16} />
              <Skeleton height={70} />
              <Skeleton height={44} />
            </div>
          ) : (
            <Detail term={selected} onBack={() => navigate(`/dictionary${location.search}`, { viewTransition: true })} />
          )}
        </aside>
      </div>
    </div>
  );
}
