import type { Cable } from "./home";
import type { Board } from "./types";

// The connect screen as plain data: which of its three steps a person is at, and
// every word the page shows. The page only lays it out, so the same facts stand
// in the HTML whether or not a script runs.
// The hub knows one thing here, and the device one: the person's agent has posted
// (they are connected), and Copy was pressed on this device (they are waiting).
// The line for the agent and the message for the team come from lib/hub/message.mjs,
// the only place those words are written.
// Not built yet: the bodies below return nothing.

export type ConnectStep = "start" | "waiting" | "connected";

export interface ConnectInput {
  board: Board;
  /** The board's own clock. */
  nowMs: number;
  /** Who is on this device: the saved choice, through whoFrom(). */
  who: string | null;
  /** What the cookie COPIED_COOKIE holds on this device, as it came. */
  copied: string | undefined;
  /** False when this board cannot see a new post: a deployed copy with no token to read the hub. */
  seesPosts: boolean;
  /** The event's name, as people say it. */
  event: string;
  /** The event's short name, for the folder the hub is cloned into. */
  slug: string;
  /** owner/name of the hub's repo on GitHub, or null when the board does not know it. */
  repo: string | null;
  /** The team id of the person who set the hub up, or null. */
  owner: string | null;
}

export interface ConnectView {
  step: ConnectStep;
  title: string;
  /** The person's first name, for the flag on the plug. */
  name: string;
  /** Their cable, by their place on the team, as on the home page. */
  cable: Cable;
  /** The line for this person's agent. It says who they are: never shown to, or copied for, anybody else. */
  line: string;
  /** What the page saves in the cookie COPIED_COOKIE when Copy is pressed: who pressed it, and the board's own time. */
  copied: string;
  /** Under the title while they are not connected: the key under the line, and the sentence under the box. */
  start: { key: string; paste: string };
  /** After Copy was pressed. `late` is the sentence after ten minutes, `open` a key to the hub for a board that cannot see the post. */
  waiting: { big: string; lines: string[]; late: string | null; again: string; open: string | null };
  /** Once their agent's first event arrived, else null. `team` is for the person who set the hub up. */
  connected: {
    big: string;
    slip: { at: string; by: string; text: string } | null;
    open: string;
    team: { key: string; message: string; copied: string; refused: string } | null;
  } | null;
  /** The sentence at the bottom, in three parts so the middle one can be a link. */
  trouble: { before: string; link: { label: string; href: string }; after: string };
  /** Said when the browser does not let the page copy; the line is then shown selected. */
  refused: string;
}

/** The connect screen for the person on this device. Null when nobody is chosen or the hub's repo is not known: then there is nothing true to show. */
export function connectView(_input: ConnectInput): ConnectView | null {
  return null;
}

/** The cookie that remembers, on this device, that Copy was pressed. */
export const COPIED_COOKIE = "";

/** What the cookie holds: who pressed Copy, and when on the board's clock. */
export function copiedValue(_id: string, _nowMs: number): string {
  return "";
}

/** When this person pressed Copy on this device, or null: no cookie, another person's, a value that cannot be read, or a time that has not come yet. */
export function copiedAt(_saved: string | undefined, _id: string, _nowMs: number): number | null {
  return null;
}

/** True for the connect screen's own path, which brings its own header like the home page. */
export function isConnectPath(_pathname: string): boolean {
  return false;
}

/** How wide the flag on the plug is drawn for a name, in the scene's own units. */
export function flagWidth(_name: string): number {
  return 0;
}
