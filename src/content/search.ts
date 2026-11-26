import type { Content, Term } from "./types";

/** Lowercase and strip diacritics (including Vietnamese đ) so "thue" matches "Thuế". */
export function fold(s: string): string {
  return s.normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/[đĐ]/g, "d").toLowerCase();
}

const RANK = { termPrefix: 0, termContains: 1, definition: 2, translation: 3 } as const;

/**
 * Search terms by English term, English definition and the meaning in the chosen translation language.
 * Ranking: term prefix, term contains, definition, translation; glossary order within each rank.
 */
export function searchTerms(content: Content, query: string, lang: string): Term[] {
  const q = fold(query.trim());
  if (!q) return content.terms;
  const hits: { term: Term; rank: number; index: number }[] = [];
  content.terms.forEach((term, index) => {
    const name = fold(term.term);
    let rank: number | undefined;
    if (name.startsWith(q)) rank = RANK.termPrefix;
    else if (name.includes(q)) rank = RANK.termContains;
    else if (fold(term.en).includes(q)) rank = RANK.definition;
    else {
      const tr = content.translation(lang, term.id);
      if (tr && fold(tr.text).includes(q)) rank = RANK.translation;
    }
    if (rank !== undefined) hits.push({ term, rank, index });
  });
  return hits.sort((a, b) => a.rank - b.rank || a.index - b.index).map((h) => h.term);
}
