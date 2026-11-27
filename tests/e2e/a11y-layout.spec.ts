import { expect, test } from "@playwright/test";

const cfg = (c: object) => Buffer.from(JSON.stringify(c)).toString("base64url");
const ROUTES = [
  "#/",
  "#/dictionary",
  "#/dictionary/demurrage",
  "#/practice",
  "#/progress",
  "#/settings",
  `#/play/choice?cfg=${cfg({ game: "choice", source: { kind: "all" }, count: 5, choiceType: "term-def" })}`,
  `#/play/flashcards?cfg=${cfg({ game: "flashcards", source: { kind: "all" }, count: 5, flashFront: "term" })}`,
  `#/play/matching?cfg=${cfg({ game: "matching", source: { kind: "all" }, count: "all", matchingPairs: 6 })}`,
  `#/play/typing?cfg=${cfg({ game: "typing", source: { kind: "all" }, count: 5 })}`,
];

/** Ported from the mockup audit: overflow, off-screen elements, tap targets, accessible names, WCAG AA contrast. */
const AUDIT = () => {
  const vw = document.documentElement.clientWidth;
  const res = { hOverflow: document.documentElement.scrollWidth - vw, offRight: [] as string[], smallTargets: [] as string[], noName: [] as string[], lowContrast: [] as string[] };
  const vis = (el: Element) => {
    const r = el.getBoundingClientRect();
    const cs = getComputedStyle(el);
    return r.width > 0 && r.height > 0 && cs.visibility !== "hidden" && cs.display !== "none";
  };
  const hiddenAncestor = (el: Element) => {
    for (let n: Element | null = el; n; n = n.parentElement) if (getComputedStyle(n).visibility === "hidden" || getComputedStyle(n).opacity === "0") return true;
    return false;
  };
  document.querySelectorAll("body *").forEach((el) => {
    if (!vis(el) || hiddenAncestor(el)) return;
    const r = el.getBoundingClientRect();
    if (r.right > vw + 1 && !el.closest(".heat-wrap, .dict-filters, svg, .xp-fly, .burst-dot, .card.under, .dict-detail")) res.offRight.push(`${el.tagName}.${el.className}`);
  });
  document.querySelectorAll("a[href], button, select, input, [role=option], [role=radio]").forEach((el) => {
    if (!vis(el) || hiddenAncestor(el)) return;
    // An input inside a .field wrapper is tapped through the wrapper: measure that.
    const r = (el.tagName === "INPUT" && el.closest(".field")) ? el.closest(".field")!.getBoundingClientRect() : el.getBoundingClientRect();
    const inlineText = el.tagName === "A" && getComputedStyle(el).display === "inline";
    if ((r.height < 40 || r.width < 40) && !inlineText && !el.closest(".yard")) res.smallTargets.push(`${el.tagName} "${((el as HTMLElement).innerText || el.getAttribute("aria-label") || "").trim().slice(0, 30)}" ${Math.round(r.width)}x${Math.round(r.height)}`);
    const labels = (el as HTMLInputElement).labels;
    const name = (el.getAttribute("aria-label") || (el as HTMLElement).innerText || el.getAttribute("title") || (labels && labels[0]?.innerText) || "").trim();
    if (!name) res.noName.push(el.outerHTML.slice(0, 90));
  });
  const parse = (c: string) => {
    const m = c.match(/rgba?\(([^)]+)\)/);
    if (!m) return null;
    const p = m[1]!.split(",").map(Number);
    return { r: p[0]!, g: p[1]!, b: p[2]!, a: p.length > 3 ? p[3]! : 1 };
  };
  const lum = ({ r, g, b }: { r: number; g: number; b: number }) => {
    const f = (v: number) => ((v /= 255) <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4));
    return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b);
  };
  const bgOf = (el: Element) => {
    for (let n: Element | null = el; n; n = n.parentElement) {
      const cs = getComputedStyle(n);
      const c = parse(cs.backgroundColor);
      if (c && c.a > 0.5) return c;
      if (cs.backgroundImage !== "none" && n !== el) return null;
    }
    return { r: 255, g: 255, b: 255, a: 1 };
  };
  const seen = new Set<string>();
  document.querySelectorAll("body *").forEach((el) => {
    if (!vis(el) || hiddenAncestor(el)) return;
    if (![...el.childNodes].some((n) => n.nodeType === 3 && n.textContent?.trim())) return;
    const cs = getComputedStyle(el);
    if (Number(cs.opacity) < 1 || el.closest(".is-dim, svg, [disabled], .is-matched")) return;
    const fg = parse(cs.color);
    const bg = bgOf(el);
    if (!fg || !bg) return;
    const L1 = lum(fg);
    const L2 = lum(bg);
    const ratio = (Math.max(L1, L2) + 0.05) / (Math.min(L1, L2) + 0.05);
    const size = parseFloat(cs.fontSize);
    const need = size >= 24 || (parseInt(cs.fontWeight) >= 700 && size >= 18.66) ? 3 : 4.5;
    if (ratio < need) {
      const k = el.className + cs.color;
      if (!seen.has(k)) {
        seen.add(k);
        res.lowContrast.push(`${ratio.toFixed(2)} "${el.textContent!.trim().slice(0, 30)}" ${cs.color}`);
      }
    }
  });
  return res;
};

const SIZES = [
  { name: "desktop", width: 1440, height: 900 },
  { name: "tablet", width: 834, height: 1112 },
  { name: "mobile", width: 390, height: 844 },
];

for (const route of ROUTES) {
  test(`layout and a11y: ${route.split("?")[0]}`, async ({ page, isMobile }) => {
    const errors: string[] = [];
    page.on("console", (m) => m.type() === "error" && errors.push(m.text()));
    page.on("pageerror", (e) => errors.push(String(e)));
    for (const size of SIZES.filter((s) => (isMobile ? s.name === "mobile" : s.name !== "mobile"))) {
      await page.setViewportSize({ width: size.width, height: size.height });
      await page.goto(route);
      await expect(page.locator("main").first()).toBeVisible();
      await page.waitForTimeout(700); // let entrance motion settle
      const r = await page.evaluate(AUDIT);
      expect.soft(r.hOverflow, `${size.name} horizontal overflow`).toBeLessThanOrEqual(0);
      expect.soft(r.offRight, `${size.name} off-screen`).toEqual([]);
      expect.soft(r.smallTargets, `${size.name} small targets`).toEqual([]);
      expect.soft(r.noName, `${size.name} unnamed controls`).toEqual([]);
      expect.soft(r.lowContrast, `${size.name} low contrast`).toEqual([]);
    }
    expect(errors).toEqual([]);
  });
}
