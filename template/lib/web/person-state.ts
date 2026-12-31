import type { Board } from "./types";

// Who a person is on the board: one of five states, from one function over
// the fold, so the light, the word and the count cannot disagree.
// Not built yet: tests/web/person-state.test.ts says what it must do.

export type PersonStateName = "none" | "done" | "blocked" | "working" | "quiet";

/** Checked in this order; the first that is true wins. */
export const PERSON_STATE_ORDER: readonly PersonStateName[] = [];

export interface PersonState {
  id: string;
  state: PersonStateName;
  /** What stands beside the name: "Not connected", "Done", "Blocked, 8 min", "Working, 31 min", "Quiet, 2 h". */
  words: string;
  /** When this state began, in ms. Null for "none" and "done", which show no time. */
  sinceMs: number | null;
  /** The item the state is about: the blocked one, or the one being worked on. Null when there is none. */
  itemId: string | null;
}

/** How long, in the board's words: "8 min", "2 h", "3 days". */
export function durationWords(_ms: number): string {
  return "";
}

export function personState(_board: Board, id: string, _nowMs: number): PersonState {
  return { id, state: "none", words: "", sinceMs: null, itemId: null };
}

/** One state per person, in team.json order. */
export function personStates(_board: Board, _nowMs: number): PersonState[] {
  return [];
}
