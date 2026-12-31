import { describe, expect, it } from "vitest";
import { foldEvents } from "@/lib/hub/fold.mjs";
import { agentLine, message } from "@/lib/hub/message.mjs";
import { makeEvent } from "@/lib/hub/schema.mjs";
import { connectView, COPIED_COOKIE, copiedAt, copiedValue, flagWidth, isConnectPath, type ConnectInput } from "@/lib/web/connect";
import type { Board, HubEvent } from "@/lib/web/types";
import { config, homeMoment, SAMPLE_REPO, team } from "../fixtures/home-states.mjs";

// The connect screen as data: three steps, and the words of each.
// Every word below is the design session's. \u2019 is the curly apostrophe it writes with.
// The hub knows one of the steps (the person's agent has posted) and the device the other
// (Copy was pressed here). Every clock is injected; nothing here reads the real time.

const MIN = 60_000;
const HUB = { event: config.event.name as string, slug: config.event.slug as string, repo: SAMPLE_REPO as string };

const fold = (events: HubEvent[], nowMs: number, people = team) => foldEvents(events, people, { now: nowMs }) as unknown as Board;

/** The page's input at one of the sample moments, as Grace unless `who` says otherwise, with Copy not pressed. */
function at(name: string, over: Partial<ConnectInput> = {}): ConnectInput {
  const moment = homeMoment(name);
  const nowMs = over.nowMs ?? moment.nowMs;
  return { board: fold(moment.events as HubEvent[], nowMs, moment.team), nowMs, who: "grace", copied: undefined, seesPosts: true, ...HUB, owner: config.hub.owner as string, ...over };
}

/** The same input after this person pressed Copy on this device, so many minutes ago. */
const pressed = (input: ConnectInput, minutesAgo: number): ConnectInput => ({ ...input, copied: copiedValue(input.who ?? "", input.nowMs - minutesAgo * MIN) });

const GRACE_LINE = "Set me up on our hub. I am grace. Clone github.com/ada-example/sample-hackathon-hub into ~/sample-hackathon/hub and follow its docs/agent-prompt.md.";
const PASTE = "Paste it into Claude Code, Cursor, Codex, or any agent that runs commands.";
/** The three plain lines, whether or not each is written with a full stop: the design's two files differ on that. */
const plain = (lines: string[] | undefined) => (lines ?? []).map((line) => line.replace(/\.$/, ""));

describe("start", () => {
  it("greets the person by first name and gives them their own line, a key to copy it, and where to paste it", () => {
    expect(connectView(at("empty"))).toMatchObject({
      step: "start",
      title: "Hi Grace. Connect your agent.",
      name: "Grace",
      cable: "sky",
      line: GRACE_LINE,
      start: { key: "Copy the line", paste: PASTE },
      connected: null,
    });
    expect(connectView(at("empty", { who: "ada" }))).toMatchObject({ step: "start", title: "Hi Ada. Connect your agent.", name: "Ada", cable: "pink", connected: null });
    expect(connectView(at("empty", { who: "linus" }))).toMatchObject({ step: "start", title: "Hi Linus. Connect your agent.", name: "Linus", cable: "green" });
  });

  it("takes the line from the one place it is written, with this person in it and nobody else", () => {
    for (const who of ["ada", "grace", "linus"]) {
      const view = connectView(at("empty", { who }));
      expect(view?.line).toBe(agentLine({ ...HUB, id: who }));
      expect(view?.line).toContain(`I am ${who}.`);
    }
    // Another hub, another line: nothing about the sample is written into it.
    expect(connectView(at("empty", { event: "Night Shift", slug: "night-shift", repo: "grace-example/night-shift-hub" }))?.line).toBe("Set me up on our hub. I am grace. Clone github.com/grace-example/night-shift-hub into ~/night-shift/hub and follow its docs/agent-prompt.md.");
  });

  it("is where a person stands whose agent has not posted, whatever setup wrote in their name", () => {
    // Setup's own items are signed by Ada, who set the hub up. They do not connect her.
    expect(connectView(at("empty", { who: "ada" }))?.step).toBe("start");
    for (const who of ["ada", "linus"]) expect(connectView(at("connecting", { who }))?.step).toBe("start");
  });

  it("keeps the sentence for trouble at the bottom, with the invite as a link to the hub\u2019s repo", () => {
    for (const input of [at("empty"), pressed(at("empty"), 2), pressed(at("empty"), 30)]) {
      const trouble = connectView(input)?.trouble;
      expect(trouble).toEqual({ before: "Didn\u2019t work? Accept the ", link: { label: "GitHub invite", href: "https://github.com/ada-example/sample-hackathon-hub" }, after: " first, then paste the line again." });
      expect(`${trouble?.before}${trouble?.link.label}${trouble?.after}`).toBe("Didn\u2019t work? Accept the GitHub invite first, then paste the line again.");
    }
    expect(connectView(at("empty", { repo: "grace-example/night-shift-hub" }))?.trouble.link.href).toBe("https://github.com/grace-example/night-shift-hub");
  });

  it("has the sentence for a browser that does not let the page copy", () => {
    for (const input of [at("empty"), pressed(at("empty"), 2), at("connecting")]) expect(connectView(input)?.refused).toBe("This page couldn\u2019t reach your clipboard. Copy the line by hand.");
  });
});

describe("waiting", () => {
  it("begins when Copy was pressed on this device, and says the three things an agent does", () => {
    const view = connectView(pressed(at("empty"), 2));
    expect(view).toMatchObject({ step: "waiting", title: "Hi Grace. Connect your agent.", connected: null });
    expect(view?.waiting).toMatchObject({ big: "Waiting for your agent.", late: null, again: "Copy the line again", open: null });
    expect(plain(view?.waiting.lines)).toEqual(["Clones the hub", "Checks your computer", "Posts that it is here"]);
  });

  it("keeps the box and its key as they were at the start, so nothing moves when the step changes", () => {
    const start = connectView(at("empty"));
    const waiting = connectView(pressed(at("empty"), 2));
    expect(start?.title).not.toBeUndefined();
    for (const field of ["title", "name", "cable", "line", "start", "trouble", "refused"] as const) expect(waiting?.[field]).toEqual(start?.[field]);
    // The words for waiting are there before Copy is pressed, so the page can change step without asking the server.
    expect(start?.waiting).toEqual(waiting?.waiting);
  });

  it("says after ten minutes that nothing came, and where to look first", () => {
    const late = "Still nothing from your agent. It may be asking you something, look there first.";
    for (const minutes of [0, 1, 5, 9]) expect(connectView(pressed(at("empty"), minutes))?.waiting.late).toBeNull();
    for (const minutes of [11, 30, 600]) expect(connectView(pressed(at("empty"), minutes))?.waiting.late).toBe(late);
    // The ten minutes run on the board's own clock, from the time in the cookie.
    const pressedAt = at("empty").nowMs;
    const cookie = copiedValue("grace", pressedAt);
    expect(connectView(at("empty", { copied: cookie, nowMs: pressedAt + 9 * MIN }))?.waiting.late).toBeNull();
    expect(connectView(at("empty", { copied: cookie, nowMs: pressedAt + 11 * MIN }))?.waiting.late).toBe(late);
  });

  it("never ticks off the three lines: the hub does not know them", () => {
    const lines = connectView(pressed(at("empty"), 0))?.waiting.lines;
    expect(lines).toHaveLength(3);
    for (const minutes of [1, 11, 600]) expect(connectView(pressed(at("empty"), minutes))?.waiting.lines).toEqual(lines);
    expect(connectView(at("connecting", { who: "linus", copied: copiedValue("linus", at("connecting").nowMs) }))?.waiting.lines).toEqual(lines);
  });

  it("says something else on a board that cannot see the post, and offers the hub", () => {
    const blind = connectView(pressed(at("empty", { seesPosts: false }), 2));
    expect(blind).toMatchObject({ step: "waiting", title: "Hi Grace. Connect your agent." });
    expect(blind?.waiting).toMatchObject({ big: "Your agent tells you when it is done.", again: "Copy the line again", open: "Open the hub" });
    expect(JSON.stringify(blind)).not.toContain("Waiting for your agent.");
    // Before Copy is pressed such a board says what any board says.
    const before = connectView(at("empty", { seesPosts: false }));
    expect(before).toMatchObject({ step: "start", title: "Hi Grace. Connect your agent.", line: GRACE_LINE, start: { key: "Copy the line", paste: PASTE } });
  });
});

describe("the cookie that remembers Copy was pressed", () => {
  const now = Date.parse("2027-01-15T19:12:00-05:00");

  it("is named hub-copied and holds who pressed it and when", () => {
    expect(COPIED_COOKIE).toBe("hub-copied");
    for (const [id, when] of [["grace", now], ["ada", now - 90 * MIN], ["ada_b2", now - 1]] as const) {
      const value = copiedValue(id, when);
      expect(value).toContain(id);
      expect(value).toContain(String(when));
      expect(copiedAt(value, id, now)).toBe(when);
    }
    expect(copiedAt(copiedValue("grace", now), "grace", now)).toBe(now);
  });

  it("counts for nobody else: one person\u2019s press does not make another wait", () => {
    expect(copiedAt(copiedValue("grace", now - MIN), "ada", now)).toBeNull();
    expect(copiedAt(copiedValue("grace", now - MIN), "gracehopper", now)).toBeNull();
    expect(copiedAt(copiedValue("gracehopper", now - MIN), "grace", now)).toBeNull();
    expect(copiedAt(copiedValue("grace", now - MIN), "grace", now)).toBe(now - MIN);
    expect(connectView(at("empty", { who: "ada", copied: copiedValue("grace", at("empty").nowMs - MIN) }))?.step).toBe("start");
    expect(connectView(at("empty", { who: "grace", copied: copiedValue("grace", at("empty").nowMs - MIN) }))?.step).toBe("waiting");
  });

  it("does not count when it cannot be read, or when its time has not come yet", () => {
    const good = copiedValue("grace", now - MIN);
    expect(copiedAt(good, "grace", now)).toBe(now - MIN);
    for (const broken of [undefined, "", " ", "grace", "nonsense", String(now - MIN), `${good}x`, good.replace(String(now - MIN), "soon"), good.replace(String(now - MIN), "-5"), good.replace(String(now - MIN), "1e12"), good.replace(String(now - MIN), "NaN"), good.replace(String(now - MIN), ""), "%E0%A4%A", "grace\n1"]) {
      expect(copiedAt(broken, "grace", now)).toBeNull();
      expect(connectView(at("empty", { copied: broken }))?.step).toBe("start");
    }
    for (const ahead of [1, MIN, 600 * MIN]) {
      expect(copiedAt(copiedValue("grace", now + ahead), "grace", now)).toBeNull();
      expect(connectView(at("empty", { copied: copiedValue("grace", at("empty").nowMs + ahead) }))?.step).toBe("start");
    }
  });

  it("is written by the page with the board\u2019s own time, so a reload shows waiting at once", () => {
    for (const who of ["ada", "grace"]) {
      const input = at("empty", { who });
      const view = connectView(input);
      expect(view?.copied).toBe(copiedValue(who, input.nowMs));
      // What the page saves is what the server reads on the next request.
      expect(connectView({ ...input, copied: view?.copied })?.step).toBe("waiting");
      expect(connectView({ ...input, copied: view?.copied, nowMs: input.nowMs + 20_000 })?.step).toBe("waiting");
    }
  });
});

describe("connected", () => {
  it("is where a person stands once their agent has posted, with their first post and the way to the hub", () => {
    const view = connectView(at("connecting"));
    expect(view).toMatchObject({ step: "connected", title: "You\u2019re connected.", name: "Grace", cable: "sky" });
    expect(view?.connected).toEqual({ big: "Ada can see it too.", slip: { at: "7:18 PM", by: "Grace\u2019s agent", text: "Connected, on Claude Code." }, open: "Open the hub", team: null });
  });

  it("needs no press on this device, and a press does not hold it back", () => {
    const pressedLongAgo = at("connecting", { copied: copiedValue("grace", at("connecting").nowMs - 30 * MIN) });
    const fromAnotherDevice = at("connecting", { copied: undefined });
    const broken = at("connecting", { copied: "nonsense" });
    for (const input of [pressedLongAgo, fromAnotherDevice, broken]) expect(connectView(input)).toMatchObject({ step: "connected", title: "You\u2019re connected." });
    // It is the same for a person who opens the page long after: the step is a fact about them, not about how they came.
    for (const who of ["ada", "grace", "linus"]) expect(connectView(at("blocked", { who }))?.step).toBe("connected");
  });

  it("shows the first post of their agent, not the newest", () => {
    const nowMs = Date.parse("2027-01-17T02:14:00-05:00");
    const post = (minutesAgo: number, title: string) => {
      const made = makeEvent({ by: "grace", via: "agent", agent: "claude-code", type: "note", title, data: {}, now: nowMs - minutesAgo * MIN });
      if (!made.data) throw new Error(made.error ?? "bad event");
      return made.data as HubEvent;
    };
    const view = connectView({ ...at("empty"), nowMs, board: fold([post(300, "Connected, on Claude Code."), post(40, "Seed data loaded, 412 stores."), post(5, "Search returns the nearest open store first.")], nowMs) });
    expect(view?.connected?.slip).toEqual({ at: "9:14 PM", by: "Grace\u2019s agent", text: "Connected, on Claude Code." });
  });

  it("tells the person who set the hub up who is next, and gives them the message for the team", () => {
    const view = connectView(at("first-in", { who: "ada" }));
    expect(view).toMatchObject({ step: "connected", title: "You\u2019re connected.", name: "Ada", cable: "pink" });
    expect(view?.connected).toMatchObject({ big: "Grace and Linus are next.", slip: { at: "7:18 PM", by: "Ada\u2019s agent", text: "Connected, on Claude Code." }, open: "Open the hub", team: { key: "Copy the message for your team" } });
    expect(JSON.stringify(view)).not.toContain("can see it too");
  });

  it("says \"is next\" for one name", () => {
    const moment = homeMoment("first-in");
    const two = { ...moment.team, people: moment.team.people.slice(0, 2) };
    const view = connectView({ ...at("first-in", { who: "ada" }), board: fold(moment.events as HubEvent[], moment.nowMs, two) });
    expect(view?.connected).toMatchObject({ big: "Grace is next.", team: { key: "Copy the message for your team" } });
  });

  it("copies for the team the message without a link and without anybody\u2019s own line", () => {
    const view = connectView(at("first-in", { who: "ada" }));
    const text = view?.connected?.team?.message;
    expect(text).toBe(message(HUB));
    expect(text).toContain("Our hub for Sample Hackathon is up. About five minutes:");
    // The line in it is the one that names nobody. Ada's own line would connect a teammate as Ada.
    expect(text).toContain("Set me up on our hub. Clone github.com/ada-example/sample-hackathon-hub into ~/sample-hackathon/hub and follow its docs/agent-prompt.md.");
    expect(text).toContain("Your agent asks who you are.");
    expect(text).not.toContain("I am ");
    expect(text).not.toContain(view?.line ?? "no line");
    // The board never puts the unlock link into a page.
    expect(text).toContain("Open the board with the link you get privately, then tap your name.");
    expect(text).not.toMatch(/Open the board with this link/);
    expect(text).not.toMatch(/[?&]key=|\/u\//);
  });

  it("gives the message for the team to nobody else", () => {
    expect(connectView(at("connecting"))?.connected?.team).toBeNull();
    for (const who of ["grace", "linus"]) expect(connectView(at("blocked", { who }))?.connected?.team).toBeNull();
    for (const who of ["grace", "linus"]) expect(connectView(at("blocked", { who }))?.connected?.big).toBe("Ada can see it too.");
    for (const input of [at("empty"), pressed(at("empty"), 2), at("empty", { who: "ada" })]) expect(JSON.stringify(connectView(input))).not.toContain("Copy the message for your team");
  });
});

describe("small facts the page needs", () => {
  it("knows its own path, which brings its own header like the home page", () => {
    expect(isConnectPath("/connect")).toBe(true);
    for (const other of ["/", "/board", "/calendar", "/kb", "/kb/connect", "/p/ada", "/connected"]) expect(isConnectPath(other)).toBe(false);
  });

  it("draws the flag as wide as the name needs, and never narrower than the design\u2019s", () => {
    for (const [name, width] of [["Ada", 150], ["Linus", 159], ["Grace", 159], ["Barbara", 209], ["Maximiliana", 309]] as const) expect(flagWidth(name)).toBe(width);
  });
});
