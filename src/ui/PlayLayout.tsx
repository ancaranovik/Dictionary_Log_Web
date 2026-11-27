import { forwardRef, type ReactNode } from "react";
import { Link } from "react-router";
import { useTranslation } from "react-i18next";
import { Icon } from "./Icon";

export type SegmentState = "todo" | "now" | "ok" | "bad";

/** Focused play chrome: quit, segmented progress, combo and live XP. No navigation, no distractions. */
export const PlayLayout = forwardRef<HTMLElement, {
  segments: SegmentState[];
  combo: number;
  xp: number;
  children: ReactNode;
  footer?: ReactNode;
  mainClass?: string;
}>(function PlayLayout({ segments, combo, xp, children, footer, mainClass = "play-main" }, xpRef) {
  const { t } = useTranslation();
  const done = segments.filter((s) => s === "ok" || s === "bad").length;
  return (
    <div className="play-screen">
      <header className="play-bar">
        <Link className="icon-btn" to="/practice" aria-label={t("play.quit")} viewTransition>
          <Icon name="x" />
        </Link>
        <div className="play-progress" role="progressbar" aria-label={t("play.progress")} aria-valuemin={0} aria-valuemax={segments.length} aria-valuenow={done}>
          {segments.map((s, i) => (
            <span key={i} className={s === "ok" ? "done ok" : s === "bad" ? "done bad" : s === "now" ? "now" : ""} />
          ))}
        </div>
        <div className="play-stats">
          <span className={`combo${combo >= 2 ? " on" : ""}`} aria-live="polite">
            {combo >= 2 && (
              <>
                <Icon name="flame" size="sm" />
                <span>{t("play.combo", { count: combo })}</span>
              </>
            )}
          </span>
          <span className="stat-inline xp-live">
            <Icon name="bolt" className="bolt" />
            <strong ref={xpRef as React.Ref<HTMLElement>}>{xp}</strong>
          </span>
        </div>
      </header>
      <main className={mainClass}>{children}</main>
      {footer}
    </div>
  );
});
