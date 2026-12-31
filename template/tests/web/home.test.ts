import { describe, expect, it } from "vitest";
import { foldEvents } from "@/lib/hub/fold.mjs";
import { makeEvent, SETUP_AGENT } from "@/lib/hub/schema.mjs";
import { agentNotePost, ALL_POSTS, ALL_WORK, CABLE_ORDER, CABLES, cableAt, CANNOT_READ, CANNOT_SAVE, CONFIG_MISTAKE, connectedLine, headerLine, homeClock, homeHandbook, homeNeeds, homePeople, homePosts, homeSchedule, isHomePath, needsShown, NO_POSTS, nothingNeeded, nowFrom, pageInput, pressed, replyPost, takeBackPost, toolName, WHO_COOKIE, whoFrom, WHOLE_SCHEDULE, type HomeAct, type HomeInput, type HomeNeed } from "@/lib/web/home";
import { buildWebEvent } from "@/lib/web/event-input";
import { parseKbPage } from "@/lib/web/kb";
import { CLOCK_EVENT_TYPE } from "@/lib/web/pitch-clock";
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

/** A press of the pitch clock, as the script page posts it. */
const press = (atMs: number, by: string, title = "Pitch clock started") => ev(atMs, by, "web", CLOCK_EVENT_TYPE, title, { data: { action: "start", running: true, base: 0, atMs, current: 0, partStart: 0, splits: [] } });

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

  it("takes a date that did not parse as a date that is not known: the clock, the submission question, the schedule", () => {
    const closes: AgendaEntry = { id: "config-submit", title: "Submissions due", kind: "deadline", startMs: deadlineMs, endMs: deadlineMs, point: true, where: null, source: "deadline" };
    const agenda: AgendaEntry[] = [{ id: "c-s", title: "Hacking starts", kind: "event", startMs, endMs: startMs + 15 * MIN, point: false, where: null, source: "calendar" }, closes, { id: "c-3", title: "Expo and judging, main hall", kind: "event", startMs: clockAt("10:00"), endMs: clockAt("12:00"), point: false, where: null, source: "calendar" }];
    for (const notADate of [Number.NaN, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY]) {
      const pairs: [Partial<HomeInput>, Partial<HomeInput>][] = [
        [{ startMs: notADate }, { startMs: null }],
        [{ deadlineMs: notADate }, { deadlineMs: null }],
        [{ startMs: notADate, deadlineMs: notADate }, { startMs: null, deadlineMs: null }],
      ];
      for (const nowMs of [startMs - 48 * MIN, deadlineMs - 406 * MIN, deadlineMs - 60 * MIN, deadlineMs + 30 * MIN]) {
        for (const [unparsed, unknown] of pairs) {
          expect(homeClock(bare(nowMs, unparsed))).toEqual(homeClock(bare(nowMs, unknown)));
          expect(homeClock(marked(bare(nowMs, unparsed), deadlineMs - 120 * MIN))).toEqual(homeClock(marked(bare(nowMs, unknown), deadlineMs - 120 * MIN)));
          expect(homeNeeds(connected(nowMs, [], unparsed))).toEqual(homeNeeds(connected(nowMs, [], unknown)));
          expect(homeSchedule(bare(nowMs, { agenda, ...unparsed }))).toEqual(homeSchedule(bare(nowMs, { agenda, ...unknown })));
          expect(homeSchedule(marked(bare(nowMs, { agenda, ...unparsed }), deadlineMs - 120 * MIN))).toEqual(homeSchedule(marked(bare(nowMs, { agenda, ...unknown }), deadlineMs - 120 * MIN)));
        }
      }
    }
    expect(JSON.stringify(homeClock(bare(deadlineMs - 60 * MIN, { deadlineMs: Number.NaN })))).not.toContain("NaN");
    expect(homeNeeds(connected(deadlineMs - 60 * MIN, [], { deadlineMs: Number.NaN }))).toEqual([]);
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

  it("never shows 0 while there is time left", () => {
    const second = 1_000;
    for (const left of [1, 30, 59]) {
      expect(homeClock(bare(deadlineMs - left * second))).toMatchObject({ kind: "running", big: ["1", "min"], label: "1 minute" });
      expect(homeClock(bare(startMs - left * second))).toMatchObject({ kind: "before", big: ["1", "min until hacking starts"], label: "1 minute until hacking starts" });
      expect(homeClock(marked(bare(deadlineMs - left * second), deadlineMs - 60 * MIN)).lines).toEqual(["Marked by Ada, from the board.", "Submissions close in 1 minute"]);
      expect(homeClock(marked(bare(deadlineMs + 30 * MIN), deadlineMs - left * second)).lines).toEqual(["Just before the deadline.", "Marked by Ada, from the board."]);
    }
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
      ev(ago(4), "grace", "agent", "gate.add", "Demo runs without network", { ref: "g-demo", data: { criteria: ["Wifi off, twice"] } }),
      ev(ago(3), "grace", "agent", "gate.propose", "Ran it twice with the wifi off.", { ref: "g-demo" }),
    ];
    const needs = homeNeeds({ ...bare(nowMs), who: "linus", board: fold(events, nowMs) });
    expect(needs.map((need) => need.id)).toEqual(["submitted", "connect", "t-seed", "t-card", "q-mine", "q-team1", "q-team2", "g-demo", "d-phon", "d-cutf"]);
    expect(needsShown(needs).shown.map((need) => need.kind)).toEqual(["submitted", "connect", "blocked", "blocked"]);
    expect(needsShown(needs).more).toBe("Show all 10");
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
    // A name that is not on the team counts as the team: the block must not vanish for everyone who has said who they are.
    expect([sees("mallory", "ada"), sees("mallory", "grace"), sees("mallory", "linus"), sees("mallory", null)]).toEqual([true, true, false, true]);
  });

  it("shows a blocked item that nobody owns, and names who posted the block", () => {
    const nowMs = clockAt("02:14");
    const unowned = (needs: string) => [
      ev(nowMs - 60 * MIN, "grace", "agent", "item.add", "Get the venue wifi password", { ref: "t-wifi", data: {} }),
      ev(nowMs - 8 * MIN, "linus", "agent", "item.block", "Get the venue wifi password", { agent: "cursor", ref: "t-wifi", text: "Needs someone to ask at the front desk.", data: { needs } }),
    ];
    expect(fold(unowned("team"), nowMs).items.find((item) => item.id === "t-wifi")?.owner ?? null).toBeNull();
    const row = (needs: string, who: string | null) => homeNeeds(connected(nowMs, unowned(needs), { who })).find((need) => need.kind === "blocked");
    for (const who of ["ada", "grace", null]) {
      expect(row("team", who)).toMatchObject({ kind: "blocked", id: "t-wifi", keys: ["Mark as done"] });
      expect(row("team", who)?.sentence).toContain("Linus");
      expect(row("team", who)?.sentence).toContain("Needs someone to ask at the front desk.");
    }
    expect(row("grace", "grace")?.sentence).toContain("Linus");
    expect(row("grace", "ada")).toBeUndefined();
  });

  it("breaks a tie between two rows of one kind by their id, whatever order the posts came in", () => {
    const nowMs = clockAt("02:14");
    const sameMoment = nowMs - 20 * MIN;
    // At one and the same moment, Ada's agent posts about the b ids and Grace's about the a ids.
    const pair = (first: string, second: string) => [
      ev(nowMs - 90 * MIN, "ada", "agent", "item.add", "Results card on the map", { ref: "t-bbbb", data: { owner: "ada", lane: "in_flight" } }),
      ev(nowMs - 90 * MIN, "grace", "agent", "item.add", "Seed the stores", { ref: "t-aaaa", data: { owner: "grace", lane: "in_flight" } }),
      ...[first, second].flatMap((by) => {
        const id = by === "ada" ? "bbbb" : "aaaa";
        return [
          ev(sameMoment, by, "agent", "item.block", "Needs the map key.", { ref: `t-${id}`, data: { needs: "team" } }),
          ev(sameMoment, by, "agent", "question.ask", `Question ${id}?`, { ref: `q-${id}`, data: { for: "team" } }),
          ev(sameMoment, by, "agent", "decision.propose", `Decision ${id}`, { ref: `d-${id}`, data: { why: "It is simpler." } }),
        ];
      }),
    ];
    for (const events of [pair("ada", "grace"), pair("grace", "ada")]) {
      expect(homeNeeds(connected(nowMs, events, { who: "linus" })).map((need) => need.id)).toEqual(["t-aaaa", "t-bbbb", "q-aaaa", "q-bbbb", "d-aaaa", "d-bbbb"]);
    }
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
    // Asked of a name that is not on the team: it counts as asked of the team.
    expect(has([asked("mallory")], "ada")).toBe(true);
    expect(has([asked("mallory")], "linus")).toBe(true);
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

  it("lists a check that is marked ready with who says so and what to look for, until a person passes or fails it", () => {
    const nowMs = clockAt("02:14");
    const add = (criteria: string[], title = "Demo runs without network") => ev(nowMs - 90 * MIN, "grace", "agent", "gate.add", title, { ref: "g-demo", data: { criteria } });
    const added = add(["Wifi off, the whole demo", "Twice in a row."]);
    const ready = ev(nowMs - 9 * MIN, "linus", "agent", "gate.propose", "Ran it twice with the wifi off.", { agent: "cursor", ref: "g-demo" });
    const lookFor = "Look for: Wifi off, the whole demo. Twice in a row.";
    // A check nobody has marked ready waits for nobody yet.
    expect(kinds(homeNeeds(connected(nowMs, [added])))).not.toContain("check");
    // The title is a sentence of its own. What the agent says it did stays off the row: the person looks at the criteria,
    // and those start on a line of their own, not in the middle of who said so.
    const row = { kind: "check", id: "g-demo", sentence: "Ready to check: Demo runs without network.", small: `Linus\u2019s agent says so, 2:05 AM.\n${lookFor}`, field: null, keys: ["Pass", "Fail"] };
    // Only a person may pass or fail it, so it stands there for everybody, also with nobody chosen.
    for (const who of ["ada", "linus", "grace", null]) expect(homeNeeds(connected(nowMs, [added, ready], { who }))).toContainEqual(row);
    // Marked ready by a person on the board: the person says so, not an agent.
    const byHand = ev(nowMs - 9 * MIN, "linus", "web", "gate.propose", "Checked by hand.", { ref: "g-demo" });
    expect(homeNeeds(connected(nowMs, [added, byHand]))).toContainEqual({ ...row, small: `Linus says so, 2:05 AM.\n${lookFor}` });
    for (const verdict of ["gate.pass", "gate.fail"]) {
      expect(kinds(homeNeeds(connected(nowMs, [added, ready, ev(nowMs - 5 * MIN, "ada", "web", verdict, "Decided", { ref: "g-demo" })])))).not.toContain("check");
    }
    // Failed, then marked ready again: it waits for a person again, and the moment is the later one.
    const failed = ev(nowMs - 5 * MIN, "ada", "web", "gate.fail", "Failed: Demo runs without network", { ref: "g-demo" });
    const readyAgain = ev(nowMs - 2 * MIN, "grace", "agent", "gate.propose", "Fixed the cache.", { ref: "g-demo" });
    expect(homeNeeds(connected(nowMs, [added, ready, failed, readyAgain]))).toContainEqual({ ...row, small: `Grace\u2019s agent says so, 2:12 AM.\n${lookFor}` });

    const checkOf = (events: HubEvent[]) => homeNeeds(connected(nowMs, events)).find((need) => need.kind === "check");
    // A check without criteria (older data) says only who and when. A title that ends its own sentence keeps its mark.
    expect(checkOf([add([]), ready])?.small).toBe("Linus\u2019s agent says so, 2:05 AM.");
    // A criterion with nothing in it is no criterion: it adds no full stop of its own.
    expect(checkOf([add(["", "   "]), ready])?.small).toBe("Linus\u2019s agent says so, 2:05 AM.");
    expect(checkOf([add(["Wifi off", "   "]), ready])?.small).toBe("Linus\u2019s agent says so, 2:05 AM.\nLook for: Wifi off.");
    expect(checkOf([add([], "Does the demo run without network?"), ready])?.sentence).toBe("Ready to check: Does the demo run without network?");
    // A criterion typed over several lines stands in one. Many long ones are cut between words, counted from "Look for:".
    expect(checkOf([add(["Wifi off,\n  the whole demo"]), ready])?.small).toBe("Linus\u2019s agent says so, 2:05 AM.\nLook for: Wifi off, the whole demo.");
    const long = ["The whole journey from the first screen to the results card with the wifi switched off", "A second run right after the first one without a reload in between", "The results card shows the store that is nearest to the hall and its opening hours"];
    const cutSmall = checkOf([add(long), ready])?.small ?? "";
    const said = "Linus\u2019s agent says so, 2:05 AM.\n";
    expect(cutSmall.startsWith(`${said}Look for: ${long[0]}. A second run`)).toBe(true);
    expect(cutSmall.endsWith("\u2026")).toBe(true);
    expect(cutSmall.slice(said.length).length).toBeLessThanOrEqual(181);
    expect(cutSmall).not.toContain("opening hours");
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

  it("names the day of what comes next when it is another day, and passes over the deadline once the project is marked", () => {
    const closes: AgendaEntry = { id: "config-submit", title: "Submissions close", kind: "deadline", startMs: deadlineMs, endMs: deadlineMs, point: true, where: null, source: "deadline" };
    const expo: AgendaEntry = { id: "calendar-0", title: "Expo and judging, main hall", kind: "event", startMs: clockAt("10:00"), endMs: clockAt("12:00"), point: false, where: null, source: "calendar" };
    expect(nothingNeeded(bare(deadlineMs - 12 * 60 * MIN, { agenda: [closes, expo] })).small).toBe("Next: Sun 9:00 AM Submissions close.");
    expect(nothingNeeded(bare(clockAt("02:14"), { agenda: [closes, expo] })).small).toBe("Next: 9:00 AM Submissions close.");
    expect(nothingNeeded(momentInput("submitted", { agenda: [closes, expo] })).small).toBe("Next: 10:00 AM Expo and judging, main hall.");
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

    // Ada's row shows her newest pulse, in the project's repo. What she and Grace both had open in another repo is not said under it.
    const inRepo = (minutesAgo: number, by: string, repo: string, files: string[]) => ev(nowMs - minutesAgo * MIN, by, "agent", "pulse", "pulse", { data: { repo, branch: `${by}/work`, files } });
    const twoRepos = homePeople({ ...bare(nowMs), board: fold([inRepo(30, "ada", "site", ["app/page.tsx"]), inRepo(20, "grace", "site", ["app/page.tsx"]), inRepo(5, "ada", "open-late", ["lib/a.ts"])], nowMs) });
    expect(twoRepos[0]).toMatchObject({ file: "lib/a.ts", files: ["lib/a.ts"], overlaps: [] });
    // The same path in two different repos is not the same file.
    const samePath = homePeople({ ...bare(nowMs), board: fold([inRepo(5, "ada", "open-late", ["app/layout.tsx", "app/page.tsx"]), inRepo(5, "grace", "site", ["app/page.tsx"])], nowMs) });
    expect(samePath.map((person) => [person.file, person.overlaps])).toEqual([["app/layout.tsx and 1 more", []], ["app/page.tsx", []], [null, []]]);
  });

  it("names everybody else in a file, in team order, with commas and one and", () => {
    const nowMs = clockAt("02:14");
    const four = { people: [...team.people, { id: "hedy", name: "Hedy Example" }] };
    const pulses = ["hedy", "linus", "grace", "ada"].map((by, index) => ev(nowMs - (9 - index) * MIN, by, "agent", "pulse", "pulse", { data: { repo: "open-late", branch: `${by}/work`, files: ["app/page.tsx"] } }));
    const people = homePeople({ ...bare(nowMs), board: foldEvents(pulses, four, { now: nowMs }) as unknown as Board });
    expect(people.map((person) => person.overlaps)).toEqual([["Same file as Grace, Linus and Hedy: app/page.tsx"], ["Same file as Ada, Linus and Hedy: app/page.tsx"], ["Same file as Ada, Grace and Hedy: app/page.tsx"], ["Same file as Ada, Grace and Linus: app/page.tsx"]]);
  });

  it("tells two people with the same first name apart in the rows, as the list of names does", () => {
    const nowMs = clockAt("02:14");
    const twoAdas = { people: [{ id: "ada", name: "Ada Byron" }, { id: "grace", name: "Ada King" }, { id: "linus", name: "Linus Example" }] };
    const pulses = ["linus", "grace", "ada"].map((by, index) => ev(nowMs - (9 - index) * MIN, by, "agent", "pulse", "pulse", { data: { repo: "open-late", branch: `${by}/work`, files: ["app/page.tsx"] } }));
    const people = homePeople({ ...bare(nowMs), board: foldEvents(pulses, twoAdas, { now: nowMs }) as unknown as Board });
    expect(people.map((person) => person.name)).toEqual(["Ada Byron", "Ada King", "Linus"]);
    // Whoever a sentence speaks about is told apart the same way.
    expect(people.map((person) => person.overlaps)).toEqual([["Same file as Ada King and Linus: app/page.tsx"], ["Same file as Ada Byron and Linus: app/page.tsx"], ["Same file as Ada Byron and Ada King: app/page.tsx"]]);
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

  it("has no posts until someone connects: what setup wrote, pulses and presses of the pitch clock are not posts", () => {
    expect(NO_POSTS).toBe("No posts yet. The first one appears when someone connects.");
    expect(homePosts(momentInput("empty"))).toEqual({ posts: [], older: false });
    const nowMs = clockAt("02:14");
    const events = [
      ev(nowMs - 90 * MIN, "ada", "agent", "item.add", "Connect your coding agent to the hub", { agent: SETUP_AGENT, ref: "t-setup0", data: { owner: "ada", area: "onboarding" } }),
      ev(nowMs - 5 * MIN, "grace", "agent", "pulse", "pulse", { data: { repo: "open-late", branch: "grace/work", files: [] } }),
      press(nowMs - 2 * MIN, "ada"),
      press(nowMs - MIN, "ada", "Pitch clock paused at 0:41"),
    ];
    expect(homePosts({ ...bare(nowMs), board: fold(events, nowMs) }).posts).toEqual([]);
    // A rehearsal is a press every few seconds. Nobody said them, so they push no post out and are not counted as older ones.
    const said = ev(nowMs - 30 * MIN, "grace", "agent", "note", "Seed data loaded, 412 stores.");
    const rehearsal = Array.from({ length: 7 }, (_, index) => press(nowMs - (7 - index) * 1000, "ada"));
    const during = homePosts({ ...bare(nowMs), board: fold([said, ...rehearsal], nowMs) });
    expect(during.posts.map((post) => post.text)).toEqual(["Seed data loaded, 412 stores."]);
    expect(during.older).toBe(false);
    expect(homePosts(momentInput("connecting")).posts.map((post) => [post.by, post.text])).toEqual([["Grace\u2019s agent", "Connected, on Claude Code."]]);
  });

  it("says that an agent connected in words, not with the title the tool writes for its log", () => {
    const nowMs = clockAt("02:14");
    const setup = ev(nowMs - 90 * MIN, "ada", "agent", "item.add", "Connect your coding agent to the hub", { agent: SETUP_AGENT, ref: "t-setup1", data: { owner: "grace", area: "onboarding" } });
    const says = (by: string, type: string, title: string, more: Parameters<typeof ev>[5] = {}) => homePosts({ ...bare(nowMs), board: fold([setup, ev(nowMs - MIN, by, "agent", type, title, more)], nowMs) }).posts[0]?.text;
    const written = "Onboarding done: grace on codex (LOCAL)";
    expect(says("grace", "item.done", written, { ref: "t-setup1", agent: "codex" })).toBe("Connected, on Codex.");
    // A second computer or tool: the item is done already, so the tool posts a note. Without an item the note has no ref.
    expect(says("grace", "note", written, { ref: "t-setup1", agent: "codex" })).toBe("Connected, on Codex.");
    expect(says("grace", "note", written, { agent: "codex" })).toBe("Connected, on Codex.");
    // Somebody's own words on that item stay their own.
    expect(says("grace", "note", "The clone needed a login first.", { ref: "t-setup1", agent: "codex" })).toBe("The clone needed a login first.");
    expect(says("linus", "item.done", "Onboarding done: linus on codex (LOCAL)", { ref: "t-setup1", agent: "codex" })).toMatch(/^Done: Connect your coding agent to the hub/);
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

  it("does not show a title the tool made up from what an update changed", () => {
    const nowMs = clockAt("02:14");
    const added = ev(nowMs - 60 * MIN, "linus", "agent", "item.add", "Deploy the demo build", { ref: "t-depl", data: { owner: "linus" } });
    const update = (title: string, data: Record<string, unknown>) => homePosts({ ...bare(nowMs), board: fold([added, ev(nowMs - MIN, "linus", "agent", "item.update", title, { ref: "t-depl", data })], nowMs) }).posts[0]?.text;
    expect(update("lane: in_flight", { lane: "in_flight" })).toBe("Updated: Deploy the demo build");
    expect(update("lane: done", { lane: "done" })).toBe("Done: Deploy the demo build");
    expect(update("lane: in_flight, status: Waiting for the build", { lane: "in_flight", status: "Waiting for the build" })).toBe("Updated: Deploy the demo build. Waiting for the build");
    expect(update("Moved it to the new account", { lane: "in_flight", status: "Testing" })).toBe("Updated: Deploy the demo build. Moved it to the new account");
  });

  it("shows the six newest and says when there are older ones, and as many as the page of all posts asks for", () => {
    const nowMs = clockAt("02:14");
    for (let count = 0; count <= 10; count += 1) {
      const events = Array.from({ length: count }, (_, index) => ev(nowMs - (count - index) * MIN, "ada", "agent", "note", `Post ${index + 1}`));
      const { posts, older } = homePosts({ ...bare(nowMs), board: fold(events, nowMs) });
      expect(posts.map((post) => post.text)).toEqual(Array.from({ length: Math.min(count, 6) }, (_, index) => `Post ${count - index}`));
      expect(older).toBe(count > 6);
    }
    // The page of all posts shows the same rows, 50 of them: it names how many it wants, and the home page keeps its six.
    const sixty = Array.from({ length: 60 }, (_, index) => ev(nowMs - (60 - index) * MIN, "ada", "agent", "note", `Post ${index + 1}`));
    const input = { ...bare(nowMs), board: fold(sixty, nowMs) };
    const fifty = homePosts(input, 50);
    expect(fifty.posts.map((post) => post.text)).toEqual(Array.from({ length: 50 }, (_, index) => `Post ${60 - index}`));
    expect(fifty.older).toBe(true);
    expect(fifty.posts.slice(0, 6)).toEqual(homePosts(input).posts);
    expect(homePosts(input, 60).posts).toHaveLength(60);
    expect(homePosts(input, 60).older).toBe(false);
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

  it("names the day of a row on another day than today, also once hacking has started", () => {
    expect(homeSchedule(bare(deadlineMs - 12 * 60 * MIN, { agenda: sunday })).rows.map((row) => row.at)).toEqual(["Sun 6:00 AM", "Sun 7:00 AM", "Sun 8:00 AM", "Sun 9:00 AM"]);
    const late = [entry("c-9", "Midnight snack", clockAt("00:00") - 60 * MIN, 30), ...sunday];
    expect(homeSchedule(bare(clockAt("00:00") - 3 * 60 * MIN, { agenda: late })).rows.map((row) => row.at)).toEqual(["11:00 PM", "Sun 6:00 AM", "Sun 7:00 AM", "Sun 8:00 AM"]);
  });

  it("says so when there is no schedule, or nothing is left of it, and leads to the whole of it", () => {
    for (const agenda of [[], undefined]) expect(homeSchedule(bare(clockAt("06:30"), { agenda }))).toEqual({ rows: [], empty: "No schedule yet. Ask your agent to add the event\u2019s schedule to the hub." });
    expect(homeSchedule(bare(clockAt("16:30"), { agenda: sunday }))).toEqual({ rows: [], empty: "Nothing left on the schedule." });
    expect(WHOLE_SCHEDULE).toEqual({ label: "Whole schedule", href: "/calendar" });
    // The board page has every item, the page of all posts every post. The home page has no other way there.
    expect(ALL_WORK).toEqual({ label: "All work", href: "/board" });
    expect(ALL_POSTS).toEqual({ label: "All posts", href: "/posts" });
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

  it("keeps the underscore in a name, and shows a link by its words", () => {
    const body = "What the organizers allow.\n\n- Use `lib/my_file_name.ts` and _only_ that.\n- Submit on [the form](https://form.example/a_b) by nine.\n- Set HUB_KEY, see [[kb/submission]].";
    expect(lines(page("rules", "Rules", "2027-01-15", body))).toEqual([["Use lib/my_file_name.ts and only that.", "Submit on the form by nine.", "Set HUB_KEY, see submission."]]);
    const many = Array.from({ length: 15 }, (_, index) => `## Sponsor track number ${index + 1}\n\n- Prize:`).join("\n\n");
    const [line = ""] = lines(page("tracks", "Tracks", "2027-01-15", `Every track.\n\n${many}`))[0] ?? [];
    expect(line.length).toBeLessThanOrEqual(181);
    expect(line.endsWith("\u2026")).toBe(true);
    // One long word with no space in it: the cut still keeps to the limit and never leaves half a character.
    const halfACharacter = /[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/;
    for (const before of [178, 179, 180, 181]) {
      const [word = ""] = lines(page("judging", "Judging", "2027-01-16", `How it is judged.\n\n${"a".repeat(before)}\u{1F680}\u{1F680}${"b".repeat(40)}`))[0] ?? [];
      expect(word.length, `${before}`).toBeLessThanOrEqual(181);
      expect(word, `${before}`).not.toMatch(halfACharacter);
      expect(word.endsWith("\u2026"), `${before}`).toBe(true);
    }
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
  // What the board's endpoint makes of a post, with its own checks: a post it refuses never reaches the hub.
  const teamIds = team.people.map((person: { id: string }) => person.id);
  const sent = (post: HomeAct | null | undefined) => buildWebEvent(post ? { by: "ada", type: post.type, ref: post.ref, title: post.title, text: post.text, data: post.data } : null, teamIds, clockAt("02:14"));
  const need = (kind: HomeNeed["kind"], id: string, sentence: string, keys: string[], field: string | null = null): HomeNeed => ({ kind, id, sentence, small: "", field, keys });

  it("unblocks an item with an update that says what happened, not that the item is done", () => {
    const blocked = need("blocked", "t-depl", "Linus is blocked on Deploy the demo build. Needs the hosting account owner to add the project.", ["Mark as done"]);
    const result = pressed(momentInput("blocked"), blocked, "Mark as done");
    expect(result).toEqual({ post: { type: "item.update", ref: "t-depl", title: "Unblocked. What it was waiting for is done.", data: { lane: "in_flight" } }, said: "Marked as done. Linus\u2019s agent reads it before its next step." });
    expect(sent(result?.post ?? { type: "", title: "" }).error).toBeNull();
  });

  it("sends an answer, accepts and rejects a decision, and marks the project", () => {
    const nowMs = clockAt("02:14");
    const question = need("question", "q-demo", "Who presents the demo at the expo?", ["Send"], "Your answer");
    expect(pressed(momentInput("blocked"), question, "Send", "Ada presents")).toEqual({ post: { type: "question.answer", ref: "q-demo", title: "Ada presents" }, said: "Sent to the team." });
    const proposed = ev(nowMs - 40 * MIN, "linus", "agent", "decision.propose", "Run the model on the device", { agent: "cursor", ref: "d-edge", data: { why: "No network risk on stage." } });
    const decision = need("decision", "d-edge", "Run the model on the device", ["Accept", "Reject"]);
    expect(pressed(connected(nowMs, [proposed]), decision, "Accept")).toEqual({ post: { type: "decision.accept", ref: "d-edge", title: "Accepted: Run the model on the device" }, said: "Accepted: Run the model on the device" });
    expect(pressed(connected(nowMs, [proposed]), decision, "Reject")).toEqual({ post: { type: "decision.reject", ref: "d-edge", title: "Rejected: Run the model on the device" }, said: "Rejected: Run the model on the device" });
    for (const result of [pressed(momentInput("blocked"), question, "Send", "Ada presents"), pressed(connected(nowMs, [proposed]), decision, "Accept"), pressed(connected(nowMs, [proposed]), decision, "Reject")]) expect(sent(result?.post ?? { type: "", title: "" }).error).toBeNull();

    const submitted = need("submitted", "submitted", "Is the project submitted?", ["Mark as submitted"]);
    expect(pressed(bare(clockAt("08:41")), submitted, "Mark as submitted")).toMatchObject({ post: { type: "submission.mark" }, said: "Marked as submitted at 8:41 AM." });
    expect(takeBackPost()).toMatchObject({ type: "submission.clear" });
  });

  it("passes and fails a check, and says which check and whose agent reads it", () => {
    const nowMs = clockAt("02:14");
    const added = ev(nowMs - 90 * MIN, "grace", "agent", "gate.add", "Demo runs without network", { ref: "g-demo", data: { criteria: ["Wifi off, twice"] } });
    const byAgent = connected(nowMs, [added, ev(nowMs - 9 * MIN, "linus", "agent", "gate.propose", "Ran it twice with the wifi off.", { ref: "g-demo" })]);
    const handEvent = ev(nowMs - 9 * MIN, "linus", "web", "gate.propose", "Checked by hand.", { ref: "g-demo" });
    const byHand = connected(nowMs, [added, handEvent]);
    const check = need("check", "g-demo", "Ready to check: Demo runs without network.", ["Pass", "Fail"]);
    // The row is gone after the press, so the line that stays says which check.
    expect(pressed(byAgent, check, "Pass")).toEqual({ post: { type: "gate.pass", ref: "g-demo", title: "Passed: Demo runs without network" }, said: "Passed: Demo runs without network. Linus\u2019s agent reads it before its next step." });
    expect(pressed(byAgent, check, "Fail")).toEqual({ post: { type: "gate.fail", ref: "g-demo", title: "Failed: Demo runs without network" }, said: "Failed: Demo runs without network. Linus\u2019s agent reads it before its next step." });
    // Marked ready by a person: no agent waits to read it, and the line reads like "Accepted: ...".
    expect(pressed(byHand, check, "Pass")?.said).toBe("Passed: Demo runs without network");
    expect(pressed(byHand, check, "Fail")?.said).toBe("Failed: Demo runs without network");
    // Failed, then marked ready again by another agent: the one who marked it last reads the verdict.
    const failed = ev(nowMs - 5 * MIN, "ada", "web", "gate.fail", "Failed: Demo runs without network", { ref: "g-demo" });
    const again = connected(nowMs, [added, handEvent, failed, ev(nowMs - 2 * MIN, "grace", "agent", "gate.propose", "Fixed the cache.", { ref: "g-demo" })]);
    expect(pressed(again, check, "Pass")?.said).toBe("Passed: Demo runs without network. Grace\u2019s agent reads it before its next step.");
    for (const key of ["Pass", "Fail"]) expect(sent(pressed(byAgent, check, key)?.post).error).toBeNull();
    // A check that is not on the board, and a key of another row, post nothing.
    expect(pressed(connected(nowMs, []), check, "Pass")).toBeNull();
    expect(pressed(byAgent, check, "Accept")).toBeNull();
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
    for (const post of [agentNotePost("Linus", "Try the preview project first"), replyPost({ name: "Linus", ref: "t-depl" }, "Use the preview project for now"), replyPost({ name: "Linus", ref: null }, "Nice, thank you")]) expect(sent(post).error).toBeNull();
    // A note with no ref is stored as one from the board, like any other post.
    expect(sent(agentNotePost("Linus", "Try the preview project first")).data).toMatchObject({ via: "web", by: "ada", type: "note", title: "For Linus\u2019s agent: Try the preview project first" });
    expect(sent(takeBackPost()).error).toBeNull();
  });

  it("builds no note and no reply from nothing, and trims what was typed", () => {
    for (const nothing of ["", "   ", "\n\t "]) {
      expect(agentNotePost("Linus", nothing)).toBeNull();
      expect(replyPost({ name: "Linus", ref: "t-depl" }, nothing)).toBeNull();
      expect(replyPost({ name: "Linus", ref: null }, nothing)).toBeNull();
    }
    expect(agentNotePost("Linus", "  Try the preview project first \n")).toEqual({ type: "note", title: "For Linus\u2019s agent: Try the preview project first" });
    expect(replyPost({ name: "Linus", ref: "t-depl" }, "  Use the preview project for now  ")).toEqual({ type: "comment", ref: "t-depl", title: "Use the preview project for now" });
    expect(replyPost({ name: "Linus", ref: null }, "  Nice, thank you  ")).toEqual({ type: "note", title: "To Linus: Nice, thank you" });
  });

  it("builds only posts the board accepts, however long the words are", () => {
    const nowMs = clockAt("02:14");
    const LIMIT = 140;
    const words = (length: number) => "word ".repeat(Math.ceil(length / 5)).slice(0, length - 1) + ".";
    const accepted = (post: HomeAct | null | undefined) => {
      expect(sent(post).error).toBeNull();
      expect(post?.title.length).toBeGreaterThan(0);
      expect(post?.title.length).toBeLessThanOrEqual(LIMIT);
    };

    // A typed answer: over the limit the title is clipped and the whole answer goes in the text.
    const question = need("question", "q-demo", "Who presents the demo at the expo?", ["Send"], "Your answer");
    for (const length of [140, 141, 300, 4000]) {
      const post = pressed(momentInput("blocked"), question, "Send", words(length))?.post;
      accepted(post);
      if (length <= LIMIT) expect(post).toEqual({ type: "question.answer", ref: "q-demo", title: words(length) });
      else expect(post?.text).toBe(words(length));
    }
    accepted(pressed(momentInput("blocked"), question, "Send", words(10_000))?.post);

    // A note and a reply: the words before the colon count toward the limit too.
    for (const length of [100, 121, 122, 131, 140, 141, 300]) {
      const typed = words(length);
      const note = agentNotePost("Linus", typed);
      accepted(note);
      expect(note?.title.startsWith("For Linus\u2019s agent: ")).toBe(true);
      const toLinus = replyPost({ name: "Linus", ref: null }, typed);
      accepted(toLinus);
      expect(toLinus?.title.startsWith("To Linus: ")).toBe(true);
      const comment = replyPost({ name: "Linus", ref: "t-depl" }, typed);
      accepted(comment);
      for (const post of [note, toLinus, comment]) {
        if (`${post?.title}`.endsWith(typed)) expect(post?.text).toBeUndefined();
        else expect(post?.text).toContain(typed);
      }
    }

    // Accept and reject: the word before the title must not push a long title over the limit.
    for (const length of [129, 130, 131, 135, 140]) {
      const title = words(length);
      const proposed = ev(nowMs - 40 * MIN, "linus", "agent", "decision.propose", title, { agent: "cursor", ref: "d-edge", data: { why: "No network risk on stage." } });
      const decision = need("decision", "d-edge", title, ["Accept", "Reject"]);
      for (const [key, word] of [["Accept", "Accepted: "], ["Reject", "Rejected: "]] as const) {
        const post = pressed(connected(nowMs, [proposed]), decision, key)?.post;
        accepted(post);
        expect(post?.title.startsWith(word)).toBe(true);
        if (length <= LIMIT - word.length) expect(post?.title).toBe(`${word}${title}`);
      }
    }
  });
});

describe("words that came from a post or a pulse", () => {
  /** Every string anywhere in a value that holds a line break or the character that turns text right to left. */
  const unclean = (value: unknown): string[] => {
    if (typeof value === "string") return /[\n\r\u202E]/.test(value) ? [value] : [];
    if (Array.isArray(value)) return value.flatMap(unclean);
    if (value && typeof value === "object") return Object.values(value).flatMap(unclean);
    return [];
  };
  const DIRT = "\n\u202E";
  const dirty = (words: string) => words.replace(" ", ` ${DIRT}`) + DIRT;
  /** The event as a file in the hub could hold it: written by hand, past the tool's own cleaning. */
  const raw = (event: HubEvent, over: Partial<HubEvent>): HubEvent => ({ ...event, ...over });

  it("stand in the hub\u2019s own sentences without a line break or a steering character", () => {
    const nowMs = clockAt("02:14");
    const ago = (minutes: number) => nowMs - minutes * MIN;
    const events = [
      ev(ago(90), "linus", "agent", "item.add", "Deploy the demo build", { ref: "t-depl", data: { owner: "linus", lane: "in_flight" } }),
      ev(ago(50), "linus", "agent", "item.block", "Deploy the demo build", { ref: "t-depl", text: dirty("Needs the account owner."), data: { needs: "team" } }),
      ev(ago(45), "grace", "agent", "question.ask", "Which map tiles do we use?", { ref: "q-tile", data: { for: "team" } }),
      ev(ago(40), "linus", "agent", "decision.propose", "Run the model on the device", { ref: "d-edge", data: { why: dirty("No network risk on stage.") } }),
      raw(ev(ago(30), "grace", "agent", "question.ask", "Who films the demo?", { ref: "q-film", data: { for: "team" } }), { title: dirty("Who films the demo?") }),
      raw(ev(ago(20), "grace", "agent", "decision.propose", "Cut the filters", { ref: "d-cutf", data: { why: "They are not ready." } }), { title: dirty("Cut the filters") }),
    ];
    const needs = homeNeeds(connected(nowMs, events, { who: "ada" }));
    expect(needs.map((need) => need.id)).toEqual(["t-depl", "q-tile", "q-film", "d-edge", "d-cutf"]);
    expect(unclean(needs)).toEqual([]);
    expect(needs[0]?.sentence).toBe("Linus is blocked on Deploy the demo build. Needs the account owner.");
    expect(needs[3]?.small).toBe("Proposed by Linus. No network risk on stage.");
  });

  it("stand in a person\u2019s row without them: the branch, the files, the overlap, the tool", () => {
    const nowMs = clockAt("02:14");
    const pulse = (by: string, agent: string) => raw(ev(nowMs - 5 * MIN, by, "agent", "pulse", "pulse", { data: { repo: "open-late", branch: dirty(`${by}/work on it`), files: [dirty("app/home page.tsx"), "lib/a.ts"] } }), { agent });
    const people = homePeople({ ...bare(nowMs), board: fold([pulse("ada", dirty("wind surf")), pulse("grace", "claude-code")], nowMs) });
    expect(people.slice(0, 2).map((person) => person.overlaps.length)).toEqual([2, 2]);
    expect(people[0]?.branch).not.toBeNull();
    expect(people[0]?.tool).not.toBeNull();
    expect(unclean(people)).toEqual([]);
    expect(unclean(toolName(dirty("wind surf")))).toEqual([]);
    expect(toolName(dirty("wind surf"))).toBe("wind surf");
  });

  it("stand in the latest posts without them: the answer, the thing, the post\u2019s own sentence", () => {
    const nowMs = clockAt("02:14");
    const ago = (minutes: number) => nowMs - minutes * MIN;
    const events = [
      ev(ago(90), "linus", "agent", "item.add", "Deploy the demo build", { ref: "t-depl", data: { owner: "linus", lane: "in_flight" } }),
      ev(ago(50), "linus", "agent", "item.block", "Deploy the demo build", { ref: "t-depl", text: dirty("Needs the account owner."), data: { needs: "team" } }),
      ev(ago(45), "grace", "agent", "question.ask", "Which map tiles do we use?", { ref: "q-tile", data: { for: "team" } }),
      raw(ev(ago(40), "ada", "web", "question.answer", "The free ones", { ref: "q-tile" }), { title: dirty("The free ones") }),
      ev(ago(30), "grace", "agent", "question.settle", "Settled", { ref: "q-tile", data: { answer: dirty("The free ones") } }),
      raw(ev(ago(20), "grace", "agent", "note", "Seed data loaded.", {}), { title: dirty("Seed data loaded.") }),
      raw(ev(ago(10), "ada", "web", "item.update", "Unblocked.", { ref: "t-depl", data: { lane: "in_flight", title: dirty("Deploy the demo build") } }), { title: dirty("Unblocked. It is done.") }),
    ];
    const { posts } = homePosts({ ...bare(nowMs), board: fold(events, nowMs) });
    expect(posts).toHaveLength(6);
    expect(unclean(posts)).toEqual([]);
    expect(posts.map((post) => post.text)).toContain("Settled: The free ones");
    expect(posts.map((post) => post.text)).toContain("Blocked: Deploy the demo build. Needs the account owner.");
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

  it("builds the input of every page with the header in one place, so the count beside \u201cNeeds you\u201d is the same on each", () => {
    const nowMs = clockAt("02:14");
    const nowIso = new Date(nowMs).toISOString();
    const board = fold([], nowMs);
    const starts: AgendaEntry = { id: "c-start", title: "Hacking starts", kind: "event", startMs, endMs: startMs + 15 * MIN, point: false, where: null, source: "calendar" };
    const closes: AgendaEntry = { id: "config-submit", title: "Submissions due", kind: "deadline", startMs: deadlineMs, endMs: deadlineMs, point: true, where: null, source: "deadline" };
    const input = pageInput({ board, agenda: [starts, closes], nowIso }, "grace");
    expect(input).toMatchObject({ board, nowMs, agenda: [starts, closes], startMs, deadlineMs, who: "grace" });
    // A hub without a schedule has neither date, and nobody may be chosen on the device.
    expect(pageInput({ board, agenda: [], nowIso }, null)).toMatchObject({ nowMs, agenda: [], startMs: null, deadlineMs: null, who: null });
    // The questions with pages of their own are left to those pages, whichever page does the counting.
    for (const title of ["Design review: the results card", "Mentor question: what do judges want to see first?", "Sponsor question: may we use the paid tier?", "organizer question: when do the doors close?"]) expect(input.quietQuestion?.(title)).toBe(true);
    expect(input.quietQuestion?.("Who presents the demo at the expo?")).toBe(false);
  });
});
