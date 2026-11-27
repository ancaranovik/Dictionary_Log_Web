/**
 * Design-review preview states (?preview=skeleton, ?preview=drafts, …).
 * Enabled only in dev and in the dedicated e2e build mode. The production build compiles this to `false`,
 * so no developer control or preview state can reach real users.
 */
export const PREVIEW_ENABLED: boolean = import.meta.env.DEV || import.meta.env.MODE === "e2e";

export function previewFlag(search: string, flag: string): boolean {
  if (!PREVIEW_ENABLED) return false;
  return new URLSearchParams(search).getAll("preview").some((v) => v.split(",").includes(flag));
}

/** Draft (unreviewed) examples are visible only while developing, or in e2e preview with ?preview=drafts. */
export function showDrafts(search: string): boolean {
  return import.meta.env.DEV || previewFlag(search, "drafts");
}
