import type { CSSProperties } from "react";

/** Shimmering placeholder while account data loads (styles in motion.css). */
export function Skeleton({ width = "100%", height = 14, radius = 8, style }: { width?: number | string; height?: number | string; radius?: number; style?: CSSProperties }) {
  return <span className="skel" aria-hidden="true" style={{ width, height, borderRadius: radius, ...style }} />;
}
