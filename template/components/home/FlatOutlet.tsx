import type { CSSProperties } from "react";
import { CABLES, type Cable } from "@/lib/web/home";

// One outlet of the flat strip, drawn with no picture: the board behind it, the
// rocker with its lamp, the socket's face and slots, and the plug with its cord.
// The row's data-state does the rest through the styles: no plug for "none", a lit
// lamp for "working" and "done", an orange one for "blocked", plug in and lamp off
// for "quiet". It is a picture of the words beside it, so a screen reader skips it.

/** A chalk cable is drawn a shade darker on the flat strip, so it shows on a light body. */
const CHALK_ON_THE_FLAT_STRIP = "#D9D3C4";

/** The color a cable is drawn in on a light outlet. */
export function cableColor(cable: Cable): string | undefined {
  return cable === "chalk" ? CHALK_ON_THE_FLAT_STRIP : CABLES[cable];
}

export function FlatOutlet({ cable }: { cable: Cable }) {
  return (
    <span className="outlet" style={{ "--cable": cableColor(cable) } as CSSProperties}>
      <b className="board"></b>
      <svg viewBox="0 0 187 96" aria-hidden="true">
        <rect className="rocker" x="24" y="46" width="19" height="25" rx="2.5" />
        <rect className="lamp" x="31.6" y="52" width="3.8" height="13" rx="1.9" />
        <path className="face" d="M53 74V54a19 19 0 0 1 37 0v20" />
        <g className="slots">
          <rect x="72" y="50" width="11" height="2.6" />
          <rect x="73" y="64" width="9" height="2.6" />
          <path d="M68 55v6h-3.6a3 3 0 0 1 0-6z" />
        </g>
        <g className="plug">
          <path className="cord" d="M71 34C71 8 80 8 90 16c16 13 30 41 66 43h36" />
          <path d="M60.5 44.5l6-9h9l6 9v25a4 4 0 0 1-4 4h-13a4 4 0 0 1-4-4z" />
          <path className="shade" d="M60.5 44.5l6-9h9l6 9v25a4 4 0 0 1-4 4h-13a4 4 0 0 1-4-4z" />
          <path className="rib" d="M66.4 32h9.4M66.8 28h9.2" />
        </g>
      </svg>
    </span>
  );
}
