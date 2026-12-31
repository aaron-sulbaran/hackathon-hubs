import { describe, expect, it } from "vitest";
import { foldEvents } from "@/lib/hub/fold.mjs";
import { makeEvent, SETUP_AGENT } from "@/lib/hub/schema.mjs";
import { agentNotePost, CABLE_ORDER, CABLES, cableAt, CANNOT_READ, CANNOT_SAVE, CONFIG_MISTAKE, connectedLine, headerLine, homeClock, homeHandbook, homeNeeds, homePeople, homePosts, homeSchedule, isHomePath, needsShown, NO_POSTS, nothingNeeded, nowFrom, pressed, replyPost, takeBackPost, toolName, WHO_COOKIE, whoFrom, WHOLE_SCHEDULE, type HomeAct, type HomeInput, type HomeNeed } from "@/lib/web/home";
import { parseKbPage } from "@/lib/web/kb";
import type { AgendaEntry } from "@/lib/web/playbook";
import type { Board, HubEvent, Via } from "@/lib/web/types";
import { deadlineMs, homeMoment, startMs, team } from "../fixtures/home-states.mjs";

// The home page as data: the clock, what needs a person, who is on what, the latest posts.
// Every word below is the design session's. \u2019 is the curly apostrophe it writes with.
// The sample event starts Fri 8:00 PM and closes Sun 9:00 AM, 37 hours later, in the
// default zone. Every clock is injected; nothing here reads the real time.

const MIN = 60_000;
const TOTAL = deadlineMs - startMs;
const clockAt = (time: string) => Date.parse(`2027-01-17T${time}:00-05:00`);

const fold = (events: HubEvent[], nowMs: number) => foldEvents(events, team, { now: nowMs }) as unknown as Board;

/** The page's input at one of the sample moments, as Ada unless `who` says otherwise. */
function momentInput(name: string, over: Partial<HomeInput> = {}): HomeInput {
  const moment = homeMoment(name);
  const nowMs = over.nowMs ?? moment.nowMs;
  return { board: fold(moment.events as HubEvent[], nowMs), nowMs, startMs, deadlineMs, who: "ada", ...over };
}

/** An input with no events at all, at this time. */
const bare = (nowMs: number, over: Partial<HomeInput> = {}): HomeInput => ({ board: fold([], nowMs), nowMs, startMs, deadlineMs, who: "ada", ...over });

/** An input where all three agents posted once, long ago, so nobody is asked to connect, plus these events. */
function connected(nowMs: number, events: HubEvent[] = [], over: Partial<HomeInput> = {}): HomeInput {
  const hello = team.people.map((person: { id: string }) => ev(nowMs - 600 * MIN, person.id, "agent", "note", "Connected."));
  return { ...bare(nowMs, over), board: fold([...hello, ...events], nowMs) };
}

/** The same input with the project marked as submitted, without going through the fold. */
function marked(input: HomeInput, atMs: number, by = "ada", via: Via = "web"): HomeInput {
  return { ...input, board: { ...input.board, submission: { at: new Date(atMs).toISOString(), by, via, title: "Marked the project as submitted." } } };
}

function ev(atMs: number, by: string, via: Via, type: string, title: string, more: { ref?: string; text?: string; data?: Record<string, unknown>; agent?: string } = {}): HubEvent {
  const made = makeEvent({ by, via, ...(via === "agent" ? { agent: more.agent ?? "claude-code" } : {}), type, ref: more.ref, title, text: more.text, data: more.data ?? {}, now: atMs });
  if (!made.data) throw new Error(made.error ?? "bad event");
  return made.data as HubEvent;
}

describe("the clock", () => {
  it("says so when the hub has no dates", () => {
    expect(homeClock(bare(clockAt("02:14"), { startMs: null, deadlineMs: null }))).toMatchObject({
      kind: "no-dates",
      title: "Dates",
      titleHidden: true,
      big: ["No dates yet"],
      timer: false,
      lines: ["Ask your agent: add our event\u2019s start and submission times to the hub."],
      takeBack: false,
      left: null,
      copy: "Add our event\u2019s start and submission times to the hub.",
    });
    expect(homeClock(bare(clockAt("02:14"))).copy).toBeNull();
  });

  it("still counts when only one of the two dates is known", () => {
    const onlyDeadline = homeClock(bare(deadlineMs - 406 * MIN, { startMs: null }));
    expect(onlyDeadline).toMatchObject({ kind: "running", title: "Time left to submit", big: ["6", "h", "46", "min"], timer: true, left: null, copy: null });
    expect(onlyDeadline.lines).toEqual(["Submissions close Sun 9:00 AM"]);
    expect(homeClock(bare(deadlineMs + 30 * MIN, { startMs: null }))).toMatchObject({ kind: "closed", big: ["9:00", "AM"], lines: ["Nobody has marked it as submitted."] });

    const onlyStartBefore = homeClock(bare(startMs - 48 * MIN, { deadlineMs: null }));
    expect(onlyStartBefore).toMatchObject({ kind: "before", big: ["48", "min until hacking starts"], timer: true, copy: null });
    expect(onlyStartBefore.lines).toEqual(["Starts Fri 8:00 PM.", "No submission time yet."]);

    for (const after of [1, 60, 600]) {
      const onlyStartAfter = homeClock(bare(startMs + after * MIN, { deadlineMs: null }));
      expect(onlyStartAfter).toMatchObject({ kind: "no-dates", title: "Dates", titleHidden: true, big: ["No deadline yet"], timer: false, takeBack: false, left: null, copy: "Add our event\u2019s submission time to the hub." });
      expect(onlyStartAfter.lines).toEqual(["Ask your agent: add our event\u2019s submission time to the hub."]);
    }
  });

  it("keeps a zero on the big clock and never says \"1 hours\"", () => {
    expect(homeClock(bare(deadlineMs - 360 * MIN))).toMatchObject({ big: ["6", "h", "0", "min"] });
    for (const [minutesLeft, label] of [[61, "1 hour 1 minute"], [90, "1 hour 30 minutes"], [121, "2 hours 1 minute"], [1, "1 minute"]] as const) {
      expect(homeClock(bare(deadlineMs - minutesLeft * MIN)).label).toBe(label);
    }
    expect(homeClock(bare(startMs - 1 * MIN)).label).toBe("1 minute until hacking starts");
    expect(homeClock(bare(startMs - 5 * 60 * MIN)).label).toBe("5 hours until hacking starts");
    expect(homeClock(bare(startMs - 3 * 24 * 60 * MIN)).label).toBe("3 days until hacking starts");
  });

  it("says a time over an hour in hours and minutes, drops a zero part in a sentence, and knows the number one", () => {
    const closesIn = (minutesLeft: number) => homeClock(marked(bare(deadlineMs - minutesLeft * MIN), deadlineMs - 600 * MIN)).lines[1];
    for (const [minutesLeft, words] of [[372, "6 h 12 min"], [360, "6 h"], [61, "1 h 1 min"], [60, "1 h"], [59, "59 minutes"], [2, "2 minutes"], [1, "1 minute"]] as const) {
      expect(closesIn(minutesLeft)).toBe(`Submissions close in ${words}`);
    }
    const early = (minutes: number) => homeClock(marked(bare(deadlineMs + 30 * MIN), deadlineMs - minutes * MIN)).lines[0];
    for (const [minutes, words] of [[250, "4 h 10 min"], [240, "4 h"], [60, "1 h"], [19, "19 minutes"], [1, "1 minute"]] as const) {
      expect(early(minutes)).toBe(`${words} before the deadline.`);
    }
  });

  it("names a mark set by hand with the tool", () => {
    expect(homeClock(marked(bare(clockAt("08:52")), clockAt("08:41"), "ada", "human")).lines[0]).toBe("Marked by Ada, by hand.");
  });

  it("counts down to the start in minutes, then hours, then days", () => {
    for (const minutes of [1, 2, 41, 48, 60, 119]) {
      const clock = homeClock(bare(startMs - minutes * MIN));
      expect(clock).toMatchObject({ kind: "before", title: "Before it starts", titleHidden: true, big: [String(minutes), "min until hacking starts"], timer: true, takeBack: false, left: 1 });
      expect(clock.lines).toEqual(["Starts Fri 8:00 PM.", "Submissions close Sun 9:00 AM."]);
      if (minutes >= 2) expect(clock.label).toBe(`${minutes} minutes until hacking starts`);
    }
    for (const hours of [3, 5, 12, 24, 47]) {
      expect(homeClock(bare(startMs - hours * 60 * MIN)).big).toEqual([String(hours), "h until hacking starts"]);
    }
    for (const days of [3, 7, 15, 30]) {
      expect(homeClock(bare(startMs - days * 24 * 60 * MIN))).toMatchObject({ kind: "before", big: [String(days), "days until hacking starts"], timer: true, left: 1 });
    }
  });

  it("counts down to the deadline in hours and minutes while the event runs", () => {
    for (const [hours, minutes] of [[6, 46], [1, 1], [2, 30], [12, 5], [23, 59], [36, 59]] as const) {
      const clock = homeClock(bare(deadlineMs - (hours * 60 + minutes) * MIN));
      expect(clock).toMatchObject({ kind: "running", title: "Time left to submit", titleHidden: false, big: [String(hours), "h", String(minutes), "min"], timer: true, takeBack: false });
      expect(clock.lines).toEqual(["Started Fri 8:00 PM", "Submissions close Sun 9:00 AM"]);
      if (hours >= 2 && minutes >= 2) expect(clock.label).toBe(`${hours} hours ${minutes} minutes`);
    }
    expect(homeClock(momentInput("blocked"))).toMatchObject({ big: ["6", "h", "46", "min"], label: "6 hours 46 minutes" });
  });

  it("drops the hours under an hour", () => {
    for (const minutes of [1, 2, 8, 30, 46, 59]) {
      const clock = homeClock(bare(deadlineMs - minutes * MIN));
      expect(clock).toMatchObject({ kind: "running", big: [String(minutes), "min"], timer: true });
      if (minutes >= 2) expect(clock.label).toBe(`${minutes} minutes`);
    }
  });

  it("drains the bar from full at the start to empty at the deadline", () => {
    const lefts = [2219, 1800, 1110, 406, 60, 1].map((minutes) => {
      const left = homeClock(bare(deadlineMs - minutes * MIN)).left;
      expect(left).toBeCloseTo((minutes * MIN) / TOTAL, 3);
      return left as number;
    });
    expect([...lefts].sort((a, b) => b - a)).toEqual(lefts);
    expect(homeClock(bare(deadlineMs + 30 * MIN)).left).toBe(0);
  });

  it("stops once the project is marked as submitted, and keeps the deadline, who set it and the way back in sight", () => {
    const markAt = clockAt("08:41");
    for (let minutesLeft = 18; minutesLeft >= 2; minutesLeft -= 1) {
      const clock = homeClock(marked(bare(deadlineMs - minutesLeft * MIN), markAt));
      expect(clock).toMatchObject({ kind: "submitted", title: "Submitted at", titleHidden: false, big: ["8:41", "AM"], label: "8:41 AM", timer: false, takeBack: true });
      expect(clock.lines).toEqual(["Marked by Ada, from the board.", `Submissions close in ${minutesLeft} minutes`]);
    }
    expect(homeClock(momentInput("submitted"))).toMatchObject({ kind: "submitted", big: ["8:41", "AM"], lines: ["Marked by Ada, from the board.", "Submissions close in 8 minutes"] });
  });

  it("names the agent when an agent set the mark", () => {
    const clock = homeClock(marked(bare(clockAt("08:52")), clockAt("08:41"), "grace", "agent"));
    expect(clock.lines[0]).toBe("Marked by Grace\u2019s agent.");
  });

  it("keeps the mark's time after the deadline and says how early it was", () => {
    for (const early of [2, 19, 45, 59]) {
      const clock = homeClock(marked(bare(deadlineMs + 30 * MIN), deadlineMs - early * MIN));
      expect(clock).toMatchObject({ kind: "submitted", title: "Submitted at", timer: false, takeBack: true });
      expect(clock.lines).toEqual([`${early} minutes before the deadline.`, "Marked by Ada, from the board."]);
    }
    expect(homeClock(marked(bare(clockAt("11:00")), clockAt("08:41"))).big).toEqual(["8:41", "AM"]);
  });

  it("shows the deadline, not the mark, when the mark came only after the deadline", () => {
    const clock = homeClock(marked(bare(clockAt("09:30")), clockAt("09:20")));
    expect(clock).toMatchObject({ kind: "submitted-late", title: "Submissions closed at", titleHidden: false, big: ["9:00", "AM"], timer: false, takeBack: true });
    expect(clock.lines).toEqual(["Marked as submitted at 9:20 AM by Ada."]);
  });

  it("says nobody marked it when the deadline passed without a mark", () => {
    for (const late of [1, 30, 300]) {
      const clock = homeClock(bare(deadlineMs + late * MIN));
      expect(clock).toMatchObject({ kind: "closed", title: "Submissions closed at", titleHidden: false, big: ["9:00", "AM"], timer: false, takeBack: false, left: 0 });
      expect(clock.lines).toEqual(["Nobody has marked it as submitted."]);
    }
    expect(homeClock(momentInput("closed")).kind).toBe("closed");
  });

  it("counts again when the mark is taken back", () => {
    const mark = ev(clockAt("08:41"), "ada", "web", "submission.mark", "Marked the project as submitted.");
    const back = ev(clockAt("08:45"), "ada", "web", "submission.clear", "Took back the submitted mark.");
    const nowMs = clockAt("08:52");
    expect(homeClock({ ...bare(nowMs), board: fold([mark], nowMs) })).toMatchObject({ kind: "submitted", timer: false });
    expect(homeClock({ ...bare(nowMs), board: fold([mark, back], nowMs) })).toMatchObject({ kind: "running", big: ["8", "min"], timer: true, takeBack: false });
  });
});

describe("needs you", () => {
  const kinds = (needs: HomeNeed[]) => needs.map((need) => need.kind);

  it("holds the blocked teammate and the open question, the blocked one first", () => {
    const needs = homeNeeds(momentInput("blocked"));
    expect(kinds(needs)).toEqual(["blocked", "question"]);
    expect(needs[0]).toEqual({
      kind: "blocked",
      id: "t-depl",
      sentence: "Linus is blocked on Deploy the demo build. Needs the hosting account owner to add the project.",
      small: "2:06 AM",
      field: null,
      keys: ["Mark as done"],
    });
    expect(needs[1]).toEqual({ kind: "question", id: "q-demo", sentence: "Who presents the demo at the expo?", small: "Asked by Grace, 1:48 AM", field: "Your answer", keys: ["Send"] });
  });

  it("ends the blocker with one full stop, whatever the post ended with", () => {
    const nowMs = clockAt("02:14");
    for (const [text, shown] of [["Needs the account owner", "Needs the account owner."], ["Needs the account owner.", "Needs the account owner."], ["Who owns the account?", "Who owns the account?"]] as const) {
      const events = [ev(nowMs - 60 * MIN, "linus", "agent", "item.add", "Deploy the demo build", { ref: "t-depl", data: { owner: "linus", lane: "in_flight" } }), ev(nowMs - 8 * MIN, "linus", "agent", "item.block", "Deploy the demo build", { ref: "t-depl", text, data: { needs: "team" } })];
      expect(homeNeeds(connected(nowMs, events)).map((need) => need.sentence)).toEqual([`Linus is blocked on Deploy the demo build. ${shown}`]);
    }
  });

  it("puts the rows in the order that keeps the most urgent in the first four", () => {
    const nowMs = deadlineMs - 60 * MIN;
    const ago = (minutes: number) => nowMs - minutes * MIN;
    // Linus's agent has never posted. Ada's and Grace's have.
    const events = [
      ev(ago(300), "grace", "agent", "item.add", "Seed the stores", { ref: "t-seed", data: { owner: "grace", lane: "in_flight" } }),
      ev(ago(299), "ada", "agent", "item.add", "Results card on the map", { ref: "t-card", data: { owner: "ada", lane: "in_flight" } }),
      ev(ago(90), "grace", "agent", "question.ask", "Which map tiles do we use?", { ref: "q-team1", data: { for: "team" } }),
      ev(ago(50), "grace", "agent", "item.block", "Seed the stores", { ref: "t-seed", text: "Needs the store list.", data: { needs: "team" } }),
      ev(ago(40), "ada", "agent", "decision.propose", "Demo on a phone", { ref: "d-phon", data: { why: "The hall wifi is slow." } }),
      ev(ago(30), "ada", "agent", "question.ask", "Can you bring the cable?", { ref: "q-mine", data: { for: "linus" } }),
      ev(ago(20), "ada", "agent", "item.block", "Results card on the map", { ref: "t-card", text: "Needs the map key.", data: { needs: "linus" } }),
      ev(ago(10), "grace", "agent", "question.ask", "Who films the backup demo?", { ref: "q-team2", data: { for: "team" } }),
      ev(ago(5), "grace", "agent", "decision.propose", "Cut the filters", { ref: "d-cutf", data: { why: "They are not running yet." } }),
    ];
    const needs = homeNeeds({ ...bare(nowMs), who: "linus", board: fold(events, nowMs) });
    expect(needs.map((need) => need.id)).toEqual(["submitted", "connect", "t-seed", "t-card", "q-mine", "q-team1", "q-team2", "d-phon", "d-cutf"]);
    expect(needsShown(needs).shown.map((need) => need.kind)).toEqual(["submitted", "connect", "blocked", "blocked"]);
    expect(needsShown(needs).more).toBe("Show all 9");
  });

  it("shows a blocked item to the person it names, or to everybody but its owner when it names nobody", () => {
    const nowMs = clockAt("02:14");
    const blockedFor = (needs: string | undefined) => [
      ev(nowMs - 60 * MIN, "linus", "agent", "item.add", "Deploy the demo build", { ref: "t-depl", data: { owner: "linus", lane: "in_flight" } }),
      ev(nowMs - 8 * MIN, "linus", "agent", "item.block", "Deploy the demo build", { ref: "t-depl", text: "Needs the account owner.", data: needs ? { needs } : {} }),
    ];
    const sees = (needs: string | undefined, who: string | null) => homeNeeds(connected(nowMs, blockedFor(needs), { who })).some((need) => need.kind === "blocked");
    expect([sees("ada", "ada"), sees("ada", "grace"), sees("ada", "linus"), sees("ada", null)]).toEqual([true, false, false, true]);
    expect([sees("team", "ada"), sees("team", "grace"), sees("team", "linus"), sees("team", null)]).toEqual([true, true, false, true]);
    expect([sees(undefined, "ada"), sees(undefined, "grace"), sees(undefined, "linus"), sees(undefined, null)]).toEqual([true, true, false, true]);
  });

  it("shows the needs of everybody while nobody is chosen on the device", () => {
    const nowMs = clockAt("02:14");
    const forLinus = ev(nowMs - 30 * MIN, "grace", "agent", "question.ask", "Can you bring the cable?", { ref: "q-mine", data: { for: "linus" } });
    expect(homeNeeds(connected(nowMs, [forLinus], { who: null })).map((need) => need.id)).toEqual(["q-mine"]);
    expect(homeNeeds(connected(nowMs, [forLinus], { who: "ada" }))).toEqual([]);
    expect(headerLine(connected(nowMs, [], { who: null }))).toBe("Who are you?");
    expect(headerLine(connected(nowMs, [], { who: "ada" }))).toBe("As Ada");
    expect(headerLine(connected(nowMs, [], { who: "linus" }))).toBe("As Linus");
  });

  it("asks a person whose agent has never posted to connect it", () => {
    const needs = homeNeeds(momentInput("empty"));
    expect(needs).toEqual([{ kind: "connect", id: "connect", sentence: "Connect your coding agent to the hub.", small: "One paste, about five minutes.", field: null, keys: ["Connect my agent"] }]);
    expect(kinds(homeNeeds(momentInput("connecting", { who: "grace" })))).not.toContain("connect");
    expect(kinds(homeNeeds(momentInput("connecting", { who: "linus" })))).toContain("connect");
    expect(kinds(homeNeeds(momentInput("connecting", { who: null })))).not.toContain("connect");
  });

  it("lists a question for the person or for the team until they have answered it or it is settled", () => {
    const nowMs = clockAt("02:14");
    const asked = (to: string) => ev(nowMs - 30 * MIN, "grace", "agent", "question.ask", "Which map tiles do we use?", { ref: "q-tile", data: { for: to } });
    const has = (events: HubEvent[], who: string) => kinds(homeNeeds({ ...bare(nowMs), who, board: fold(events, nowMs) })).includes("question");
    expect(has([asked("team")], "ada")).toBe(true);
    expect(has([asked("ada")], "ada")).toBe(true);
    expect(has([asked("linus")], "ada")).toBe(false);
    expect(has([asked("team"), ev(nowMs - 10 * MIN, "ada", "web", "question.answer", "The free ones", { ref: "q-tile" })], "ada")).toBe(false);
    expect(has([asked("team"), ev(nowMs - 10 * MIN, "ada", "web", "question.answer", "The free ones", { ref: "q-tile" })], "linus")).toBe(true);
    expect(has([asked("team"), ev(nowMs - 10 * MIN, "grace", "agent", "question.settle", "The free ones", { ref: "q-tile", data: { answer: "The free ones" } })], "ada")).toBe(false);
  });

  it("leaves out a question the page keeps on its own page", () => {
    const nowMs = clockAt("02:14");
    const events = [ev(nowMs - 30 * MIN, "linus", "agent", "question.ask", "Mentor question: what do judges want to see first?", { agent: "cursor", ref: "q-ment", data: { for: "team" } })];
    const input = connected(nowMs, events);
    expect(kinds(homeNeeds(input))).toEqual(["question"]);
    expect(kinds(homeNeeds({ ...input, quietQuestion: (title: string) => /^mentor question:/i.test(title) }))).toEqual([]);
  });

  it("lists a proposed decision with who proposed it and why, until it is accepted or rejected", () => {
    const nowMs = clockAt("02:14");
    const proposed = ev(nowMs - 40 * MIN, "linus", "agent", "decision.propose", "Run the model on the device", { agent: "cursor", ref: "d-edge", data: { why: "No network risk on stage." } });
    const needs = homeNeeds(connected(nowMs, [proposed]));
    expect(needs).toEqual([{ kind: "decision", id: "d-edge", sentence: "Run the model on the device", small: "Proposed by Linus. No network risk on stage.", field: null, keys: ["Accept", "Reject"] }]);
    for (const verdict of ["decision.accept", "decision.reject"]) {
      expect(kinds(homeNeeds(connected(nowMs, [proposed, ev(nowMs - 5 * MIN, "ada", "web", verdict, "Decided", { ref: "d-edge" })])))).not.toContain("decision");
      expect(kinds(homeNeeds(connected(nowMs, [proposed])))).toContain("decision");
    }
  });

  it("asks whether the project is submitted in the last two hours, and not before", () => {
    const asks = (input: HomeInput) => homeNeeds(input).find((need) => need.kind === "submitted");
    for (const minutesLeft of [119, 90, 60, 30, 8, 1]) {
      expect(asks(bare(deadlineMs - minutesLeft * MIN))).toEqual({ kind: "submitted", id: "submitted", sentence: "Is the project submitted?", small: "Press it once the form says it was received.", field: null, keys: ["Mark as submitted"] });
    }
    for (const minutesLeft of [121, 180, 406, 1200, 2219]) expect(asks(bare(deadlineMs - minutesLeft * MIN))).toBeUndefined();
    expect(asks(bare(startMs - 60 * MIN))).toBeUndefined();
    expect(asks(bare(clockAt("08:30"), { startMs: null, deadlineMs: null }))).toBeUndefined();
    expect(kinds(homeNeeds(momentInput("last-hours")))).toEqual(["submitted"]);
  });

  it("keeps asking after the deadline until it is marked, stops when it is, and asks again when the mark is taken back", () => {
    const asks = (input: HomeInput) => homeNeeds(input).some((need) => need.kind === "submitted");
    for (const late of [1, 30, 300, 719]) expect(asks(bare(deadlineMs + late * MIN))).toBe(true);
    // Twelve hours after the deadline the question goes; the clock keeps saying nobody marked it.
    for (const late of [721, 13 * 60, 3000]) expect(asks(bare(deadlineMs + late * MIN))).toBe(false);
    expect(homeClock(bare(deadlineMs + 13 * 60 * MIN)).lines).toEqual(["Nobody has marked it as submitted."]);
    for (const minutesLeft of [119, 60, 8, -30]) expect(asks(marked(bare(deadlineMs - minutesLeft * MIN), deadlineMs - 120 * MIN))).toBe(false);
    expect(homeNeeds(momentInput("submitted"))).toEqual([]);
    const nowMs = clockAt("08:52");
    const mark = ev(clockAt("08:41"), "ada", "web", "submission.mark", "Marked the project as submitted.");
    const back = ev(clockAt("08:45"), "ada", "web", "submission.clear", "Took back the submitted mark.");
    expect(asks({ ...bare(nowMs), board: fold([mark], nowMs) })).toBe(false);
    expect(asks({ ...bare(nowMs), board: fold([mark, back], nowMs) })).toBe(true);
  });

  it("shows four rows, then one plain button that names how many there are", () => {
    const row = (index: number): HomeNeed => ({ kind: "question", id: `q-row${index}`, sentence: `Question ${index}?`, small: "Asked by Grace, 1:48 AM", field: "Your answer", keys: ["Send"] });
    for (let count = 0; count <= 9; count += 1) {
      const needs = Array.from({ length: count }, (_, index) => row(index));
      const { shown, more } = needsShown(needs);
      expect(shown).toEqual(needs.slice(0, 4));
      expect(more).toBe(count > 4 ? `Show all ${count}` : null);
    }
  });

  it("says what comes next when nothing needs the person", () => {
    const expo: AgendaEntry = { id: "calendar-0", title: "Expo and judging, main hall", kind: "event", startMs: clockAt("10:00"), endMs: clockAt("12:00"), point: false, where: null, source: "calendar" };
    const past: AgendaEntry = { ...expo, id: "calendar-1", title: "Breakfast", startMs: clockAt("07:00"), endMs: clockAt("08:00") };
    expect(nothingNeeded(momentInput("submitted", { agenda: [past, expo] }))).toEqual({ sentence: "Nothing needs you.", small: "Next: 10:00 AM Expo and judging, main hall." });
    expect(nothingNeeded(momentInput("submitted", { agenda: [] })).sentence).toBe("Nothing needs you.");
  });
});

describe("who is on what", () => {
  it("gives each person a cable by their place on the team: pink, sky, green, chalk, then pink again", () => {
    expect(CABLE_ORDER).toEqual(["pink", "sky", "green", "chalk"]);
    expect(CABLES).toEqual({ pink: "#FF5CA6", sky: "#00A3E8", green: "#0FA958", chalk: "#FBF7EC" });
    for (let index = 0; index < 12; index += 1) expect(cableAt(index)).toBe(["pink", "sky", "green", "chalk"][index % 4]);
  });

  it("is one row a person, in team order: name, state and time, task, branch and file", () => {
    expect(homePeople(momentInput("blocked"))).toEqual([
      { id: "ada", name: "Ada", state: "working", words: "Working, 12 min", task: "Results card on the map", branch: "ada/results-card", file: "components/results-card.tsx", files: ["components/results-card.tsx"], tool: "Claude Code", cable: "pink", overlaps: [] },
      { id: "grace", name: "Grace", state: "working", words: "Working, 31 min", task: "Filters on the search page", branch: "grace/search-filters", file: "app/page.tsx", files: ["app/page.tsx"], tool: "Claude Code", cable: "sky", overlaps: [] },
      { id: "linus", name: "Linus", state: "blocked", words: "Blocked, 8 min", task: "Deploy the demo build", branch: "linus/deploy", file: "vercel.json", files: ["vercel.json"], tool: "Cursor", cable: "green", overlaps: [] },
    ]);
  });

  it("shows what a person is here for when they have no item, connected or not", () => {
    const people = homePeople(momentInput("connecting"));
    expect(people.map((person) => [person.name, person.state, person.words, person.task, person.branch, person.file])).toEqual([
      ["Ada", "none", "Not connected", "Product and frontend", null, null],
      ["Grace", "working", "Connected", "Backend and data", null, null],
      ["Linus", "none", "Not connected", "Hardware and infrastructure", null, null],
    ]);
  });

  it("is everyone done once the project is marked and nobody has posted since", () => {
    expect(homePeople(momentInput("submitted")).map((person) => [person.state, person.words])).toEqual([["done", "Done"], ["done", "Done"], ["done", "Done"]]);
  });

  it("says under both rows when two people have the same file open", () => {
    const nowMs = clockAt("02:14");
    const pulse = (by: string, files: string[]) => ev(nowMs - 5 * MIN, by, "agent", "pulse", "pulse", { data: { repo: "open-late", branch: `${by}/work`, files } });
    const people = homePeople({ ...bare(nowMs), board: fold([pulse("ada", ["app/page.tsx"]), pulse("grace", ["app/page.tsx"]), pulse("linus", ["vercel.json"])], nowMs) });
    expect(people.map((person) => person.overlaps)).toEqual([["Same file as Grace: app/page.tsx"], ["Same file as Ada: app/page.tsx"], []]);
  });

  it("shows one file a person has open, a shared one before the first, and says how many more there are", () => {
    const nowMs = clockAt("02:14");
    const pulse = (by: string, files: string[]) => ev(nowMs - 5 * MIN, by, "agent", "pulse", "pulse", { data: { repo: "open-late", branch: `${by}/work`, files } });
    // Ada's list starts with a file nobody else has; the one she shares with Grace is shown.
    const people = homePeople({ ...bare(nowMs), board: fold([pulse("ada", ["app/layout.tsx", "app/page.tsx", "lib/a.ts", "lib/b.ts", "lib/c.ts"]), pulse("grace", ["app/page.tsx"]), pulse("linus", ["notes.md", "vercel.json"])], nowMs) });
    expect(people.map((person) => person.file)).toEqual(["app/page.tsx and 4 more", "app/page.tsx", "notes.md and 1 more"]);
    expect(people.map((person) => person.files)).toEqual([["app/layout.tsx", "app/page.tsx", "lib/a.ts", "lib/b.ts", "lib/c.ts"], ["app/page.tsx"], ["notes.md", "vercel.json"]]);
    expect(homePeople(momentInput("connecting")).map((person) => [person.file, person.files])).toEqual([[null, []], [null, []], [null, []]]);
  });

  it("names the tool an agent runs in as people write it, and anything else as posted", () => {
    for (const [posted, written] of [["claude-code", "Claude Code"], ["cursor", "Cursor"], ["codex", "Codex"], ["gemini", "Gemini"], ["muse", "Muse"], ["aider", "aider"], ["Windsurf 2", "Windsurf 2"]] as const) expect(toolName(posted)).toBe(written);
    expect(toolName(null)).toBeNull();
    expect(homePeople(momentInput("connecting")).map((person) => person.tool)).toEqual([null, "Claude Code", null]);
  });

  it("counts who is connected until everyone is", () => {
    for (let total = 1; total <= 6; total += 1) {
      for (let connected = 0; connected <= total; connected += 1) {
        const people = Array.from({ length: total }, (_, index) => ({ state: index < connected ? ("quiet" as const) : ("none" as const) }));
        expect(connectedLine(people)).toBe(connected === 0 || connected === total ? null : `${connected} of ${total} connected.`);
      }
    }
    expect(connectedLine(homePeople(momentInput("connecting")))).toBe("1 of 3 connected.");
    expect(connectedLine(homePeople(momentInput("empty")))).toBeNull();
  });
});

describe("latest posts", () => {
  it("signs a post by where it came from: the agent, the board, or by hand", () => {
    const nowMs = clockAt("02:14");
    const events = [
      ev(clockAt("01:20"), "grace", "web", "note", "Seed data loaded, 412 stores."),
      ev(clockAt("01:41"), "ada", "human", "note", "Typed it myself."),
      ev(clockAt("02:05"), "linus", "agent", "note", "Build passes. Deploy stops at the project step.", { agent: "cursor" }),
    ];
    const { posts } = homePosts({ ...bare(nowMs), board: fold(events, nowMs) });
    expect(posts.map(({ type, at, by, from, text }) => ({ type, at, by, from, text }))).toEqual([
      { type: "note", at: "2:05 AM", by: "Linus\u2019s agent", from: "", text: "Build passes. Deploy stops at the project step." },
      { type: "note", at: "1:41 AM", by: "Ada", from: "by hand", text: "Typed it myself." },
      { type: "note", at: "1:20 AM", by: "Grace", from: "from the board", text: "Seed data loaded, 412 stores." },
    ]);
    expect(posts.map((post) => post.id)).toEqual([...events].reverse().map((event) => event.id));
  });

  it("has no posts until someone connects: what setup wrote and pulses are not posts", () => {
    expect(NO_POSTS).toBe("No posts yet. The first one appears when someone connects.");
    expect(homePosts(momentInput("empty"))).toEqual({ posts: [], older: false });
    const nowMs = clockAt("02:14");
    const events = [
      ev(nowMs - 90 * MIN, "ada", "agent", "item.add", "Connect your coding agent to the hub", { agent: SETUP_AGENT, ref: "t-setup0", data: { owner: "ada", area: "onboarding" } }),
      ev(nowMs - 5 * MIN, "grace", "agent", "pulse", "pulse", { data: { repo: "open-late", branch: "grace/work", files: [] } }),
    ];
    expect(homePosts({ ...bare(nowMs), board: fold(events, nowMs) }).posts).toEqual([]);
    expect(homePosts(momentInput("connecting")).posts.map((post) => [post.by, post.text])).toEqual([["Grace\u2019s agent", "Connected, on Claude Code."]]);
  });

  it("says what happened in a word, then what it happened to, then the post\u2019s own sentence, and never the word twice", () => {
    const nowMs = clockAt("02:14");
    const history: HubEvent[] = [];
    let minutesAgo = 100;
    /** What the newest post says once this one is added to the history. */
    const says = (by: string, via: Via, type: string, title: string, more: Parameters<typeof ev>[5] = {}) => {
      minutesAgo -= 1;
      history.push(ev(nowMs - minutesAgo * MIN, by, via, type, title, more));
      return homePosts({ ...bare(nowMs), board: fold(history, nowMs) }).posts[0];
    };
    const item = { ref: "t-depl" };
    expect(says("linus", "agent", "item.add", "Deploy the demo build", { ref: "t-depl", data: { owner: "linus" } })?.text).toBe("New: Deploy the demo build");
    expect(says("linus", "agent", "item.claim", "Deploy the demo build", item)?.text).toBe("Picked up: Deploy the demo build");
    expect(says("linus", "agent", "item.block", "Needs the hosting account owner to add the project.", { ...item, data: { needs: "ada" } })?.text).toBe("Blocked: Deploy the demo build. Needs the hosting account owner to add the project.");
    expect(says("ada", "web", "item.update", "Unblocked. What it was waiting for is done.", { ...item, data: { lane: "in_flight" } })?.text).toBe("Updated: Deploy the demo build. Unblocked. What it was waiting for is done.");
    // The same block as the tool writes it when the need is long: the item's name in the title, the need in the text.
    expect(says("linus", "agent", "item.block", "Deploy the demo build", { ...item, text: "Needs the account owner.", data: { needs: "team" } })?.text).toBe("Blocked: Deploy the demo build. Needs the account owner.");
    expect(says("linus", "agent", "item.done", "Done: Deploy the demo build", item)?.text).toBe("Done: Deploy the demo build");
    expect(says("linus", "agent", "item.done", "Deploy is live.", item)?.text).toBe("Done: Deploy the demo build. Deploy is live.");

    expect(says("grace", "agent", "question.ask", "Which map tiles do we use?", { ref: "q-tile", data: { for: "team" } })?.text).toBe("Asked: Which map tiles do we use?");
    const answer = says("ada", "web", "question.answer", "The free ones", { ref: "q-tile" });
    expect(answer).toMatchObject({ text: "Answered: The free ones", about: "Which map tiles do we use?", ref: "q-tile", name: "Ada" });
    expect(says("grace", "agent", "question.settle", "The free ones", { ref: "q-tile", data: { answer: "The free ones" } })?.text).toBe("Settled: The free ones");

    const decision = { ref: "d-edge" };
    expect(says("linus", "agent", "decision.propose", "Run the model on the device", { ...decision, data: { why: "No network risk on stage." } })?.text).toBe("Proposed: Run the model on the device");
    expect(says("ada", "web", "decision.reject", "Rejected: Run the model on the device", decision)?.text).toBe("Rejected: Run the model on the device");
    expect(says("ada", "web", "decision.accept", "Accepted: Run the model on the device", decision)?.text).toBe("Accepted: Run the model on the device");

    const gate = { ref: "g-demo" };
    expect(says("grace", "agent", "gate.add", "Demo runs without network", gate)?.text).toBe("New check: Demo runs without network");
    expect(says("grace", "agent", "gate.propose", "Ran it twice with the wifi off.", gate)?.text).toBe("Ready to check: Demo runs without network. Ran it twice with the wifi off.");
    expect(says("ada", "web", "gate.fail", "Demo runs without network", gate)?.text).toBe("Failed: Demo runs without network");
    expect(says("ada", "web", "gate.pass", "Demo runs without network", gate)?.text).toBe("Passed: Demo runs without network");

    expect(says("grace", "agent", "kb.update", "Teams of up to four, from the opening talk", { data: { page: "rules", change: "updated" } })?.text).toBe("Handbook: Teams of up to four, from the opening talk");
    expect(says("ada", "web", "script.edit", "Shorter opening line")?.text).toBe("Pitch: Shorter opening line");
    expect(says("linus", "agent", "session.start", "Wire the deploy", { ref: "s-wire", data: { focus: "Wire the deploy" } })?.text).toBe("Started: Wire the deploy");
    expect(says("linus", "agent", "session.end", "Deploy is live. Nothing left.", { ref: "s-wire" })?.text).toBe("Stopped: Wire the deploy. Deploy is live. Nothing left.");

    expect(says("ada", "web", "comment", "Use the preview project for now.", item)).toMatchObject({ text: "Use the preview project for now.", ref: "t-depl", name: "Ada", from: "from the board" });
    expect(says("grace", "agent", "note", "Seed data loaded, 412 stores.")).toMatchObject({ text: "Seed data loaded, 412 stores.", ref: null, about: null, name: "Grace" });
  });

  it("shows the six newest and says when there are older ones", () => {
    const nowMs = clockAt("02:14");
    for (let count = 0; count <= 10; count += 1) {
      const events = Array.from({ length: count }, (_, index) => ev(nowMs - (count - index) * MIN, "ada", "agent", "note", `Post ${index + 1}`));
      const { posts, older } = homePosts({ ...bare(nowMs), board: fold(events, nowMs) });
      expect(posts.map((post) => post.text)).toEqual(Array.from({ length: Math.min(count, 6) }, (_, index) => `Post ${count - index}`));
      expect(older).toBe(count > 6);
    }
  });
});

describe("schedule", () => {
  const entry = (id: string, title: string, start: number, minutes: number): AgendaEntry => ({ id, title, kind: "event", startMs: start, endMs: start + minutes * MIN, point: false, where: null, source: "calendar" });
  // The submission deadline as the hub's dates put it on the schedule.
  const closes: AgendaEntry = { id: "config-submit", title: "Submissions due", kind: "deadline", startMs: deadlineMs, endMs: deadlineMs, point: true, where: null, source: "deadline" };
  const sunday = [entry("c-0", "Breakfast", clockAt("06:00"), 60), entry("c-1", "Stop adding features", clockAt("07:00"), 15), entry("c-2", "Backup demo video recorded", clockAt("08:00"), 15), closes, entry("c-3", "Expo and judging, main hall", clockAt("10:00"), 120), entry("c-4", "Awards", clockAt("13:00"), 60), entry("c-5", "Doors close", clockAt("15:00"), 60)];
  const shown = (input: HomeInput) => homeSchedule(input).rows.map((row) => [row.id, row.at, row.lit]);

  it("shows the next four, one running right now included and first, and lights the first", () => {
    expect(shown(bare(clockAt("06:30"), { agenda: sunday }))).toEqual([["c-0", "6:00 AM", true], ["c-1", "7:00 AM", false], ["c-2", "8:00 AM", false], ["config-submit", "9:00 AM", false]]);
    expect(homeSchedule(bare(clockAt("06:30"), { agenda: sunday })).rows.slice(0, 3).map((row) => row.title)).toEqual(["Breakfast", "Stop adding features", "Backup demo video recorded"]);
    expect(shown(bare(clockAt("07:30"), { agenda: sunday }))).toEqual([["c-2", "8:00 AM", true], ["config-submit", "9:00 AM", false], ["c-3", "10:00 AM", false], ["c-4", "1:00 PM", false]]);
    expect(shown(bare(clockAt("12:30"), { agenda: sunday }))).toEqual([["c-4", "1:00 PM", true], ["c-5", "3:00 PM", false]]);
    expect(homeSchedule(bare(clockAt("06:30"), { agenda: sunday })).empty).toBeNull();
  });

  it("passes over the submission deadline for the light once the project is marked", () => {
    const input = bare(clockAt("08:52"), { agenda: sunday });
    expect(shown(input)).toEqual([["config-submit", "9:00 AM", true], ["c-3", "10:00 AM", false], ["c-4", "1:00 PM", false], ["c-5", "3:00 PM", false]]);
    expect(shown(marked(input, clockAt("08:41")))).toEqual([["config-submit", "9:00 AM", false], ["c-3", "10:00 AM", true], ["c-4", "1:00 PM", false], ["c-5", "3:00 PM", false]]);
  });

  it("names the day while hacking has not started", () => {
    const before = bare(startMs - 48 * MIN, { agenda: [entry("c-s", "Hacking starts", startMs, 15), ...sunday] });
    expect(homeSchedule(before).rows.map((row) => row.at)).toEqual(["Fri 8:00 PM", "Sun 6:00 AM", "Sun 7:00 AM", "Sun 8:00 AM"]);
  });

  it("says so when there is no schedule, or nothing is left of it, and leads to the whole of it", () => {
    for (const agenda of [[], undefined]) expect(homeSchedule(bare(clockAt("06:30"), { agenda }))).toEqual({ rows: [], empty: "No schedule yet. Ask your agent to add the event\u2019s schedule to the hub." });
    expect(homeSchedule(bare(clockAt("16:30"), { agenda: sunday }))).toEqual({ rows: [], empty: "Nothing left on the schedule." });
    expect(WHOLE_SCHEDULE).toEqual({ label: "Whole schedule", href: "/calendar" });
  });
});

describe("handbook", () => {
  const page = (slug: string, title: string, updated: string, body: string) => parseKbPage(slug, `---\ntitle: ${title}\nupdated: ${updated}\n---\n\n# ${title}\n\n${body}\n`);
  const rules = page("rules", "Rules", "2027-01-15", "What the organizers allow, with the source of each rule.\n\n- Teams have one to four people.\n- Everyone must be **registered** before Saturday noon, see [[kb/submission]].\n- All code must be written during the event, except open source libraries and whatever starter kits the sponsors hand out at the opening.\n- One submission per team.");
  const judging = page("judging", "Judging", "2027-01-16", "How the project is judged.\n\nThree judges visit each table for four minutes, then ask questions for two. They score how well the demo works, how clear the problem is, and whether the team can say what they would build next, in that order, and the scores are added up without weights.\n\n## Criteria\n\n- Works");
  const tracks = page("tracks", "Tracks", "2027-01-15", "Every main and sponsor track.\n\n## City Lights\n\n- Prize: a trophy\n\n## Open Harbor\n\n- Prize: credits\n\n## First Lantern\n\n- Prize: mentoring");
  const lines = (...pages: ReturnType<typeof page>[]) => homeHandbook(pages).map((row) => row.lines);

  it("says a page is not filled in while it has no date, whatever stands in it", () => {
    expect(lines(page("rules", "Rules", "", "What the organizers allow.\n\n- Teams have one to four people."), page("tracks", "Tracks", "", "Every track.\n\n## Example track\n\n- Prize:"))).toEqual([["Not filled in yet."], ["Not filled in yet."]]);
  });

  it("skips the paragraph under the title and takes the next block: three lines of a list cut at 90, a paragraph cut at 180", () => {
    expect(lines(rules)).toEqual([["Teams have one to four people.", "Everyone must be registered before Saturday noon, see submission.", "All code must be written during the event, except open source libraries and whatever\u2026"]]);
    expect(lines(judging)).toEqual([["Three judges visit each table for four minutes, then ask questions for two. They score how well the demo works, how clear the problem is, and whether the team can say what they\u2026"]]);
  });

  it("names the tracks by their headings", () => {
    expect(lines(tracks)).toEqual([["City Lights. Open Harbor. First Lantern."]]);
  });

  it("keeps the five pages in their order, each under its title, and leaves out one the hub does not have", () => {
    const submission = page("submission", "Submission", "", "Where and how to submit.");
    const ideas = page("ideas", "Ideas", "", "Ideas we had.");
    const other = page("track-city-lights", "City Lights", "2027-01-15", "Our entry.\n\nNotes.");
    expect(homeHandbook([submission, other, tracks, ideas, judging, rules]).map((row) => [row.slug, row.label])).toEqual([["rules", "Rules"], ["tracks", "Tracks"], ["judging", "Judging"], ["ideas", "Ideas"], ["submission", "Submission"]]);
    expect(homeHandbook([judging, other]).map((row) => row.slug)).toEqual(["judging"]);
    expect(homeHandbook([])).toEqual([]);
  });
});

describe("what a key posts, and what stays on the page after it", () => {
  const sent = (post: HomeAct) => makeEvent({ by: "ada", via: "web", type: post.type, ref: post.ref, title: post.title, data: post.data ?? {}, now: clockAt("02:14") });
  const need = (kind: HomeNeed["kind"], id: string, sentence: string, keys: string[], field: string | null = null): HomeNeed => ({ kind, id, sentence, small: "", field, keys });

  it("unblocks an item with an update that says what happened, not that the item is done", () => {
    const blocked = need("blocked", "t-depl", "Linus is blocked on Deploy the demo build. Needs the hosting account owner to add the project.", ["Mark as done"]);
    const result = pressed(momentInput("blocked"), blocked, "Mark as done");
    expect(result).toEqual({ post: { type: "item.update", ref: "t-depl", title: "Unblocked. What it was waiting for is done.", data: { lane: "in_flight" } }, said: "Marked as done. Linus\u2019s agent reads it before its next step." });
    expect(sent(result?.post ?? { type: "", title: "" }).error).toBeUndefined();
  });

  it("sends an answer, accepts and rejects a decision, and marks the project", () => {
    const nowMs = clockAt("02:14");
    const question = need("question", "q-demo", "Who presents the demo at the expo?", ["Send"], "Your answer");
    expect(pressed(momentInput("blocked"), question, "Send", "Ada presents")).toEqual({ post: { type: "question.answer", ref: "q-demo", title: "Ada presents" }, said: "Sent to the team." });
    const proposed = ev(nowMs - 40 * MIN, "linus", "agent", "decision.propose", "Run the model on the device", { agent: "cursor", ref: "d-edge", data: { why: "No network risk on stage." } });
    const decision = need("decision", "d-edge", "Run the model on the device", ["Accept", "Reject"]);
    expect(pressed(connected(nowMs, [proposed]), decision, "Accept")).toEqual({ post: { type: "decision.accept", ref: "d-edge", title: "Accepted: Run the model on the device" }, said: "Accepted: Run the model on the device" });
    expect(pressed(connected(nowMs, [proposed]), decision, "Reject")).toEqual({ post: { type: "decision.reject", ref: "d-edge", title: "Rejected: Run the model on the device" }, said: "Rejected: Run the model on the device" });
    for (const result of [pressed(momentInput("blocked"), question, "Send", "Ada presents"), pressed(connected(nowMs, [proposed]), decision, "Accept"), pressed(connected(nowMs, [proposed]), decision, "Reject")]) expect(sent(result?.post ?? { type: "", title: "" }).error).toBeUndefined();

    const submitted = need("submitted", "submitted", "Is the project submitted?", ["Mark as submitted"]);
    expect(pressed(bare(clockAt("08:41")), submitted, "Mark as submitted")).toMatchObject({ post: { type: "submission.mark" }, said: "Marked as submitted at 8:41 AM." });
    expect(takeBackPost()).toMatchObject({ type: "submission.clear" });
  });

  it("posts nothing for a key that only leads somewhere, or for an answer with nothing in it", () => {
    expect(pressed(momentInput("empty"), need("connect", "connect", "Connect your coding agent to the hub.", ["Connect my agent"]), "Connect my agent")).toBeNull();
    const question = need("question", "q-demo", "Who presents the demo at the expo?", ["Send"], "Your answer");
    for (const typed of [undefined, "", "   "]) expect(pressed(momentInput("blocked"), question, "Send", typed)).toBeNull();
    expect(pressed(momentInput("blocked"), question, "Mark as done")).toBeNull();
  });

  it("writes a note for a teammate\u2019s agent, and a reply on what the post was about", () => {
    expect(agentNotePost("Linus", "Try the preview project first")).toEqual({ type: "note", title: "For Linus\u2019s agent: Try the preview project first" });
    expect(replyPost({ name: "Linus", ref: "t-depl" }, "Use the preview project for now")).toEqual({ type: "comment", ref: "t-depl", title: "Use the preview project for now" });
    expect(replyPost({ name: "Linus", ref: null }, "Nice, thank you")).toEqual({ type: "note", title: "To Linus: Nice, thank you" });
    for (const post of [agentNotePost("Linus", "Try the preview project first"), replyPost({ name: "Linus", ref: "t-depl" }, "Use the preview project for now"), replyPost({ name: "Linus", ref: null }, "Nice, thank you")]) expect(sent(post).error).toBeUndefined();
  });
});

describe("small facts the page needs", () => {
  const real = Date.parse("2026-12-31T12:00:00Z");
  const wanted = "2027-01-17T02:14:00-05:00";

  it("has one sentence for each thing that can be wrong", () => {
    expect(CANNOT_SAVE).toBe("This board can\u2019t save right now. Your agent can.");
    expect(CANNOT_READ).toBe("The hub can\u2019t be read right now.");
    expect(CONFIG_MISTAKE).toBe("hub.config.json has a mistake in it.");
  });

  it("lets a local folder set the board's clock, and never a deployment", () => {
    expect(nowFrom({ HUB_NOW: wanted, HUB_LOCAL_DIR: "/tmp/hub" }, real)).toBe(Date.parse(wanted));
    expect(nowFrom({ HUB_NOW: wanted, NODE_ENV: "development" }, real)).toBe(Date.parse(wanted));
    expect(nowFrom({ HUB_NOW: wanted, NODE_ENV: "production" }, real)).toBe(real);
    expect(nowFrom({ HUB_NOW: wanted }, real)).toBe(real);
    expect(nowFrom({ HUB_NOW: "next tuesday", HUB_LOCAL_DIR: "/tmp/hub" }, real)).toBe(real);
    expect(nowFrom({ HUB_LOCAL_DIR: "/tmp/hub" }, real)).toBe(real);
  });

  it("takes a saved choice of who you are only when that person is on the team", () => {
    const ids = ["ada", "grace", "linus"];
    expect(WHO_COOKIE).toBe("hub-who");
    expect(whoFrom("grace", ids)).toBe("grace");
    expect(whoFrom("mallory", ids)).toBeNull();
    expect(whoFrom("", ids)).toBeNull();
    expect(whoFrom(undefined, ids)).toBeNull();
    expect(whoFrom("grace", [])).toBeNull();
  });

  it("knows the home page from every other page, so the pages not yet rebuilt keep their header and tabs", () => {
    expect(isHomePath("/")).toBe(true);
    for (const other of ["/board", "/calendar", "/decide", "/kb", "/kb/rules", "/p/ada", "/design"]) expect(isHomePath(other)).toBe(false);
  });
});
