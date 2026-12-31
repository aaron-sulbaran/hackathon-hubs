import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";

// Reads this app's own source for the tests that pin what a stylesheet holds
// and what a file may import. Not a test file itself.

export const APP_ROOT = path.resolve(import.meta.dirname, "../..");

export const read = (file: string) => readFileSync(path.join(APP_ROOT, file), "utf8");

export const exists = (file: string) => existsSync(path.join(APP_ROOT, file));

/** Every source file under a folder of the app, as paths from the app's root. */
export function sourceFiles(dir: string): string[] {
  const full = path.join(APP_ROOT, dir);
  if (!existsSync(full)) return [];
  return readdirSync(full).flatMap((name) => {
    const relative = path.join(dir, name);
    if (statSync(path.join(APP_ROOT, relative)).isDirectory()) return name === "node_modules" || name === ".next" ? [] : sourceFiles(relative);
    return /\.(ts|tsx|mjs|css)$/.test(name) ? [relative] : [];
  });
}

export interface Rule {
  selector: string;
  /** The at-rules around it, outermost first; empty at the top level. */
  inside: string[];
  declarations: Record<string, string>;
}

/** One spelling for a value: single spaces, lower case, ".5" for "0.5". */
export const tidy = (value: string) => value.replace(/\s+/g, " ").trim().toLowerCase().replace(/(^|[^0-9])0\./g, "$1.");

/** Every rule in a stylesheet with its declarations. Enough CSS for these files: no rule nested inside a rule. */
export function rulesOf(css: string): Rule[] {
  const text = css.replace(/\/\*[\s\S]*?\*\//g, "");
  const rules: Rule[] = [];
  const inside: string[] = [];
  let prelude = "";
  for (let index = 0; index < text.length; index += 1) {
    const char = text[index]!;
    if (char === "{") {
      const head = prelude.trim();
      prelude = "";
      if (head.startsWith("@") && !head.startsWith("@font-face")) {
        inside.push(tidy(head));
        continue;
      }
      const end = text.indexOf("}", index);
      const declarations: Record<string, string> = {};
      for (const part of text.slice(index + 1, end).split(";")) {
        const colon = part.indexOf(":");
        if (colon > 0) declarations[part.slice(0, colon).trim()] = tidy(part.slice(colon + 1));
      }
      rules.push({ selector: tidy(head), inside: [...inside], declarations });
      index = end;
    } else if (char === "}") {
      inside.pop();
      prelude = "";
    } else if (char === ";") {
      // The end of a statement such as @import, or of a declaration inside an at-rule that holds no rules.
      prelude = "";
    } else {
      prelude += char;
    }
  }
  return rules;
}

/** The declarations of several rules as one, later ones winning. */
export const declared = (rules: Rule[]) => Object.assign({}, ...rules.map((rule) => rule.declarations)) as Record<string, string>;
