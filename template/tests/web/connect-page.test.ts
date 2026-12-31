import { describe, expect, it } from "vitest";
import design from "../fixtures/connect-design.json";
import { CONNECT_MOMENTS, homeMoment, MOMENTS } from "../fixtures/home-states.mjs";
import { exists, read, rulesOf, sourceFiles, tidy, type Rule } from "./read-source";

// The connect screen itself: what can be pinned without a browser. Its data is tested
// in connect.test.ts. Left to the look at 390 and 1440 px: that the start step fits one
// screen of 844 px, that the box, the key and the title's first line stay where they
// are when the step changes, and that the plug moves when the real post arrives.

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
  // screen, copied by a script from its stylesheet and from the part of the flat strip's
  // that draws this scene, and scoped to .hub.connect. Left out there, on purpose: the
  // pictures, the 3D canvas, and the sound key with the sample sentence beside it.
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

  it("touch nothing outside this page: every rule starts at .hub.connect", () => {
    const built = rules().filter(live);
    expect(built.length).toBeGreaterThan(60);
    expect(built.flatMap((rule) => partsOf(rule).filter((part) => !part.startsWith(".hub.connect")))).toEqual([]);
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

describe("the connect screen's markup", () => {
  it("is a page of the hub, behind the same unlock check, built on the server from its data", () => {
    expect(exists(PAGE)).toBe(true);
    const page = read(PAGE);
    expect(page).not.toMatch(/^\s*["']use client["']/m);
    expect(page).toMatch(/from\s+["']@\/lib\/web\/connect["']/);
    expect(page).toMatch(/\bconnectView\(/);
    for (const name of ["WHO_COOKIE", "whoFrom", "COPIED_COOKIE", "getHub"]) expect(page).toContain(name);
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
    // The mark, drawn in place so the look can color it.
    for (const shape of [
      'viewBox="0 0 64 64"',
      "M11 5.5h42a3 3 0 0 1 3 3v35a3 3 0 0 1-3 3h-42a3 3 0 0 1-3-3v-35a3 3 0 0 1 3-3zM4 49.5h56a3 3 0 0 1 3 3v2.5a3 3 0 0 1-3 3h-56a3 3 0 0 1-3-3v-2.5a3 3 0 0 1 3-3z",
      "M20.2 12h5.4v15.5h-5.4zM38.4 15.3h5.4v12.2h-5.4zM27.2 32h9.6v4a4.8 4.8 0 0 1-9.6 0z",
    ]) {
      expect(source).toContain(shape);
    }
  });

  it("holds every step in the HTML, so the step can change without a fetch and nothing waits for a script", () => {
    const source = pageSource();
    expect(source).toMatch(/className=["'{][^>]*\bhub\b[^>]*\bconnect\b/);
    expect(source).toMatch(/data-step=/);
    for (const name of ["stage", "start-step", "waiting-step", "done-step", "line", "slip", "fine", "trouble", "hole", "words"]) expect(source).toMatch(new RegExp(`className=["'{][^>]*\\b${name}\\b`));
    expect(source).toMatch(/<h1[^>]*tabIndex=\{-1\}/);
    expect(source).toMatch(/aria-live=["']polite["']/);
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
    expect(source).toContain("flagWidth");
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
      "reach your clipboard",
      "Set me up on our hub",
    ]) {
      expect(source).not.toContain(words);
    }
    // The line and the team's message are made in one place, and the data layer is the one that asks for them.
    expect(source).not.toMatch(/lib\/hub\/message/);
    expect(read(DATA)).toMatch(/from\s+["']@?[./\w]*\/hub\/message\.mjs["']/);
    // Not in the product: the sample sentence and the sound key.
    expect(source).not.toMatch(/Sample\.|Sound:/);
  });

  it("copies the line, remembers the press on this device, and shows the line selected when the browser refuses", () => {
    const source = pageSource();
    expect(source).toMatch(/navigator\.clipboard\.writeText/);
    expect(source).toMatch(/\brefused\b/);
    expect(source).toMatch(/getSelection|selectNodeContents|\.select\(/);
    // The press is saved in the cookie the server reads, under the hub's own path, with the value the data made.
    expect(source).toContain("COPIED_COOKIE");
    expect(source).toMatch(/document\.cookie/);
    expect(source).toContain("APP_ROOT");
    expect(source).toMatch(/SameSite=Lax/);
    expect(source).toMatch(/\.copied\b/);
    // The time in it is the board's, which the data put into that value: never this browser's own clock.
    expect(codeOnly()).not.toMatch(/Date\.now\(\)/);
  });

  it("makes the invite in the trouble line a link to the hub's repo", () => {
    const source = pageSource();
    expect(source).toMatch(/\btrouble\b/);
    expect(source).toMatch(/href=\{[^}]*link\.href[^}]*\}/);
    expect(codeOnly()).not.toMatch(/github\.com/);
  });

  it("copies for the team its message, never the person's own line", () => {
    const source = pageSource();
    expect(source).toMatch(/team\??\.message/);
    expect(source).toMatch(/team\??\.key/);
  });
});

describe("the sample moments for the connect screen", () => {
  it("have one where only the person who set the hub up is connected", () => {
    expect(CONNECT_MOMENTS).toEqual(["first-in"]);
    expect(MOMENTS).not.toContain("first-in");
    const moment = homeMoment("first-in");
    const posts = moment.events.filter((event: { agent?: string }) => event.agent === "claude-code");
    expect(posts.map((event: { by: string; title: string }) => [event.by, event.title])).toEqual([["ada", "Connected, on Claude Code."]]);
    expect(moment.team.people).toHaveLength(3);
  });
});
