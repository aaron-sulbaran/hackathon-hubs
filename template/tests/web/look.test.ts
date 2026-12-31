import { createHash } from "node:crypto";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { APP_ROOT, declared, read, rulesOf, sourceFiles, tidy } from "./read-source";

// The default look: its variables, and its two typefaces served from files in this repo.
// The values below were copied from the design session's stylesheet and its default look
// file by a script, not typed. A look changes colors, never the names.

/** The variables the design's stylesheet sets for the default look, with its values. */
const FROM_THE_STYLESHEET: Record<string, string> = {"--yellow":"#FFE600","--ink":"#141412","--casing":"#FBF6EA","--casing-edge":"#C9C2B0","--needs":"#FF9330","--pink":"#FF5CA6","--sky":"#00A3E8","--green":"#0FA958","--rubber":"#1F1F1D","--paper":"#F1EEE4","--live":"#FFE600","--raise":"#292926","--line":"#42423C","--quiet":"#BDB9AC","--field":"#131312","--field-line":"#77746A","--key":"#11110F","--unlit":"#45443C","--live-side":"#C7A500","--live-core":"#FFEE70","--live-glow":"rgb(255 214 0 / .5)","--fit":"1","--wrap":"none","--gutter":"48px","--s":"1"};

/** The default look's own six colors, as its look file gives them. */
const THE_SIX = {"ground":"#FFE600","body":"#FFFCF4","ink":"#F1EEE4","live":"#FFE600","base":"#23221F","hubGround":"#1F1F1D"};

/** What changes on a phone, 760 px and narrower. */
const ON_A_PHONE: Record<string, string> = { "--gutter": "18px", "--s": ".86", "--off": "50px" };

const lookRules = () => rulesOf(read("app/look.css"));

describe("the default look's variables", () => {
  it("are all there, under the design's names, with the design's values", () => {
    const base = declared(lookRules().filter((rule) => rule.selector === ".hub" && rule.inside.length === 0));
    const missing = Object.keys(FROM_THE_STYLESHEET).filter((name) => !(name in base));
    expect(missing).toEqual([]);
    for (const [name, value] of Object.entries(FROM_THE_STYLESHEET)) expect(`${name}: ${base[name]}`).toBe(`${name}: ${tidy(value)}`);
  });

  it("carry the look's own six colors: the page, the words, what is lit, and the strip's body and foot", () => {
    const base = declared(lookRules().filter((rule) => rule.selector === ".hub" && rule.inside.length === 0));
    expect(base["--rubber"]).toBe(tidy(THE_SIX.hubGround));
    expect(base["--paper"]).toBe(tidy(THE_SIX.ink));
    expect(base["--live"]).toBe(tidy(THE_SIX.live));
    expect(base["--body"]).toBe(tidy(THE_SIX.body));
    expect(base["--foot"]).toBe(tidy(THE_SIX.base));
    expect(base["--ground"]).toBe(tidy(THE_SIX.ground));
    // The line on the strip's body is mixed from the body: black into a light body, 30 percent.
    expect(base["--body-line"]).toBe(tidy(`color-mix(in oklab, #000000 30%, ${THE_SIX.body})`));
  });

  it("change on a phone exactly as the design says", () => {
    const phone = declared(lookRules().filter((rule) => rule.selector === ".hub" && rule.inside.some((at) => at.includes("max-width: 760px"))));
    for (const [name, value] of Object.entries(ON_A_PHONE)) expect(`${name}: ${phone[name]}`).toBe(`${name}: ${tidy(value)}`);
  });

  it("live on .hub and never on the page root, because the pages not yet rebuilt keep their own --ink there", () => {
    const rules = lookRules();
    expect(rules.length).toBeGreaterThan(0);
    for (const rule of rules) {
      const sets = Object.keys(rule.declarations).filter((name) => name.startsWith("--"));
      if (sets.length > 0) expect(rule.selector).toMatch(/^\.hub\b/);
    }
    const old = declared(rulesOf(read("app/globals.css")).filter((rule) => rule.selector === ":root" && rule.inside.length === 0));
    expect(old["--ink"]).toBe("#26345b");
    expect(old["--wash"]).toBe("#f3eee9");
  });

  it("set the text in the two typefaces, by the variables the font files are loaded under", () => {
    const hub = declared(lookRules().filter((rule) => rule.selector === ".hub" && rule.inside.length === 0));
    expect(hub["--face"]).toBe("var(--font-archivo)");
    expect(hub.font).toMatch(/^400 17px\/1\.5 var\(--font-archivo\), sans-serif$/);
    const phone = declared(lookRules().filter((rule) => rule.selector === ".hub" && rule.inside.some((at) => at.includes("max-width: 760px"))));
    expect(phone["font-size"]).toBe("16px");
    const code = declared(lookRules().filter((rule) => rule.selector === ".hub .code"));
    expect(code.font).toMatch(/^400 13px\/1\.5 var\(--font-martian-mono\), monospace$/);
  });

  it("are loaded by the root layout, so every page can use them", () => {
    expect(read("app/layout.tsx")).toMatch(/import\s+["']\.\/look\.css["']/);
  });
});

describe("the typefaces", () => {
  const FONTS: Record<string, { bytes: number; sha256: string }> = {
    "archivo-latin.woff2": { bytes: 90096, sha256: "4c98b9d490d1698ec95f2ff17a6c7d0e72691864c0c5d7bc2a2c161b45afe5ad" },
    "martian-mono-latin.woff2": { bytes: 10260, sha256: "52549e6737a38ab751f5f723747bbd92a05310c005e37e394bd09a9ea20e00e9" },
  };
  const fontDir = path.join(APP_ROOT, "app/fonts");
  const inFontDir = () => (existsSync(fontDir) ? readdirSync(fontDir).sort() : []);

  it("are two files in this repo, byte for byte the ones the design uses", () => {
    expect(inFontDir().filter((name) => name.endsWith(".woff2"))).toEqual(Object.keys(FONTS).sort());
    for (const [name, want] of Object.entries(FONTS)) {
      const bytes = readFileSync(path.join(fontDir, name));
      expect(bytes.length).toBe(want.bytes);
      expect(createHash("sha256").update(bytes).digest("hex")).toBe(want.sha256);
    }
  });

  it("ship with their license and both copyright notices, and no email address", () => {
    expect(inFontDir()).toContain("OFL.txt");
    const license = readFileSync(path.join(fontDir, "OFL.txt"), "utf8");
    expect(license).toContain("Copyright 2020 The Archivo Project Authors (https://github.com/Omnibus-Type/Archivo)");
    expect(license).toContain("Copyright 2020 The Martian Mono Project Authors (https://github.com/evilmartians/mono)");
    expect(license).toContain("SIL OPEN FONT LICENSE Version 1.1 - 26 February 2007");
    expect(license).toContain("PERMISSION & CONDITIONS");
    expect(license).not.toContain("@");
  });

  it("are loaded with next/font/local in the root layout, with the weights and widths the design sets", () => {
    const layout = read("app/layout.tsx");
    expect(layout).toMatch(/from\s+["']next\/font\/local["']/);
    expect(layout).toContain("./fonts/archivo-latin.woff2");
    expect(layout).toContain("./fonts/martian-mono-latin.woff2");
    expect(layout).toContain("--font-archivo");
    expect(layout).toContain("--font-martian-mono");
    // Archivo is one variable file: every weight from 100 to 900, every width from 62% to 125%.
    expect(layout).toMatch(/weight:\s*["']100 900["']/);
    expect(layout).toMatch(/font-stretch["'],\s*value:\s*["']62% 125%["']/);
    // Martian Mono is one cut: weight 400, width 75%.
    expect(layout).toMatch(/weight:\s*["']400["']/);
    expect(layout).toMatch(/font-stretch["'],\s*value:\s*["']75%["']/);
  });

  it("are never fetched: nothing in the source asks Google for a typeface", () => {
    const sources = [...sourceFiles("app"), ...sourceFiles("components"), ...sourceFiles("lib")];
    expect(sources.length).toBeGreaterThan(50);
    const asking = sources.filter((file) => /next\/font\/google|fonts\.googleapis\.com|fonts\.gstatic\.com/.test(read(file)));
    expect(asking).toEqual([]);
  });

  it("leave no trace of the two typefaces that were fetched before", () => {
    const sources = [...sourceFiles("app"), ...sourceFiles("components"), ...sourceFiles("lib")];
    const naming = sources.filter((file) => /--font-lexend|--font-doto|\bLexend\b|\bDoto\b/.test(read(file)));
    expect(naming).toEqual([]);
  });
});
