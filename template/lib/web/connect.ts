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
// The types below are the final drawing's (round 2). Where a body still says
// "round 2", it holds a placeholder so the file compiles; the words are not built yet.

export type ConnectStep = "start" | "waiting" | "connected";

/**
 * Which page it is. "person": for the person chosen on this device. The other three stand where
 * that cannot be: nobody is chosen ("who"), the hub does not know its repo ("norepo"), or the hub
 * cannot be read just now ("unreadable"). With no repo it is "norepo", whatever else is the case.
 */
export type ConnectKind = "person" | "who" | "norepo" | "unreadable";

/** A piece of a sentence: plain words, a link when it has `href`, a command to type when `code` is true. */
export interface ConnectPart {
  text: string;
  href?: string;
  code?: boolean;
}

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
  /** The team id of the person who set the hub up, or null. They have no invite to accept. */
  owner: string | null;
  /** False when the hub could not be read just now: the board knows no team then. */
  readable: boolean;
}

export interface ConnectView {
  kind: ConnectKind;
  /** "start" for every kind but "person". */
  step: ConnectStep;
  /** "Hi Grace. Connect your agent.", "You’re connected.", "Who are you?", or "Connect your agent." */
  title: string;
  /** The header's second line, "As Grace". Null when nobody is chosen or the hub cannot be read. */
  as: string | null;
  /** The id of the person chosen on this device, or null. */
  who: string | null;
  /** The team in its own order, for the header's list and for "Who are you?": id, first name, what they are here for. */
  people: { id: string; name: string; focus: string | null }[];
  /** The person's first name, for the flag on the plug. Null when nobody is chosen: the plug then has no flag. */
  name: string | null;
  /** Their cable, by their place on the team, as on the home page. Chalk when nobody is chosen. */
  cable: Cable;
  /**
   * The line for the agent. For a person it says who they are: never shown to, or copied for, anybody else.
   * When the hub cannot be read it names nobody. Null where no line is shown: "who" and "norepo".
   */
  line: string | null;
  /** What the page saves in the cookie COPIED_COOKIE when Copy is pressed: who pressed it, and the board's own time. Null when there is nobody to remember it for. */
  copied: string | null;
  /** The box's key, the sentence under the box, and that sentence once the line is copied and the step stays. Null where there is no box. */
  start: { key: string; paste: string; copied: string } | null;
  /**
   * After Copy was pressed; for a person it is there from the start, so the page can change step without asking the server.
   * `said` stands under `big`: that the line is copied, or after ten minutes that nothing came.
   * `open` is the dark key to the hub on a board that cannot see the post.
   */
  waiting: { big: string; said: string; lines: string[]; again: string; open: string | null } | null;
  /**
   * Once their agent's first event arrived, else null. `big` is null on a team of one.
   * `team` is there while nobody else is connected: its key, the message it copies, and what stands under the key afterwards.
   */
  connected: {
    big: string | null;
    slip: { at: string; by: string; text: string } | null;
    open: string;
    team: { key: string; message: string; copied: string; refused: string } | null;
  } | null;
  /** The lines at the bottom, each in parts so a part can be a link. None once connected, when nobody is chosen, and when the repo is not known. */
  fine: ConnectPart[][];
  /** Said when the browser does not let the page copy; the line is then shown selected, and the step stays. */
  refused: string;
  /** Only for "norepo": what stands in place of the box. */
  missing: { big: string; how: ConnectPart[] } | null;
  /** Only for "who": what the page shows in its place when no script runs, since the names cannot be pressed then. */
  plain: { title: string; line: string; paste: string } | null;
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
  const part: NonNullable<ConnectView["connected"]> = { big: "", slip: firstPostSlip(input, person.id), open: OPEN_HUB, team: null };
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

/**
 * The connect screen for whoever is on this device. Round 2: it is to return a view in every case
 * (see ConnectKind) and never null; until the body is rebuilt it still returns null where it did.
 */
export function connectView(input: ConnectInput): ConnectView | null {
  const { board, nowMs, who, repo, slug, seesPosts } = input;
  const index = board.people.findIndex((candidate) => candidate.id === who);
  const person = board.people[index];
  if (!person || repo === null) return null;

  const connected = personState(board, person.id, nowMs).state !== "none";
  const pressedMs = copiedAt(input.copied, person.id, nowMs);
  const name = firstName(person.name);

  return {
    // Round 2: kind, as, who, people, fine, missing and plain are placeholders.
    kind: "person",
    as: null,
    who: null,
    people: [],
    fine: [],
    missing: null,
    plain: null,
    step: connected ? "connected" : pressedMs !== null ? "waiting" : "start",
    title: connected ? "You’re connected." : `Hi ${name}. Connect your agent.`,
    name,
    cable: cableAt(index) ?? "pink",
    line: agentLine({ repo, slug, id: person.id }),
    copied: copiedValue(person.id, nowMs),
    // Round 2: `copied` is a placeholder.
    start: { key: "Copy the line", paste: "Paste it into Claude Code, Cursor, Codex, or any agent that runs commands.", copied: "" },
    waiting: {
      big: seesPosts ? "Waiting for your agent." : "Your agent tells you when it is done.",
      lines: ["Clones the hub", "Checks your computer", "Posts that it is here"],
      // Round 2: `said` takes this sentence's place before the ten minutes are up; the other sentence is not built yet.
      said: pressedMs !== null && nowMs - pressedMs >= LATE_AFTER_MS ? "Still nothing from your agent. It may be asking you something, look there first." : "",
      again: "Copy the line again",
      open: seesPosts ? null : OPEN_HUB,
    },
    connected: connected ? connectedPart(input, person, repo) : null,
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

/** How wide the flag on the plug is drawn for a name, in the scene's own units: never under 150, never over 205. */
export function flagWidth(name: string): number {
  return Math.max(150, 34 + name.length * 25);
}

/** The size the name is written in on the flag, in the scene's own units: 40, and smaller from the seventh letter on. Round 2: not built yet. */
export function flagNameSize(_name: string): number {
  return 0;
}
