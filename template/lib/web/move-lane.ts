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

/**
 * Names the server data a card was drawn from. The history count is in there
 * because history is ordered by each event's own timestamp, so an event that
 * lands later can sort before the current last entry and leave its id unchanged.
 */
export function laneVersion(itemId: string, historyIds: ReadonlyArray<string | undefined>): string {
  return `${itemId}:${historyIds.length}:${historyIds.at(-1) ?? ""}`;
}
