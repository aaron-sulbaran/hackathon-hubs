import { IDLE_AFTER_MINUTES } from "@/lib/hub/fold.mjs";
import { SETUP_AGENT } from "@/lib/hub/schema.mjs";
import { latestPulses, type Pulse } from "./pulses";
import type { Board, HubEvent, Item } from "./types";

// Who a person is on the board: one of five states, from one function over
// the fold, so the light, the word and the count cannot disagree.
// Only a person's agent says where they are: its events and its pulses. What
// the person types on the board or by hand, and what setup writes under the
// owner's name, connects nobody and undoes no "done".

export type PersonStateName = "none" | "done" | "blocked" | "working" | "quiet";

/** Checked in this order; the first that is true wins. */
export const PERSON_STATE_ORDER: readonly PersonStateName[] = ["none", "done", "blocked", "working", "quiet"];

export interface PersonState {
  id: string;
  state: PersonStateName;
  /** What stands beside the name: "Not connected", "Done", "Blocked, 8 min", "Working, 31 min", "Working", "Connected", "Quiet, 2 h". */
  words: string;
  /** When this state began, in ms. Null where no time shows: "none", "done", and working with no item in flight. */
  sinceMs: number | null;
  /** The item the state is about: the blocked one, or the one being worked on. Null when there is none. */
  itemId: string | null;
}

const STATE_WORD: Record<PersonStateName, string> = { none: "Not connected", done: "Done", blocked: "Blocked", working: "Working", quiet: "Quiet" };
/** Stands in for "Working" while a person's agent is new and has no item in flight yet. */
const NEWLY_CONNECTED_WORD = "Connected";

const MINUTE_MS = 60_000;
const IDLE_AFTER_MS = IDLE_AFTER_MINUTES * MINUTE_MS;
/** How long after their agent's first post a person with no item still reads as newly connected. */
const NEWLY_CONNECTED_MS = IDLE_AFTER_MS;

// Where minutes give way to hours, and hours to days.
const MINUTES_BEFORE_HOURS = 120;
const HOURS_BEFORE_DAYS = 48;

/** How long, in the board's words: "just now", "8 min", "2 h", "3 days". */
export function durationWords(ms: number): string {
  const minutes = Math.floor(Math.max(0, ms) / MINUTE_MS);
  if (minutes < 1) return "just now";
  if (minutes < MINUTES_BEFORE_HOURS) return `${minutes} min`;
  const hours = Math.floor(minutes / 60);
  if (hours < HOURS_BEFORE_DAYS) return `${hours} h`;
  return `${Math.floor(hours / 24)} days`;
}

function latestOf(times: number[]): number | null {
  return times.reduce<number | null>((latest, time) => (latest === null || time > latest ? time : latest), null);
}

function earliestOf(times: number[]): number | null {
  return times.reduce<number | null>((earliest, time) => (earliest === null || time < earliest ? time : earliest), null);
}

function latestBy<Entry>(entries: Entry[], timeOf: (entry: Entry) => number): Entry | null {
  return entries.reduce<Entry | null>((latest, entry) => (latest === null || timeOf(entry) > timeOf(latest) ? entry : latest), null);
}

/** What this person's agent posted, pulses aside. */
function agentPosts(board: Board, id: string): HubEvent[] {
  return board.activity.filter((event) => event.by === id && event.via === "agent" && event.agent !== SETUP_AGENT);
}

/** When the latest event of this type landed on the item, from anyone or from one person. */
function latestInHistory(item: Item, type: string, by?: string): number | null {
  return latestOf(item.history.filter((event) => event.type === type && (by === undefined || event.by === by)).map((event) => Date.parse(event.at)));
}

interface BlockedItem {
  item: Item;
  sinceMs: number;
}

// Of several blocked items, the one blocked longest.
function longestBlocked(board: Board, id: string): BlockedItem | null {
  return board.items
    .filter((item) => item.owner === id && item.blocker !== null && item.lane !== "done")
    .map((item) => ({ item, sinceMs: latestInHistory(item, "item.block") ?? Date.parse(item.updatedAt) }))
    .reduce<BlockedItem | null>((longest, candidate) => (longest === null || candidate.sinceMs < longest.sinceMs ? candidate : longest), null);
}

function hasLiveSession(board: Board, id: string): boolean {
  return board.sessions.some((session) => session.by === id && !session.endedAt && !session.idle);
}

/** The person's item in flight: the one their latest pulse names, else the one changed most recently. */
function itemInFlight(board: Board, id: string, pulse: Pulse | null): Item | null {
  const inFlight = board.items.filter((item) => item.lane === "in_flight" && item.owner === id);
  const named = pulse?.item ? inFlight.find((item) => item.id === pulse.item) : undefined;
  return named ?? latestBy(inFlight, (item) => Date.parse(item.updatedAt));
}

// An item added already owned was never claimed, so its time counts from when it was created.
function claimedAtMs(item: Item, id: string): number {
  return latestInHistory(item, "item.claim", id) ?? Date.parse(item.createdAt);
}

/** Beside a person at work with no item in flight. An agent that has pulsed but never posted is still newly connected. */
function wordWithNoItem(postTimes: number[], nowMs: number): string {
  const firstPostMs = earliestOf(postTimes);
  return firstPostMs === null || nowMs - firstPostMs <= NEWLY_CONNECTED_MS ? NEWLY_CONNECTED_WORD : STATE_WORD.working;
}

function untimed(id: string, state: PersonStateName, words: string = STATE_WORD[state]): PersonState {
  return { id, state, words, sinceMs: null, itemId: null };
}

function timed(id: string, state: "blocked" | "working" | "quiet", sinceMs: number, itemId: string | null, nowMs: number): PersonState {
  return { id, state, words: `${STATE_WORD[state]}, ${durationWords(nowMs - sinceMs)}`, sinceMs, itemId };
}

function stateFrom(board: Board, pulses: Pulse[], id: string, nowMs: number): PersonState {
  const posts = agentPosts(board, id);
  const postTimes = posts.map((post) => Date.parse(post.at));
  const pulse = pulses.find((candidate) => candidate.by === id) ?? null;
  const pulseMs = pulse ? Date.parse(pulse.at) : null;
  const lastSignOfLifeMs = latestOf([...postTimes, ...(pulseMs === null ? [] : [pulseMs])]);
  if (lastSignOfLifeMs === null) return untimed(id, "none");

  const submission = board.submission ?? null;
  if (submission && lastSignOfLifeMs <= Date.parse(submission.at)) return untimed(id, "done");

  const blocked = longestBlocked(board, id);
  if (blocked) return timed(id, "blocked", blocked.sinceMs, blocked.item.id, nowMs);

  // An agent whose last word was that its session ended has stopped: a recent post no longer counts as work.
  // A second session of theirs that is still live does.
  const lastPost = latestBy(posts, (post) => Date.parse(post.at));
  const lastWordEndedSession = lastPost !== null && lastPost.type === "session.end" && Date.parse(lastPost.at) === lastSignOfLifeMs;
  const heardFromLately = nowMs - lastSignOfLifeMs <= IDLE_AFTER_MS;
  if (hasLiveSession(board, id) || (heardFromLately && !lastWordEndedSession)) {
    const item = itemInFlight(board, id, pulse);
    return item ? timed(id, "working", claimedAtMs(item, id), item.id, nowMs) : untimed(id, "working", wordWithNoItem(postTimes, nowMs));
  }

  return timed(id, "quiet", lastSignOfLifeMs, null, nowMs);
}

export function personState(board: Board, id: string, nowMs: number): PersonState {
  return stateFrom(board, latestPulses(board), id, nowMs);
}

/** One state per person, in team.json order. */
export function personStates(board: Board, nowMs: number): PersonState[] {
  const pulses = latestPulses(board);
  return board.people.map((person) => stateFrom(board, pulses, person.id, nowMs));
}
