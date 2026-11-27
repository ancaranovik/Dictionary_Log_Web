/** Interface languages and vocabulary-translation languages. Only reviewed ones are selectable. */
export interface LanguageInfo {
  code: string;
  native: string;
  english: string;
  /** Interface (UI strings) translated and reviewed. */
  ui: boolean;
  /** Term meanings translated and reviewed (content/translations/<code>.json). */
  translation: boolean;
}

export const LANGUAGES: LanguageInfo[] = [
  { code: "en", native: "English", english: "English", ui: true, translation: false },
  { code: "vi", native: "Tiếng Việt", english: "Vietnamese", ui: true, translation: true },
  { code: "zh", native: "中文", english: "Chinese", ui: false, translation: false },
  { code: "ja", native: "日本語", english: "Japanese", ui: false, translation: false },
  { code: "ko", native: "한국어", english: "Korean", ui: false, translation: false },
  { code: "de", native: "Deutsch", english: "German", ui: false, translation: false },
  { code: "fr", native: "Français", english: "French", ui: false, translation: false },
  { code: "es", native: "Español", english: "Spanish", ui: false, translation: false },
];

export function isSelectable(code: string, kind: "ui" | "translation"): boolean {
  return LANGUAGES.some((l) => l.code === code && l[kind]);
}
