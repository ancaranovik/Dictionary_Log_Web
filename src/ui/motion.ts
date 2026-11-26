/* Motion helpers (Web Animations API). Transform and opacity only; every helper honours reduced motion. */
const EASE_OUT = "cubic-bezier(0.22, 1, 0.36, 1)";
const EASE_IN_OUT = "cubic-bezier(0.65, 0, 0.35, 1)";

export function prefersReducedMotion(): boolean {
  return typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches;
}

/** Count a number up from its current value with an ease-out curve. */
export function countUp(el: HTMLElement, to: number, opts: { prefix?: string; suffix?: string; duration?: number; delay?: number } = {}): void {
  const { prefix = "", suffix = "", duration = 700, delay = 0 } = opts;
  const from = Number(el.dataset.value ?? el.textContent?.replace(/[^\d-]/g, "") ?? 0) || 0;
  el.dataset.value = String(to);
  const format = (v: number) => prefix + v.toLocaleString("en") + suffix;
  if (prefersReducedMotion() || from === to) {
    el.textContent = format(to);
    return;
  }
  const t0 = performance.now() + delay;
  const tick = (t: number) => {
    const k = Math.min(1, Math.max(0, (t - t0) / duration));
    el.textContent = format(Math.round(from + (to - from) * (1 - Math.pow(1 - k, 3))));
    if (k < 1) requestAnimationFrame(tick);
  };
  requestAnimationFrame(tick);
}

/** A "+14" chip that rises from one element and flies into another (XP rewards). */
export function flyTo(from: Element, to: Element, text: string): Promise<void> {
  if (prefersReducedMotion()) return Promise.resolve();
  const a = from.getBoundingClientRect();
  const b = to.getBoundingClientRect();
  const chip = document.createElement("span");
  chip.className = "xp-fly";
  chip.textContent = text;
  chip.setAttribute("aria-hidden", "true");
  document.body.appendChild(chip);
  const w = chip.offsetWidth;
  const h = chip.offsetHeight;
  const x0 = a.left + a.width / 2 - w / 2;
  const y0 = a.top + a.height / 2 - h / 2;
  const x1 = b.left + b.width / 2 - w / 2;
  const y1 = b.top + b.height / 2 - h / 2;
  const anim = chip.animate(
    [
      { transform: `translate(${x0}px, ${y0}px) scale(0.6)`, opacity: 0 },
      { transform: `translate(${x0}px, ${y0 - 36}px) scale(1.05)`, opacity: 1, offset: 0.28 },
      { transform: `translate(${x0}px, ${y0 - 40}px) scale(1)`, opacity: 1, offset: 0.42 },
      { transform: `translate(${x1}px, ${y1}px) scale(0.45)`, opacity: 0.2 },
    ],
    { duration: 900, easing: EASE_IN_OUT },
  );
  return anim.finished.then(() => chip.remove(), () => chip.remove());
}

/** A small burst of dots around an element (combo milestones). */
export function burst(el: Element, colors = ["#E04FCF", "#8EE65A", "#5FBCFE", "#8972F6"]): void {
  if (prefersReducedMotion()) return;
  const r = el.getBoundingClientRect();
  const cx = r.left + r.width / 2;
  const cy = r.top + r.height / 2;
  for (let i = 0; i < 10; i++) {
    const d = document.createElement("span");
    d.className = "burst-dot";
    d.setAttribute("aria-hidden", "true");
    d.style.background = colors[i % colors.length]!;
    d.style.left = `${cx - 3}px`;
    d.style.top = `${cy - 3}px`;
    document.body.appendChild(d);
    const ang = (Math.PI * 2 * i) / 10 + Math.random() * 0.4;
    const dist = 26 + Math.random() * 18;
    d.animate(
      [
        { transform: "translate(0,0) scale(1)", opacity: 1 },
        { transform: `translate(${Math.cos(ang) * dist}px, ${Math.sin(ang) * dist}px) scale(0.3)`, opacity: 0 },
      ],
      { duration: 560 + Math.random() * 160, easing: EASE_OUT },
    ).finished.then(() => d.remove(), () => d.remove());
  }
}

/** Retrigger the shared "pulse" keyframe on an element. */
export function pulse(el: Element): void {
  el.classList.remove("pulse");
  void (el as HTMLElement).offsetWidth;
  el.classList.add("pulse");
}
