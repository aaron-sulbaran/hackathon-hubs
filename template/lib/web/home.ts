import { clip, oneLine, SETUP_AGENT, TEXT_MAX, TITLE_MAX } from "@/lib/hub/schema.mjs";
import { isDesignReview } from "./design-reviews";
import { refTitle } from "./feed";
import { dayKey, formatStamp, formatTime } from "./format";
import { firstName, nameToPick } from "./people";
import { personStates, type PersonStateName } from "./person-state";
import { CLOCK_EVENT_TYPE } from "./pitch-clock";
import { finalDeadline, hackingStart, upcoming, type AgendaEntry } from "./playbook";
import { latestPulses, overlapsOf, type Overlap, type Pulse } from "./pulses";
import type { Board, Decision, Gate, HubEvent, Item, KbPage, Person, Question, Submission, Via } from "./types";

// What the home page is built from: the clock, what needs a person, who is on
// what, and the latest posts, as plain data. The page only lays it out, so the
// same facts stand in the HTML whether or not a script ever runs.
// Every time comes from input.nowMs; nothing here reads the real clock.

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

// ---------- words shared by more than one part ----------

const MINUTE_MS = 60_000;
const MINUTES_AN_HOUR = 60;
const HOURS_A_DAY = 24;
const TEAM = "team";

/** How a post or a mark that did not come from an agent is signed. */
const FROM: Record<Via, string> = { agent: "", web: "from the board", human: "by hand" };

const ACCEPTED = "Accepted";
const REJECTED = "Rejected";
const READY_TO_CHECK = "Ready to check";
const PASSED = "Passed";
const FAILED = "Failed";

/** Whoever a sentence speaks about: told apart from a teammate with the same first name, as in the list of names. */
function nameOf(board: Board, id: string): string {
  const person = board.people.find((candidate) => candidate.id === id);
  return person ? nameToPick(person, board.people) : firstName(id);
}

function isOnTheTeam(board: Board, id: string): boolean {
  return board.people.some((person) => person.id === id);
}

/** A date that is missing or did not parse is not known. */
function knownDate(ms: number | null): number | null {
  return ms !== null && Number.isFinite(ms) ? ms : null;
}

/** Breaks a tie between two rows of one moment. */
function byId(a: { id: string }, b: { id: string }): number {
  return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
}

/** Ends with one full stop; text that already ends a sentence is left as it is. */
function withFullStop(text: string): string {
  const trimmed = text.trim();
  return /[.?!]$/.test(trimmed) ? trimmed : `${trimmed}.`;
}

/** Every time is rounded down to the whole minute. */
function wholeMinutes(ms: number): number {
  return Math.floor(Math.max(0, ms) / MINUTE_MS);
}

/** What a countdown shows: it stays at 1 through the last minute, and is never 0 while there is time left. */
function minutesLeft(ms: number): number {
  return Math.max(1, wholeMinutes(ms));
}

function counted(count: number, unit: "minute" | "hour" | "day"): string {
  return `${count} ${unit}${count === 1 ? "" : "s"}`;
}

/** "Ada", "Ada and Grace", "Ada, Grace and Linus" */
function listed(names: string[]): string {
  const last = names[names.length - 1];
  return last === undefined || names.length === 1 ? names.join("") : `${names.slice(0, -1).join(", ")} and ${last}`;
}

/** The submission deadline once the project is marked: it is no longer what comes next. Null while nothing is marked. */
function deadlinePassedOver({ board, agenda }: HomeInput): AgendaEntry | null {
  return board.submission ? finalDeadline(agenda ?? []) : null;
}

/** True when an entry's time names its day: every entry before hacking starts, and after that any entry on another day than today. */
function namesItsDay(input: HomeInput, entry: AgendaEntry): boolean {
  const startMs = knownDate(input.startMs);
  const beforeHacking = startMs !== null && input.nowMs < startMs;
  return beforeHacking || dayKey(entry.startMs) !== dayKey(input.nowMs);
}

/** "Sun 6:00 AM" for an entry that names its day, else "6:00 AM". */
function whenOf(input: HomeInput, entry: AgendaEntry): string {
  return namesItsDay(input, entry) ? formatStamp(entry.startMs) : formatTime(entry.startMs);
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

interface DateAsked {
  big: string;
  line: string;
  copy: string;
}

const BOTH_DATES_ASKED: DateAsked = {
  big: "No dates yet",
  line: "Ask your agent: add our event’s start and submission times to the hub.",
  copy: "Add our event’s start and submission times to the hub.",
};

const DEADLINE_ASKED: DateAsked = {
  big: "No deadline yet",
  line: "Ask your agent: add our event’s submission time to the hub.",
  copy: "Add our event’s submission time to the hub.",
};

const CLOSED_TITLE = "Submissions closed at";
/** For a mark less than a minute before the deadline. */
const JUST_BEFORE = "Just before the deadline.";
const UNTIL_START = "until hacking starts";

// Up to here the countdown to the start counts minutes, then hours, then days.
const COUNTS_MINUTES_UP_TO = 2 * MINUTES_AN_HOUR;
const COUNTS_HOURS_UP_TO = 48 * MINUTES_AN_HOUR;

/** A time of day in its two parts: ["9:00", "AM"]. */
function timeParts(ms: number): string[] {
  return formatTime(ms).split(/\s+/);
}

/** For a screen reader: "6 hours 46 minutes", "6 hours", "46 minutes". */
function spokenDuration(minutes: number): string {
  const hours = Math.floor(minutes / MINUTES_AN_HOUR);
  const rest = minutes % MINUTES_AN_HOUR;
  if (hours === 0) return counted(rest, "minute");
  return rest === 0 ? counted(hours, "hour") : `${counted(hours, "hour")} ${counted(rest, "minute")}`;
}

/** Inside a sentence: "59 minutes", "6 h 12 min", "6 h". */
function sentenceDuration(minutes: number): string {
  const hours = Math.floor(minutes / MINUTES_AN_HOUR);
  const rest = minutes % MINUTES_AN_HOUR;
  if (hours === 0) return counted(rest, "minute");
  return rest === 0 ? `${hours} h` : `${hours} h ${rest} min`;
}

/** The big clock while the event runs: ["6", "h", "46", "min"], and under an hour ["46", "min"]. */
function runningParts(minutes: number): string[] {
  const hours = Math.floor(minutes / MINUTES_AN_HOUR);
  const rest = String(minutes % MINUTES_AN_HOUR);
  return hours === 0 ? [rest, "min"] : [String(hours), "h", rest, "min"];
}

function untilStart(minutes: number): { big: string[]; label: string } {
  if (minutes <= COUNTS_MINUTES_UP_TO) return { big: [String(minutes), `min ${UNTIL_START}`], label: `${counted(minutes, "minute")} ${UNTIL_START}` };
  const hours = Math.floor(minutes / MINUTES_AN_HOUR);
  if (minutes <= COUNTS_HOURS_UP_TO) return { big: [String(hours), `h ${UNTIL_START}`], label: `${counted(hours, "hour")} ${UNTIL_START}` };
  const days = Math.floor(hours / HOURS_A_DAY);
  return { big: [String(days), `days ${UNTIL_START}`], label: `${counted(days, "day")} ${UNTIL_START}` };
}

/** The share of the event still ahead, 1 down to 0. Null without a start: then there is no bar. */
function shareLeft(nowMs: number, startMs: number | null, deadlineMs: number): number | null {
  if (startMs === null) return null;
  const whole = deadlineMs - startMs;
  if (whole <= 0) return nowMs < deadlineMs ? 1 : 0;
  return Math.min(1, Math.max(0, (deadlineMs - nowMs) / whole));
}

function markedBy(board: Board, submission: Submission): string {
  const name = nameOf(board, submission.by);
  return submission.via === "agent" ? `Marked by ${name}’s agent.` : `Marked by ${name}, ${FROM[submission.via]}.`;
}

function datesAskedClock(asked: DateAsked): HomeClock {
  return { kind: "no-dates", title: "Dates", titleHidden: true, big: [asked.big], label: asked.big, timer: false, lines: [asked.line], takeBack: false, left: null, copy: asked.copy };
}

function beforeClock(nowMs: number, startMs: number, deadlineMs: number | null): HomeClock {
  const closes = deadlineMs === null ? "No submission time yet." : `Submissions close ${formatStamp(deadlineMs)}.`;
  return { kind: "before", title: "Before it starts", titleHidden: true, ...untilStart(minutesLeft(startMs - nowMs)), timer: true, lines: [`Starts ${formatStamp(startMs)}.`, closes], takeBack: false, left: 1, copy: null };
}

function submittedClock(board: Board, submission: Submission, nowMs: number, startMs: number | null, deadlineMs: number): HomeClock {
  const markMs = Date.parse(submission.at);
  if (markMs > deadlineMs) {
    const line = `Marked as submitted at ${formatTime(markMs)} by ${nameOf(board, submission.by)}.`;
    return { kind: "submitted-late", title: CLOSED_TITLE, titleHidden: false, big: timeParts(deadlineMs), label: formatTime(deadlineMs), timer: false, lines: [line], takeBack: true, left: startMs === null ? null : 0, copy: null };
  }
  const who = markedBy(board, submission);
  const markedEarlyBy = wholeMinutes(deadlineMs - markMs);
  const lines =
    nowMs < deadlineMs
      ? [who, `Submissions close in ${sentenceDuration(minutesLeft(deadlineMs - nowMs))}`]
      : [markedEarlyBy === 0 ? JUST_BEFORE : `${sentenceDuration(markedEarlyBy)} before the deadline.`, who];
  return { kind: "submitted", title: "Submitted at", titleHidden: false, big: timeParts(markMs), label: formatTime(markMs), timer: false, lines, takeBack: true, left: shareLeft(nowMs, startMs, deadlineMs), copy: null };
}

function closedClock(nowMs: number, startMs: number | null, deadlineMs: number): HomeClock {
  return { kind: "closed", title: CLOSED_TITLE, titleHidden: false, big: timeParts(deadlineMs), label: formatTime(deadlineMs), timer: false, lines: ["Nobody has marked it as submitted."], takeBack: false, left: shareLeft(nowMs, startMs, deadlineMs), copy: null };
}

function runningClock(nowMs: number, startMs: number | null, deadlineMs: number): HomeClock {
  const minutes = minutesLeft(deadlineMs - nowMs);
  const closes = `Submissions close ${formatStamp(deadlineMs)}`;
  const lines = startMs === null ? [closes] : [`Started ${formatStamp(startMs)}`, closes];
  return { kind: "running", title: "Time left to submit", titleHidden: false, big: runningParts(minutes), label: spokenDuration(minutes), timer: true, lines, takeBack: false, left: shareLeft(nowMs, startMs, deadlineMs), copy: null };
}

export function homeClock(input: HomeInput): HomeClock {
  const { board, nowMs } = input;
  const startMs = knownDate(input.startMs);
  const deadlineMs = knownDate(input.deadlineMs);
  if (deadlineMs === null) {
    if (startMs === null) return datesAskedClock(BOTH_DATES_ASKED);
    return nowMs < startMs ? beforeClock(nowMs, startMs, null) : datesAskedClock(DEADLINE_ASKED);
  }
  const submission = board.submission ?? null;
  if (submission) return submittedClock(board, submission, nowMs, startMs, deadlineMs);
  if (startMs !== null && nowMs < startMs) return beforeClock(nowMs, startMs, deadlineMs);
  if (nowMs >= deadlineMs) return closedClock(nowMs, startMs, deadlineMs);
  return runningClock(nowMs, startMs, deadlineMs);
}

// ---------- needs you ----------

export type NeedKind = "connect" | "blocked" | "question" | "check" | "decision" | "submitted";

export interface HomeNeed {
  kind: NeedKind;
  /** The item, question, check or decision id; "connect" and "submitted" for the two rows with no object. */
  id: string;
  sentence: string;
  small: string;
  /** The label of the field above the keys, or null when the row has none. */
  field: string | null;
  /** The keys, in order. */
  keys: string[];
}

const KEY = {
  connect: "Connect my agent",
  done: "Mark as done",
  send: "Send",
  pass: "Pass",
  fail: "Fail",
  accept: "Accept",
  reject: "Reject",
  submitted: "Mark as submitted",
} as const;

const NEEDS_SHOWN = 4;

// The question about the submission is asked from two hours before the deadline until twelve hours after it.
const SUBMITTED_ASKED_BEFORE_MS = 2 * MINUTES_AN_HOUR * MINUTE_MS;
const SUBMITTED_ASKED_AFTER_MS = 12 * MINUTES_AN_HOUR * MINUTE_MS;

function submittedNeeds(input: HomeInput): HomeNeed[] {
  const { board, nowMs } = input;
  const deadlineMs = knownDate(input.deadlineMs);
  if (deadlineMs === null || board.submission) return [];
  if (nowMs < deadlineMs - SUBMITTED_ASKED_BEFORE_MS || nowMs >= deadlineMs + SUBMITTED_ASKED_AFTER_MS) return [];
  return [{ kind: "submitted", id: "submitted", sentence: "Is the project submitted?", small: "Press it once the form says it was received.", field: null, keys: [KEY.submitted] }];
}

function connectNeeds({ board, nowMs, who }: HomeInput): HomeNeed[] {
  if (who === null) return [];
  const state = personStates(board, nowMs).find((candidate) => candidate.id === who);
  if (state?.state !== "none") return [];
  return [{ kind: "connect", id: "connect", sentence: "Connect your coding agent to the hub.", small: "One paste, about five minutes.", field: null, keys: [KEY.connect] }];
}

function latestOf(history: HubEvent[], type: string): HubEvent | null {
  return history
    .filter((event) => event.type === type)
    .reduce<HubEvent | null>((latest, event) => (latest === null || Date.parse(event.at) > Date.parse(latest.at) ? event : latest), null);
}

function latestBlock(item: Item): HubEvent | null {
  return latestOf(item.history, "item.block");
}

function blockedAtMs(item: Item): number {
  return Date.parse(latestBlock(item)?.at ?? item.updatedAt);
}

/** Who is waiting: the item's owner, and for an item nobody owns, whoever posted the block. */
function blockedPerson(item: Item): string {
  return item.owner || (latestBlock(item)?.by ?? item.createdBy);
}

/** A block or a question that names nobody, the team, or somebody who is not on the team is for the team. */
function isForTheTeam(board: Board, named: string | null): boolean {
  return named === null || named === TEAM || !isOnTheTeam(board, named);
}

/** The person the block names; when it is for the team, everybody but the owner. With nobody chosen, everybody. */
function isTheOneToHelp(board: Board, item: Item, who: string | null): boolean {
  if (who === null) return true;
  return isForTheTeam(board, item.needs) ? item.owner !== who : item.needs === who;
}

function blockedSentence(board: Board, item: Item): string {
  const blocker = oneLine(item.blocker);
  return [`${nameOf(board, blockedPerson(item))} is blocked on ${oneLine(item.title)}.`, blocker && withFullStop(blocker)].filter(Boolean).join(" ");
}

function blockedNeeds({ board, who }: HomeInput): HomeNeed[] {
  return board.items
    .filter((item) => item.lane !== "done" && Boolean(item.blocker) && isTheOneToHelp(board, item, who))
    .map((item) => ({ item, atMs: blockedAtMs(item) }))
    .sort((a, b) => a.atMs - b.atMs || byId(a.item, b.item))
    .map(({ item, atMs }) => ({
      kind: "blocked" as const,
      id: item.id,
      sentence: blockedSentence(board, item),
      small: formatTime(atMs),
      field: null,
      keys: [KEY.done],
    }));
}

function oldestFirst(a: Question, b: Question): number {
  return Date.parse(a.askedAt) - Date.parse(b.askedAt) || byId(a, b);
}

/** The ones asked of this person before the ones asked of the team; with nobody chosen, every open one. */
function questionsFor(board: Board, open: Question[], who: string | null): Question[] {
  if (who === null) return [...open].sort(oldestFirst);
  const unanswered = open.filter((question) => !question.answers.some((answer) => answer.by === who));
  const askedOfThem = unanswered.filter((question) => question.for === who);
  const askedOfTheTeam = unanswered.filter((question) => question.for !== who && isForTheTeam(board, question.for));
  return [...askedOfThem.sort(oldestFirst), ...askedOfTheTeam.sort(oldestFirst)];
}

function questionNeeds({ board, who, quietQuestion }: HomeInput): HomeNeed[] {
  const open = board.questions.filter((question) => question.status === "open" && !quietQuestion?.(question.title));
  return questionsFor(board, open, who).map((question) => ({
    kind: "question" as const,
    id: question.id,
    sentence: oneLine(question.title),
    small: `Asked by ${nameOf(board, question.askedBy)}, ${formatTime(Date.parse(question.askedAt))}`,
    field: "Your answer",
    keys: [KEY.send],
  }));
}

/** The post that marked the check ready. A check that failed can be marked again, so the latest one counts. */
function latestReady(gate: Gate): HubEvent | null {
  return latestOf(gate.history, "gate.propose");
}

function readySaidBy(board: Board, ready: HubEvent): string {
  const name = nameOf(board, ready.by);
  return `${ready.via === "agent" ? `${name}’s agent` : name} says so, ${formatTime(Date.parse(ready.at))}.`;
}

/** What the person checks, in the check's own criteria. Empty for a check without any. */
function lookFor(gate: Gate): string {
  const criteria = gate.criteria.map((criterion) => oneLine(criterion)).filter(Boolean);
  return criteria.length > 0 ? cut(`Look for: ${criteria.map(withFullStop).join(" ")}`, PARAGRAPH_MAX) : "";
}

// Any person may pass or fail a check, so these rows are for everybody, whoever is chosen.
function checkNeeds({ board }: HomeInput): HomeNeed[] {
  return board.gates
    .filter((gate) => gate.status === "proposed")
    .flatMap((gate) => {
      const ready = latestReady(gate);
      return ready ? [{ gate, ready }] : [];
    })
    .sort((a, b) => Date.parse(a.ready.at) - Date.parse(b.ready.at) || byId(a.gate, b.gate))
    .map(({ gate, ready }) => ({
      kind: "check" as const,
      id: gate.id,
      sentence: withFullStop(`${READY_TO_CHECK}: ${oneLine(gate.title)}`),
      // What to look for starts on a line of its own; the row's small text keeps line breaks.
      small: [readySaidBy(board, ready), lookFor(gate)].filter(Boolean).join("\n"),
      field: null,
      keys: [KEY.pass, KEY.fail],
    }));
}

function proposedBy(board: Board, decision: Decision): string {
  return [`Proposed by ${nameOf(board, decision.proposedBy)}.`, oneLine(decision.why)].filter(Boolean).join(" ");
}

function decisionNeeds({ board }: HomeInput): HomeNeed[] {
  return board.decisions
    .filter((decision) => decision.status === "proposed")
    .sort((a, b) => Date.parse(a.proposedAt) - Date.parse(b.proposedAt) || byId(a, b))
    .map((decision) => ({ kind: "decision" as const, id: decision.id, sentence: oneLine(decision.title), small: proposedBy(board, decision), field: null, keys: [KEY.accept, KEY.reject] }));
}

// The page shows the first four, so this order decides what is hidden.
export function homeNeeds(input: HomeInput): HomeNeed[] {
  return [...submittedNeeds(input), ...connectNeeds(input), ...blockedNeeds(input), ...questionNeeds(input), ...checkNeeds(input), ...decisionNeeds(input)];
}

/** The rows that show at first, and the words of the plain button that opens the rest (null when all show). */
export function needsShown(needs: HomeNeed[]): { shown: HomeNeed[]; more: string | null } {
  return { shown: needs.slice(0, NEEDS_SHOWN), more: needs.length > NEEDS_SHOWN ? `Show all ${needs.length}` : null };
}

/** The one row that stands there when nothing needs the person. "Next:" passes over the deadline once the project is marked, as the light in the schedule does. */
export function nothingNeeded(input: HomeInput): { sentence: string; small: string } {
  const passedOver = deadlinePassedOver(input);
  const next = (input.agenda ?? []).find((entry) => entry.startMs > input.nowMs && entry !== passedOver);
  return { sentence: "Nothing needs you.", small: next ? withFullStop(`Next: ${whenOf(input, next)} ${next.title}`) : "" };
}

// ---------- who is on what ----------

export type Cable = "pink" | "sky" | "green" | "chalk";

/** Each cable's color. */
export const CABLES: Partial<Record<Cable, string>> = { pink: "#FF5CA6", sky: "#00A3E8", green: "#0FA958", chalk: "#FBF7EC" };

/** The order the cables are handed out in, by a person's place in team.json. */
export const CABLE_ORDER: readonly Cable[] = ["pink", "sky", "green", "chalk"];

const FIRST_CABLE: Cable = "pink";

export function cableAt(index: number): Cable | null {
  const count = CABLE_ORDER.length;
  return CABLE_ORDER[((index % count) + count) % count] ?? null;
}

export interface HomePerson {
  id: string;
  /** What the person is called where somebody picks a name: see `nameToPick`. */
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

const TOOL_NAMES = new Map([
  ["claude-code", "Claude Code"],
  ["cursor", "Cursor"],
  ["codex", "Codex"],
  ["gemini", "Gemini"],
  ["muse", "Muse"],
]);

/** The item the state is about, else an item of theirs in flight, else what they are here for. */
function taskOf(board: Board, person: Person, itemId: string | null): string | null {
  const about = itemId === null ? undefined : board.items.find((item) => item.id === itemId);
  if (about) return oneLine(about.title);
  const inFlight = board.items
    .filter((item) => item.lane === "in_flight" && item.owner === person.id)
    .reduce<Item | null>((latest, item) => (latest === null || Date.parse(item.updatedAt) > Date.parse(latest.updatedAt) ? item : latest), null);
  return inFlight ? oneLine(inFlight.title) : person.focus || null;
}

/** A file somebody else has open too before the first of the list, and how many more there are. */
function shownFile(files: string[], shared: string[]): string | null {
  const file = files.find((candidate) => shared.includes(candidate)) ?? files[0];
  if (file === undefined) return null;
  const more = files.length - 1;
  return more > 0 ? `${file} and ${more} more` : file;
}

interface SharedFile {
  file: string;
  /** The others who have it open, by the name a sentence gives them, in team order: "Ada, Grace and Linus". */
  others: string;
}

/** A person's place in the team file. Somebody who is no longer in it comes after everybody who is. */
function placeInTeam(board: Board, id: string): number {
  const place = board.people.findIndex((person) => person.id === id);
  return place === -1 ? board.people.length : place;
}

/** What the person shares with others in the repo of the pulse their row shows: the same path in another repo is not the same file. */
function sharedFiles(board: Board, overlaps: Overlap[], pulse: Pulse | undefined, id: string): SharedFile[] {
  if (!pulse) return [];
  return overlaps
    .filter((overlap) => overlap.repo === pulse.repo && overlap.people.includes(id))
    .map((overlap) => ({
      file: oneLine(overlap.file),
      others: listed(
        overlap.people
          .filter((other) => other !== id)
          .sort((one, other) => placeInTeam(board, one) - placeInTeam(board, other))
          .map((other) => nameOf(board, other)),
      ),
    }))
    .filter((shared) => shared.file !== "");
}

/** What the person's agent last called itself, in a post or in a pulse. */
function agentOf(board: Board, id: string, pulse: Pulse | undefined): string | null {
  const post = board.activity.find((event) => event.by === id && event.via === "agent" && Boolean(event.agent) && event.agent !== SETUP_AGENT);
  if (!post?.agent) return pulse?.agent ?? null;
  if (!pulse?.agent) return post.agent;
  return Date.parse(pulse.at) > Date.parse(post.at) ? pulse.agent : post.agent;
}

export function homePeople(input: HomeInput): HomePerson[] {
  const { board, nowMs } = input;
  const states = new Map(personStates(board, nowMs).map((state) => [state.id, state]));
  const pulses = latestPulses(board);
  const overlaps = overlapsOf(board);
  return board.people.flatMap((person, index) => {
    const state = states.get(person.id);
    if (!state) return [];
    const pulse = pulses.find((candidate) => candidate.by === person.id);
    const files = (pulse?.files ?? []).map((file) => oneLine(file)).filter(Boolean);
    const shared = sharedFiles(board, overlaps, pulse, person.id);
    return [
      {
        id: person.id,
        name: nameToPick(person, board.people),
        state: state.state,
        words: state.words,
        task: taskOf(board, person, state.itemId),
        branch: oneLine(pulse?.branch) || null,
        file: shownFile(
          files,
          shared.map(({ file }) => file),
        ),
        files,
        tool: toolName(agentOf(board, person.id, pulse)),
        cable: cableAt(index) ?? FIRST_CABLE,
        overlaps: shared.map(({ file, others }) => `Same file as ${others}: ${file}`),
      },
    ];
  });
}

/** "1 of 3 connected." while some but not all are connected, else null. */
export function connectedLine(people: Pick<HomePerson, "state">[]): string | null {
  const connected = people.filter((person) => person.state !== "none").length;
  return connected === 0 || connected === people.length ? null : `${connected} of ${people.length} connected.`;
}

// ---------- latest posts ----------

export interface HomePost {
  /** The event's id. */
  id: string;
  /** The event's type. */
  type: string;
  /** "2:06 AM" */
  at: string;
  /** "Linus’s agent" for an agent's post, the person's name for a person's. */
  by: string;
  /** Quiet words after the name: "from the board", "by hand", or nothing for an agent. */
  from: string;
  /** What the post says: the word for what happened, the thing it happened to, then the post's own sentence. */
  text: string;
  /** Who posted it, by the name a sentence gives them. */
  name: string;
  /** The item, question, decision or session the post is about, or null. */
  ref: string | null;
  /** The title of what the post is about, for the opened row: the question under an answer. Null without one. */
  about: string | null;
}

/** The plain link under "Who is on what": every item, whoever has it. */
export const ALL_WORK = { label: "All work", href: "/board" };
/** The plain link under the latest posts, when there is at least one: every post, whoever posted it. */
export const ALL_POSTS = { label: "All posts", href: "/posts" };

/** What stands in the list when there is no post. */
export const NO_POSTS = "No posts yet. The first one appears when someone connects.";

const POSTS_SHOWN = 6;

/** The word for what happened. A type that is not here reads as its title, as posted. */
const POST_WORD = new Map([
  ["item.add", "New"],
  ["item.claim", "Picked up"],
  ["item.update", "Updated"],
  ["item.done", "Done"],
  ["item.block", "Blocked"],
  ["question.ask", "Asked"],
  ["question.answer", "Answered"],
  ["question.settle", "Settled"],
  ["decision.propose", "Proposed"],
  ["decision.accept", ACCEPTED],
  ["decision.reject", REJECTED],
  ["gate.add", "New check"],
  ["gate.propose", READY_TO_CHECK],
  ["gate.pass", PASSED],
  ["gate.fail", FAILED],
  ["kb.update", "Handbook"],
  ["script.edit", "Pitch"],
  ["session.start", "Started"],
  ["session.end", "Stopped"],
]);

const SAYS_ITS_TITLE = ["kb.update", "script.edit"];

/** The title of what a post is about, in one line. */
function thingOf(board: Board, ref: string | undefined): string | null {
  return oneLine(refTitle(board, ref)) || null;
}

/**
 * True for an update whose title the tool wrote itself. An update without a message gets the list of
 * what it changed as its title, "lane: in_flight, status: Testing": exactly the keys and values of its data.
 * Nobody said that, so it is not shown as a sentence.
 */
function hasToolsOwnTitle(event: HubEvent): boolean {
  if (event.type !== "item.update") return false;
  const changes = Object.entries(event.data)
    .map(([key, value]) => `${key}: ${value}`)
    .join(", ");
  // Both sides in one line: the tool cleans the title that way, and keeps a list over the title's length whole in the text.
  return changes !== "" && oneLine(event.text || event.title) === oneLine(changes);
}

/** What `./hub onboarded` writes as its title, in a done item the first time and in a note after that. */
const TOOLS_CONNECTED_TITLE = /^Onboarding done: /;

/**
 * True for the post `./hub onboarded` writes when an agent connects. It is the first post a team sees,
 * and the tool's title is made for a log: "Onboarding done: grace on claude-code (LOCAL)".
 */
function saysConnected(board: Board, event: HubEvent): boolean {
  if (event.via !== "agent" || !["item.done", "note"].includes(event.type) || !TOOLS_CONNECTED_TITLE.test(event.title)) return false;
  const item = board.items.find((candidate) => candidate.id === event.ref);
  // A person setup made no item for gets a note without a ref.
  return item === undefined ? event.type === "note" : item.area === "onboarding" && item.owner === event.by;
}

function postText(board: Board, event: HubEvent): string {
  const title = oneLine(event.title);
  if (saysConnected(board, event)) {
    const tool = toolName(event.agent);
    return tool ? `Connected, on ${tool}.` : "Connected.";
  }
  const toolsOwnTitle = hasToolsOwnTitle(event);
  // An update that only moves the item to done reads as the item being done.
  const word = POST_WORD.get(toolsOwnTitle && event.data.lane === "done" ? "item.done" : event.type);
  if (word === undefined) return title;
  if (SAYS_ITS_TITLE.includes(event.type)) return `${word}: ${title}`;
  const said = oneLine(event.text) || title;
  if (event.type === "question.answer") return `${word}: ${said}`;
  // The settled answer, as the fold reads it: data.answer, else the text, else the title.
  if (event.type === "question.settle") return `${word}: ${oneLine(event.data.answer) || said}`;
  const thing = thingOf(board, event.ref) ?? title;
  const line = `${word}: ${thing}`;
  // Under the tool's own title the only words somebody wrote are the status, when the update has one.
  const ownSentence = toolsOwnTitle ? oneLine(event.data.status) || thing : said;
  return ownSentence === thing || ownSentence === line ? line : `${withFullStop(line)} ${ownSentence}`;
}

function postOf(board: Board, event: HubEvent): HomePost {
  const name = nameOf(board, event.by);
  return {
    id: event.id,
    type: event.type,
    at: formatTime(Date.parse(event.at)),
    by: event.via === "agent" ? `${name}’s agent` : name,
    from: FROM[event.via],
    text: postText(board, event),
    name,
    ref: event.ref ?? null,
    about: thingOf(board, event.ref),
  };
}

/** False for what nobody said: what setup wrote, and a press of the pitch clock, which a rehearsal makes every few seconds. */
export function isPost(event: HubEvent): boolean {
  return event.agent !== SETUP_AGENT && event.type !== CLOCK_EVENT_TYPE;
}

/** The newest posts, as many as `shown` asks for, and whether there are older ones. */
export function homePosts(input: HomeInput, shown: number = POSTS_SHOWN): { posts: HomePost[]; older: boolean } {
  const { board } = input;
  const posted = board.activity.filter(isPost);
  return { posts: posted.slice(0, shown).map((event) => postOf(board, event)), older: posted.length > shown };
}

// ---------- schedule and handbook ----------

export interface HomeScheduleRow {
  id: string;
  /** "6:00 AM", and "Sun 6:00 AM" when `day` is true. */
  at: string;
  /** True when the time names its day. The section then gives the time a wider column. */
  day: boolean;
  title: string;
  /** True for the one row that is lit. */
  lit: boolean;
  where: string | null;
}

/** The plain link after the rows. */
export const WHOLE_SCHEDULE = { label: "Whole schedule", href: "/calendar" };

/** The link stands under the rows and under "Nothing left on the schedule.", and not under "No schedule yet": there it would lead to an empty page. */
export function leadsToWholeSchedule(input: HomeInput): boolean {
  return (input.agenda ?? []).length > 0;
}

const SCHEDULE_ROWS = 4;
const NO_SCHEDULE = "No schedule yet. Ask your agent to add the event’s schedule to the hub.";
const NOTHING_LEFT = "Nothing left on the schedule.";

/** The next four entries, and the sentence that stands there instead when there is none. */
export function homeSchedule(input: HomeInput): { rows: HomeScheduleRow[]; empty: string | null } {
  const agenda = input.agenda ?? [];
  const next = upcoming(agenda, input.nowMs, SCHEDULE_ROWS);
  if (next.length === 0) return { rows: [], empty: agenda.length === 0 ? NO_SCHEDULE : NOTHING_LEFT };
  const passedOver = deadlinePassedOver(input);
  const lit = next.find((entry) => entry !== passedOver);
  const rows = next.map((entry) => ({ id: entry.id, at: whenOf(input, entry), day: namesItsDay(input, entry), title: entry.title, lit: entry === lit, where: entry.where }));
  return { rows, empty: null };
}

export interface HomeHandbookRow {
  slug: string;
  label: string;
  /** The first lines of the page: one for a paragraph, up to three for a list. */
  lines: string[];
}

const HANDBOOK_SLUGS = ["rules", "tracks", "judging", "ideas", "submission"];
const TRACKS_SLUG = "tracks";
const NOT_FILLED_IN = "Not filled in yet.";
const LIST_LINES = 3;
const LIST_LINE_MAX = 90;
const PARAGRAPH_MAX = 180;
const STARTS_A_LIST = /^(?:[-*]\s|\d+\.\s)/;

/** Text over the limit loses the last word begun and a mark left at the end, and gets an ellipsis. */
function cut(text: string, max: number): string {
  if (text.length <= max) return text;
  const head = text.slice(0, max + 1);
  // With a space in reach the cut falls between words. One long word is cut at the limit, never inside a character.
  const kept = /\s/.test(head) ? head.replace(/\s+\S*$/, "") : head.slice(0, max).replace(/[\uD800-\uDBFF]$/, "");
  return `${kept.replace(/[.,;:]$/, "")}…`;
}

/**
 * A wiki link reads as its page and a link as its words, the marks and the list marker go, white space becomes one space.
 * An underscore goes only where it marks emphasis, at the edge of a word: lib/my_file.ts and HUB_KEY keep theirs.
 */
function plain(text: string): string {
  return text
    .replace(/\[\[(?:kb\/)?([^\]]+)\]\]/g, "$1")
    .replace(/!?\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/[*`~]/g, "")
    .replace(/(^|[\s(])_+(?=\S)/g, "$1")
    .replace(/(\S)_+(?=[\s).,;:!?]|$)/g, "$1")
    .replace(/^\s*(?:[-*]|\d+\.)\s+/, "")
    .replace(/\s+/g, " ")
    .trim();
}

/** The block after the paragraph under the title: three lines of a list, or one of a paragraph. */
function firstLines(body: string): string[] {
  const underTitle = body.replace(/^\s*#[ \t]+[^\n]*\n?/, "");
  const blocks = underTitle
    .split(/\n\s*\n/)
    .map((block) => block.trim())
    .filter(Boolean);
  const first = blocks[0];
  if (blocks.length > 1 && first !== undefined && !/^(#|[-*]\s|\d+\.\s)/.test(first)) blocks.shift();
  const block = blocks.find((candidate) => !candidate.startsWith("#"));
  if (block === undefined) return [NOT_FILLED_IN];
  if (STARTS_A_LIST.test(block)) {
    return block
      .split(/\r?\n/)
      .slice(0, LIST_LINES)
      .map((line) => cut(plain(line), LIST_LINE_MAX));
  }
  return [cut(plain(block), PARAGRAPH_MAX)];
}

/** The second-level headings of the tracks page. */
function trackNames(body: string): string[] {
  return [...body.matchAll(/^##[ \t]+(.+)$/gm)].map((match) => plain(match[1] ?? "")).filter(Boolean);
}

function handbookLines(page: KbPage): string[] {
  if (page.updated === null) return [NOT_FILLED_IN];
  const tracks = page.slug === TRACKS_SLUG ? trackNames(page.body) : [];
  return tracks.length > 0 ? [cut(tracks.map(withFullStop).join(" "), PARAGRAPH_MAX)] : firstLines(page.body);
}

/** The five handbook pages the hub has, in their fixed order. */
export function homeHandbook(pages: KbPage[]): HomeHandbookRow[] {
  return HANDBOOK_SLUGS.flatMap((slug) => {
    const page = pages.find((candidate) => candidate.slug === slug);
    return page ? [{ slug, label: page.title, lines: handbookLines(page) }] : [];
  });
}

// ---------- what a key posts, and what stays on the page after it ----------

export interface HomeAct {
  type: string;
  ref?: string;
  title: string;
  /** The whole of what was typed, when it did not fit the title. */
  text?: string;
  data?: Record<string, unknown>;
}

// The key says "Mark as done", but the post must not say the item is done: that would read as if the work were finished.
const UNBLOCKED = "Unblocked. What it was waiting for is done.";

/**
 * What was typed as a post's title, after the hub's own words before it. Words that fit stay as they are.
 * Words that do not are clipped as the tool's splitTitle does it, with the whole in the text. Null for nothing typed.
 */
function typedTitle(before: string, typed: string): Pick<HomeAct, "title" | "text"> | null {
  const whole = typed.trim();
  const inOneLine = oneLine(whole);
  if (inOneLine === "") return null;
  const firstLine = oneLine(whole.split("\n")[0]) || inOneLine;
  if (firstLine === inOneLine && before.length + inOneLine.length <= TITLE_MAX) return { title: `${before}${inOneLine}` };
  return { title: clip(`${before}${firstLine}`, TITLE_MAX), text: clip(`${before}${whole}`, TEXT_MAX) };
}

/** What pressing a key of a "Needs you" row posts, and the line that stays under the heading afterwards. Null for a key that posts nothing. */
export function pressed(input: HomeInput, need: HomeNeed, key: string, typed?: string): { post: HomeAct; said: string } | null {
  if (!need.keys.includes(key)) return null;
  const { board, nowMs } = input;
  if (need.kind === "blocked" && key === KEY.done) {
    const item = board.items.find((candidate) => candidate.id === need.id);
    if (!item) return null;
    return { post: { type: "item.update", ref: need.id, title: UNBLOCKED, data: { lane: "in_flight" } }, said: `Marked as done. ${nameOf(board, blockedPerson(item))}’s agent reads it before its next step.` };
  }
  if (need.kind === "question" && key === KEY.send) {
    const post = answerPost(need.id, typed ?? "");
    return post ? { post, said: "Sent to the team." } : null;
  }
  if (need.kind === "check" && (key === KEY.pass || key === KEY.fail)) {
    const gate = board.gates.find((candidate) => candidate.id === need.id);
    if (!gate) return null;
    const verdict = `${key === KEY.pass ? PASSED : FAILED}: ${oneLine(gate.title)}`;
    const ready = latestReady(gate);
    // When a person marked it ready, no agent is waiting to read the verdict.
    const said = ready?.via === "agent" ? `${withFullStop(verdict)} ${nameOf(board, ready.by)}’s agent reads it before its next step.` : verdict;
    return { post: { type: key === KEY.pass ? "gate.pass" : "gate.fail", ref: need.id, title: clip(verdict, TITLE_MAX) }, said };
  }
  if (need.kind === "decision" && (key === KEY.accept || key === KEY.reject)) {
    const title = oneLine(board.decisions.find((decision) => decision.id === need.id)?.title ?? need.sentence);
    const said = `${key === KEY.accept ? ACCEPTED : REJECTED}: ${title}`;
    return { post: { type: key === KEY.accept ? "decision.accept" : "decision.reject", ref: need.id, title: clip(said, TITLE_MAX) }, said };
  }
  if (need.kind === "submitted" && key === KEY.submitted) {
    return { post: { type: "submission.mark", title: "Marked the project as submitted." }, said: `Marked as submitted at ${formatTime(nowMs)}.` };
  }
  return null;
}

/** A typed answer to a question. The page calls this with what was really typed. Null when nothing was typed. */
export function answerPost(ref: string, typed: string): HomeAct | null {
  const answer = typedTitle("", typed);
  return answer ? { type: "question.answer", ref, ...answer } : null;
}

/** What "Take it back" posts. */
export function takeBackPost(): HomeAct {
  return { type: "submission.clear", title: "Took back the submitted mark." };
}

/** A note for one teammate's agent, from the row of that teammate. Null when nothing was typed. */
export function agentNotePost(name: string, text: string): HomeAct | null {
  const note = typedTitle(`For ${name}’s agent: `, text);
  return note ? { type: "note", ...note } : null;
}

/**
 * What stays under a note or a reply once it is saved. An agent reads the posts before its next step, so the line names
 * whose agent that is; a reply to what a person posted themselves, with nobody's agent to name, is only posted.
 */
export function notePosted(agentOf: string | null): string {
  return agentOf === null ? "Posted." : `Posted. ${agentOf}’s agent reads it before its next step.`;
}

/** A reply to a post: a comment on what the post was about, else a note to who posted it. Null when nothing was typed. */
export function replyPost(post: Pick<HomePost, "name" | "ref">, text: string): HomeAct | null {
  const reply = typedTitle(post.ref ? "" : `To ${post.name}: `, text);
  if (!reply) return null;
  return post.ref ? { type: "comment", ref: post.ref, ...reply } : { type: "note", ...reply };
}

// ---------- sentences for when something is wrong ----------

/** Above the list of needs on a board that has no way to save. */
export const CANNOT_SAVE = "This board can’t save right now. Your agent can.";
/** The row's sentence when the hub could not be read. */
export const CANNOT_READ = "The hub can’t be read right now.";
/** The row's sentence when hub.config.json could not be used. */
export const CONFIG_MISTAKE = "hub.config.json has a mistake in it.";

// ---------- the input, for every page with the header ----------

/**
 * The questions with pages of their own stay there: design reviews, and questions
 * for a mentor, a sponsor or an organizer.
 */
const quietQuestion = (title: string) => isDesignReview(title) || /^(mentor|sponsor|organizer) question:/i.test(title);

/** Built in one place, so the count beside "Needs you" is the same on every page. */
export function pageInput(hub: { board: Board; agenda: AgendaEntry[]; nowIso: string }, who: string | null): HomeInput {
  const { board, agenda, nowIso } = hub;
  return {
    board,
    nowMs: Date.parse(nowIso),
    agenda,
    startMs: hackingStart(agenda)?.startMs ?? null,
    deadlineMs: finalDeadline(agenda)?.startMs ?? null,
    who,
    quietQuestion,
  };
}

// ---------- small facts the page needs ----------

/** The second line of the header: who the page is built for. */
export function headerLine(input: HomeInput): string {
  const person = input.who === null ? undefined : input.board.people.find((candidate) => candidate.id === input.who);
  return person ? `As ${nameToPick(person, input.board.people)}` : "Who are you?";
}

/** The tool an agent runs in, as people write it; anything not on the short list as posted. */
export function toolName(agent: string | null | undefined): string | null {
  const posted = oneLine(agent);
  if (posted === "") return null;
  return TOOL_NAMES.get(posted) ?? posted;
}

/** The board's clock: the real time, or HUB_NOW when the board runs on a local folder and never on a deployment. */
export function nowFrom(env: Record<string, string | undefined>, realNowMs: number): number {
  const onLocalFolder = Boolean(env.HUB_LOCAL_DIR) || env.NODE_ENV === "development";
  const wanted = Date.parse(env.HUB_NOW ?? "");
  return onLocalFolder && !Number.isNaN(wanted) ? wanted : realNowMs;
}

/** The cookie that holds who is on this device, so the server can build the page for them. */
export const WHO_COOKIE = "hub-who";

/** The teammate a saved choice names, if they are on the team. */
export function whoFrom(saved: string | undefined, teamIds: string[]): string | null {
  return saved && teamIds.includes(saved) ? saved : null;
}

/** True on the home page, which brings its own header and tabs. */
export function isHomePath(pathname: string): boolean {
  return pathname === "/";
}
