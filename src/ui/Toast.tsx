import { useEffect, useSyncExternalStore } from "react";
import { createPortal } from "react-dom";
import { Icon } from "./Icon";

// One app-wide toast (port of the mockups' `.toast`). A module store, so a message survives a
// route change (account deleted → Home) and any screen can raise it without a provider.

interface ToastState {
  text: string;
  /** Changes on every show(), so the same text shown twice restarts the timer. */
  n: number;
  visible: boolean;
}

let state: ToastState = { text: "", n: 0, visible: false };
const listeners = new Set<() => void>();

function set(next: ToastState): void {
  state = next;
  for (const cb of [...listeners]) cb();
}

export function showToast(text: string): void {
  set({ text, n: state.n + 1, visible: true });
}

export const TOAST_MS = 2400;

function subscribe(cb: () => void): () => void {
  listeners.add(cb);
  return () => listeners.delete(cb);
}

const snapshot = () => state;

/** Rendered once (in the router root). Screen readers hear each message through the status region. */
export function ToastHost() {
  const s = useSyncExternalStore(subscribe, snapshot, snapshot);
  useEffect(() => {
    if (!s.visible) return;
    const timer = setTimeout(() => set({ ...state, visible: false }), TOAST_MS);
    return () => clearTimeout(timer);
  }, [s.n, s.visible]);
  // Outside #root, so a modal's `inert` never silences it. The live region is always in the page
  // and holds the message only while it shows; the sliding pill is its visual twin.
  return createPortal(
    <>
      <div className="sr-only" role="status" aria-live="polite">
        {s.visible ? s.text : ""}
      </div>
      <div className={`toast${s.visible ? " show" : ""}`} aria-hidden="true" data-testid="toast">
        <Icon name="check" />
        <span>{s.text}</span>
      </div>
    </>,
    document.body,
  );
}
