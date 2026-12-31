import assert from "node:assert/strict";
import { test } from "node:test";

import { teammateLines } from "../../scripts/setup/pure.mjs";

const PEOPLE = [
  { id: "ada", name: "Ada Lovelace", github: "ada-gh", emails: ["ada.secret@example.com"] },
  { id: "grace", name: "Grace Hopper", github: "grace-gh", emails: ["grace.secret@example.com"] },
  { id: "linus", name: "Linus Example", github: "", emails: ["linus.secret@example.com"] },
  { id: "alan", name: "Alan Turing", github: "alan-gh", emails: [] },
];

function baseArgs(overrides = {}) {
  return {
    repo: "ada-gh/winter-hub",
    branch: "setup-branch",
    eventName: "Winter Build",
    people: PEOPLE,
    ownerId: "ada",
    ...overrides,
  };
}

test("one block per non-owner in team.json order, and the owner gets none", () => {
  const blocks = teammateLines(baseArgs());
  assert.deepEqual(blocks.map((block) => block.id), ["grace", "linus", "alan"]);
  assert.deepEqual(blocks.map((block) => block.name), ["Grace Hopper", "Linus Example", "Alan Turing"]);
  assert.deepEqual(blocks.map((block) => block.github), ["grace-gh", "", "alan-gh"]);
  assert.ok(!blocks.some((block) => block.id === "ada"));
  for (const block of blocks) {
    assert.deepEqual(Object.keys(block).sort(), ["github", "id", "name", "text"]);
    assert.equal(typeof block.text, "string");
  }
});

test("exact line text for a person with a GitHub username", () => {
  const blocks = teammateLines(baseArgs());
  const grace = blocks.find((block) => block.id === "grace");
  assert.equal(grace.name, "Grace Hopper");
  assert.equal(grace.github, "grace-gh");
  const expected = [
    "For Grace Hopper (@grace-gh):",
    "1. Accept the invite to ada-gh/winter-hub: https://github.com/ada-gh/winter-hub/invitations",
    "2. Paste this into your coding agent: Set me up on the Winter Build hub as grace. Follow https://github.com/ada-gh/winter-hub/blob/setup-branch/docs/agent-prompt.md",
    "   On Windows without a POSIX shell, your agent runs node scripts/hub.mjs wherever the prompt says ./hub.",
    "3. Open the board with the unlock link the owner sends you privately, then tap your name.",
  ].join("\n");
  assert.equal(grace.text, expected);
  const lines = grace.text.split("\n");
  assert.equal(lines.length, 5);
  assert.ok(lines[1].includes("https://github.com/ada-gh/winter-hub/invitations"));
  assert.ok(lines[2].includes("https://github.com/ada-gh/winter-hub/blob/setup-branch/docs/agent-prompt.md"));
  assert.equal(lines[3], "   On Windows without a POSIX shell, your agent runs node scripts/hub.mjs wherever the prompt says ./hub.");
});

test("the agent-prompt URL is built from repo and branch", () => {
  const blocks = teammateLines(baseArgs({ repo: "some-owner/other-repo", branch: "other-branch" }));
  const grace = blocks.find((block) => block.id === "grace");
  assert.ok(grace.text.includes("https://github.com/some-owner/other-repo/blob/other-branch/docs/agent-prompt.md"));
  assert.ok(grace.text.includes("1. Accept the invite to some-owner/other-repo: https://github.com/some-owner/other-repo/invitations"));
});

test("a person without a username gets the no-username first line, no invite line, and renumbered steps", () => {
  const blocks = teammateLines(baseArgs());
  const linus = blocks.find((block) => block.id === "linus");
  assert.equal(linus.name, "Linus Example");
  assert.equal(linus.github, "");
  const expected = [
    "For Linus Example (no GitHub username yet, add it to team.json and run ./hub setup again):",
    "1. Paste this into your coding agent: Set me up on the Winter Build hub as linus. Follow https://github.com/ada-gh/winter-hub/blob/setup-branch/docs/agent-prompt.md",
    "   On Windows without a POSIX shell, your agent runs node scripts/hub.mjs wherever the prompt says ./hub.",
    "2. Open the board with the unlock link the owner sends you privately, then tap your name.",
  ].join("\n");
  assert.equal(linus.text, expected);
  const lines = linus.text.split("\n");
  assert.equal(lines.length, 4);
  assert.ok(!linus.text.includes("invitations"));
  assert.ok(!linus.text.includes("Accept the invite"));
  assert.match(lines[1], /^1\. Paste this into your coding agent:/);
  assert.match(lines[3], /^2\. Open the board/);
});

test("an email in team.json never appears in any text", () => {
  const blocks = teammateLines(baseArgs());
  const allText = blocks.map((block) => block.text).join("\n");
  for (const person of PEOPLE) {
    for (const email of person.emails) {
      assert.ok(!allText.includes(email), `email ${email} must not appear`);
    }
  }
  assert.ok(!allText.includes("ada.secret@example.com"));
  assert.ok(!allText.includes("grace.secret@example.com"));
  assert.ok(!allText.includes("linus.secret@example.com"));
  assert.ok(!allText.includes("@example.com"));
});

test("no text contains key=, unlock, or token except the phrase unlock link the owner sends you privately", () => {
  const blocks = teammateLines(baseArgs());
  assert.ok(blocks.length > 0);
  for (const block of blocks) {
    assert.ok(!block.text.includes("key="), "text must not contain key=");
    assert.ok(!block.text.toLowerCase().includes("token"), "text must not contain token");
    assert.ok(block.text.includes("unlock link the owner sends you privately"));
    const withoutPhrase = block.text.split("unlock link the owner sends you privately").join("");
    assert.ok(!withoutPhrase.toLowerCase().includes("unlock"), "unlock must only appear in the allowed phrase");
    assert.ok(!withoutPhrase.includes("key="));
    assert.ok(!withoutPhrase.toLowerCase().includes("token"));
  }
});

test("an invalid repo and an empty repo give an empty array", () => {
  assert.deepEqual(teammateLines(baseArgs({ repo: "not a repo" })), []);
  assert.deepEqual(teammateLines(baseArgs({ repo: "" })), []);
});
