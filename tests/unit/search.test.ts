import { describe, expect, it } from "vitest";
import { loadContent } from "../../src/content/load";
import { fold, searchTerms } from "../../src/content/search";

const c = loadContent();

describe("search", () => {
  it("fold strips Vietnamese diacritics and đ", () => {
    expect(fold("Thuế quan ĐẦU KÉO")).toBe("thue quan dau keo");
  });

  it('"thue" finds the 9 terms whose vi text contains "thuế"/"thuê"', () => {
    const expected = c.terms.filter((t) => fold(c.translation("vi", t.id)!.text).includes("thue") || fold(t.en).includes("thue") || fold(t.term).includes("thue"));
    const got = searchTerms(c, "thue", "vi");
    expect(got.map((t) => t.id).sort()).toEqual(expected.map((t) => t.id).sort());
    expect(got).toHaveLength(9);
  });

  it('"DEMUR" ranks Demurrage first', () => {
    expect(searchTerms(c, "DEMUR", "vi")[0]?.id).toBe("demurrage");
  });

  it("term matches rank above definition and translation matches", () => {
    const ids = searchTerms(c, "pallet", "vi").map((t) => t.id);
    expect(ids.slice(0, 2).sort()).toEqual(["pallet", "palletization"]);
    expect(ids.length).toBeGreaterThan(2);
  });

  it("empty query returns all 80 in glossary order", () => {
    const all = searchTerms(c, "   ", "vi");
    expect(all).toHaveLength(80);
    expect(all.map((t) => t.id)).toEqual(c.terms.map((t) => t.id));
  });

  it("does not search the translation of another language", () => {
    expect(searchTerms(c, "thue", "none")).toHaveLength(0);
  });
});
