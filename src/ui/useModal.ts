import { useEffect } from "react";
import type { KeyboardEvent, RefObject } from "react";

const FOCUSABLE = 'button:not([disabled]), input:not([disabled]), select:not([disabled]), a[href], [tabindex]:not([tabindex="-1"])';

/**
 * Modal behaviour shared by the dialogs (same as MergePrompt): while open the app behind (#root) is
 * `inert`, `initial` gets focus, and on close focus returns to where it was. The dialog must be
 * portalled outside #root. Returns the dialog's keydown handler: Tab cycles inside the dialog and
 * Escape calls `onEscape` (when given).
 */
export function useModal(
  dialog: RefObject<HTMLElement | null>,
  initial: RefObject<HTMLElement | null>,
  onEscape?: () => void,
): (e: KeyboardEvent<HTMLElement>) => void {
  useEffect(() => {
    const returnTo = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const app = document.getElementById("root");
    app?.setAttribute("inert", "");
    initial.current?.focus();
    return () => {
      app?.removeAttribute("inert");
      if (returnTo?.isConnected) returnTo.focus();
    };
    // Runs once per mount: the dialog is mounted only while open.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (e) => {
    if (e.key === "Escape") {
      e.preventDefault();
      onEscape?.();
      return;
    }
    if (e.key !== "Tab") return;
    const focusable = [...(dialog.current?.querySelectorAll<HTMLElement>(FOCUSABLE) ?? [])];
    const first = focusable[0];
    const last = focusable[focusable.length - 1];
    if (!first || !last) return;
    if (e.shiftKey && document.activeElement === first) {
      e.preventDefault();
      last.focus();
    } else if (!e.shiftKey && document.activeElement === last) {
      e.preventDefault();
      first.focus();
    }
  };
}
