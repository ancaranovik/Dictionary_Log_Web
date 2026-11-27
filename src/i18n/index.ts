import i18next, { type i18n } from "i18next";
import { initReactI18next } from "react-i18next";
import en from "./en.json";
import vi from "./vi.json";

export const resources = { en: { translation: en }, vi: { translation: vi } } as const;

/** Creates an isolated i18next instance (tests) or the app instance when `react` is true. */
export async function createI18n(lng: "en" | "vi", react = false): Promise<i18n> {
  const instance = i18next.createInstance();
  if (react) instance.use(initReactI18next);
  await instance.init({
    lng,
    fallbackLng: "en",
    resources,
    interpolation: { escapeValue: false }, // React escapes
    returnNull: false,
  });
  return instance;
}
