import { describe, expect, it } from "vitest";
import design from "../fixtures/home-design.json";
import { exists, read, rulesOf, sourceFiles, tidy, type Rule } from "./read-source";

// The home page itself: what can be pinned without a browser. Its data is tested in
// home.test.ts. Left to the look at 390 and 1440 px: the layout, the strip beside the
// list, every state with 3D off, with reduced motion and with JavaScript off.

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
    for (const name of ["homeClock", "homeNeeds", "homePeople", "homePosts"]) expect(page).toContain(name);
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
    for (const words of ["Needs you", "Who is on what", "Latest posts", "Schedule", "Handbook", "Parts of the hub", "Take it back", "Show older", "Open the page", "All pages", "Copy that line"]) expect(source).toContain(words);
    for (const tab of ["Work", "Posts"]) expect(source).toMatch(new RegExp(`["'>]\\s*${tab}\\s*["'<]`));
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
    expect(read("components/useWho.ts")).toMatch(/document\.cookie/);
  });

  it("runs on the board's own clock, so a local folder can show any moment", () => {
    const hub = read("lib/web/hub.ts");
    expect(hub).toContain("nowFrom");
    expect(hub).not.toMatch(/const now = Date\.now\(\);/);
  });
});
