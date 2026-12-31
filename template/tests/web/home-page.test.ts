import { describe, expect, it } from "vitest";
import { foldEvents } from "@/lib/hub/fold.mjs";
import design from "../fixtures/home-design.json";
import { homeMoment, MOMENTS } from "../fixtures/home-states.mjs";
import { exists, read, rulesOf, sourceFiles, tidy, type Rule } from "./read-source";

// The home page itself: what can be pinned without a browser. Its data is tested in
// home.test.ts. Left to the look at 390 and 1440 px: the layout, the strip beside the
// list, every state with 3D off, with reduced motion and with JavaScript off, and where
// the focus goes after a key is pressed.

const PAGE = "app/(hub)/page.tsx";
const STYLES = "app/(hub)/home.css";
const PARTS = "components/home";

const partFiles = () => sourceFiles(PARTS).filter((file) => file.endsWith(".tsx"));
const pageSource = () => [PAGE, ...partFiles()].map(read).join("\n");

/** One spelling for a selector: no quotes in brackets, no spaces around combinators. */
const sameSelector = (selector: string) => tidy(selector).replace(/["']/g, "").replace(/\s*([>~+])\s*/g, "$1");
const partsOf = (rule: Rule) => rule.selector.split(",").map(sameSelector);

describe("the home page's styles", () => {
  // tests/fixtures/home-design.json holds the design session's rules for the home page,
  // copied by a script from its two stylesheets and scoped to .hub. Left out there, on
  // purpose: the 3D strip, the stage row, the drawing band, choices, the sample footer,
  // the judge note, and everything drawn with a picture.
  const rules = () => rulesOf(read(STYLES));
  const live = (rule: Rule) => !rule.inside.some((at) => at.startsWith("@keyframes"));

  it("carry every rule of the design, value for value, at the same widths", () => {
    const built = rules().filter(live);
    const missing: string[] = [];
    for (const wanted of design.rules) {
      for (const part of wanted.parts) {
        const same = built.filter((rule) => rule.inside.join(" | ") === wanted.inside.join(" | ") && partsOf(rule).includes(sameSelector(part)));
        for (const [name, value] of Object.entries(wanted.declarations)) {
          if (!same.some((rule) => rule.declarations[name] === value)) missing.push(`${wanted.inside.join(" ")} ${part} { ${name}: ${value} }`.trim());
        }
      }
    }
    expect(missing.slice(0, 12)).toEqual([]);
    expect(missing.length).toBe(0);
  });

  it("keep the two movements the design names: a numeral changing, a post arriving", () => {
    const frames = rules().flatMap((rule) => rule.inside.filter((at) => at.startsWith("@keyframes")));
    for (const name of design.keyframes) expect(frames).toContain(`@keyframes ${name}`);
  });

  it("touch nothing outside the home page: every rule starts at .hub", () => {
    const built = rules().filter(live);
    expect(built.length).toBeGreaterThan(100);
    const loose = built.flatMap((rule) => partsOf(rule).filter((part) => !part.startsWith(".hub") && !part.startsWith("html:has(.hub)")));
    expect(loose).toEqual([]);
  });

  it("use none of the design's pictures: the strip and the switch are drawn", () => {
    const css = read(STYLES);
    expect(css).not.toMatch(/url\(/);
    expect(css).not.toMatch(/\.webp|art\//);
    expect(pageSource()).not.toMatch(/\.webp/);
  });

  it("write an overlap as a sentence in the needs color, with only the path in the code face", () => {
    const same = rules().filter((rule) => partsOf(rule).some((part) => part.startsWith(".hub") && /\.same$/.test(part)));
    expect(same.map((rule) => rule.declarations.color)).toContain("var(--needs)");
    // The sentence keeps the text face: the rule sets no face, and the line is not a .code itself.
    expect(same.some((rule) => "font-family" in rule.declarations || "font" in rule.declarations)).toBe(false);
    const source = pageSource();
    expect(source).toMatch(/className=["'{][^>]*\bsame\b/);
    expect(source).not.toMatch(/className=["'][^"'>]*\bcode\b[^"'>]*\bsame\b|className=["'][^"'>]*\bsame\b[^"'>]*\bcode\b/);
  });

  it("show a key that cannot save as one that cannot be pressed", () => {
    const greyed = rules().filter((rule) => partsOf(rule).some((part) => part.startsWith(".hub") && part.includes(".press") && part.includes(":disabled")));
    expect(greyed.length).toBeGreaterThan(0);
  });

  it("quiet the older pages' landing mark, which would flash on a tab press here", () => {
    const target = rules().filter((rule) => partsOf(rule).some((part) => part.startsWith(".hub") && part.endsWith(":target")));
    expect(target.map((rule) => rule.declarations.animation)).toContain("none");
  });
});

describe("the home page's markup", () => {
  it("is built on the server from the page's data, with the parts in their own folder", () => {
    expect(exists(PAGE)).toBe(true);
    const page = read(PAGE);
    expect(page).not.toMatch(/^\s*["']use client["']/m);
    expect(page).toMatch(/from\s+["']@\/lib\/web\/home["']/);
    for (const name of ["homeClock", "homeNeeds", "homePeople", "homePosts", "homeSchedule", "homeHandbook", "headerLine"]) expect(page).toContain(name);
    // Its input is built where every page with the header builds it, so each of them counts the same needs.
    expect(page).toMatch(/\bpageInput\(/);
    expect(page).toMatch(/import\s+["']\.\/home\.css["']/);
    expect(partFiles().length).toBeGreaterThan(0);
  });

  it("no longer shows the parts of the old home page; the knowledge map stays on its own page", () => {
    const page = read(PAGE);
    for (const old of ["KnowledgeGraph", "Greeting", "Departures", "BoardingPasses", "OnboardingCard", "components/NeedsYou"]) expect(page).not.toContain(old);
    expect(read("app/(hub)/kb/page.tsx")).toContain("KnowledgeGraph");
  });

  it("holds every fact in the HTML: nothing waits for a script before it shows", () => {
    const source = pageSource();
    expect(partFiles().length).toBeGreaterThan(0);
    expect(source).not.toMatch(/ssr:\s*false/);
    expect(source).not.toMatch(/useHydrated/);
    expect(source).toMatch(/role=/);
    expect(source).toMatch(/["']timer["']/);
    expect(source).toMatch(/data-state=/);
    expect(source).toMatch(/<details/);
  });

  it("draws the flat outlet with the design's own shapes", () => {
    const source = pageSource();
    for (const shape of [
      'viewBox="0 0 187 96"',
      "M53 74V54a19 19 0 0 1 37 0v20",
      "M68 55v6h-3.6a3 3 0 0 1 0-6z",
      "M71 34C71 8 80 8 90 16c16 13 30 41 66 43h36",
      "M60.5 44.5l6-9h9l6 9v25a4 4 0 0 1-4 4h-13a4 4 0 0 1-4-4z",
      "M66.4 32h9.4M66.8 28h9.2",
    ]) {
      expect(source).toContain(shape);
    }
    for (const name of ["board", "rocker", "lamp", "face", "slots", "plug", "cord", "shade", "rib"]) expect(source).toMatch(new RegExp(`className=["'{][^>]*\\b${name}\\b`));
    // A chalk cable is drawn a shade darker on the flat strip, so it shows on a light body.
    expect(source).toContain("#D9D3C4");
    expect(source).toMatch(/aria-hidden/);
  });

  it("says the page's fixed words as the design wrote them", () => {
    const source = pageSource();
    for (const words of ["Needs you", "Who is on what", "Latest posts", "Schedule", "Handbook", "Parts of the hub", "Take it back", "Open the page", "All pages", "Copy that line"]) expect(source).toContain(words);
    for (const tab of ["Work", "Posts"]) expect(source).toMatch(new RegExp(`["'>]\\s*${tab}\\s*["'<]`));
  });

  it("takes what a key posts, and the line that stays after it, from the page's data", () => {
    const source = pageSource();
    for (const name of ["pressed", "takeBackPost", "agentNotePost", "replyPost"]) expect(source).toMatch(new RegExp(`\\b${name}\\(`));
    // One line under the heading "Needs you" says what the press did, and stays.
    expect(source).toMatch(/<p[^>]*className=["'{][^>]*\bsaid\b/);
    expect(source).toMatch(/role=["']status["']/);
    // Its words, and a post's title, are the data's. Typed again here they would drift.
    for (const words of ["Marked as done.", "Unblocked. What it was waiting for", "Sent to the team.", "Marked as submitted at", "s agent: ", "Accepted: ", "Rejected: ", "Passed: ", "Failed: ", "Ready to check", "Look for"]) expect(source).not.toContain(words);
    for (const words of ["Note for", "Reply to"]) expect(source).toContain(words);
  });

  it("never offers a key that cannot save: the keys are off, and one quiet line says why", () => {
    const source = pageSource();
    expect(source).toContain("CANNOT_SAVE");
    expect(source).toContain("writesOff");
    expect(source).toMatch(/\bdisabled\b/);
    expect(source).not.toContain("can\u2019t save");
    // Handing the post to an agent instead is a later step of the plan.
    expect(source).not.toContain("Copy for my agent");
  });

  it("asks who you are in place, in the header\u2019s second line", () => {
    const source = pageSource();
    expect(source).toContain("headerLine");
    // The person chosen has "you" at the end of their row.
    expect(source).toMatch(/["'>]\s*you\s*["'<]/);
  });

  it("says what is wrong in the design\u2019s words, with the reason under it", () => {
    const source = pageSource();
    for (const name of ["CANNOT_READ", "CONFIG_MISTAKE", "configError"]) expect(source).toContain(name);
    for (const old of ["has a problem", "Showing it as of", "can\u2019t be read"]) expect(source).not.toContain(old);
  });

  it("shows the schedule and the handbook the data hands it, and leads to the whole schedule", () => {
    const source = pageSource();
    expect(source).toContain("WHOLE_SCHEDULE");
    // Every item and every post are one click away: the items on the board page, the posts on a page of their own.
    for (const link of ["ALL_WORK", "ALL_POSTS"]) expect(source).toMatch(new RegExp(`href=\\{${link}\\.href\\}`));
    expect(exists("app/(hub)/posts/page.tsx")).toBe(true);
    // "All posts" stands under the latest posts as plainly as the other three links, with no press before it.
    // Without a post there is nothing to lead to, so there is no link.
    const latestPosts = read("components/home/Posts.tsx");
    expect(latestPosts).toMatch(/\{posts\.length > 0 && \(\s*<Link className="plain" href=\{ALL_POSTS\.href\}>\s*\{ALL_POSTS\.label\}\s*<\/Link>\s*\)\}/);
    // The second six that "Show older" opened are gone from this page: the older posts are on the page of all posts.
    for (const gone of ["Show older", "postsAfter"]) expect(source).not.toContain(gone);
    // Nothing folds the link away again: after the list, the part holds no block that opens.
    expect(latestPosts.slice(latestPosts.indexOf('id="feed"'))).not.toContain("<details");
    expect(latestPosts).toContain('id="feed"');
    // The styles that drew the opened second six went with it.
    for (const gone of ["#posts > details", "#feed:has("]) expect(read(STYLES)).not.toContain(gone);
    expect(read("app/(hub)/page.tsx")).not.toMatch(/older=\{/);
    expect(source).not.toContain("Whole schedule");
    for (const words of ["No schedule yet", "Nothing left on the schedule", "Not filled in yet"]) expect(source).not.toContain(words);
    // What a person's row and a post open to: every file, the tool, what the post was about.
    for (const field of ["files", "tool", "about"]) expect(source).toMatch(new RegExp(`\\b${field}\\b`));
  });

  it("leaves the older pages their header and tabs, and gives this one its own", () => {
    const layout = read("app/(hub)/layout.tsx");
    expect(layout).toContain("Header");
    expect(layout).toContain("BottomTabs");
    const asking = ["app/(hub)/layout.tsx", ...sourceFiles("components")].filter((file) => read(file).includes("isHomePath"));
    expect(asking.length).toBeGreaterThan(0);
  });

  it("knows who is on the device on the server, from a cookie the choice is saved in", () => {
    const server = `${read("app/(hub)/layout.tsx")}\n${read(PAGE)}`;
    expect(server).toContain("WHO_COOKIE");
    const who = read("components/useWho.ts");
    expect(who).toMatch(/document\.cookie/);
    // The cookie belongs to this hub alone: a board under a base path does not hand it to the site beside it.
    expect(who).toContain("APP_ROOT");
    expect(who).not.toMatch(/path=\/[;`"']/);
    // A value the browser holds can be anything; one that cannot be decoded is no choice, not a crash.
    expect(who).toMatch(/try\s*\{[^}]*decodeURIComponent/);
  });

  it("shows no key, no field and no list of names in a browser without scripts, and says why", () => {
    const styles = read(STYLES);
    const noScript = styles.slice(styles.indexOf("@media (scripting: none)"));
    // A key has a display of its own, so the rule has to win over it.
    expect(noScript).toMatch(/\.hub button, \.hub \.note \{ display: none !important; \}/);
    // Choosing a person needs a script: the header's line stays as words and does not open.
    expect(noScript).toMatch(/\.who-us summary \{[^}]*pointer-events: none/);
    expect(noScript).toMatch(/\.who-us \.rows[^{]*\{ display: none; \}/);
    // The sentence that says the board cannot save stands there too, for a reader without scripts.
    expect(read(`${PARTS}/Needs.tsx`)).toMatch(/<noscript>\s*<p className="meta">\{CANNOT_SAVE\}<\/p>\s*<\/noscript>/);
  });

  it("is plain to a screen reader where a script changes it", () => {
    // The line for a save that failed sits in a region that is always there, so its arrival is announced.
    // (The line that stays after a press is different: it takes the focus when it speaks.)
    const keys = read(`${PARTS}/Keys.tsx`);
    const notSaved = keys.slice(keys.indexOf("function NotSaved"), keys.indexOf("\n}\n", keys.indexOf("function NotSaved")));
    expect(notSaved).toMatch(/role=["']status["']/);
    expect(notSaved).not.toMatch(/\bhidden=/);
    // The big numerals carry a spoken label; a label needs a role to be read, also when the clock has stopped.
    const clock = read(`${PARTS}/Clock.tsx`);
    expect(clock).toMatch(/aria-label=\{clock\.label\}/);
    expect(clock).not.toMatch(/role=\{clock\.timer \? ["']timer["'] : undefined\}/);
  });

  it("runs on the board's own clock, so a local folder can show any moment", () => {
    const hub = read("lib/web/hub.ts");
    expect(hub).toContain("nowFrom");
    expect(hub).not.toMatch(/const now = Date\.now\(\);/);
  });
});

describe("the sample moments", () => {
  it("have one that fills the page: six people, long words, a path of 60 characters, five rows that need Ada", () => {
    expect(MOMENTS).toEqual(["empty", "connecting", "blocked", "last-hours", "submitted", "closed", "full"]);
    const moment = homeMoment("full");
    expect(moment.who).toBe("ada");
    expect(moment.team.people).toHaveLength(6);
    expect(Math.max(...moment.team.people.map((person: { name: string }) => person.name.split(" ")[0]?.length ?? 0))).toBeGreaterThanOrEqual(11);
    const pulses = moment.events.filter((event: { type: string }) => event.type === "pulse");
    expect(pulses).toHaveLength(6);
    expect(Math.max(...pulses.flatMap((event: { data: { files: string[] } }) => event.data.files.map((file) => file.length)))).toBe(60);
    const board = foldEvents(moment.events, moment.team, { now: moment.nowMs });
    const blocked = board.items.filter((item: { lane: string; owner: string }) => item.lane === "needs_human" && item.owner !== "ada");
    const questions = board.questions.filter((question: { status: string }) => question.status !== "settled");
    const decisions = board.decisions.filter((decision: { status: string }) => decision.status === "proposed");
    expect([blocked.length, questions.length, decisions.length]).toEqual([2, 2, 1]);
    expect(Math.max(...board.items.map((item: { title: string }) => item.title.length))).toBeGreaterThan(80);
    for (const name of MOMENTS.slice(0, 6)) expect(homeMoment(name).team.people).toHaveLength(3);
  });
});
