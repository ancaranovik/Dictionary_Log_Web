import { describe, expect, it } from "vitest";
import { findTerm } from "../../src/content/highlight";

describe("findTerm (example highlighting)", () => {
  it("finds a plain headword", () => {
    const s = "Clear customs quickly to avoid demurrage charges at the port.";
    const r = findTerm(s, "Demurrage")!;
    expect(s.slice(r.start, r.end)).toBe("demurrage");
  });
  it('matches "ad valorem" for the glossary spelling "Advalorem"', () => {
    const s = "The importer paid a 10% ad valorem duty on the declared value.";
    const r = findTerm(s, "Advalorem")!;
    expect(s.slice(r.start, r.end)).toBe("ad valorem");
  });
  it("allows a plural -s", () => {
    const s = "Finding backhauls cuts empty miles.";
    const r = findTerm(s, "Backhaul")!;
    expect(s.slice(r.start, r.end)).toBe("backhauls");
  });
  it("ignores diacritics and hyphens", () => {
    const s = "Goods stored at the entrepôt can be re-exported; the put-away is fast.";
    expect(s.slice(findTerm(s, "Entrepot")!.start, findTerm(s, "Entrepot")!.end)).toBe("entrepôt");
    expect(s.slice(findTerm(s, "Putaway")!.start, findTerm(s, "Putaway")!.end)).toBe("put-away");
  });
  it("returns null when the term is absent", () => {
    expect(findTerm("Nothing here.", "Tare")).toBeNull();
  });
  it("does not match inside another word", () => {
    expect(findTerm("The Bundestag met.", "Tag")).toBeNull();
  });
});

import { loadContent } from "../../src/content/load";
describe("every example highlights its headword", () => {
  it("findTerm locates the term in all example sentences", () => {
    const c = loadContent();
    const misses = c.terms.flatMap((t) => c.examples(t.id, { includeDrafts: true }).filter((e) => !findTerm(e.en, t.term)).map((e) => e.id));
    expect(misses).toEqual([]);
  });
});

describe("inflections", () => {
  it('highlights "chartered" for Charter', () => {
    const s = "The company chartered a whole aircraft.";
    const r = findTerm(s, "Charter")!;
    expect(s.slice(r.start, r.end)).toBe("chartered");
  });
});
