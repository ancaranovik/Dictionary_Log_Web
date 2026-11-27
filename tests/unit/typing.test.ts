import { describe, expect, it } from "vitest";
import { judge, letterPattern, normalizeAnswer } from "../../src/games/typing/normalize";

describe("typing answer checks", () => {
  it('"ad valorem" is correct for Advalorem', () => expect(judge("ad valorem", "Advalorem")).toBe("correct"));
  it('"Entrepôt" is correct for Entrepot', () => expect(judge("Entrepôt", "Entrepot")).toBe("correct"));
  it("case, spaces and hyphens are ignored", () => {
    expect(judge("  PUT-AWAY ", "Putaway")).toBe("correct");
    expect(normalizeAnswer(" Trans-Shipment ")).toBe("transshipment");
  });
  it('"Demurage" is almost', () => expect(judge("Demurage", "Demurrage")).toBe("almost"));
  it("one substitution or extra letter is almost", () => {
    expect(judge("Tarf", "Tare")).toBe("almost");
    expect(judge("Taree", "Tare")).toBe("almost");
  });
  it("two edits or an empty answer is wrong", () => {
    expect(judge("Detention", "Demurrage")).toBe("wrong");
    expect(judge("Tra", "Tare")).toBe("wrong");
    expect(judge("   ", "Tare")).toBe("wrong");
  });
  it("letter pattern shows the first letter and the length", () => {
    expect(letterPattern("Demurrage", 1)).toBe("D _ _ _ _ _ _ _ _");
    expect(letterPattern("Demurrage", 0)).toBe("_ _ _ _ _ _ _ _ _");
  });
});
