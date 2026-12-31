import { agentLine, message } from "@/lib/hub/message.mjs";
import { SETUP_AGENT } from "@/lib/hub/schema.mjs";
import { cableAt, homePosts, type Cable } from "./home";
import { firstName } from "./people";
import { personState } from "./person-state";
import type { Board, Person } from "./types";

// The connect screen as plain data: which of its three steps a person is at, and
// every word the page shows. The page only lays it out, so the same facts stand
// in the HTML whether or not a script runs.
// The hub knows one thing here, and the device one: the person's agent has posted
// (they are connected), and Copy was pressed on this device (they are waiting).
// The line for the agent and the message for the team come from lib/hub/message.mjs,
// the only place those words are written.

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

const LATE_AFTER_MS = 10 * 60_000;
const OPEN_HUB = "Open the hub";

/** "Grace", "Grace and Linus", "Grace, Linus and Tim" */
function listed(names: string[]): string {
  const last = names[names.length - 1] ?? "";
  return names.length < 2 ? last : `${names.slice(0, -1).join(", ")} and ${last}`;
}

/** The first post of this person's own agent, worded as the home page words its latest posts. */
function firstPostSlip(input: ConnectInput, id: string): { at: string; by: string; text: string } | null {
  const { board, nowMs } = input;
  // The activity runs newest first, and holds no pulses.
  const own = board.activity.filter((event) => event.by === id && event.via === "agent" && event.agent !== SETUP_AGENT);
  const onlyTheFirst = { ...board, activity: own.slice(-1) };
  const [post] = homePosts({ board: onlyTheFirst, nowMs, who: id, startMs: null, deadlineMs: null }).posts;
  return post ? { at: post.at, by: post.by, text: post.text } : null;
}

function connectedPart(input: ConnectInput, person: Person, repo: string): NonNullable<ConnectView["connected"]> {
  const { board, event, slug, owner } = input;
  const part = { big: "", slip: firstPostSlip(input, person.id), open: OPEN_HUB, team: null };
  const setUpBy = board.people.find((candidate) => candidate.id === owner);
  if (!setUpBy) return part;
  if (setUpBy.id !== person.id) return { ...part, big: `${firstName(setUpBy.name)} can see it too.` };

  const others = board.people.filter((candidate) => candidate.id !== person.id).map((candidate) => firstName(candidate.name));
  if (others.length === 0) return part;
  return {
    ...part,
    big: `${listed(others)} ${others.length === 1 ? "is" : "are"} next.`,
    team: {
      key: "Copy the message for your team",
      // For everybody, so it names nobody and carries no unlock link.
      message: message({ event, repo, slug }),
      copied: "Copied. Paste it in your team’s chat.",
      refused: "This page couldn’t reach your clipboard.",
    },
  };
}

/** The connect screen for the person on this device. Null when nobody is chosen or the hub's repo is not known: then there is nothing true to show. */
export function connectView(input: ConnectInput): ConnectView | null {
  const { board, nowMs, who, repo, slug, seesPosts } = input;
  const index = board.people.findIndex((candidate) => candidate.id === who);
  const person = board.people[index];
  if (!person || repo === null) return null;

  const connected = personState(board, person.id, nowMs).state !== "none";
  const pressedMs = copiedAt(input.copied, person.id, nowMs);
  const name = firstName(person.name);

  return {
    step: connected ? "connected" : pressedMs !== null ? "waiting" : "start",
    title: connected ? "You’re connected." : `Hi ${name}. Connect your agent.`,
    name,
    cable: cableAt(index) ?? "pink",
    line: agentLine({ repo, slug, id: person.id }),
    copied: copiedValue(person.id, nowMs),
    start: { key: "Copy the line", paste: "Paste it into Claude Code, Cursor, Codex, or any agent that runs commands." },
    waiting: {
      big: seesPosts ? "Waiting for your agent." : "Your agent tells you when it is done.",
      lines: ["Clones the hub", "Checks your computer", "Posts that it is here"],
      late: pressedMs !== null && nowMs - pressedMs >= LATE_AFTER_MS ? "Still nothing from your agent. It may be asking you something, look there first." : null,
      again: "Copy the line again",
      open: seesPosts ? null : OPEN_HUB,
    },
    connected: connected ? connectedPart(input, person, repo) : null,
    trouble: { before: "Didn’t work? Accept the ", link: { label: "GitHub invite", href: `https://github.com/${repo}` }, after: " first, then paste the line again." },
    refused: "This page couldn’t reach your clipboard. Copy the line by hand.",
  };
}

/** The cookie that remembers, on this device, that Copy was pressed. */
export const COPIED_COOKIE = "hub-copied";

/** Stands between the id and the time. No id holds one, and a cookie takes it as it is. */
const COPIED_SEPARATOR = ".";

/** What the cookie holds: who pressed Copy, and when on the board's clock. */
export function copiedValue(id: string, nowMs: number): string {
  return `${id}${COPIED_SEPARATOR}${nowMs}`;
}

/** When this person pressed Copy on this device, or null: no cookie, another person's, a value that cannot be read, or a time that has not come yet. */
export function copiedAt(saved: string | undefined, id: string, nowMs: number): number | null {
  const prefix = `${id}${COPIED_SEPARATOR}`;
  if (!saved?.startsWith(prefix)) return null;
  const digits = saved.slice(prefix.length);
  if (!/^\d+$/.test(digits)) return null;
  const pressedMs = Number(digits);
  return pressedMs <= nowMs ? pressedMs : null;
}

/** True for the connect screen's own path, which brings its own header like the home page. */
export function isConnectPath(pathname: string): boolean {
  return pathname === "/connect";
}

/** How wide the flag on the plug is drawn for a name, in the scene's own units. */
export function flagWidth(name: string): number {
  return Math.max(150, 34 + name.length * 25);
}
