"use client";

import { useEffect, useRef, type ReactNode } from "react";

// The handbook's rows. On a screen 981 px or wider they lie open, side by side;
// without a script, and on anything narrower, they are closed rows that open on a press.

const OPEN_FROM = "(min-width: 981px)";

export function BookRows({ children }: { children: ReactNode }) {
  const rows = useRef<HTMLUListElement>(null);
  useEffect(() => {
    if (!window.matchMedia(OPEN_FROM).matches) return;
    rows.current?.querySelectorAll("details").forEach((row) => {
      row.open = true;
    });
  }, []);
  return (
    <ul className="rows book" ref={rows}>
      {children}
    </ul>
  );
}
