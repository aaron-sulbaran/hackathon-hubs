import type { CSSProperties } from "react";
import { flagNameSize, flagWidth } from "@/lib/web/connect";
import { CABLES, type Cable } from "@/lib/web/home";

// One outlet of the strip, drawn large, and the plug with the person's name on its
// flag. The styles place the plug by the data-step on the page's root: in front of
// the outlet, at it, or in it. Nothing here can be pressed. It is a picture of the
// words beside it, so a screen reader skips it.

/** A chalk cable is drawn a shade darker on the flat strip, as on the home page. */
const CHALK_ON_THE_FLAT_STRIP = "#D9D3C4";

const FLAG_LEFT = 372;
const FLAG_MIDDLE = 120;
/** From the middle of the letters down to the line they stand on, as a share of their size. */
const MIDDLE_TO_BASELINE = 0.35;

function Flag({ name }: { name: string }) {
  const width = flagWidth(name);
  const size = flagNameSize(name);
  return (
    <>
      <rect className="flag" x={FLAG_LEFT} y="84" width={width} height="72" rx="6" />
      <text x={FLAG_LEFT + width / 2} y={FLAG_MIDDLE + size * MIDDLE_TO_BASELINE} style={{ "--name": `${size}px` } as CSSProperties}>
        {name}
      </text>
    </>
  );
}

export function Scene({ name, cable }: { name: string | null; cable: Cable }) {
  const color = cable === "chalk" ? CHALK_ON_THE_FLAT_STRIP : CABLES[cable];
  return (
    <div className="flat-connect" style={{ "--cable": color } as CSSProperties}>
      <svg viewBox="0 0 760 520" aria-hidden="true">
        <rect className="under" x="8" y="470" width="344" height="30" rx="10" />
        <rect className="side" x="0" y="60" width="360" height="424" rx="30" />
        <rect className="plate" x="0" y="20" width="360" height="424" rx="30" />
        <rect className="rocker" x="52" y="184" width="76" height="100" rx="9" />
        <rect className="lamp" x="82" y="208" width="16" height="52" rx="8" />
        <path className="face" d="M168 296V216a76 76 0 0 1 148 0v80" />
        <g className="slots">
          <rect x="244" y="200" width="44" height="11" />
          <rect x="248" y="256" width="36" height="11" />
          <path d="M228 220v26h-15a13 13 0 0 1 0-26z" />
        </g>
        <g className="plug">
          <path className="cord" d="M242 150C242 40 286 34 330 70c40 36 90 50 160 50h700" />
          {name !== null && <Flag name={name} />}
          <path className="body" d="M200 184l24-36h36l24 36v100a16 16 0 0 1-16 16h-52a16 16 0 0 1-16-16z" />
          <path className="shade" d="M200 184l24-36h36l24 36v100a16 16 0 0 1-16 16h-52a16 16 0 0 1-16-16z" />
        </g>
      </svg>
    </div>
  );
}
