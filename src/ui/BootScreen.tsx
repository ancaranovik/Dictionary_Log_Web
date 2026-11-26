import { useEffect, useState } from "react";

/** The boot screen only appears if loading takes longer than this. A fast start never flashes it. */
export const BOOT_SHOW_DELAY_MS = 300;
const LEAVE_MS = 300;
const STATUS = ["Unloading the glossary", "Checking your account", "Opening your yard"];

/** Branded loading screen. There is no artificial delay: it reflects real readiness only. */
export function BootScreen({ ready }: { ready: boolean }) {
  const [shown, setShown] = useState(false);
  const [gone, setGone] = useState(false);
  const [statusIndex, setStatusIndex] = useState(0);

  useEffect(() => {
    if (ready) return;
    const show = setTimeout(() => setShown(true), BOOT_SHOW_DELAY_MS);
    const rotate = setInterval(() => setStatusIndex((i) => Math.min(i + 1, STATUS.length - 1)), 900);
    return () => {
      clearTimeout(show);
      clearInterval(rotate);
    };
  }, [ready]);

  const leaving = ready && shown;
  useEffect(() => {
    if (!leaving) return;
    const t = setTimeout(() => setGone(true), LEAVE_MS);
    return () => clearTimeout(t);
  }, [leaving]);

  if (gone || (ready && !shown)) return null;

  const cls = ["boot", shown ? "is-visible" : "", leaving ? "is-leaving" : ""].filter(Boolean).join(" ");
  return (
    <div className={cls} role="status" aria-live="polite">
      <div className="boot-inner">
        <svg className="boot-art" viewBox="0 0 180 170" aria-hidden="true" focusable="false">
          <ellipse className="boot-shadow" cx="96" cy="150" rx="34" ry="10" fill="#C3C9EE" />
          <path d="M22 160V18h8v142zM22 18h132v8H22z" fill="#DDE1F8" />
          <path d="M30 26l22 22M52 26L30 48" stroke="#C3C9EE" strokeWidth="3" />
          <rect x="86" y="24" width="20" height="10" rx="2" fill="#B9C0EC" />
          <line className="boot-cable" x1="96" y1="34" x2="96" y2="96" stroke="#8A93C9" strokeWidth="2" />
          <g className="boot-box">
            <path d="M96 92l34 17-34 17-34-17z" fill="#F38BE4" />
            <path d="M62 109l34 17v26l-34-17z" fill="#E04FCF" />
            <path d="M130 109l-34 17v26l34-17z" fill="#B2309F" />
            <path d="M70 116v20M78 120v20M86 124v20M106 124v20M114 120v20M122 116v20" stroke="#fff" strokeOpacity=".35" strokeWidth="1.5" />
          </g>
        </svg>
        <span className="boot-word">LGX</span>
        <span className="boot-lane" aria-hidden="true"><span /></span>
        <span className="boot-status">{STATUS[statusIndex]}</span>
      </div>
    </div>
  );
}
