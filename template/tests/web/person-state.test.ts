import { describe, expect, it } from "vitest";
import { foldEvents, IDLE_AFTER_MINUTES } from "@/lib/hub/fold.mjs";
import { makeEvent, SETUP_AGENT } from "@/lib/hub/schema.mjs";
import { durationWords, PERSON_STATE_ORDER, personState, personStates } from "@/lib/web/person-state";
import type { Board, HubEvent } from "@/lib/web/types";

// Who a person is on the board. Five states, checked in this order, first match wins:
//   none     no event or pulse from this person's agent, ever (what setup writes does not count)
//   done     the project is marked as submitted, and nothing from their agent since
//   blocked  they own an item with a blocker
//   working  their session is live and not idle, or a post or pulse from their agent in the last
//            45 minutes, unless that agent's last word was that its session ended
//   quiet    connected, none of the above
// The time beside the word: since the item was claimed, since it was blocked, since the last
// sign of life. Working with no item has no time: "Connected" in the first 45 minutes after
// their agent's first post, then "Working". Every clock here is injected.

const team = { people: ["ada", "grace", "linus", "hedy"].map((id) => ({ id, name: `${id.charAt(0).toUpperCase()}${id.slice(1)} Example` })) };
const T0 = Date.parse("2027-01-17T02:00:00-05:00");
const MIN = 60_000;

type Extra = { ref?: string; text?: string; data?: Record<string, unknown>; via?: "agent" | "web" | "human"; agent?: string };

/** One event, `minutes` after T0 (negative is before). An agent wrote it unless `via` says otherwise. */
function ev(minutes: number, by: string, type: string, title: string, extra: Extra = {}): HubEvent {
  const via = extra.via ?? "agent";
  const made = makeEvent({ by, via, ...(via === "agent" ? { agent: extra.agent ?? "claude-code" } : {}), type, ref: extra.ref, title, text: extra.text, data: extra.data ?? {}, now: T0 + minutes * MIN });
  if (!made.data) throw new Error(made.error ?? "bad event");
  return made.data as HubEvent;
}

const pulse = (minutes: number, by: string, data: Record<string, unknown> = {}) => ev(minutes, by, "pulse", "pulse", { data: { repo: "proj", branch: `${by}/work`, files: ["app/page.tsx"], ...data } });

/** The state of one person, with the board folded at the same clock the state is asked at. */
function stateAt(events: HubEvent[], id: string, minutes: number) {
  const now = T0 + minutes * MIN;
  const board = foldEvents(events, team, { now }) as unknown as Board;
  return personState(board, id, now);
}

describe("the order", () => {
  it("is none, done, blocked, working, quiet", () => {
    expect(PERSON_STATE_ORDER).toEqual(["none", "done", "blocked", "working", "quiet"]);
  });

  it("uses the fold's own idle time for working", () => {
    expect(IDLE_AFTER_MINUTES).toBe(45);
  });
});

describe("not connected", () => {
  it("is everyone before any agent has posted", () => {
    for (const id of ["ada", "grace", "linus", "hedy"]) {
      expect(stateAt([], id, 0)).toEqual({ id, state: "none", words: "Not connected", sinceMs: null, itemId: null });
    }
  });

  it("does not count what setup writes under the owner's name", () => {
    const setup = [0, 1, 2].map((index) => ev(-600 + index, "ada", "item.add", "Connect your coding agent to the hub", { agent: SETUP_AGENT, ref: `t-setup${index}`, data: { owner: team.people[index]!.id, area: "onboarding" } }));
    expect(stateAt(setup, "ada", 0)).toMatchObject({ state: "none", words: "Not connected" });
    expect(stateAt([...setup, ev(-5, "ada", "note", "First post")], "ada", 0).state).not.toBe("none");
  });

  it("does not count a post the person typed on the board or by hand: only their agent connects them", () => {
    const typed = [ev(-30, "grace", "note", "Typed on the board", { via: "web" }), ev(-20, "grace", "question.ask", "Asked on the board", { via: "web", ref: "q-typed" }), ev(-10, "grace", "note", "Typed with the tool", { via: "human" })];
    expect(stateAt(typed, "grace", 0)).toMatchObject({ state: "none", words: "Not connected" });
  });

  it("comes before blocked: an item a teammate's agent gave them and blocked does not connect them", () => {
    const events = [ev(-30, "ada", "item.add", "Deploy the demo build", { ref: "t-depl", data: { owner: "linus", lane: "in_flight" } }), ev(-8, "ada", "item.block", "Deploy the demo build", { ref: "t-depl", text: "Needs the account owner" })];
    expect(stateAt(events, "linus", 0)).toMatchObject({ state: "none", words: "Not connected", sinceMs: null });
  });

  it("comes before done: marking the project as submitted connects nobody", () => {
    const events = [ev(-30, "ada", "note", "Build is in"), ev(-10, "ada", "submission.mark", "Marked the project as submitted.", { via: "web" })];
    expect(stateAt(events, "hedy", 0)).toMatchObject({ state: "none", words: "Not connected" });
  });
});

describe("quiet", () => {
  it("is a connected person whose agent has not posted or pulsed for 45 minutes, since the last sign of life", () => {
    for (const ago of [46, 50, 59]) {
      const state = stateAt([ev(-300, "grace", "note", "Earlier"), ev(-ago, "grace", "note", "Latest")], "grace", 0);
      expect(state).toEqual({ id: "grace", state: "quiet", words: `Quiet, ${ago} min`, sinceMs: T0 - ago * MIN, itemId: null });
    }
  });

  it("counts a pulse as a sign of life once it is older than 45 minutes", () => {
    for (const ago of [46, 50, 59]) {
      expect(stateAt([ev(-400, "grace", "note", "Earlier"), pulse(-ago, "grace")], "grace", 0)).toMatchObject({ state: "quiet", words: `Quiet, ${ago} min`, sinceMs: T0 - ago * MIN });
    }
    expect(stateAt([pulse(-180, "grace")], "grace", 0)).toMatchObject({ state: "quiet", words: "Quiet, 3 h" });
    expect(stateAt([pulse(-4 * 24 * 60, "grace")], "grace", 0)).toMatchObject({ state: "quiet", words: "Quiet, 4 days" });
  });

  it("is where an ended session leaves a person at once, and an idle session after 45 minutes", () => {
    const ended = [ev(-30, "linus", "session.start", "Deploy pipeline", { ref: "s-aaaa", data: { focus: "Deploy pipeline" } }), ev(-20, "linus", "session.end", "Done for now", { ref: "s-aaaa" })];
    expect(stateAt(ended, "linus", 0)).toMatchObject({ state: "quiet", words: "Quiet, 20 min" });
    const idle = [ev(-130, "linus", "session.start", "Deploy pipeline", { ref: "s-bbbb", data: { focus: "Deploy pipeline" } })];
    expect(stateAt(idle, "linus", 0)).toMatchObject({ state: "quiet", words: "Quiet, 2 h" });
  });
});

describe("working", () => {
  it("is a pulse in the last 45 minutes, and stops being one after that", () => {
    const claimed = ev(-200, "grace", "item.add", "Filters on the search page", { ref: "t-filt", data: { owner: "grace", lane: "in_flight" } });
    for (const ago of [0, 1, 5, 20, 30, 44]) expect(stateAt([claimed, pulse(-ago, "grace")], "grace", 0).state).toBe("working");
    for (const ago of [46, 60, 120, 600]) expect(stateAt([claimed, pulse(-ago, "grace")], "grace", 0).state).toBe("quiet");
  });

  it("is a post in the last 45 minutes too, with no time while there is no item", () => {
    for (const ago of [0, 1, 10, 44]) {
      expect(stateAt([ev(-300, "grace", "note", "Earlier"), ev(-ago, "grace", "note", "Latest")], "grace", 0)).toEqual({ id: "grace", state: "working", words: "Working", sinceMs: null, itemId: null });
    }
  });

  it("reads Connected in the first 45 minutes after the agent's first post, until there is an item", () => {
    for (const ago of [0, 1, 30, 44]) {
      expect(stateAt([ev(-ago, "grace", "note", "Connected, on Claude Code.")], "grace", 0)).toEqual({ id: "grace", state: "working", words: "Connected", sinceMs: null, itemId: null });
    }
    const claimed = [ev(-300, "ada", "item.add", "Filters", { ref: "t-filt" }), ev(-9, "grace", "note", "Connected, on Claude Code."), ev(-3, "grace", "item.claim", "Filters", { ref: "t-filt" })];
    expect(stateAt(claimed, "grace", 0)).toMatchObject({ state: "working", words: "Working, 3 min", itemId: "t-filt" });
  });

  it("is a live session that is not idle, with no pulse at all", () => {
    const events = [ev(-90, "linus", "session.start", "Deploy pipeline", { ref: "s-cccc", data: { focus: "Deploy pipeline" } }), ev(-10, "linus", "note", "Still at it")];
    expect(stateAt(events, "linus", 0).state).toBe("working");
    expect(stateAt(events, "linus", 40).state).toBe("quiet");
  });

  it("shows how long since the item was claimed, and names the item", () => {
    for (const claimedAgo of [1, 12, 31, 59]) {
      const events = [ev(-300, "ada", "item.add", "Results card on the map", { ref: "t-card" }), ev(-claimedAgo, "grace", "item.claim", "Results card on the map", { ref: "t-card" }), pulse(0, "grace", { item: "t-card" })];
      expect(stateAt(events, "grace", 0)).toEqual({ id: "grace", state: "working", words: `Working, ${claimedAgo} min`, sinceMs: T0 - claimedAgo * MIN, itemId: "t-card" });
    }
    const long = [ev(-600, "ada", "item.add", "Results card on the map", { ref: "t-card" }), ev(-300, "grace", "item.claim", "Results card on the map", { ref: "t-card" }), pulse(-2, "grace", { item: "t-card" })];
    expect(stateAt(long, "grace", 0)).toMatchObject({ state: "working", words: "Working, 5 h", itemId: "t-card" });
  });

  it("comes before quiet, and each person is judged alone", () => {
    const events = [pulse(-3, "ada"), pulse(-50, "grace")];
    expect(stateAt(events, "ada", 0).state).toBe("working");
    expect(stateAt(events, "grace", 0).state).toBe("quiet");
    expect(stateAt(events, "linus", 0).state).toBe("none");
  });
});

describe("blocked", () => {
  const item = ev(-200, "linus", "item.add", "Deploy the demo build", { ref: "t-depl", data: { owner: "linus", lane: "in_flight" } });
  const block = (ago: number) => ev(-ago, "linus", "item.block", "Deploy the demo build", { ref: "t-depl", text: "Needs the hosting account owner to add the project", data: { needs: "ada" } });

  it("is owning an item with a blocker, since it was blocked", () => {
    for (const ago of [1, 8, 30, 59]) {
      expect(stateAt([item, block(ago)], "linus", 0)).toEqual({ id: "linus", state: "blocked", words: `Blocked, ${ago} min`, sinceMs: T0 - ago * MIN, itemId: "t-depl" });
    }
    expect(stateAt([item, block(180)], "linus", 0)).toMatchObject({ state: "blocked", words: "Blocked, 3 h" });
  });

  it("keeps counting from the block when a later comment lands on the item", () => {
    const events = [item, block(8), ev(-3, "ada", "comment", "Looking at it", { ref: "t-depl", via: "web" })];
    expect(stateAt(events, "linus", 0)).toMatchObject({ state: "blocked", words: "Blocked, 8 min", sinceMs: T0 - 8 * MIN });
  });

  it("comes before working: a fresh pulse and a live session do not hide a blocker", () => {
    const events = [item, block(8), pulse(-1, "linus"), ev(-40, "linus", "session.start", "Deploy pipeline", { ref: "s-dddd", data: { focus: "Deploy pipeline" } })];
    expect(stateAt(events, "linus", 0)).toMatchObject({ state: "blocked", words: "Blocked, 8 min", itemId: "t-depl" });
  });

  it("ends when the item moves on or is done", () => {
    const moved = [item, block(8), ev(-2, "ada", "item.update", "Project added", { ref: "t-depl", via: "web", data: { lane: "in_flight" } }), pulse(-1, "linus")];
    expect(stateAt(moved, "linus", 0).state).toBe("working");
    const finished = [item, block(8), ev(-2, "linus", "item.done", "Deployed", { ref: "t-depl" })];
    expect(stateAt(finished, "linus", 0).state).not.toBe("blocked");
  });

  it("is the owner's state, not the state of the person it waits on", () => {
    expect(stateAt([item, block(8), ev(-90, "ada", "note", "Earlier")], "ada", 0).state).toBe("quiet");
  });
});

describe("done", () => {
  const work = [
    ev(-200, "ada", "note", "Results card is in"),
    ev(-190, "grace", "note", "Filters are in"),
    ev(-180, "linus", "item.add", "Deploy the demo build", { ref: "t-depl", data: { owner: "linus", lane: "in_flight" } }),
    ev(-170, "linus", "item.block", "Deploy the demo build", { ref: "t-depl", text: "Needs the account owner" }),
    pulse(-25, "grace"),
  ];
  const mark = ev(-20, "ada", "submission.mark", "Marked the project as submitted.", { via: "web" });

  it("is the project marked as submitted and nothing from the person's agent since, with no time shown", () => {
    for (const id of ["ada", "grace", "linus"]) {
      expect(stateAt([...work, mark], id, 0)).toEqual({ id, state: "done", words: "Done", sinceMs: null, itemId: null });
    }
  });

  it("comes before blocked and working: a blocker and a fresh pulse from before the mark do not count", () => {
    expect(stateAt([...work], "linus", 0).state).toBe("blocked");
    expect(stateAt([...work], "grace", 0).state).toBe("working");
    expect(stateAt([...work, mark], "linus", 0).state).toBe("done");
    expect(stateAt([...work, mark], "grace", 0).state).toBe("done");
  });

  it("leaves someone who works on as working, blocked or quiet, and only them", () => {
    const pulsed = [...work, mark, pulse(-5, "grace")];
    expect(stateAt(pulsed, "grace", 0).state).toBe("working");
    expect(stateAt(pulsed, "ada", 0).state).toBe("done");
    const posted = [...work, mark, ev(-5, "linus", "note", "Still stuck on the deploy")];
    expect(stateAt(posted, "linus", 0).state).toBe("blocked");
    const fixing = [...work, mark, ev(-5, "ada", "note", "One more fix")];
    expect(stateAt(fixing, "ada", 0)).toMatchObject({ state: "working", words: "Working" });
    expect(stateAt(fixing, "ada", 60)).toMatchObject({ state: "quiet", words: "Quiet, 65 min" });
  });

  it("is not undone by what the person types on the board afterwards", () => {
    const typed = [...work, mark, ev(-5, "ada", "comment", "Good work, everyone", { ref: "t-depl", via: "web" })];
    expect(stateAt(typed, "ada", 0).state).toBe("done");
  });

  it("counts a mark set by the person's own agent as the mark, not as work after it", () => {
    const byAgent = [...work, ev(-20, "grace", "submission.mark", "Submitted")];
    expect(stateAt(byAgent, "grace", 0).state).toBe("done");
  });

  it("goes away when the mark is taken back", () => {
    const takenBack = [...work, mark, ev(-10, "ada", "submission.clear", "Took back the submitted mark.", { via: "web" })];
    expect(stateAt(takenBack, "linus", 0).state).toBe("blocked");
    expect(stateAt(takenBack, "grace", 0).state).toBe("working");
    expect(stateAt(takenBack, "ada", 0).state).toBe("quiet");
  });
});

describe("the time beside the word", () => {
  it("reads in minutes under an hour", () => {
    for (let minutes = 1; minutes <= 59; minutes += 1) expect(durationWords(minutes * MIN)).toBe(`${minutes} min`);
  });

  it("reads just now under a minute", () => {
    for (const ms of [0, 1, 59_999]) expect(durationWords(ms)).toBe("just now");
  });

  it("reads in hours after that", () => {
    expect(durationWords(130 * MIN)).toBe("2 h");
    for (let hours = 3; hours <= 47; hours += 1) expect(durationWords(hours * 60 * MIN)).toBe(`${hours} h`);
  });

  it("reads in days from three days on", () => {
    for (let days = 3; days <= 30; days += 1) expect(durationWords(days * 24 * 60 * MIN)).toBe(`${days} days`);
  });
});

describe("the whole team", () => {
  it("gets one state each, in team.json order, the same as asking one by one", () => {
    const events = [pulse(-3, "ada"), ev(-50, "grace", "note", "Earlier"), ev(-200, "linus", "item.add", "Deploy the demo build", { ref: "t-depl", data: { owner: "linus", lane: "in_flight" } }), ev(-8, "linus", "item.block", "Deploy the demo build", { ref: "t-depl", text: "Needs the account owner" })];
    const board = foldEvents(events, team, { now: T0 }) as unknown as Board;
    const states = personStates(board, T0);
    expect(states.map((state) => [state.id, state.state])).toEqual([["ada", "working"], ["grace", "quiet"], ["linus", "blocked"], ["hedy", "none"]]);
    for (const state of states) expect(state).toEqual(personState(board, state.id, T0));
  });
});
