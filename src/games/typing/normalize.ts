import { fold } from "../../content/search";

/** Case-, accent-, space- and hyphen-insensitive form used to compare typed answers. */
export function normalizeAnswer(s: string): string {
  return fold(s).replace(/[\s-]/g, "");
}

function editDistanceAtMostOne(a: string, b: string): boolean {
  if (Math.abs(a.length - b.length) > 1) return false;
  let i = 0;
  let j = 0;
  let edits = 0;
  while (i < a.length && j < b.length) {
    if (a[i] === b[j]) {
      i++;
      j++;
      continue;
    }
    if (++edits > 1) return false;
    if (a.length > b.length) i++;
    else if (b.length > a.length) j++;
    else {
      i++;
      j++;
    }
  }
  return edits + (a.length - i) + (b.length - j) <= 1;
}

/** "almost" = exactly one character off after normalising (the learner gets one fix). */
export function judge(input: string, term: string): "correct" | "almost" | "wrong" {
  const a = normalizeAnswer(input);
  const b = normalizeAnswer(term);
  if (!a) return "wrong";
  if (a === b) return "correct";
  return editDistanceAtMostOne(a, b) ? "almost" : "wrong";
}

/** "D _ _ _ _" style hint: the first `reveal` letters shown, the rest as blanks. */
export function letterPattern(term: string, reveal: 0 | 1): string {
  return [...term].map((ch, i) => (ch === " " ? " " : i < reveal ? ch : "_")).join(" ");
}
