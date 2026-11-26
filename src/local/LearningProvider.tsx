import { createContext, useContext, useSyncExternalStore } from "react";
import type { ReactNode } from "react";
import type { LearningSnapshot, LearningStore } from "./store";

const StoreContext = createContext<LearningStore | null>(null);

export function LearningProvider({
  store,
  children,
}: {
  store: LearningStore;
  children: ReactNode;
}) {
  return <StoreContext.Provider value={store}>{children}</StoreContext.Provider>;
}

export function useLearningStore(): LearningStore {
  const store = useContext(StoreContext);
  if (!store) throw new Error("useLearningStore must be used inside <LearningProvider>");
  return store;
}

export function useLearning(): LearningSnapshot {
  const store = useLearningStore();
  return useSyncExternalStore(store.subscribe, store.getSnapshot, store.getSnapshot);
}
