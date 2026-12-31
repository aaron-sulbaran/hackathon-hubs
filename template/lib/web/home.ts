import type { PersonStateName } from "./person-state";
import type { AgendaEntry } from "./playbook";
import type { Board } from "./types";

// What the home page is built from: the clock, what needs a person, who is on
// what, and the latest posts, as plain data. The page only lays it out, so the
// same facts stand in the HTML whether or not a script ever runs.
// Not built yet: tests/web/home.test.ts says what each function must return.

export interface HomeInput {
  board: Board;
  nowMs: number;
  /** When hacking starts and when submissions close, in ms. Null when the hub has no such date. */
  startMs: number | null;
  deadlineMs: number | null;
  /** The teammate holding this device, or null when nobody is picked. */
  who: string | null;
  /** The schedule, for the "Next:" line under "Nothing needs you." */
  agenda?: AgendaEntry[];
  /** Questions the home page leaves to their own pages, by title. */
  quietQuestion?: (title: string) => boolean;
}

// ---------- the clock ----------

export type ClockKind = "no-dates" | "before" | "running" | "submitted" | "submitted-late" | "closed";

export interface HomeClock {
  kind: ClockKind;
  /** The small title over the time. */
  title: string;
  /** True when the title is only for screen readers. */
  titleHidden: boolean;
  /** The big line in its parts, digits and words in turn: ["6", "h", "46", "min"]. */
  big: string[];
  /** The same time in words, for a screen reader. */
  label: string;
  /** True while it counts. False once it shows a fixed time. */
  timer: boolean;
  /** The lines under the bar, in order. */
  lines: string[];
  /** True when the plain "Take it back" button stands beside the first line. */
  takeBack: boolean;
  /** How much of the bar is still lit, 1 down to 0. Null when there are no dates. */
  left: number | null;
}

export function homeClock(_input: HomeInput): HomeClock {
  return { kind: "no-dates", title: "", titleHidden: false, big: [], label: "", timer: false, lines: [], takeBack: false, left: null };
}

// ---------- needs you ----------

export type NeedKind = "connect" | "blocked" | "question" | "decision" | "submitted";

export interface HomeNeed {
  kind: NeedKind;
  /** The item, question or decision id; "connect" and "submitted" for the two rows with no object. */
  id: string;
  sentence: string;
  small: string;
  /** The label of the field above the keys, or null when the row has none. */
  field: string | null;
  /** The keys, in order. */
  keys: string[];
}

export function homeNeeds(_input: HomeInput): HomeNeed[] {
  return [];
}

/** The rows that show at first, and the words of the plain button that opens the rest (null when all show). */
export function needsShown(_needs: HomeNeed[]): { shown: HomeNeed[]; more: string | null } {
  return { shown: [], more: null };
}

/** The one row that stands there when nothing needs the person. */
export function nothingNeeded(_input: HomeInput): { sentence: string; small: string } {
  return { sentence: "", small: "" };
}

// ---------- who is on what ----------

export type Cable = "pink" | "sky" | "green" | "chalk";

/** Each cable's color. */
export const CABLES: Partial<Record<Cable, string>> = {};

/** The order the cables are handed out in, by a person's place in team.json. */
export const CABLE_ORDER: readonly Cable[] = [];

export function cableAt(_index: number): Cable | null {
  return null;
}

export interface HomePerson {
  id: string;
  /** First name. */
  name: string;
  state: PersonStateName;
  /** "Working, 12 min" */
  words: string;
  task: string | null;
  branch: string | null;
  file: string | null;
  cable: Cable;
  /** "Same file as Grace: app/page.tsx", one line per file. */
  overlaps: string[];
}

export function homePeople(_input: HomeInput): HomePerson[] {
  return [];
}

/** "1 of 3 connected." while some but not all are connected, else null. */
export function connectedLine(_people: Pick<HomePerson, "state">[]): string | null {
  return null;
}

// ---------- latest posts ----------

export interface HomePost {
  /** The event's id. */
  id: string;
  /** The event's type. */
  type: string;
  /** "2:06 AM" */
  at: string;
  /** "Linus’s agent" for an agent's post, the first name for a person's. */
  by: string;
  /** Quiet words after the name: "from the board", "by hand", or nothing for an agent. */
  from: string;
  text: string;
}

/** What stands in the list when there is no post. */
export const NO_POSTS = "";

export function homePosts(_input: HomeInput): { posts: HomePost[]; older: boolean } {
  return { posts: [], older: false };
}

// ---------- small facts the page needs ----------

/** The board's clock: the real time, or HUB_NOW when the board runs on a local folder and never on a deployment. */
export function nowFrom(_env: Record<string, string | undefined>, realNowMs: number): number {
  return realNowMs;
}

/** The cookie that holds who is on this device, so the server can build the page for them. */
export const WHO_COOKIE = "";

/** The teammate a saved choice names, if they are on the team. */
export function whoFrom(_saved: string | undefined, _teamIds: string[]): string | null {
  return null;
}

/** True on the home page, which brings its own header and tabs. */
export function isHomePath(_pathname: string): boolean {
  return false;
}
