import termsJson from "../../content/terms.json";
import topicsJson from "../../content/topics.json";
import pairsJson from "../../content/pairs.json";
import viJson from "../../content/translations/vi.json";
import examplesEn from "../../content/examples/en.json";
import examplesVi from "../../content/examples/vi.json";
import type { Content, Example, ExampleTranslation, Term, TermId, Topic, Translation } from "./types";

interface TranslationFile {
  lang: string;
  entries: Omit<Translation, never>[];
}

/** Translation files per language. Add a language by adding its JSON file here (only once reviewed). */
const TRANSLATIONS: Record<string, TranslationFile> = { vi: viJson as TranslationFile };
const EXAMPLE_TRANSLATIONS: Record<string, Omit<ExampleTranslation, "lang">[]> = {
  vi: examplesVi as Omit<ExampleTranslation, "lang">[],
};

let cached: Content | undefined;

/** Static, bundled learning content. No network access. */
export function loadContent(): Content {
  if (cached) return cached;
  const terms = termsJson as Term[];
  const byId = Object.fromEntries(terms.map((t) => [t.id, t])) as Record<TermId, Term>;
  const pairs = pairsJson as [TermId, TermId][];
  const pairOf: Record<TermId, TermId[]> = {};
  for (const [a, b] of pairs) {
    (pairOf[a] ??= []).push(b);
    (pairOf[b] ??= []).push(a);
  }
  const translationIndex = Object.fromEntries(
    Object.entries(TRANSLATIONS).map(([lang, file]) => [lang, new Map(file.entries.map((e) => [e.termId, e]))]),
  );
  const examples = examplesEn as Example[];
  const examplesByTerm = new Map<TermId, Example[]>();
  for (const e of examples) {
    const list = examplesByTerm.get(e.termId) ?? [];
    list.push(e);
    examplesByTerm.set(e.termId, list);
  }
  const exTrIndex = Object.fromEntries(
    Object.entries(EXAMPLE_TRANSLATIONS).map(([lang, list]) => [lang, new Map(list.map((e) => [e.exampleId, { ...e, lang }]))]),
  );

  cached = {
    terms,
    byId,
    topics: topicsJson as Topic[],
    pairs,
    pairOf,
    translation: (lang, id) => translationIndex[lang]?.get(id),
    examples: (id, { includeDrafts }) => (examplesByTerm.get(id) ?? []).filter((e) => includeDrafts || e.status === "reviewed"),
    exampleTranslation: (exampleId, lang, { includeDrafts }) => {
      const tr = exTrIndex[lang]?.get(exampleId);
      return tr && (includeDrafts || tr.status === "reviewed") ? tr : undefined;
    },
  };
  return cached;
}
