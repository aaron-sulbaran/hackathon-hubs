import { describe, expect, it } from "vitest";
import { foldEvents } from "@/lib/hub/fold.mjs";
import { makeEvent, SETUP_AGENT } from "@/lib/hub/schema.mjs";
import { homePeople, homePosts, NO_POSTS, type HomeInput } from "@/lib/web/home";
import { CLOCK_EVENT_TYPE } from "@/lib/web/pitch-clock";
import { isPostsPath, postsPage, type PostsPage } from "@/lib/web/posts-page";
import type { Board, HubEvent, Via } from "@/lib/web/types";
import { deadlineMs, homeMoment, startMs, team } from "../fixtures/home-states.mjs";

// The page of all posts, /posts, as data: the title, the rows under a heading a day,
// whose posts they are, and the links to the older ones and back to the newest.
// The rows are the home page's (home.test.ts pins their words); this file pins what the
// page adds to them. Every word below is the design session's. \u2019 is the curly
// apostrophe it writes with, \u00a0 the space that keeps "AM" on the line of its time.
// Every clock is injected; nothing here reads the real time.

const MIN = 60_000;
const clockAt = (time: string) => Date.parse(`2027-01-17T${time}:00-05:00`);

const fold = (events: HubEvent[], nowMs: number, people = team) => foldEvents(events, people, { now: nowMs }) as unknown as Board;

/** The page's input at one of the sample moments. */
function momentInput(name: string, over: Partial<HomeInput> = {}): HomeInput {
  const moment = homeMoment(name);
  const nowMs = over.nowMs ?? moment.nowMs;
  return { board: fold(moment.events as HubEvent[], nowMs), nowMs, startMs, deadlineMs, who: "ada", ...over };
}

/** An input with these events and no others, at this time. */
const withEvents = (events: HubEvent[], nowMs: number, people = team): HomeInput => ({ board: fold(events, nowMs, people), nowMs, startMs, deadlineMs, who: "ada" });

function ev(atMs: number, by: string, via: Via, type: string, title: string, more: { ref?: string; text?: string; data?: Record<string, unknown>; agent?: string } = {}): HubEvent {
  const made = makeEvent({ by, via, ...(via === "agent" ? { agent: more.agent ?? "claude-code" } : {}), type, ref: more.ref, title, text: more.text, data: more.data ?? {}, now: atMs });
  if (!made.data) throw new Error(made.error ?? "bad event");
  return made.data as HubEvent;
}

/** A press of the pitch clock, as the script page posts it. */
const press = (atMs: number, by: string, title = "Pitch clock started") => ev(atMs, by, "web", CLOCK_EVENT_TYPE, title, { data: { action: "start", running: true, base: 0, atMs, current: 0, partStart: 0, splits: [] } });

/** So many notes, one a minute, the newest a minute ago. "Post 1" is the oldest. `by` says who posts the note with this number. */
const notes = (count: number, nowMs: number, by: (nth: number) => string = () => "ada") => Array.from({ length: count }, (_, index) => ev(nowMs - (count - index) * MIN, by(index + 1), "agent", "note", `Post ${index + 1}`));

/** The id of the note with this number. */
const idOf = (events: HubEvent[], nth: number) => events[nth - 1]?.id ?? "";

/** Every row of the page, from the top. */
const rows = (page: PostsPage) => page.days.flatMap((day) => day.posts);
const texts = (page: PostsPage) => rows(page).map((post) => post.text);
/** "Post 9", "Post 8", down to the last number. */
const fromTo = (first: number, last: number) => Array.from({ length: first - last + 1 }, (_, index) => `Post ${first - index}`);

describe("all posts", () => {
  it("shows the home page\u2019s rows: the same words, from the same function", () => {
    const input = momentInput("blocked");
    const page = postsPage(input);
    expect(page.title).toBe("All posts");
    expect(rows(page)).toEqual(homePosts(input, 50).posts);
    expect(rows(page).slice(0, 6)).toEqual(homePosts(input).posts);
    // Twelve posts. What setup wrote before anyone connected is no post here either.
    expect(rows(page)).toHaveLength(12);
    expect(rows(page)[0]).toMatchObject({ at: "2:06 AM", by: "Linus\u2019s agent", from: "", text: "Blocked: Deploy the demo build. Needs the hosting account owner to add the project" });
    expect(rows(page)[8]).toMatchObject({ at: "1:20 AM", by: "Grace", from: "from the board", text: "Seed data loaded, 412 stores." });
    expect(page.nothing).toBeNull();
  });

  it("puts the rows under a heading a day, the newest day first, by the event\u2019s own clock", () => {
    const page = postsPage(momentInput("blocked"));
    expect(page.days.map((day) => [day.title, day.posts.length])).toEqual([
      ["Sunday, Jan 17", 9],
      ["Saturday, Jan 16", 3],
    ]);
    // A minute before midnight and midnight itself are two days. The sample event keeps its clock five hours behind UTC.
    const events = [
      ev(Date.parse("2027-01-15T20:05:00-05:00"), "linus", "agent", "note", "First one of all."),
      ev(Date.parse("2027-01-16T23:59:00-05:00"), "ada", "agent", "note", "Last one of Saturday."),
      ev(Date.parse("2027-01-17T05:00:00Z"), "grace", "agent", "note", "First one of Sunday."),
    ];
    expect(postsPage(withEvents(events, clockAt("02:14"))).days.map((day) => [day.title, day.posts.map((post) => post.text)])).toEqual([
      ["Sunday, Jan 17", ["First one of Sunday."]],
      ["Saturday, Jan 16", ["Last one of Saturday."]],
      ["Friday, Jan 15", ["First one of all."]],
    ]);
  });

  it("says so when there is no post, in the home page\u2019s sentence", () => {
    expect(NO_POSTS).toBe("No posts yet. The first one appears when someone connects.");
    expect(postsPage(momentInput("empty"))).toMatchObject({ title: "All posts", newest: null, days: [], nothing: NO_POSTS, older: null });
  });

  it("shows 50 on a page, and leads to the older ones only when there are older ones", () => {
    const nowMs = clockAt("02:14");
    for (const count of [1, 49, 50, 51, 120]) {
      const events = notes(count, nowMs);
      const page = postsPage(withEvents(events, nowMs));
      expect(texts(page)).toEqual(fromTo(count, Math.max(1, count - 49)));
      // The link names the last post this page shows.
      expect(page.older).toEqual(count > 50 ? { label: "Show older", href: `/posts?before=${idOf(events, count - 49)}` } : null);
      expect(page.newest).toBeNull();
    }
  });

  it("starts an older page after the post the link names, with the way back to the newest on top", () => {
    const nowMs = clockAt("02:14");
    const events = notes(120, nowMs);
    const input = withEvents(events, nowMs);
    const back = { label: "Back to the newest", href: "/posts" };

    const second = postsPage(input, { before: idOf(events, 71) });
    expect(texts(second)).toEqual(fromTo(70, 21));
    expect(second.newest).toEqual(back);
    expect(second.older).toEqual({ label: "Show older", href: `/posts?before=${idOf(events, 21)}` });
    // The title, the day and the list of people stay what they are on the first page.
    expect(second.title).toBe("All posts");
    expect(second.days.map((day) => day.title)).toEqual(["Sunday, Jan 17"]);
    expect(second.whose).toEqual(postsPage(input).whose);

    const third = postsPage(input, { before: idOf(events, 21) });
    expect(texts(third)).toEqual(fromTo(20, 1));
    expect(third.newest).toEqual(back);
    expect(third.older).toBeNull();

    // The three pages hold every post once.
    expect([...texts(postsPage(input)), ...texts(second), ...texts(third)]).toEqual(fromTo(120, 1));
  });

  it("is the page as usual when `before` names no post that has older ones after it", () => {
    const nowMs = clockAt("02:14");
    const events = notes(60, nowMs);
    const setup = ev(nowMs - 600 * MIN, "ada", "agent", "item.add", "Connect your coding agent to the hub", { agent: SETUP_AGENT, ref: "t-setup0", data: { owner: "ada", area: "onboarding" } });
    const pulse = ev(nowMs - 30 * MIN - 1000, "grace", "agent", "pulse", "pulse", { data: { repo: "open-late", branch: "grace/work", files: [] } });
    const clock = press(nowMs - 30 * MIN - 2000, "ada");
    const input = withEvents([setup, ...events, pulse, clock], nowMs);
    const usual = postsPage(input);
    expect(texts(usual)).toEqual(fromTo(60, 11));
    expect(usual.newest).toBeNull();
    // Not an id, no post of this hub, what setup wrote, a pulse, a press of the pitch clock, the oldest post of all, and the same parameter twice.
    const strays: Array<string | string[]> = ["", "the-oldest", "1800000000000-ada-zzzz", setup.id, pulse.id, clock.id, idOf(events, 1), [idOf(events, 30), idOf(events, 20)]];
    for (const before of strays) expect(postsPage(input, { before })).toEqual(usual);
  });
});

describe("whose posts", () => {
  it("lists everyone first with how many posts there are, then each teammate with theirs and when the last one came", () => {
    const input = momentInput("blocked");
    const page = postsPage(input);
    expect(page.whose).toEqual({
      heading: "Whose posts",
      entries: [
        { id: null, name: "Everyone", small: "12 posts.", href: "/posts", chosen: true, cable: null },
        { id: "ada", name: "Ada", small: "3 posts. The last one 2:02\u00a0AM.", href: "/posts?by=ada", chosen: false, cable: "pink" },
        { id: "grace", name: "Grace", small: "5 posts. The last one 1:59\u00a0AM.", href: "/posts?by=grace", chosen: false, cable: "sky" },
        { id: "linus", name: "Linus", small: "4 posts. The last one 2:06\u00a0AM.", href: "/posts?by=linus", chosen: false, cable: "green" },
      ],
    });
    // Each plug has the color of the person\u2019s cable on the home page.
    expect(page.whose.entries.slice(1).map((entry) => entry.cable)).toEqual(homePeople(input).map((person) => person.cable));
  });

  it("says one post in the singular, and \u201cNo posts yet.\u201d for a teammate without one and for everyone on a hub without one", () => {
    const smalls = (input: HomeInput) => postsPage(input).whose.entries.map((entry) => entry.small);
    // Grace\u2019s agent has connected; Ada set the hub up, and what setup wrote in her name is no post of hers.
    expect(smalls(momentInput("connecting"))).toEqual(["1 post.", "No posts yet.", "1 post. The last one 7:18\u00a0PM.", "No posts yet."]);
    expect(smalls(momentInput("empty"))).toEqual(["No posts yet.", "No posts yet.", "No posts yet.", "No posts yet."]);
    // Presses of the pitch clock are nobody's posts: they count for no one and are no row.
    const nowMs = clockAt("02:14");
    const rehearsal = withEvents([ev(nowMs - 30 * MIN, "grace", "agent", "note", "Seed data loaded."), press(nowMs - 2 * MIN, "ada"), press(nowMs - MIN, "ada", "Pitch clock paused at 0:41")], nowMs);
    expect(smalls(rehearsal)).toEqual(["1 post.", "No posts yet.", "1 post. The last one 1:44\u00a0AM.", "No posts yet."]);
    expect(texts(postsPage(rehearsal))).toEqual(["Seed data loaded."]);
    expect(texts(postsPage(rehearsal, { by: "ada" }))).toEqual([]);
  });

  it("names the day of a last post that did not come today", () => {
    const saturdayNoon = Date.parse("2027-01-16T12:00:00-05:00");
    expect(postsPage(momentInput("connecting", { nowMs: saturdayNoon })).whose.entries.map((entry) => entry.small)).toEqual(["1 post.", "No posts yet.", "1 post. The last one Fri 7:18\u00a0PM.", "No posts yet."]);
  });

  it("tells two people with the same first name apart, as the list of names does", () => {
    const nowMs = clockAt("02:14");
    const twoAdas = { people: [{ id: "ada", name: "Ada Byron" }, { id: "grace", name: "Ada King" }, { id: "linus", name: "Linus Example" }] };
    const input = withEvents([ev(nowMs - 3 * MIN, "ada", "agent", "note", "Map pins done."), ev(nowMs - 2 * MIN, "linus", "agent", "note", "Deploy is live.")], nowMs, twoAdas);
    expect(postsPage(input).whose.entries.map((entry) => entry.name)).toEqual(["Everyone", "Ada Byron", "Ada King", "Linus"]);
    expect(postsPage(input, { by: "ada" }).title).toBe("Ada Byron\u2019s posts");
    expect(postsPage(input, { by: "grace" })).toMatchObject({ title: "Ada King\u2019s posts", days: [], nothing: "Nothing from Ada King yet." });
  });
});

describe("one person\u2019s posts", () => {
  const chosen = (page: PostsPage) => page.whose.entries.filter((entry) => entry.chosen).map((entry) => entry.id);

  it("shows what the person and their agent posted, under a title with their name", () => {
    const input = momentInput("blocked");
    const everyone = postsPage(input);
    const page = postsPage(input, { by: "grace" });
    expect(page.title).toBe("Grace\u2019s posts");
    expect(page.days.map((day) => [day.title, day.posts.map((post) => [post.at, post.by, post.text])])).toEqual([
      [
        "Sunday, Jan 17",
        [
          ["1:59 AM", "Grace\u2019s agent", "Search returns the nearest open store first. Filters next."],
          ["1:48 AM", "Grace\u2019s agent", "Asked: Who presents the demo at the expo?"],
          ["1:43 AM", "Grace\u2019s agent", "Picked up: Filters on the search page"],
          ["1:20 AM", "Grace", "Seed data loaded, 412 stores."],
        ],
      ],
      ["Saturday, Jan 16", [["10:01 PM", "Grace\u2019s agent", "New: Filters on the search page"]]],
    ]);
    // The same rows as on the page of everyone, and no others.
    expect(rows(page)).toEqual(rows(everyone).filter((post) => post.name === "Grace"));
    expect(page.nothing).toBeNull();
    expect(postsPage(input, { by: "ada" }).title).toBe("Ada\u2019s posts");
    // A name that ends in s takes the apostrophe and an s, as everywhere on the board.
    expect(postsPage(input, { by: "linus" }).title).toBe("Linus\u2019s posts");
  });

  it("marks the chosen name in the list, which says of everyone what it always says", () => {
    const input = momentInput("blocked");
    const everyone = postsPage(input);
    const page = postsPage(input, { by: "grace" });
    expect(chosen(everyone)).toEqual([null]);
    expect(chosen(page)).toEqual(["grace"]);
    const unmarked = (shown: PostsPage) => shown.whose.entries.map((entry) => ({ ...entry, chosen: false }));
    expect(unmarked(page)).toEqual(unmarked(everyone));
  });

  it("says so for a person who has posted nothing", () => {
    const page = postsPage(momentInput("connecting"), { by: "linus" });
    expect(page).toMatchObject({ title: "Linus\u2019s posts", newest: null, days: [], nothing: "Nothing from Linus yet.", older: null });
    expect(chosen(page)).toEqual(["linus"]);
  });

  it("keeps the person in the link to the older ones and in the way back, and starts every name at its newest", () => {
    const nowMs = clockAt("02:14");
    // 120 notes, Ada\u2019s and Grace\u2019s in turn: the odd numbers are Ada\u2019s.
    const events = notes(120, nowMs, (nth) => (nth % 2 === 1 ? "ada" : "grace"));
    const input = withEvents(events, nowMs);
    const odd = (first: number, last: number) => fromTo(first, last).filter((_, index) => index % 2 === 0);

    const first = postsPage(input, { by: "ada" });
    expect(texts(first)).toEqual(odd(119, 21));
    expect(first.newest).toBeNull();
    expect(first.older).toEqual({ label: "Show older", href: `/posts?by=ada&before=${idOf(events, 21)}` });

    const second = postsPage(input, { by: "ada", before: idOf(events, 21) });
    expect(texts(second)).toEqual(odd(19, 1));
    expect(second.newest).toEqual({ label: "Back to the newest", href: "/posts?by=ada" });
    expect(second.older).toBeNull();
    expect(chosen(second)).toEqual(["ada"]);
    expect(second.whose.entries.map((entry) => entry.href)).toEqual(["/posts", "/posts?by=ada", "/posts?by=grace", "/posts?by=linus"]);

    // A post of Grace\u2019s is not in Ada\u2019s list: with it as `before`, Ada\u2019s page is as usual.
    expect(postsPage(input, { by: "ada", before: idOf(events, 22) })).toEqual(first);
  });

  it("shows everyone\u2019s posts for a `by` that names nobody on the team, and for a team file with an entry that has no id", () => {
    const nowMs = clockAt("02:14");
    const events = notes(60, nowMs, (nth) => (nth % 2 === 1 ? "ada" : "grace"));
    const input = withEvents(events, nowMs);
    const usual = postsPage(input);
    expect(usual.title).toBe("All posts");
    // Nobody, a stranger, a name as it is written on the page, more than a name, and the same parameter twice.
    const strangers: Array<string | string[]> = ["", "mallory", "Ada", "ada&before=x", ["ada", "grace"]];
    for (const by of strangers) expect(postsPage(input, { by })).toEqual(usual);
    // The page is built from the board alone: nothing typed into the address comes back in a link.
    const second = postsPage(input, { by: "mallory", before: idOf(events, 11) });
    expect(second.newest).toEqual({ label: "Back to the newest", href: "/posts" });
    expect(texts(second)).toEqual(fromTo(10, 1));
    // A team file written by hand may hold an entry without an id. The plain address is still everyone\u2019s page, not that entry\u2019s.
    const noId = withEvents(events, nowMs, { people: [{ id: "ada", name: "Ada Example" }, { name: "Nobody Yet" }, { id: "grace", name: "Grace Example" }] });
    expect(postsPage(noId)).toMatchObject({ title: "All posts", whose: { entries: [{ name: "Everyone", chosen: true }, { chosen: false }, { chosen: false }, { chosen: false }] } });
    expect(texts(postsPage(noId))).toEqual(fromTo(60, 11));
    // An id written by hand outside the tool\u2019s pattern stays one value in a link, so the link leads to that person and to no one else.
    const oddId = withEvents([], nowMs, { people: [{ id: "ada", name: "Ada Example" }, { id: "g&by=ada", name: "Grace Example" }] });
    expect(postsPage(oddId).whose.entries.map((entry) => entry.href)).toEqual(["/posts", "/posts?by=ada", "/posts?by=g%26by%3Dada"]);
    expect(postsPage(oddId, { by: "g&by=ada" })).toMatchObject({ title: "Grace\u2019s posts", nothing: "Nothing from Grace yet." });
    expect(JSON.stringify(second)).not.toContain("mallory");
  });
});

describe("small facts the page needs", () => {
  it("knows its own path, which brings its own header like the home page", () => {
    expect(isPostsPath("/posts")).toBe(true);
    for (const other of ["/", "/board", "/calendar", "/kb", "/kb/posts", "/p/ada", "/posts/older", "/postscript"]) expect(isPostsPath(other)).toBe(false);
  });
});
