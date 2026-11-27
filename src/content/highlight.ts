/**
 * Locates a glossary headword inside an example sentence, ignoring case, spaces, hyphens and diacritics,
 * and allowing inflections (-s, -es, -ed, -d, -ing). The glossary spells "Advalorem" while examples use "ad valorem".
 */
export function findTerm(sentence: string, term: string): { start: number; end: number } | null {
  const fold = (c: string) => c.normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/[đĐ]/g, "d").toLowerCase();
  const isLetter = (c: string | undefined) => !!c && /\p{L}|\p{N}/u.test(c);
  const target = [...term].map(fold).join("").replace(/[\s-]/g, "");
  if (!target) return null;

  // Squashed sentence + map from squashed index to original index.
  const chars = [...sentence];
  const offsets: number[] = [];
  let pos = 0;
  const squashed: string[] = [];
  for (const ch of chars) {
    const f = fold(ch);
    if (!/[\s-]/.test(ch)) {
      for (const sub of f) {
        squashed.push(sub);
        offsets.push(pos);
      }
    }
    pos += ch.length;
  }
  const hay = squashed.join("");
  let from = 0;
  while (from <= hay.length - target.length) {
    const i = hay.indexOf(target, from);
    if (i < 0) return null;
    const start = offsets[i]!;
    let endSq = i + target.length;
    for (const suffix of ["ing", "es", "ed", "s", "d"]) {
      const lastSuffixIdx = offsets[endSq + suffix.length - 1];
      if (hay.startsWith(suffix, endSq) && lastSuffixIdx !== undefined && !isLetter(sentence[lastSuffixIdx + 1])) {
        endSq += suffix.length;
        break;
      }
    }
    const lastIdx = offsets[endSq - 1]!;
    const end = lastIdx + (sentence.codePointAt(lastIdx)! > 0xffff ? 2 : 1);
    if (!isLetter(sentence[start - 1]) && !isLetter(sentence[end])) return { start, end };
    from = i + 1;
  }
  return null;
}
