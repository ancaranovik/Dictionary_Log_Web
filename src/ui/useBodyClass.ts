import { useEffect } from "react";

/** Adds a class to <body> while the screen is mounted (full-page screens restyle the backdrop). */
export function useBodyClass(name: string): void {
  useEffect(() => {
    document.body.classList.add(name);
    return () => document.body.classList.remove(name);
  }, [name]);
}
