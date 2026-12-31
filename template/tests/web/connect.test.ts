import { describe, expect, it } from "vitest";
import { foldEvents } from "@/lib/hub/fold.mjs";
import { agentLine, message } from "@/lib/hub/message.mjs";
import { makeEvent } from "@/lib/hub/schema.mjs";
import { connectView, COPIED_COOKIE, copiedAt, copiedValue, copiesTheWholeLine, flagNameSize, flagWidth, isConnectPath, type ConnectInput } from "@/lib/web/connect";
import { nameToPick } from "@/lib/web/people";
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
  return { board: fold(moment.events as HubEvent[], nowMs, moment.team), nowMs, who: "grace", copied: undefined, seesPosts: true, ...HUB, owner: config.hub.owner as string, readable: true, ...over };
}

/** The same input after this person pressed Copy on this device, so many minutes ago. */
const pressed = (input: ConnectInput, minutesAgo: number): ConnectInput => ({ ...input, copied: copiedValue(input.who ?? "", input.nowMs - minutesAgo * MIN) });

const GRACE_LINE = "Set me up on our hub. I am grace. Clone github.com/ada-example/sample-hackathon-hub into ~/sample-hackathon/hub and follow its docs/agent-prompt.md.";
const PASTE = "Paste it into Claude Code, Cursor, Codex, or any agent that runs commands.";
const COPIED = `Copied. ${PASTE}`;
const ASKS = "It asks who you are.";
const LATE = "Still nothing from your agent. It may be asking you something, look there first.";
const NAMELESS_LINE = "Set me up on our hub. Clone github.com/ada-example/sample-hackathon-hub into ~/sample-hackathon/hub and follow its docs/agent-prompt.md.";
/** The lines at the bottom: the one about the invite, the one for the person who set the hub up, the one for an agent in the cloud. */
const INVITE = [{ text: "Didn\u2019t work? Accept the " }, { text: "GitHub invite", href: "https://github.com/ada-example/sample-hackathon-hub" }, { text: " first, then paste the line again." }];
const NO_INVITE = [{ text: "Didn\u2019t work? Paste the line again." }];
const CLOUD = [{ text: "Your agent runs in the cloud? Open " }, { text: "this page", href: "https://github.com/ada-example/sample-hackathon-hub/blob/main/docs/agent-prompt.md" }, { text: " and paste the whole box into it instead." }];
const TEAM_ROWS = [
  { id: "ada", name: "Ada", focus: "Product and frontend" },
  { id: "grace", name: "Grace", focus: "Backend and data" },
  { id: "linus", name: "Linus", focus: "Hardware and infrastructure" },
];

/** One post or pulse of somebody's agent, so many minutes before `nowMs`. */
function posted(nowMs: number, minutesAgo: number, by: string, type: "note" | "pulse", title: string): HubEvent {
  const data = type === "pulse" ? { repo: "open-late", branch: `${by}/work`, files: ["app/page.tsx"] } : {};
  const made = makeEvent({ by, via: "agent", agent: "claude-code", type, title, data, now: nowMs - minutesAgo * MIN });
  if (!made.data) throw new Error(made.error ?? "bad event");
  return made.data as HubEvent;
}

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

  it("keeps two lines at the bottom: what to do when it did not work, and the way for an agent in the cloud", () => {
    for (const input of [at("empty"), pressed(at("empty"), 2), pressed(at("empty"), 30), at("empty", { who: "linus" })]) expect(connectView(input)?.fine).toEqual([INVITE, CLOUD]);
    const joined = (connectView(at("empty"))?.fine ?? []).map((line) => line.map((part) => part.text).join(""));
    expect(joined).toEqual(["Didn\u2019t work? Accept the GitHub invite first, then paste the line again.", "Your agent runs in the cloud? Open this page and paste the whole box into it instead."]);
    // Another hub, other links: to its repo, and to the page in it that holds the whole box.
    const other = connectView(at("empty", { repo: "grace-example/night-shift-hub" }))?.fine;
    expect(other?.[0]?.[1]).toEqual({ text: "GitHub invite", href: "https://github.com/grace-example/night-shift-hub" });
    expect(other?.[1]?.[1]).toEqual({ text: "this page", href: "https://github.com/grace-example/night-shift-hub/blob/main/docs/agent-prompt.md" });
  });

  it("does not send the person who set the hub up to an invite they never got", () => {
    for (const input of [at("empty", { who: "ada" }), pressed(at("empty", { who: "ada" }), 2)]) expect(connectView(input)?.fine).toEqual([NO_INVITE, CLOUD]);
    // Who set it up is the config's word, not a place on the team.
    expect(connectView(at("empty", { who: "grace", owner: "grace" }))?.fine).toEqual([NO_INVITE, CLOUD]);
    expect(connectView(at("empty", { who: "ada", owner: "grace" }))?.fine).toEqual([INVITE, CLOUD]);
    expect(connectView(at("empty", { who: "ada", owner: null }))?.fine).toEqual([INVITE, CLOUD]);
  });

  it("has the home page\u2019s header: who you are, with the team behind it to change that", () => {
    expect(connectView(at("empty"))).toMatchObject({ kind: "person", as: "As Grace", who: "grace", people: TEAM_ROWS });
    expect(connectView(at("empty", { who: "ada" }))).toMatchObject({ kind: "person", as: "As Ada", who: "ada", people: TEAM_ROWS });
    for (const input of [pressed(at("empty"), 2), at("connecting"), at("blocked")]) expect(connectView(input)).toMatchObject({ kind: "person", as: "As Grace", who: "grace", people: TEAM_ROWS });
  });

  it("has the sentence for a browser that does not let the page copy", () => {
    for (const input of [at("empty"), pressed(at("empty"), 2), at("connecting")]) expect(connectView(input)?.refused).toBe("This page couldn\u2019t reach your clipboard. Copy the line by hand.");
  });
});

describe("waiting", () => {
  it("begins when Copy was pressed on this device, says the line is copied, and names the three things an agent does", () => {
    const view = connectView(pressed(at("empty"), 2));
    expect(view).toMatchObject({ step: "waiting", title: "Hi Grace. Connect your agent.", connected: null });
    expect(view?.waiting).toEqual({ big: "Waiting for your agent.", said: COPIED, lines: ["Clones the hub", "Checks your computer", "Posts that it is here, shown within a minute"], again: "Copy the line again", againDone: "Copied again", open: null });
    // It is still true after a reload, so it still stands there.
    for (const minutes of [0, 1, 5, 9]) expect(connectView(pressed(at("empty"), minutes))?.waiting?.said).toBe(COPIED);
    expect(view?.start?.copied).toBe(COPIED);
  });

  it("holds the same words at the start and in waiting, so the page can change step without asking the server", () => {
    const start = connectView(at("empty"));
    const waiting = connectView(pressed(at("empty"), 2));
    expect(start?.title).not.toBeUndefined();
    for (const field of ["kind", "title", "as", "who", "people", "name", "cable", "line", "start", "fine", "refused"] as const) expect(waiting?.[field]).toEqual(start?.[field]);
    // The words for waiting are there before Copy is pressed.
    expect(start?.waiting).toEqual(waiting?.waiting);
    expect(start?.waiting?.said).toBe(COPIED);
  });

  it("says after ten minutes that nothing came, in place of the sentence that the line is copied", () => {
    for (const minutes of [11, 30, 600]) {
      const waiting = connectView(pressed(at("empty"), minutes))?.waiting;
      expect(waiting?.said).toBe(LATE);
      expect(waiting?.big).toBe("Waiting for your agent.");
      expect(JSON.stringify(waiting)).not.toContain("Copied.");
    }
    // The ten minutes run on the board's own clock, from the time in the cookie.
    const pressedAt = at("empty").nowMs;
    const cookie = copiedValue("grace", pressedAt);
    expect(connectView(at("empty", { copied: cookie, nowMs: pressedAt + 9 * MIN }))?.waiting?.said).toBe(COPIED);
    expect(connectView(at("empty", { copied: cookie, nowMs: pressedAt + 11 * MIN }))?.waiting?.said).toBe(LATE);
    // They count from the last copy: "Copy the line again" saves the value the page was handed then.
    const again = connectView(at("empty", { copied: cookie, nowMs: pressedAt + 11 * MIN }))?.copied ?? undefined;
    expect(connectView(at("empty", { copied: again, nowMs: pressedAt + 12 * MIN }))?.waiting?.said).toBe(COPIED);
  });

  it("never ticks off the three lines: the hub does not know them", () => {
    const lines = connectView(pressed(at("empty"), 0))?.waiting?.lines;
    expect(lines).toHaveLength(3);
    for (const minutes of [1, 11, 600]) expect(connectView(pressed(at("empty"), minutes))?.waiting?.lines).toEqual(lines);
    expect(connectView(at("connecting", { who: "linus", copied: copiedValue("linus", at("connecting").nowMs) }))?.waiting?.lines).toEqual(lines);
  });

  it("says something else on a board that cannot see the post, promises nothing about when, and offers the hub", () => {
    const blind = connectView(pressed(at("empty", { seesPosts: false }), 2));
    expect(blind).toMatchObject({ step: "waiting", title: "Hi Grace. Connect your agent." });
    expect(blind?.waiting).toEqual({ big: "Your agent tells you when it is done.", said: COPIED, lines: ["Clones the hub", "Checks your computer", "Posts that it is here"], again: "Copy the line again", againDone: "Copied again", open: "Open the hub" });
    expect(JSON.stringify(blind)).not.toContain("Waiting for your agent.");
    expect(JSON.stringify(blind)).not.toContain("within a minute");
    // Such a board never says that nothing came: it could not know.
    for (const minutes of [11, 30, 600]) expect(connectView(pressed(at("empty", { seesPosts: false }), minutes))?.waiting?.said).toBe(COPIED);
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
      const saved = view?.copied ?? undefined;
      expect(connectView({ ...input, copied: saved })?.step).toBe("waiting");
      expect(connectView({ ...input, copied: saved, nowMs: input.nowMs + 20_000 })?.step).toBe("waiting");
    }
  });
});

describe("connected", () => {
  it("is where a person stands once their agent has posted, with their first post and the way to the hub", () => {
    const view = connectView(at("connecting"));
    expect(view).toMatchObject({ step: "connected", title: "You\u2019re connected.", name: "Grace", cable: "sky" });
    expect(view?.connected).toMatchObject({ slip: { at: "7:18 PM", by: "Grace\u2019s agent", text: "Connected, on Claude Code." }, open: "Open the hub" });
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
    const view = connectView({ ...at("empty"), nowMs, board: fold([posted(nowMs, 300, "grace", "note", "Connected, on Claude Code."), posted(nowMs, 40, "grace", "note", "Seed data loaded, 412 stores."), posted(nowMs, 5, "grace", "note", "Search returns the nearest open store first.")], nowMs) });
    expect(view?.connected?.slip).toEqual({ at: "9:14 PM", by: "Grace\u2019s agent", text: "Connected, on Claude Code." });
  });

  it("shows no slip for a person whose agent has pulsed and not posted yet", () => {
    const nowMs = Date.parse("2027-01-17T02:14:00-05:00");
    const view = connectView({ ...at("empty"), nowMs, board: fold([posted(nowMs, 5, "grace", "pulse", "pulse")], nowMs) });
    expect(view).toMatchObject({ step: "connected", title: "You\u2019re connected." });
    expect(view?.connected).toMatchObject({ slip: null, open: "Open the hub" });
  });

  it("tells the person who set the hub up who is next, and gives them the message for the team", () => {
    const view = connectView(at("first-in", { who: "ada" }));
    expect(view).toMatchObject({ step: "connected", title: "You\u2019re connected.", name: "Ada", cable: "pink" });
    expect(view?.connected).toMatchObject({ big: "Grace and Linus are next.", slip: { at: "7:18 PM", by: "Ada\u2019s agent", text: "Connected, on Claude Code." }, open: "Open the hub", team: { key: "Copy the message for your team" } });
    expect(JSON.stringify(view)).not.toContain("can see it too");
  });

  it("does the same for anybody who is in while nobody else is: it is not about who set the hub up", () => {
    // Grace is connected, and Ada, who set the hub up, is not.
    const view = connectView(at("connecting"));
    expect(view?.connected).toMatchObject({ big: "Ada and Linus are next.", team: { key: "Copy the message for your team", message: message(HUB) } });
    expect(JSON.stringify(view)).not.toContain("can see it too");
    for (const owner of ["ada", "grace", "linus", null]) expect(connectView(at("connecting", { owner }))?.connected?.big).toBe("Ada and Linus are next.");
    for (const owner of ["grace", "linus", null]) expect(connectView(at("first-in", { who: "ada", owner }))?.connected).toMatchObject({ big: "Grace and Linus are next.", team: { key: "Copy the message for your team" } });
  });

  it("says \"is next\" for one name, and lists more than two with commas and \"and\"", () => {
    const moment = homeMoment("first-in");
    const two = { ...moment.team, people: moment.team.people.slice(0, 2) };
    const view = connectView({ ...at("first-in", { who: "ada" }), board: fold(moment.events as HubEvent[], moment.nowMs, two) });
    expect(view?.connected).toMatchObject({ big: "Grace is next.", team: { key: "Copy the message for your team" } });
    const six = homeMoment("full").team;
    const many = connectView({ ...at("first-in", { who: "ada" }), board: fold(moment.events as HubEvent[], moment.nowMs, six) });
    expect(many?.connected?.big).toBe("Grace, Linus, Maximiliana, Bartholomew and Wilhelmina are next.");
  });

  it("names the ones who are connected already, once somebody is, and keeps the team\u2019s message for the first one in", () => {
    // Everybody is connected.
    expect(connectView(at("blocked"))?.connected).toMatchObject({ big: "Ada and Linus can see it too.", team: null });
    expect(connectView(at("blocked", { who: "ada" }))?.connected).toMatchObject({ big: "Grace and Linus can see it too.", team: null });
    expect(connectView(at("blocked", { who: "linus" }))?.connected).toMatchObject({ big: "Ada and Grace can see it too.", team: null });
    // Ada and Grace are connected, Linus is not: each names the other, and nobody says who is next.
    const nowMs = Date.parse("2027-01-17T02:14:00-05:00");
    const board = fold([posted(nowMs, 300, "ada", "note", "Connected, on Claude Code."), posted(nowMs, 200, "grace", "note", "Connected, on Claude Code.")], nowMs);
    expect(connectView({ ...at("empty", { who: "grace" }), nowMs, board })?.connected).toMatchObject({ big: "Ada can see it too.", team: null });
    expect(connectView({ ...at("empty", { who: "ada" }), nowMs, board })?.connected).toMatchObject({ big: "Grace can see it too.", team: null });
    // It names the connected, not the person who set the hub up, who may not be in yet.
    const withoutAda = fold([posted(nowMs, 300, "linus", "note", "Connected, on Cursor."), posted(nowMs, 200, "grace", "note", "Connected, on Claude Code.")], nowMs);
    expect(connectView({ ...at("empty", { who: "grace" }), nowMs, board: withoutAda })?.connected).toMatchObject({ big: "Linus can see it too.", team: null });
    for (const input of [at("empty"), pressed(at("empty"), 2), at("empty", { who: "ada" })]) expect(JSON.stringify(connectView(input))).not.toContain("Copy the message for your team");
  });

  it("says nothing under the title on a team of one, and offers no message for a team", () => {
    const moment = homeMoment("first-in");
    const one = { ...moment.team, people: moment.team.people.slice(0, 1) };
    const view = connectView({ ...at("first-in", { who: "ada" }), board: fold(moment.events as HubEvent[], moment.nowMs, one) });
    expect(view).toMatchObject({ step: "connected", title: "You\u2019re connected." });
    expect(view?.connected).toEqual({ big: null, slip: { at: "7:18 PM", by: "Ada\u2019s agent", text: "Connected, on Claude Code." }, open: "Open the hub", team: null });
  });

  it("copies for the team the message without a link and without anybody\u2019s own line", () => {
    const view = connectView(at("first-in", { who: "ada" }));
    const text = view?.connected?.team?.message;
    expect(text).toBe(message(HUB));
    expect(text).toContain("Our hub for Sample Hackathon is up. About five minutes:");
    // The line in it is the one that names nobody. Ada's own line would connect a teammate as Ada.
    expect(text).toContain(NAMELESS_LINE);
    expect(text).toContain("Your agent asks who you are.");
    expect(text).not.toContain("I am ");
    expect(text).not.toContain(view?.line ?? "no line");
    // The board never puts the unlock link into a page.
    expect(text).toContain("Open the board with the link you get privately, then tap your name.");
    expect(text).not.toMatch(/Open the board with this link/);
    expect(text).not.toMatch(/[?&]key=|\/u\//);
  });

  it("says under the key, once it is pressed, that the board\u2019s link is not in the message", () => {
    for (const input of [at("first-in", { who: "ada" }), at("connecting")]) {
      expect(connectView(input)?.connected?.team).toMatchObject({ copied: "Copied. Paste it in your team\u2019s chat. The board\u2019s link is not in it, send that in private.", refused: "This page couldn\u2019t reach your clipboard." });
    }
  });

  it("has no lines at the bottom any more: there is nothing left that could not have worked", () => {
    for (const input of [at("connecting"), at("first-in", { who: "ada" }), at("blocked", { who: "linus" })]) expect(connectView(input)?.fine).toEqual([]);
    expect(connectView(at("empty"))?.fine).toHaveLength(2);
  });
});

describe("nobody is chosen on this device", () => {
  it("asks who they are and shows the team, with no line and no key until a name is chosen", () => {
    for (const input of [at("empty", { who: null }), at("connecting", { who: null }), at("empty", { who: null, copied: copiedValue("grace", at("empty").nowMs - MIN) })]) {
      expect(connectView(input)).toMatchObject({ kind: "who", step: "start", title: "Who are you?", as: null, who: null, people: TEAM_ROWS, name: null, cable: "chalk", line: null, copied: null, start: null, waiting: null, connected: null, fine: [], missing: null });
    }
    // Somebody who is not on the team is nobody.
    expect(connectView(at("empty", { who: "mallory" }))).toMatchObject({ kind: "who", title: "Who are you?", name: null, line: null });
  });

  it("has, for a browser that runs no script, the line that names nobody: their agent asks then", () => {
    expect(connectView(at("empty", { who: null }))?.plain).toEqual({ title: "Connect your agent.", line: NAMELESS_LINE, paste: `${PASTE} ${ASKS}`, fine: [INVITE, CLOUD] });
    expect(connectView(at("empty", { who: null }))?.plain?.line).toBe(agentLine(HUB));
    expect(connectView(at("empty"))?.plain).toBeNull();
  });
});

describe("the hub does not know its repo", () => {
  const HOW = [{ text: "Whoever set it up runs " }, { text: "./hub setup --repo {owner}/{repo}", code: true }, { text: " once. Then the line for your agent is here." }];

  it("says so, and what whoever set it up does about it, in place of the box", () => {
    const view = connectView(at("empty", { repo: null }));
    expect(view).toMatchObject({ kind: "norepo", step: "start", title: "Connect your agent.", as: "As Grace", who: "grace", people: TEAM_ROWS, name: "Grace", cable: "sky", line: null, copied: null, start: null, waiting: null, connected: null, plain: null });
    expect(view?.missing).toEqual({ big: "This hub doesn\u2019t know its GitHub repo yet.", how: HOW });
    // No lines at the bottom: both would need the repo.
    expect(view?.fine).toEqual([]);
    expect(JSON.stringify(view)).not.toContain("github.com");
  });

  it("is not that page for somebody whose agent has posted: that is a fact and needs no repo", () => {
    const view = connectView(at("connecting", { repo: null }));
    expect(view).toMatchObject({ kind: "person", step: "connected", title: "You\u2019re connected.", missing: null, fine: [] });
    // The team's message names the repo, so there is no key for it.
    expect(view?.connected).toMatchObject({ slip: { text: "Connected, on Claude Code." }, open: "Open the hub", team: null });
    expect(JSON.stringify(view)).not.toContain("github.com/null");
  });

  it("is that page whatever else is the case: Copy pressed, nobody chosen, the hub unreadable", () => {
    expect(connectView(pressed(at("empty", { repo: null }), 2))).toMatchObject({ kind: "norepo", step: "start", title: "Connect your agent.", line: null });
    expect(connectView(at("empty", { repo: null, who: null }))).toMatchObject({ kind: "norepo", title: "Connect your agent.", as: null, name: null, cable: "chalk", line: null, plain: null, missing: { big: "This hub doesn\u2019t know its GitHub repo yet." } });
    const nowMs = at("empty").nowMs;
    expect(connectView({ ...at("empty", { repo: null, readable: false }), board: fold([], nowMs, { people: [] }) })).toMatchObject({ kind: "norepo", title: "Connect your agent.", line: null, fine: [] });
  });
});

describe("two people with the same first name", () => {
  const [ada, grace, linus] = team.people;
  const people = [{ ...ada, name: "Ada Byron" }, { ...grace, name: "Ada King" }, linus];
  const input = (who: string | null) => ({ ...at("empty", { who }), board: fold([], at("empty").nowMs, { people }) });

  it("are told apart in the list, the header and a sentence that names them both, and greeted by their first name", () => {
    expect(connectView(input(null))?.people.map((person) => person.name)).toEqual(["Ada Byron", "Ada King", "Linus"]);
    expect(connectView(input("grace"))).toMatchObject({ as: "As Ada King", title: "Hi Ada. Connect your agent.", name: "Ada" });
    expect(connectView(input("linus"))?.as).toBe("As Linus");
    // Also where they stand side by side: never "Ada and Ada are next."
    const connecting = at("connecting");
    const board = fold(homeMoment("connecting").events as HubEvent[], connecting.nowMs, { people: [people[0], grace, { ...linus, name: "Ada King" }] });
    expect(connectView({ ...connecting, board })?.connected?.big).toBe("Ada Byron and Ada King are next.");
  });

  it("have their id in brackets behind the name when the whole name is the same, which holds in a sentence", () => {
    const same = [{ id: "ada", name: "Ada Byron" }, { id: "grace", name: "Ada Byron" }];
    expect(same.map((person) => nameToPick(person, same))).toEqual(["Ada Byron (ada)", "Ada Byron (grace)"]);
  });

  it("are the same name whatever the capitals and however many spaces stand between the words", () => {
    // The page shows one space where a name has two, so two such names would look alike.
    const whole = [{ id: "ada", name: "Ada Byron" }, { id: "grace", name: "ada  byron" }];
    expect(whole.map((person) => nameToPick(person, whole))).toEqual(["Ada Byron (ada)", "ada  byron (grace)"]);
    const first = [{ id: "ada", name: "Ada Byron" }, { id: "grace", name: "ADA King" }, { id: "linus", name: "Linus" }];
    expect(first.map((person) => nameToPick(person, first))).toEqual(["Ada Byron", "ADA King", "Linus"]);
    // A space typed before the name is not a first name of its own, and a tab separates words like a space.
    const spaced = [{ id: "ada", name: " Ada Byron" }, { id: "linus", name: "Linus\tTorvalds" }];
    expect(spaced.map((person) => nameToPick(person, spaced))).toEqual(["Ada", "Linus"]);
  });
});

describe("the hub cannot be read", () => {
  const nowMs = Date.parse("2027-01-15T19:12:00-05:00");
  /** The board as it is then: no team, no posts. The device may still hold a name and a press from before. */
  const unreadable = (over: Partial<ConnectInput> = {}): ConnectInput => ({ ...at("empty", { who: null, readable: false, ...over }), nowMs, board: fold([], nowMs, { people: [] }) });

  it("is the same as a hub with nobody in its team file: there is no name to choose", () => {
    expect(connectView({ ...unreadable(), readable: true })).toEqual(connectView(unreadable()));
  });

  it("still gives the line, the one that names nobody, and says their agent will ask", () => {
    const view = connectView(unreadable());
    expect(view).toMatchObject({ kind: "unreadable", step: "start", title: "Connect your agent.", as: null, who: null, people: [], name: null, cable: "chalk", line: NAMELESS_LINE, connected: null, missing: null, plain: null });
    expect(view?.start).toEqual({ key: "Copy the line", paste: `${PASTE} ${ASKS}`, copied: `Copied. ${PASTE} ${ASKS}` });
    expect(view?.fine).toEqual([INVITE, CLOUD]);
    expect(view?.refused).toBe("This page couldn\u2019t reach your clipboard. Copy the line by hand.");
  });

  it("has no waiting step: there is nobody to remember the press for, and no post it could wait for", () => {
    expect(connectView(unreadable())).toMatchObject({ copied: null, waiting: null });
    for (const copied of [copiedValue("grace", nowMs - MIN), copiedValue("", nowMs - MIN), "nonsense"]) expect(connectView(unreadable({ copied }))).toMatchObject({ kind: "unreadable", step: "start", waiting: null });
  });
});

describe("small facts the page needs", () => {
  it("knows its own path, which brings its own header like the home page", () => {
    expect(isConnectPath("/connect")).toBe(true);
    for (const other of ["/", "/board", "/calendar", "/kb", "/kb/connect", "/p/ada", "/connected"]) expect(isConnectPath(other)).toBe(false);
  });

  it("draws the flag as wide as the name needs, never narrower than the design\u2019s and never off a phone\u2019s edge", () => {
    for (const [name, width] of [["Ada", 150], ["Linus", 159], ["Grace", 159], ["Edsger", 184], ["Barbara", 205], ["Maximiliana", 205], ["Bartholomew", 205]] as const) expect(flagWidth(name)).toBe(width);
  });

  it("writes a name smaller from the seventh letter on, so a long one stays on the flag", () => {
    for (const [name, size] of [["Ada", 40], ["Grace", 40], ["Edsger", 40], ["Barbara", 39], ["Margaret", 34], ["Maximiliana", 24], ["Bartholomew", 24]] as const) expect(flagNameSize(name)).toBe(size);
  });
});

describe("copying the line by hand", () => {
  it("counts only when the whole line was taken, whatever space stands around it", () => {
    expect(copiesTheWholeLine(GRACE_LINE, GRACE_LINE)).toBe(true);
    expect(copiesTheWholeLine(`  ${GRACE_LINE}\n`, GRACE_LINE)).toBe(true);
    // A part of the line pasted into an agent does not set anybody up.
    expect(copiesTheWholeLine(GRACE_LINE.slice(0, 20), GRACE_LINE)).toBe(false);
    expect(copiesTheWholeLine(GRACE_LINE.slice(5), GRACE_LINE)).toBe(false);
    expect(copiesTheWholeLine("", GRACE_LINE)).toBe(false);
    expect(copiesTheWholeLine("   ", GRACE_LINE)).toBe(false);
    // A selection that began outside the box carries more than the line.
    expect(copiesTheWholeLine(`Hi Grace. Connect your agent. ${GRACE_LINE}`, GRACE_LINE)).toBe(false);
    // Somebody else's line is not this person's.
    expect(copiesTheWholeLine(NAMELESS_LINE, GRACE_LINE)).toBe(false);
  });
});

describe("ten minutes of waiting", () => {
  it("begin to count as nothing came from exactly ten minutes on", () => {
    expect(connectView(pressed(at("empty"), 10))?.waiting?.said).toBe(LATE);
    expect(connectView({ ...pressed(at("empty"), 10), nowMs: at("empty").nowMs - 1 })?.waiting?.said).toBe(COPIED);
  });
});
