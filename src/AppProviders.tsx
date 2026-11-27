import { useEffect, type ReactNode } from "react";
import { I18nextProvider } from "react-i18next";
import type { i18n } from "i18next";
import { LearningProvider, useLearning } from "./local/LearningProvider";
import type { LearningStore } from "./local/store";

/** Keeps i18next and <html lang> in step with the learner's interface language. */
function LanguageSync({ i18n }: { i18n: i18n }) {
  const { uiLanguage } = useLearning();
  useEffect(() => {
    if (i18n.language !== uiLanguage) void i18n.changeLanguage(uiLanguage);
    document.documentElement.lang = uiLanguage;
  }, [i18n, uiLanguage]);
  return null;
}

/** Exposes the sync status on <html data-sync> (styling hooks and end-to-end checks). */
function SyncStatusAttr() {
  const { syncStatus } = useLearning();
  useEffect(() => {
    document.documentElement.dataset.sync = syncStatus;
  }, [syncStatus]);
  return null;
}

export function AppProviders({ store, i18n, children }: { store: LearningStore; i18n: i18n; children: ReactNode }) {
  return (
    <I18nextProvider i18n={i18n}>
      <LearningProvider store={store}>
        <LanguageSync i18n={i18n} />
        <SyncStatusAttr />
        {children}
      </LearningProvider>
    </I18nextProvider>
  );
}
