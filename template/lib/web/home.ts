import type { PersonStateName } from "./person-state";
import type { AgendaEntry } from "./playbook";
import type { Board, KbPage } from "./types";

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
  /** How much of the bar is still lit, 1 down to 0. Null when the start or the deadline is not known: then there is no bar. */
  left: number | null;
  /** What the key "Copy that line" copies, when the clock asks for a date. Null when it asks for nothing. */
  copy: string | null;
}

export function homeClock(_input: HomeInput): HomeClock {
  return { kind: "no-dates", title: "", titleHidden: false, big: [], label: "", timer: false, lines: [], takeBack: false, left: null, copy: null };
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
  /** The one file shown in the row, and how many more: "app/page.tsx and 4 more". Null without a pulse or without files. */
  file: string | null;
  /** Every file of their latest pulse, for the opened row. */
  files: string[];
  /** The tool their agent runs in, as people write it: "Claude Code". Null when their agent never posted. */
  tool: string | null;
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
  /** What the post says: the word for what happened, the thing it happened to, then the post's own sentence. */
  text: string;
  /** The first name of who posted it. */
  name: string;
  /** The item, question, decision or session the post is about, or null. */
  ref: string | null;
  /** The title of what the post is about, for the opened row: the question under an answer. Null without one. */
  about: string | null;
}

/** What stands in the list when there is no post. */
export const NO_POSTS = "";

export function homePosts(_input: HomeInput): { posts: HomePost[]; older: boolean } {
  return { posts: [], older: false };
}

// ---------- schedule and handbook ----------

export interface HomeScheduleRow {
  id: string;
  at: string;
  title: string;
  /** True for the one row that is lit. */
  lit: boolean;
  where: string | null;
}

/** The plain link after the rows. */
export const WHOLE_SCHEDULE = { label: "", href: "" };

/** The next four entries, and the sentence that stands there instead when there is none. */
export function homeSchedule(_input: HomeInput): { rows: HomeScheduleRow[]; empty: string | null } {
  return { rows: [], empty: null };
}

export interface HomeHandbookRow {
  slug: string;
  label: string;
  /** The first lines of the page: one for a paragraph, up to three for a list. */
  lines: string[];
}

/** The five handbook pages the hub has, in their fixed order. */
export function homeHandbook(_pages: KbPage[]): HomeHandbookRow[] {
  return [];
}

// ---------- what a key posts, and what stays on the page after it ----------

export interface HomeAct {
  type: string;
  ref?: string;
  title: string;
  data?: Record<string, unknown>;
}

/** What pressing a key of a "Needs you" row posts, and the line that stays under the heading afterwards. Null for a key that posts nothing. */
export function pressed(_input: HomeInput, _need: HomeNeed, _key: string, _typed?: string): { post: HomeAct; said: string } | null {
  return null;
}

/** What "Take it back" posts. */
export function takeBackPost(): HomeAct {
  return { type: "", title: "" };
}

/** A note for one teammate's agent, from the row of that teammate. */
export function agentNotePost(_name: string, _text: string): HomeAct {
  return { type: "", title: "" };
}

/** A reply to a post. */
export function replyPost(_post: Pick<HomePost, "name" | "ref">, _text: string): HomeAct {
  return { type: "", title: "" };
}

// ---------- sentences for when something is wrong ----------

/** Above the list of needs on a board that has no way to save. */
export const CANNOT_SAVE = "";
/** The row's sentence when the hub could not be read. */
export const CANNOT_READ = "";
/** The row's sentence when hub.config.json could not be used. */
export const CONFIG_MISTAKE = "";

// ---------- small facts the page needs ----------

/** The second line of the header: who the page is built for. */
export function headerLine(_input: HomeInput): string {
  return "";
}

/** The tool an agent runs in, as people write it; anything not on the short list as posted. */
export function toolName(_agent: string | null | undefined): string | null {
  return null;
}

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
