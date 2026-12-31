import { IDLE_AFTER_MINUTES } from "@/lib/hub/fold.mjs";
import { SETUP_AGENT } from "@/lib/hub/schema.mjs";
import { latestPulses, type Pulse } from "./pulses";
import type { Board, Item, Session } from "./types";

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
  /** What stands beside the name: "Not connected", "Done", "Blocked, 8 min", "Working, 31 min", "Quiet, 2 h". */
  words: string;
  /** When this state began, in ms. Null for "none" and "done", which show no time. */
  sinceMs: number | null;
  /** The item the state is about: the blocked one, or the one being worked on. Null when there is none. */
  itemId: string | null;
}

const STATE_WORD: Record<PersonStateName, string> = { none: "Not connected", done: "Done", blocked: "Blocked", working: "Working", quiet: "Quiet" };

const MINUTE_MS = 60_000;
const IDLE_AFTER_MS = IDLE_AFTER_MINUTES * MINUTE_MS;

// Provisional: where minutes give way to hours, and hours to days.
const MINUTES_BEFORE_HOURS = 120;
const HOURS_BEFORE_DAYS = 48;

/** How long, in the board's words: "8 min", "2 h", "3 days". */
export function durationWords(ms: number): string {
  const minutes = Math.floor(Math.max(0, ms) / MINUTE_MS);
  if (minutes < MINUTES_BEFORE_HOURS) return `${minutes} min`;
  const hours = Math.floor(minutes / 60);
  if (hours < HOURS_BEFORE_DAYS) return `${hours} h`;
  return `${Math.floor(hours / 24)} days`;
}

function latestOf(times: number[]): number | null {
  return times.reduce<number | null>((latest, time) => (latest === null || time > latest ? time : latest), null);
}

function agentEventTimes(board: Board, id: string): number[] {
  return board.activity.filter((event) => event.by === id && event.via === "agent" && event.agent !== SETUP_AGENT).map((event) => Date.parse(event.at));
}

/** When the latest event of this type landed on the item, from anyone or from one person. */
function latestInHistory(item: Item, type: string, by?: string): number | null {
  return latestOf(item.history.filter((event) => event.type === type && (by === undefined || event.by === by)).map((event) => Date.parse(event.at)));
}

interface BlockedItem {
  item: Item;
  sinceMs: number;
}

// Provisional: of several blocked items, the one blocked longest.
function longestBlocked(board: Board, id: string): BlockedItem | null {
  return board.items
    .filter((item) => item.owner === id && item.blocker !== null && item.lane !== "done")
    .map((item) => ({ item, sinceMs: latestInHistory(item, "item.block") ?? Date.parse(item.updatedAt) }))
    .reduce<BlockedItem | null>((longest, candidate) => (longest === null || candidate.sinceMs < longest.sinceMs ? candidate : longest), null);
}

/** The session that makes a person read as working: live, not idle, and of several the one last heard from, as the fold picks activeSession. */
function liveSession(board: Board, id: string): Session | null {
  return board.sessions
    .filter((session) => session.by === id && !session.endedAt && !session.idle)
    .reduce<Session | null>((latest, session) => (latest === null || Date.parse(session.lastAt) > Date.parse(latest.lastAt) ? session : latest), null);
}

/** The person's item in flight: the one their latest pulse names, else the one changed most recently. */
function itemInFlight(board: Board, id: string, pulse: Pulse | null): Item | null {
  const inFlight = board.items.filter((item) => item.lane === "in_flight" && item.owner === id);
  const named = pulse?.item ? inFlight.find((item) => item.id === pulse.item) : undefined;
  return named ?? inFlight.reduce<Item | null>((latest, item) => (latest === null || Date.parse(item.updatedAt) > Date.parse(latest.updatedAt) ? item : latest), null);
}

// Provisional: an item added already owned was never claimed, so its time counts from when it was created.
function claimedAtMs(item: Item, id: string): number {
  return latestInHistory(item, "item.claim", id) ?? Date.parse(item.createdAt);
}

function untimed(id: string, state: "none" | "done"): PersonState {
  return { id, state, words: STATE_WORD[state], sinceMs: null, itemId: null };
}

function timed(id: string, state: "blocked" | "working" | "quiet", sinceMs: number, itemId: string | null, nowMs: number): PersonState {
  return { id, state, words: `${STATE_WORD[state]}, ${durationWords(nowMs - sinceMs)}`, sinceMs, itemId };
}

function stateFrom(board: Board, pulses: Pulse[], id: string, nowMs: number): PersonState {
  const pulse = pulses.find((candidate) => candidate.by === id) ?? null;
  const pulseMs = pulse ? Date.parse(pulse.at) : null;
  const lastSignOfLifeMs = latestOf([...agentEventTimes(board, id), ...(pulseMs === null ? [] : [pulseMs])]);
  if (lastSignOfLifeMs === null) return untimed(id, "none");

  const submission = board.submission ?? null;
  if (submission && lastSignOfLifeMs <= Date.parse(submission.at)) return untimed(id, "done");

  const blocked = longestBlocked(board, id);
  if (blocked) return timed(id, "blocked", blocked.sinceMs, blocked.item.id, nowMs);

  // Provisional: with no item in flight, working counts from the live session's start, else from the fresh pulse.
  const session = liveSession(board, id);
  const freshPulseMs = pulseMs !== null && nowMs - pulseMs <= IDLE_AFTER_MS ? pulseMs : null;
  const atWorkSinceMs = session ? Date.parse(session.startedAt) : freshPulseMs;
  if (atWorkSinceMs !== null) {
    const item = itemInFlight(board, id, pulse);
    return timed(id, "working", item ? claimedAtMs(item, id) : atWorkSinceMs, item?.id ?? null, nowMs);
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
