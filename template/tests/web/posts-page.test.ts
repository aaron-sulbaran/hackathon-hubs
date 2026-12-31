import { describe, expect, it } from "vitest";
import design from "../fixtures/posts-design.json";
import { exists, read, rulesOf, sourceFiles, tidy, type Rule } from "./read-source";

// The page of all posts itself, /posts: what can be pinned without a browser. Its data is
// tested in posts.test.ts. Left to the look at 390 and 1440 px: the two columns, the one
// line of names over the posts on a phone, the lit tab, and every state with JavaScript off.

const PAGE = "app/(hub)/posts/page.tsx";
const STYLES = "app/(hub)/deep.css";
const PARTS = "components/posts";
const BAR = "components/home/Bar.tsx";

const partFiles = () => sourceFiles(PARTS).filter((file) => file.endsWith(".tsx"));
const ownFiles = () => [PAGE, ...partFiles()].map((file) => (exists(file) ? read(file) : ""));
/** The route and the page's own parts. The row of a post and the header are the home page's and are not in here. */
const pageSource = () => ownFiles().join("\n");
const styles = () => (exists(STYLES) ? read(STYLES) : "");
/** The same source without its comments, which may well say in plain words what a line of code is for. */
const codeOnly = () => pageSource().replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");

/** One spelling for a selector: no quotes in brackets, no spaces around combinators. */
const sameSelector = (selector: string) => tidy(selector).replace(/["']/g, "").replace(/\s*([>~+])\s*/g, "$1");
const partsOf = (rule: Rule) => rule.selector.split(",").map(sameSelector);

describe("the styles of the page of all posts", () => {
  // tests/fixtures/posts-design.json holds the design session's rules for this page, copied by
  // a script from the stylesheet its deeper pages share. All are scoped to .hub.deep. Left out
  // there, on purpose: what only the other deeper pages use. Those rules come with their pages.
  const rules = () => rulesOf(styles());

  it("carry every rule of the design that the page uses, value for value, at the same widths", () => {
    const built = rules();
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

  it("touch nothing outside the deeper pages: every rule starts at .hub.deep", () => {
    const built = rules();
    expect(built.length).toBeGreaterThanOrEqual(design.rules.length);
    expect(built.flatMap((rule) => partsOf(rule).filter((part) => !part.startsWith(".hub.deep")))).toEqual([]);
  });

  it("use no picture: the outlets beside the names are drawn", () => {
    expect(exists(STYLES)).toBe(true);
    expect(styles()).not.toMatch(/url\(/);
    expect(codeOnly()).not.toMatch(/\.webp|\.png|<img\b/);
  });
});

describe("the markup of the page of all posts", () => {
  it("is a page of the hub, built on the server from its data, in the dress of the deeper pages", () => {
    expect(exists(PAGE)).toBe(true);
    const page = read(PAGE);
    expect(page).not.toMatch(/^\s*["']use client["']/m);
    expect(page).toMatch(/from\s+["']@\/lib\/web\/posts-page["']/);
    expect(page).toMatch(/\bpostsPage\(/);
    // The address says whose posts and from where. Next hands it over as a promise.
    expect(page).toMatch(/await\s+(?:\w+\.)?searchParams\b/);
    for (const name of ["WHO_COOKIE", "whoFrom", "getHub"]) expect(page).toContain(name);
    // The home page's styles first, then what the deeper pages add to them.
    expect(page).toMatch(/import\s+["']\.\.\/home\.css["']/);
    expect(page).toMatch(/import\s+["']\.\.\/deep\.css["']/);
    expect(page.indexOf("../home.css")).toBeLessThan(page.indexOf("../deep.css"));
    expect(pageSource()).toMatch(/className=["'{][^>]*\bhub flat deep\b/);
    expect(partFiles().length).toBeGreaterThan(0);
    // No route of its own outside the hub's layout, which is what checks the unlock cookie.
    expect(exists("app/posts/page.tsx")).toBe(false);
  });

  it("asks the unlock check itself, waits for its answer, and refuses before it loads the hub", () => {
    expect(exists(PAGE)).toBe(true);
    const page = read(PAGE);
    // The check answers with a promise. Tested without waiting, a promise always counts as yes.
    expect(page).not.toMatch(/!sessionAllows\(/);
    // Once for the tab's title, once for the page: a layout's check does not stop a page from rendering.
    expect(page.match(/!\(await sessionAllows\(/g) ?? []).toHaveLength(2);
    const body = page.slice(page.indexOf("export default"));
    expect(body.indexOf("notFound()")).toBeGreaterThan(-1);
    expect(body.indexOf("notFound()")).toBeLessThan(body.indexOf("getHub()"));
  });

  it("names the page and the event in the browser\u2019s tab, and colors the browser\u2019s bars like the home page", () => {
    expect(exists(PAGE)).toBe(true);
    const page = read(PAGE);
    expect(page).toMatch(/export async function generateMetadata\b/);
    // "All posts, Sample Hackathon" and "Ada\u2019s posts, Sample Hackathon": the title is the data\u2019s.
    expect(page).toMatch(/`\$\{[^`}]*\btitle\}, \$\{[^`}]*config\.event\.name\}`/);
    const rubber = /--rubber: (#[0-9A-F]{6});/.exec(read("app/look.css"))?.[1];
    expect(rubber).toBeDefined();
    expect(page).toContain(`themeColor: "${rubber}"`);
  });

  it("brings the home page\u2019s header and tabs with the tab \u201cPosts\u201d lit, and keeps the older pages\u2019 header away", () => {
    const source = pageSource();
    expect(source).toMatch(/<Bar\b/);
    expect(source).toMatch(/<Tabs\b/);
    // Lit in the header and in the tabs at the foot of a phone.
    expect(source.match(/\blit=["']posts["']/g) ?? []).toHaveLength(2);
    expect(read("components/OldChrome.tsx")).toContain("isPostsPath");
    const bar = read(BAR);
    expect(bar).toMatch(/\blit\b/);
    expect(bar).toMatch(/aria-current=/);
    expect(bar).toMatch(/["']page["']/);
    // From a deeper page the five parts lead back to the home page. A hub under a base path keeps its path:
    // through Link, or through withBasePath on a plain link.
    expect(bar).toMatch(/[`"']\/#/);
    expect(bar).toMatch(/from\s+["']next\/link["']|\bwithBasePath\(/);
    expect(bar).not.toMatch(/<a\s[^>]*href=\{(?![^}]*withBasePath)[^}]*\/#/);
    // On the home page they stay what they are: links to its own parts, and none of them lit.
    expect(bar).toMatch(/["'`]#/);
    expect(read("app/(hub)/page.tsx")).not.toMatch(/\blit=/);
  });

  it("counts what needs the person as the home page counts it", () => {
    const source = pageSource();
    expect(source).toMatch(/\bpageInput\(/);
    expect(source).toMatch(/\bhomeNeeds\(/);
    expect(source).toContain("headerLine");
  });

  it("says nothing the data did not hand it: no word of the page is typed again here", () => {
    const source = codeOnly();
    expect(partFiles().length).toBeGreaterThan(0);
    for (const words of ["All posts", "Whose posts", "Show older", "Back to the newest", "\u2019s posts", "Nothing from", "posts yet", "The last one", "1 post"]) expect(source).not.toContain(words);
    expect(source).not.toMatch(/["'>]\s*Everyone\s*["'<]/);
    // The title, the list of names, the days, the sentence of an empty list, and the two links: each from the data.
    expect(source).toMatch(/<h1[^>]*>\s*\{[^}]*\btitle\}\s*<\/h1>/);
    for (const field of ["heading", "entries", "small", "chosen", "days", "nothing", "newest", "older", "label"]) expect(source).toMatch(new RegExp(`\\b${field}\\b`));
    for (const name of ["grid", "right", "whose", "main", "day", "rows", "none"]) expect(source).toMatch(new RegExp(`className=["'{][^>]*\\b${name}\\b`));
  });

  it("shows each post with the home page\u2019s own row, so a post reads and opens the same on both pages", () => {
    const source = pageSource();
    expect(read("components/home/Posts.tsx")).toMatch(/export function PostRow\b/);
    expect(source).toMatch(/<PostRow\b/);
    // The row, what it opens to and the reply under it are written once, in the home page\u2019s part.
    expect(codeOnly()).not.toMatch(/<details|<summary|\bNoteForm\b/);
  });

  it("leads to the older posts, back to the newest and to each person\u2019s posts with links, so the page needs no script", () => {
    const source = pageSource();
    expect(partFiles().length).toBeGreaterThan(0);
    expect(source).toMatch(/href=\{[^}]*\bolder\b[^}]*\}/);
    expect(source).toMatch(/href=\{[^}]*\bnewest\b[^}]*\}/);
    // Three kinds of link, each with the address the data made: the older ones, the way back, a name.
    expect((source.match(/href=\{[^}]*\.href\}/g) ?? []).length).toBeGreaterThanOrEqual(3);
    // A hub under a base path keeps its path: through Link, or through withBasePath on a plain link.
    expect(source).toMatch(/from\s+["']next\/link["']|\bwithBasePath\(/);
    expect(codeOnly()).not.toMatch(/<a\s[^>]*href=\{(?![^}]*withBasePath)/);
    // Nothing of the page\u2019s own runs in the browser.
    for (const file of ownFiles()) expect(file).not.toMatch(/^\s*["']use client["']/m);
    expect(codeOnly()).not.toMatch(/\bonClick\b|\buseState\b|\buseEffect\b|\buseRouter\b/);
  });

  it("puts the way back over the posts and the link to the older ones under them", () => {
    const olderLink = /href=\{[^}]*\bolder\b[^}]*\}/;
    const list = ownFiles().find((file) => olderLink.test(file)) ?? "";
    const newestAt = list.search(/href=\{[^}]*\bnewest\b[^}]*\}/);
    const olderAt = list.search(olderLink);
    expect(newestAt).toBeGreaterThan(-1);
    expect(olderAt).toBeGreaterThan(newestAt);
    expect(list.slice(newestAt, olderAt)).toMatch(/\bdays\b/);
  });

  it("marks the chosen name for a screen reader, and draws each outlet with the design\u2019s own shapes", () => {
    const source = pageSource();
    expect(source).toMatch(/aria-current=\{[^}]*\bchosen\b[^}]*\}/);
    expect(source).toMatch(/aria-labelledby=/);
    for (const shape of [
      'viewBox="0 0 60 60"',
      "M9 48V31a15 15 0 0 1 30 0v17",
      "M24 22V13C24 3 34 3 40 9S50 19 60 19",
      "M14.5 29l5.5-8h8l5.5 8v18a4 4 0 0 1-4 4h-11a4 4 0 0 1-4-4z",
      "M13 21v21",
      "M24 21v21",
      "M35 21v21",
    ]) {
      expect(source).toContain(shape);
    }
    for (const name of ["part", "side", "body", "face", "cord", "plug", "shade", "three"]) expect(source).toMatch(new RegExp(`className=["'{][^>]*\\b${name}\\b`));
    // A picture of the name beside it: a screen reader skips it.
    expect(source).toMatch(/aria-hidden/);
    // The plug has the person\u2019s cable color, and everyone\u2019s outlet the first three. None of them is typed again here.
    expect(source).toContain("--cable");
    expect(source).toContain("CABLES");
    expect(codeOnly()).not.toMatch(/#FF5CA6|#00A3E8|#0FA958|#FBF7EC|#D9D3C4/i);
    // A chalk cable is drawn a shade darker on the light outlet, as on the home page: one place says which shade.
    expect(read("components/home/FlatOutlet.tsx")).toMatch(/export function cableColor\b/);
    expect(source).toMatch(/\bcableColor\(/);
  });

  it("says what is wrong in the home page\u2019s words: a hub that cannot be read, a board that cannot save, a browser without scripts", () => {
    const source = pageSource();
    for (const name of ["CANNOT_READ", "CANNOT_SAVE", "writesOff"]) expect(source).toContain(name);
    // The reason stands under the sentence, as on the home page.
    expect(source).toMatch(/className=["'{][^>]*\bwrong\b/);
    expect(source).toMatch(/<small>\s*\{[^}]*\berror\b[^}]*\}\s*<\/small>/);
    expect(source).toMatch(/className=["'{][^>]*\bmeta cannot\b/);
    // Without scripts nothing can be posted either. The page says so at the same spot, in the same sentence, as the home page does.
    expect(source).toMatch(/<noscript>\s*<p className="meta cannot">\{CANNOT_SAVE\}<\/p>\s*<\/noscript>/);
    for (const words of ["can\u2019t be read", "can\u2019t save"]) expect(source).not.toContain(words);
  });
});
