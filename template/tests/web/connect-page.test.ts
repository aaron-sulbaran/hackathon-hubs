import { describe, expect, it } from "vitest";
import design from "../fixtures/connect-design.json";
import { CONNECT_MOMENTS, homeMoment, MOMENTS } from "../fixtures/home-states.mjs";
import { exists, read, rulesOf, sourceFiles, tidy, type Rule } from "./read-source";

// The connect screen itself: what can be pinned without a browser. Its data is tested
// in connect.test.ts. Left to the look at 390 and 1440 px: that the start step fits one
// screen of 844 px; that the title's first line, the scene, and on a phone the top edge
// of the words stay where they are in every step; that the plug moves on Copy and with
// the post, and not when the page is opened later; and where the focus goes.

const PAGE = "app/(hub)/connect/page.tsx";
const STYLES = "app/(hub)/connect/connect.css";
const PARTS = "components/connect";
const DATA = "lib/web/connect.ts";

const partFiles = () => sourceFiles(PARTS).filter((file) => file.endsWith(".tsx"));
const pageSource = () => [PAGE, ...partFiles()].map((file) => (exists(file) ? read(file) : "")).join("\n");
const styles = () => (exists(STYLES) ? read(STYLES) : "");
/** The same source without its comments, which may well say in plain words what a line of code is for. */
const codeOnly = () => pageSource().replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");

/** One spelling for a selector: no quotes in brackets, no spaces around combinators. */
const sameSelector = (selector: string) => tidy(selector).replace(/["']/g, "").replace(/\s*([>~+])\s*/g, "$1");
const partsOf = (rule: Rule) => rule.selector.split(",").map(sameSelector);

describe("the connect screen's styles", () => {
  // tests/fixtures/connect-design.json holds the design session's rules for the connect
  // screen, copied by a script from its stylesheet, from the part of the flat strip's that
  // draws this scene, and from its final drawing, whose values count where they differ.
  // All are scoped to .hub.connect. Left out there, on purpose: the pictures, the 3D
  // canvas, and the sound key.
  const rules = () => rulesOf(styles());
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

  it("keep the one movement of the words, when a step's words come in", () => {
    const frames = rules().flatMap((rule) => rule.inside.filter((at) => at.startsWith("@keyframes")));
    for (const name of design.keyframes) expect(frames).toContain(`@keyframes ${name}`);
  });

  it("touch nothing outside this page: every rule starts at .hub.connect, or at the page that holds one", () => {
    const built = rules().filter(live);
    expect(built.length).toBeGreaterThan(80);
    expect(built.flatMap((rule) => partsOf(rule).filter((part) => !part.startsWith(".hub.connect") && !part.startsWith("html:has(.hub.connect)")))).toEqual([]);
  });

  it("put the look's ground behind the whole page, so no dark strip shows when a phone pulls it down", () => {
    const behind = rules().filter((rule) => live(rule) && partsOf(rule).includes("html:has(.hub.connect)"));
    expect(behind.some((rule) => "background" in rule.declarations || "background-color" in rule.declarations)).toBe(true);
    expect(pageSource()).toMatch(/themeColor/);
  });

  it("show the selected line on the dark box, and hide the lines at the bottom once connected", () => {
    const built = rules().filter(live);
    const selected = built.filter((rule) => partsOf(rule).some((part) => part.endsWith(".line code::selection")));
    expect(selected.map((rule) => rule.declarations.background)).toContain("#ffe600");
    const fine = built.filter((rule) => partsOf(rule).includes(".hub.connect[data-step=connected] .fine"));
    expect(fine.map((rule) => rule.declarations.display)).toContain("none");
  });

  it("move the plug with a style and nothing else, and not at all for someone who asked for less motion", () => {
    const built = rules().filter(live);
    const plug = built.filter((rule) => partsOf(rule).some((part) => part.endsWith(".flat-connect .plug")));
    expect(plug.some((rule) => "transition" in rule.declarations && rule.inside.length === 0)).toBe(true);
    expect(plug.some((rule) => rule.declarations.transform === "none" && partsOf(rule).some((part) => part.includes("[data-step=connected]")))).toBe(true);
    const calm = built.filter((rule) => rule.inside.includes("@media (prefers-reduced-motion: reduce)"));
    expect(calm.some((rule) => rule.declarations.transition === "none !important" && partsOf(rule).some((part) => part.includes(".flat-connect")))).toBe(true);
  });

  it("use none of the design's pictures and no 3D: the scene is drawn", () => {
    expect(exists(STYLES)).toBe(true);
    const css = styles();
    expect(css).not.toMatch(/url\(/);
    expect(css).not.toMatch(/\.webp|art\//);
    expect(css).not.toMatch(/\bcanvas\b|\bpicture\b/);
    const source = pageSource();
    expect(source).not.toMatch(/\.webp|<canvas|<picture|from\s+["']three["']|connect-scene|AudioContext/);
  });
});

describe("the ground behind the page", () => {
  it("is the look's own, in the two places that cannot read the look's variable", () => {
    const ground = /--ground: (#[0-9A-F]{6});/.exec(read("app/look.css"))?.[1];
    expect(ground).toBeDefined();
    expect(read(PAGE)).toContain(`themeColor: "${ground}"`);
    expect(read(STYLES)).toContain(`html:has(.hub.connect) { background: ${ground}; }`);
  });
});

describe("the connect screen's markup", () => {
  it("is a page of the hub, behind the same unlock check, built on the server from its data", () => {
    expect(exists(PAGE)).toBe(true);
    const page = read(PAGE);
    expect(page).not.toMatch(/^\s*["']use client["']/m);
    expect(page).toMatch(/from\s+["']@\/lib\/web\/connect["']/);
    expect(page).toMatch(/\bconnectView\(/);
    for (const name of ["WHO_COOKIE", "whoFrom", "COPIED_COOKIE", "getHub", "readable"]) expect(page).toContain(name);
    expect(page).toMatch(/import\s+["']\.\/connect\.css["']/);
    // The keys, the dark box and the mark's link wear the home page's styles.
    expect(page).toMatch(/import\s+["']\.\.\/home\.css["']/);
    expect(partFiles().length).toBeGreaterThan(0);
    // No route of its own outside the hub's layout, which is what checks the unlock cookie.
    expect(exists("app/connect/page.tsx")).toBe(false);
    expect(read("app/(hub)/layout.tsx")).toContain("sessionAllows");
  });

  it("brings its own header: the older pages' header and tabs stay away, as on the home page", () => {
    expect(read("components/OldChrome.tsx")).toContain("isConnectPath");
    const source = pageSource();
    expect(source).toMatch(/className=["'{][^>]*\btop\b/);
    expect(source).toMatch(/className=["'{][^>]*\bwho-us\b/);
    // The mark, drawn in place so the look can color it, in the one file that holds the mark everywhere.
    expect(source).toMatch(/<MarkOnGround \/>/);
    const mark = read("components/home/Mark.tsx");
    for (const shape of [
      'viewBox="0 0 64 64"',
      "M11 5.5h42a3 3 0 0 1 3 3v35a3 3 0 0 1-3 3h-42a3 3 0 0 1-3-3v-35a3 3 0 0 1 3-3zM4 49.5h56a3 3 0 0 1 3 3v2.5a3 3 0 0 1-3 3h-56a3 3 0 0 1-3-3v-2.5a3 3 0 0 1 3-3z",
      "M20.2 12h5.4v15.5h-5.4zM38.4 15.3h5.4v12.2h-5.4zM27.2 32h9.6v4a4.8 4.8 0 0 1-9.6 0z",
    ]) {
      expect(mark).toContain(shape);
    }
  });

  it("says in the header who the person is, with the team behind it to change that, as the home page does", () => {
    const source = pageSource();
    // The line names the person: with the wrong name chosen their agent connects as somebody else.
    expect(source).toMatch(/<details/);
    expect(source).toMatch(/<summary/);
    expect(source).toMatch(/className=["'{][^>]*\brows\b/);
    expect(source).toMatch(/\.as\b/);
    expect(source).toMatch(/\.people\b/);
    // The person chosen has "you" at the end of their row, and a choice is saved the way the home page saves it.
    expect(source).toMatch(/["'>]\s*you\s*["'<]/);
    expect(source).toMatch(/\buseHub\b|\buseWho\b|\bsaveWhoCookie\b/);
  });

  it("holds every step in the HTML, so the step can change without a fetch and nothing waits for a script", () => {
    const source = pageSource();
    expect(source).toMatch(/className=["'{][^>]*\bhub\b[^>]*\bconnect\b/);
    expect(source).toMatch(/data-step=/);
    for (const name of ["stage", "start-step", "waiting-step", "done-step", "line", "slip", "fine", "trouble", "hole", "words", "big", "sorry", "receipt"]) expect(source).toMatch(new RegExp(`className=["'{][^>]*\\b${name}\\b`));
    // The title can take the focus, and says politely when it changes: that is how the post's arrival is heard.
    expect(source).toMatch(/<h1[^>]*tabIndex=\{-1\}/);
    expect(source).toMatch(/<h1[^>]*aria-live=["']polite["']/);
    // What the page says after a press is a status, not a step: the refused clipboard, and the line under the team's key.
    expect(source).toMatch(/role=["']status["']/);
    expect(source).not.toMatch(/ssr:\s*false/);
    expect(source).not.toMatch(/useHydrated/);
  });

  it("draws the flat scene with the design's own shapes, and the person's name on the flag", () => {
    const source = pageSource();
    for (const shape of [
      'viewBox="0 0 760 520"',
      "M168 296V216a76 76 0 0 1 148 0v80",
      "M228 220v26h-15a13 13 0 0 1 0-26z",
      "M242 150C242 40 286 34 330 70c40 36 90 50 160 50h700",
      "M200 184l24-36h36l24 36v100a16 16 0 0 1-16 16h-52a16 16 0 0 1-16-16z",
    ]) {
      expect(source).toContain(shape);
    }
    for (const name of ["flat-connect", "under", "side", "plate", "rocker", "lamp", "face", "slots", "plug", "cord", "flag", "body", "shade"]) expect(source).toMatch(new RegExp(`className=["'{][^>]*\\b${name}\\b`));
    expect(source).toMatch(/<text\b/);
    // A long name stays on the flag: it is at most so wide, and the name is written smaller.
    expect(source).toContain("flagWidth");
    expect(source).toContain("flagNameSize");
    expect(source).toContain("--name");
    expect(source).toContain("--cable");
    // A chalk cable is drawn a shade darker on the flat strip, as on the home page.
    expect(source).toContain("#D9D3C4");
    // A picture of the words beside it: a screen reader skips it.
    expect(source).toMatch(/aria-hidden/);
  });

  it("says nothing the data did not hand it: no sentence is typed again here", () => {
    const source = codeOnly();
    expect(partFiles().length).toBeGreaterThan(0);
    for (const words of [
      "Connect your agent.",
      "You\u2019re connected",
      "Copy the line",
      "Paste it into",
      "Copied.",
      "Waiting for your agent",
      "Clones the hub",
      "Checks your computer",
      "Posts that it is here",
      "Still nothing",
      "tells you when it is done",
      "Open the hub",
      "can see it too",
      " are next",
      " is next",
      "Copy the message for your team",
      "Didn\u2019t work",
      "GitHub invite",
      "runs in the cloud",
      "this page",
      "within a minute",
      "send that in private",
      "Who are you?",
      "It asks who you are",
      "know its GitHub repo",
      "Whoever set it up",
      "./hub setup",
      "reach your clipboard",
      "Set me up on our hub",
    ]) {
      expect(source).not.toContain(words);
    }
    // The line and the team's message are made in one place, and the data layer is the one that asks for them.
    expect(source).not.toMatch(/lib\/hub\/message/);
    expect(read(DATA)).toMatch(/from\s+["']@?[./\w]*\/hub\/message\.mjs["']/);
    // Each of the four kinds of page comes from the data: for a person, nobody chosen, no repo, the hub unreadable.
    for (const field of ["kind", "missing", "plain"]) expect(source).toMatch(new RegExp(`\\.${field}\\b`));
    // With nobody chosen the names need a script. Without one the page shows the line that names nobody.
    expect(source).toMatch(/<noscript/);
    // Not in the product: the sample sentence and the sound key.
    expect(source).not.toMatch(/Sample\.|Sound:/);
  });

  it("copies the line, remembers the press on this device for a day, and shows the line selected when the browser refuses", () => {
    const source = pageSource();
    expect(source).toMatch(/navigator\.clipboard\.writeText/);
    expect(source).toMatch(/\brefused\b/);
    expect(source).toMatch(/getSelection|selectNodeContents|\.select\(/);
    // Copying the line by hand inside the box counts as Copy.
    expect(source).toMatch(/onCopy|["']copy["']/);
    // The press is saved in the cookie the server reads, under the hub's own path, with the value the data made.
    expect(source).toContain("COPIED_COOKIE");
    expect(source).toMatch(/document\.cookie/);
    expect(source).toContain("APP_ROOT");
    expect(source).toMatch(/SameSite=Lax/);
    expect(source).toMatch(/86400|24 \* 60 \* 60/);
    expect(source).toMatch(/\.copied\b/);
    // The time in it is the board's, which the data put into that value: never this browser's own clock.
    expect(codeOnly()).not.toMatch(/Date\.now\(\)/);
    // After Copy the focus goes to the key that copies again.
    expect(source).toMatch(/\.focus\(/);
  });

  it("makes the links in the lines at the bottom from the parts the data hands it", () => {
    const source = pageSource();
    expect(source).toMatch(/\.fine\b/);
    expect(source).toMatch(/href=\{[^}]*\.href[^}]*\}/);
    expect(codeOnly()).not.toMatch(/github\.com/);
  });

  it("copies for the team its message, never the person's own line", () => {
    const source = pageSource();
    expect(source).toMatch(/team\??\.message/);
    expect(source).toMatch(/team\??\.key/);
    // What stands under the key afterwards stays there: that the board's link is not in the message.
    expect(source).toMatch(/team\??\.copied/);
    expect(source).toMatch(/team\??\.refused/);
  });
});

describe("the sample moments for the connect screen", () => {
  it("have one where only the person who set the hub up is connected", () => {
    expect(CONNECT_MOMENTS).toEqual(["first-in"]);
    expect(MOMENTS).not.toContain("first-in");
    const moment = homeMoment("first-in");
    // Her agent's one post is the one the tool really writes as the last step of connecting.
    const posts = moment.events.filter((event: { agent?: string }) => event.agent === "claude-code");
    expect(posts.map((event: { by: string; type: string; title: string }) => [event.by, event.type, event.title])).toEqual([["ada", "item.done", "Onboarding done: ada on claude-code (LOCAL)"]]);
    expect(moment.team.people).toHaveLength(3);
  });
});

describe("what the connect screen does not leave to others", () => {
  it("asks the unlock check itself, waits for its answer, and refuses before it loads the hub", () => {
    const page = read(PAGE);
    // The check answers with a promise. Tested without waiting, a promise always counts as yes.
    expect(page).not.toMatch(/!sessionAllows\(/);
    // Once for the tab's title, once for the page: a layout's check does not stop a page from rendering.
    expect(page.match(/!\(await sessionAllows\(/g) ?? []).toHaveLength(2);
    const body = page.slice(page.indexOf("export default"));
    expect(body.indexOf("notFound()")).toBeGreaterThan(-1);
    expect(body.indexOf("notFound()")).toBeLessThan(body.indexOf("getHub()"));
  });

  it("writes the cookie for a copy like the cookie for a name: the value encoded", () => {
    expect(read(`${PARTS}/ConnectScreen.tsx`)).toMatch(/\$\{COPIED_COOKIE\}=\$\{encodeURIComponent\(/);
  });

  it("lets the data say whether a copy by hand took the whole line", () => {
    expect(read(`${PARTS}/ConnectScreen.tsx`)).toContain("copiesTheWholeLine(");
  });
});
