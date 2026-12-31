import type { CSSProperties } from "react";
import { cableColor } from "@/components/home/FlatOutlet";
import { CABLES, type Cable } from "@/lib/web/home";

// The outlets beside the names, cut out of the flat strip and drawn with no picture:
// one with the person's plug in it, and one with three cords for everyone. Each is a
// picture of the name beside it, so a screen reader skips it.

function Tile() {
  return (
    <>
      <rect className="side" x="2" y="12" width="44" height="47" rx="7" />
      <rect className="body" x="2" y="8" width="44" height="47" rx="7" />
    </>
  );
}

export function PersonOutlet({ cable }: { cable: Cable }) {
  return (
    <svg className="part" viewBox="0 0 60 60" aria-hidden="true" style={{ "--cable": cableColor(cable) } as CSSProperties}>
      <Tile />
      <path className="face" d="M9 48V31a15 15 0 0 1 30 0v17" />
      <path className="cord" d="M24 22V13C24 3 34 3 40 9S50 19 60 19" />
      <path className="plug" d="M14.5 29l5.5-8h8l5.5 8v18a4 4 0 0 1-4 4h-11a4 4 0 0 1-4-4z" />
      <path className="shade" d="M14.5 29l5.5-8h8l5.5 8v18a4 4 0 0 1-4 4h-11a4 4 0 0 1-4-4z" />
    </svg>
  );
}

export function EveryoneOutlet() {
  return (
    <svg className="part" viewBox="0 0 60 60" aria-hidden="true">
      <Tile />
      <path className="three" stroke={CABLES.pink} d="M13 21v21" />
      <path className="three" stroke={CABLES.sky} d="M24 21v21" />
      <path className="three" stroke={CABLES.green} d="M35 21v21" />
    </svg>
  );
}
