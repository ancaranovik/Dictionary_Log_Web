import { describe, expect, it } from "vitest";
import source from "../../content/source/digital-glossary.txt?raw";
import { loadContent } from "../../src/content/load";

const LINE = /^(\d+)\.\s+(.+?)\s+`?(\/[^/]+\/)`?\s+—\s+EN:\s+(.+?)\s+\|\s+VN:\s+(.+)$/;
const parsed = source
  .split("\n")
  .map((l) => LINE.exec(l.trim()))
  .filter((m): m is RegExpExecArray => m !== null)
  .map((m) => ({ n: Number(m[1]), term: m[2]!, ipa: m[3]!, en: m[4]!, vn: m[5]! }));

describe("content", () => {
  const c = loadContent();

  it("has exactly 80 terms with unique ids and codes LGX 001…LGX 080", () => {
    expect(c.terms).toHaveLength(80);
    expect(new Set(c.terms.map((t) => t.id)).size).toBe(80);
    expect(c.terms.map((t) => t.code)).toEqual(Array.from({ length: 80 }, (_, i) => `LGX ${String(i + 1).padStart(3, "0")}`));
  });

  it("term, ipa, en and vi text match content/source/digital-glossary.txt verbatim", () => {
    expect(parsed).toHaveLength(80);
    parsed.forEach((p, i) => {
      const t = c.terms[i]!;
      expect(t.term).toBe(p.term);
      expect(t.ipa).toBe(p.ipa);
      expect(t.en).toBe(p.en);
      expect(c.translation("vi", t.id)?.text).toBe(p.vn);
    });
  });

  it("every term has a valid topic", () => {
    const topics = new Set(c.topics.map((t) => t.id));
    expect(topics.size).toBe(6);
    c.terms.forEach((t) => expect(topics.has(t.topic)).toBe(true));
    c.topics.forEach((t) => {
      expect(t.name.en).toBeTruthy();
      expect(t.name.vi).toBeTruthy();
    });
  });

  it("every pair references existing terms and no term pairs with itself", () => {
    expect(c.pairs.length).toBeGreaterThan(0);
    c.pairs.forEach(([a, b]) => {
      expect(c.byId[a]).toBeDefined();
      expect(c.byId[b]).toBeDefined();
      expect(a).not.toBe(b);
    });
    expect(c.pairOf.demurrage).toContain("detention");
    expect(c.pairOf.detention).toContain("demurrage");
  });

  it('every vi translation has status "source"', () => {
    c.terms.forEach((t) => expect(c.translation("vi", t.id)?.status).toBe("source"));
  });

  it("returns undefined for languages without translations", () => {
    expect(c.translation("de", "demurrage")).toBeUndefined();
  });
});

const squash = (s: string) =>
  s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/[\s-]/g, "");

describe("examples (drafts)", () => {
  const c = loadContent();
  const all = (id: string) => c.examples(id, { includeDrafts: true });

  it("every term has 2 or 3 examples", () => {
    c.terms.forEach((t) => expect([2, 3], t.id).toContain(all(t.id).length));
  });

  it("each example contains its term (case-insensitive, allowing plural -s)", () => {
    c.terms.forEach((t) => all(t.id).forEach((e) => expect(squash(e.en), `${t.id}: ${e.en}`).toContain(squash(t.term))));
  });

  it("each example has a vi translation", () => {
    c.terms.forEach((t) =>
      all(t.id).forEach((e) => expect(c.exampleTranslation(e.id, "vi", { includeDrafts: true })?.text, e.id).toBeTruthy()),
    );
  });

  it("examples() hides drafts unless includeDrafts", () => {
    expect(all("demurrage").length).toBeGreaterThan(0);
    expect(c.examples("demurrage", { includeDrafts: false })).toEqual([]);
    const first = all("demurrage")[0]!;
    expect(c.exampleTranslation(first.id, "vi", { includeDrafts: false })).toBeUndefined();
  });

  it("example ids are unique", () => {
    const ids = c.terms.flatMap((t) => all(t.id).map((e) => e.id));
    expect(new Set(ids).size).toBe(ids.length);
  });
});
