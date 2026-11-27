import { describe, expect, it } from "vitest";
import en from "../../src/i18n/en.json";
import vi from "../../src/i18n/vi.json";
import { createI18n } from "../../src/i18n";
import { LANGUAGES, isSelectable } from "../../src/i18n/languages";

type Tree = { [k: string]: string | Tree };
const flatten = (t: Tree, prefix = ""): Record<string, string> =>
  Object.entries(t).reduce<Record<string, string>>((acc, [k, v]) => {
    const key = prefix ? `${prefix}.${k}` : k;
    return typeof v === "string" ? { ...acc, [key]: v } : { ...acc, ...flatten(v, key) };
  }, {});

// Vietnamese has no plural categories, so "_one" keys exist only in English.
const withoutPluralSuffix = (keys: string[]) => [...new Set(keys.map((k) => k.replace(/_(one|other)$/, "")))].sort();

describe("i18n", () => {
  const fen = flatten(en as Tree);
  const fvi = flatten(vi as Tree);

  it("en and vi have identical key sets", () => {
    expect(withoutPluralSuffix(Object.keys(fvi))).toEqual(withoutPluralSuffix(Object.keys(fen)));
  });

  it("no string in en.json or vi.json is empty", () => {
    for (const [k, v] of Object.entries({ ...fen, ...fvi })) expect(v.trim(), k).not.toBe("");
  });

  it('pluralised strings render "1 term"/"80 terms"', async () => {
    const i18n = await createI18n("en");
    expect(i18n.t("common.terms", { count: 1 })).toBe("1 term");
    expect(i18n.t("common.terms", { count: 80 })).toBe("80 terms");
    await i18n.changeLanguage("vi");
    expect(i18n.t("common.terms", { count: 80 })).toBe("80 thuật ngữ");
  });

  it("coming-soon languages cannot be selected", () => {
    expect(LANGUAGES.map((l) => l.code)).toEqual(["en", "vi", "zh", "ja", "ko", "de", "fr", "es"]);
    expect(LANGUAGES.filter((l) => isSelectable(l.code, "ui")).map((l) => l.code)).toEqual(["en", "vi"]);
    expect(LANGUAGES.filter((l) => isSelectable(l.code, "translation")).map((l) => l.code)).toEqual(["vi"]);
    expect(isSelectable("de", "ui")).toBe(false);
  });
});
