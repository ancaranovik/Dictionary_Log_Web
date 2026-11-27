import { useTranslation } from "react-i18next";
import type { Status } from "../learning/types";

const FILL: Record<Status, number> = { new: 0, learning: 4, familiar: 8, mastered: 12 };

/** A container that fills as a word is learned: shape + colour, never colour alone. */
export function StatusGlyph({ status }: { status: Status }) {
  const fill = FILL[status];
  return (
    <svg className="status-dot" viewBox="0 0 14 14" aria-hidden="true" focusable="false">
      <rect x="0.75" y="0.75" width="12.5" height="12.5" rx="3" fill="#fff" stroke="var(--s-c)" strokeWidth="1.5" />
      {fill > 0 && <rect x="1.5" y={12.5 - fill} width="11" height={fill} rx="2" fill="var(--s-c)" />}
      {status === "mastered" && (
        <path d="M4.2 7.3l2 2 3.6-3.8" stroke="#223075" strokeWidth="1.6" fill="none" strokeLinecap="round" strokeLinejoin="round" />
      )}
    </svg>
  );
}

export function StatusChip({ status, showLabel = true }: { status: Status; showLabel?: boolean }) {
  const { t } = useTranslation();
  return (
    <span className="status" data-s={status} title={t(`status.${status}`)}>
      <StatusGlyph status={status} />
      {showLabel ? t(`status.${status}`) : <span className="sr-only">{t(`status.${status}`)}</span>}
    </span>
  );
}
