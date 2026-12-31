import type { Lane } from "./types";

// Which lane the "Move to" menu shows. A pick lasts exactly until server data
// newer than the one it was picked on arrives; then the item's lane wins.

export interface PickedLane {
  lane: Lane;
  version: string;
}

export function laneToShow(picked: PickedLane | null, current: Lane, version: string): Lane {
  return picked !== null && picked.version === version ? picked.lane : current;
}
