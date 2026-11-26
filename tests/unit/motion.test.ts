import { afterEach, describe, expect, it, vi } from "vitest";
import { countUp, flyTo, prefersReducedMotion } from "../../src/ui/motion";

function mockReducedMotion(on: boolean) {
  vi.stubGlobal("matchMedia", (q: string) => ({ matches: on && q.includes("reduce"), media: q, addEventListener() {}, removeEventListener() {} }));
}

describe("motion helpers", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("flyTo resolves immediately when reduced motion is set", async () => {
    mockReducedMotion(true);
    const a = document.createElement("div");
    const b = document.createElement("div");
    document.body.append(a, b);
    await expect(flyTo(a, b, "+10")).resolves.toBeUndefined();
    expect(document.querySelector(".xp-fly")).toBeNull();
  });

  it("countUp sets the final value at once under reduced motion", () => {
    mockReducedMotion(true);
    const el = document.createElement("strong");
    el.textContent = "230";
    countUp(el, 244);
    expect(el.textContent).toBe("244");
  });

  it("prefersReducedMotion reflects the media query", () => {
    mockReducedMotion(false);
    expect(prefersReducedMotion()).toBe(false);
  });
});
