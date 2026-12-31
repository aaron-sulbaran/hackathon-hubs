import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { describe, test } from "node:test";
import { fileURLToPath } from "node:url";

const TEST_DIR = dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = join(TEST_DIR, "..", "..", "..");
const OWNER_PROMPT_PATH = join(REPO_ROOT, "docs", "owner-prompt.md");
const SETUP_PATH = join(REPO_ROOT, "template", "scripts", "setup.mjs");
const HUB_PATH = join(REPO_ROOT, "template", "scripts", "hub.mjs");

function readOwnerPrompt() {
  return readFileSync(OWNER_PROMPT_PATH, "utf8");
}

function fenceContent(content) {
  const match = /```text[^\S\r\n]*\r?\n([\s\S]*?)```/.exec(content);
  assert.ok(match, "docs/owner-prompt.md should contain a ```text fence");
  return match[1];
}

function setupOptionFlags() {
  const source = readFileSync(SETUP_PATH, "utf8");
  const block = /const OPTIONS\s*=\s*\{([\s\S]*?)\n\};/.exec(source);
  assert.ok(block, "OPTIONS object should be found in template/scripts/setup.mjs");
  const flags = new Set();
  const keyPattern = /^\s*(?:"([^"]+)"|'([^']+)'|([A-Za-z][\w-]*))\s*:/gm;
  let match;
  while ((match = keyPattern.exec(block[1])) !== null) {
    flags.add(`--${match[1] ?? match[2] ?? match[3]}`);
  }
  flags.add("--no-setup");
  return flags;
}

function hubCommandNames() {
  const source = readFileSync(HUB_PATH, "utf8");
  const names = new Set();
  for (const match of source.matchAll(/COMMANDS\.([A-Za-z][\w-]*)/g)) names.add(match[1]);
  for (const match of source.matchAll(/COMMANDS\[['"]([^'"]+)['"]\]/g)) names.add(match[1]);
  return names;
}

describe("owner prompt", () => {
  test("exists and has exactly one text fence", () => {
    const content = readOwnerPrompt();
    const openings = content.match(/```text/g) ?? [];
    assert.equal(openings.length, 1, "docs/owner-prompt.md should have exactly one ```text fence");
    assert.ok(fenceContent(content).trim().length > 0, "the ```text fence should not be empty");
  });

  test("every flag inside the fence is a setup option or --no-setup", () => {
    const fence = fenceContent(readOwnerPrompt());
    const allowed = setupOptionFlags();
    const withoutVersionChecks = fence.replace(/\b(?:node|git)\s+--version\b/g, "");
    const mentioned = [...withoutVersionChecks.matchAll(/--[a-z][a-z-]*/g)].map((match) => match[0]);
    assert.ok(mentioned.length > 0, "the fence should mention setup flags");
    for (const flag of mentioned) {
      assert.ok(allowed.has(flag), `${flag} inside the fence is not a key of OPTIONS in template/scripts/setup.mjs and is not --no-setup`);
    }
  });

  test("every ./hub command inside the fence exists in hub.mjs", () => {
    const fence = fenceContent(readOwnerPrompt());
    const commands = hubCommandNames();
    const mentioned = [...fence.matchAll(/\.\/hub\s+([a-z][a-z-]*)/g)].map((match) => match[1]);
    assert.ok(mentioned.length > 0, "the fence should mention ./hub commands");
    for (const name of mentioned) {
      assert.ok(commands.has(name), `./hub ${name} inside the fence does not match COMMANDS.${name} or COMMANDS['${name}'] in template/scripts/hub.mjs`);
    }
  });

  test("the fence contains the required strings", () => {
    const fence = fenceContent(readOwnerPrompt());
    for (const required of ["--dry-run", "--yes", ".hub-owner.local", "node scripts/hub.mjs", "Run it for real?"]) {
      assert.ok(fence.includes(required), `the fence should contain ${required}`);
    }
  });

  test("the fence never contains forbidden strings or an email address", () => {
    const fence = fenceContent(readOwnerPrompt());
    assert.ok(!fence.includes("--print-link"), "the fence should not contain --print-link");
    assert.ok(!fence.includes("unlock?key="), "the fence should not contain an unlock?key= string");
    assert.doesNotMatch(fence, /[\w.]+@[\w.]+\.[a-z]{2,}/, "the fence should not contain an email-like token");
  });

  test("has no em dash or en dash anywhere in the file", () => {
    const content = readOwnerPrompt();
    assert.doesNotMatch(content, /[\u2014\u2013]/, "docs/owner-prompt.md should not contain an em dash or en dash");
  });

  test("has no semicolon outside code spans", () => {
    const content = readOwnerPrompt();
    const withoutFences = content.replace(/```[\s\S]*?```/g, "");
    const withoutCodeSpans = withoutFences.replace(/`[^`\n]*`/g, "");
    assert.ok(!withoutCodeSpans.includes(";"), "docs/owner-prompt.md should not contain a semicolon outside code spans");
  });
});
