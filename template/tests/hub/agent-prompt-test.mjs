import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

import { defaultConfig, parseConfig } from "../../lib/hub/config.mjs";
import { deadlineLine, fillTemplate, listWithOr, renderAgentPrompt, teamSizePhrase } from "../../lib/hub/agent-prompt.mjs";

const templateRoot = join(dirname(fileURLToPath(import.meta.url)), "..", "..");

function shipped() {
  const config = parseConfig(JSON.parse(readFileSync(join(templateRoot, "hub.config.json"), "utf8"))).data;
  const team = JSON.parse(readFileSync(join(templateRoot, "team.json"), "utf8"));
  return { config, team };
}

function eventConfig(event = {}, hub = {}) {
  const base = defaultConfig();
  return { ...base, event: { ...base.event, ...event }, hub: { ...base.hub, owner: "ada", ...hub } };
}

const sampleTeam = {
  people: [
    { id: "ada", name: "Ada Example" },
    { id: "grace", name: "Grace Example" },
    { id: "linus", name: "Linus Example" },
  ],
};

test("the committed docs/agent-prompt.md is the render of the shipped config and team", () => {
  const { config, team } = shipped();
  const rendered = renderAgentPrompt(config, team);
  assert.equal(rendered.error, null);
  assert.equal(readFileSync(join(templateRoot, "docs", "agent-prompt.md"), "utf8"), rendered.data);
});

test("a render leaves no template fields behind", () => {
  const { data, error } = renderAgentPrompt(eventConfig(), sampleTeam);
  assert.equal(error, null);
  assert.ok(!data.includes("{{"), "found a leftover {{");
  assert.ok(!data.includes("}}"), "found a leftover }}");
});

test("the render names the event, ids, repo, clone folder, deadline, and owner", () => {
  const config = eventConfig(
    { name: "Winter Build", slug: "winter-build", timezone: "America/New_York", submitBy: "2027-01-17T09:00:00-05:00" },
    { repo: "someone/winter-build-hub", owner: "grace" },
  );
  const { data } = renderAgentPrompt(config, sampleTeam);
  assert.match(data, /Set me up on my Winter Build team's hub\. Three teammates \(ids: ada, grace, linus\)/);
  assert.match(data, /Ask me which teammate I am: ada, grace, or linus\./);
  assert.match(data, /git clone https:\/\/github\.com\/someone\/winter-build-hub\.git ~\/winter-build\/hub/);
  assert.match(data, /mkdir -p ~\/winter-build &&/);
  assert.match(data, /Submissions are due Sun, Jan 17, 9:00 AM EST, so keep this quick\./);
  assert.match(data, /Send Grace your GitHub username/);
  assert.match(data, /the token Grace sent you/);
});

test("the four line report survives rendering", () => {
  const { data } = renderAgentPrompt(eventConfig(), sampleTeam);
  const report = data.split("Finish with exactly these four lines and nothing after them:\n")[1].split("\n").slice(0, 4);
  assert.deepEqual(report.map((line) => line.split(":")[0]), ["Hub", "Round trip", "Standing instruction", "Next"]);
});

test("without a repo the URL is a readable placeholder", () => {
  const { data } = renderAgentPrompt(eventConfig({ slug: "sample-hackathon" }), sampleTeam);
  assert.match(data, /https:\/\/github\.com\/<owner>\/sample-hackathon-hub\.git/);
});

test("the deadline is shown in the event's zone", () => {
  assert.equal(
    deadlineLine(eventConfig({ timezone: "America/Los_Angeles", submitBy: "2027-07-18T12:00:00-04:00" })),
    "Submissions are due Sun, Jul 18, 9:00 AM PDT, so keep this quick.",
  );
  assert.equal(deadlineLine(eventConfig({ submitBy: "" })), "The clock is running, so keep this quick.");
});

test("small helpers read naturally", () => {
  assert.equal(listWithOr(["ada"]), "ada");
  assert.equal(listWithOr(["ada", "grace"]), "ada or grace");
  assert.equal(listWithOr(["ada", "grace", "linus"]), "ada, grace, or linus");
  assert.equal(teamSizePhrase(1), "One teammate");
  assert.equal(teamSizePhrase(4), "Four teammates");
  assert.equal(teamSizePhrase(12), "12 teammates");
});

test("an unknown field or a stray brace is an error, not a silent gap", () => {
  assert.match(fillTemplate("{{NOPE}}", {}).error, /NOPE/);
  assert.match(fillTemplate("{{ x", {}).error, /\{\{/);
  assert.equal(renderAgentPrompt(eventConfig(), { people: [] }).error, "team.json has nobody in it.");
});

// docs/event-intake-prompt.md is written by hand. These tests keep it true to the hub:
// the pages it names, the commands it gives, and the places that point to it.
const intakePromptPath = "docs/event-intake-prompt.md";

function intakePrompt() {
  return readFileSync(join(templateRoot, intakePromptPath), "utf8");
}

/**
 * Every file or folder a page names: a word with a slash in it, or a bare file name ending in .md, .json or .mjs.
 * A name with <angle brackets> in it, such as kb/<page>.md, is a pattern and not a file, so it is left out.
 */
function pathsNamedIn(text) {
  const words = text.split(/[\s"'`()]+/).map((word) => word.replace(/[.,:;]+$/, ""));
  const paths = words.filter((word) => /^[\w.-]+(\/[\w.-]+)*\/?$/.test(word) && (word.includes("/") || /\.(md|json|mjs)$/.test(word)));
  return [...new Set(paths)];
}

/**
 * The usage that `./hub help <command>` prints, read in this process: nothing is started and nothing is written.
 * For a word that is not a command, help prints its whole list, which does not start with that word.
 */
async function usageOf(command) {
  const { main } = await import("../../scripts/hub.mjs");
  const printed = [];
  const log = console.log;
  console.log = (text) => printed.push(String(text));
  try {
    main(["help", command]);
  } finally {
    console.log = log;
  }
  return printed.join("\n").split("\n\n")[0];
}

test("every page and file docs/event-intake-prompt.md names is in the hub", () => {
  const named = pathsNamedIn(intakePrompt());
  assert.ok(named.some((path) => path.startsWith("kb/")), "found no kb page in the prompt, so this test would check nothing");
  for (const path of named) {
    assert.ok(existsSync(join(templateRoot, path)), `${intakePromptPath} names ${path}, which this hub does not have`);
  }
});

test("every ./hub command in docs/event-intake-prompt.md exists, and takes the flags the prompt gives it", async () => {
  // A command runs to the next ./hub or to the end of its line. Its flags are the words in there that start with a dash.
  // setup hands its flags on to scripts/setup.mjs, so a flag given to setup fails here until this test reads them there.
  const calls = [...intakePrompt().matchAll(/\.\/hub ([a-z][\w-]*)(.*?)(?=\.\/hub |$)/gm)];
  assert.ok(calls.length > 0, "found no ./hub command in the prompt, so this test would check nothing");
  for (const [, command, rest] of calls) {
    const usage = await usageOf(command);
    assert.match(usage, new RegExp(`^hub ${command}( |$)`), `${intakePromptPath} names ./hub ${command}, which is not a command of the tool`);
    for (const [, flag] of rest.matchAll(/\s(--?[a-zA-Z][\w-]*)/g)) {
      assert.match(usage, new RegExp(`(^|[\\s[|])${flag}(?![\\w-])`), `${intakePromptPath} gives ${flag} to ./hub ${command}, which does not take it`);
    }
  }
});

test("the owner checklist and the map in AGENTS.md name docs/event-intake-prompt.md", () => {
  for (const place of ["AGENTS.md", join("docs", "owner-checklist.md")]) {
    assert.ok(readFileSync(join(templateRoot, place), "utf8").includes(intakePromptPath), `${place} no longer names ${intakePromptPath}`);
  }
});

// The playbook is in the source repo, one folder above the template. A hub made from the template does not have it.
const inSourceRepo = existsSync(join(templateRoot, "..", "packages", "create-hackathon-hub", "index.mjs"));

test("the playbook names docs/event-intake-prompt.md", { skip: inSourceRepo ? false : "the playbook is in the source repo, not in a hub" }, () => {
  const playbook = readFileSync(join(templateRoot, "..", "docs", "playbook.md"), "utf8");
  assert.ok(playbook.includes(intakePromptPath), `docs/playbook.md in the source repo no longer names ${intakePromptPath}`);
});
