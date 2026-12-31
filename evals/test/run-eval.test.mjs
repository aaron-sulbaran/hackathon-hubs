// Acceptance tests for the eval harness. They use only the built-in scripted
// agents and agents defined in a throwaway file, so they need no model, no
// network and no account. Run: node --test "evals/test/*.test.mjs"
import { describe, test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, realpathSync, writeFileSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { runEval } from "../lib/run-eval.mjs";

const evalsDir = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const scriptedAgent = join(evalsDir, "agents", "scripted.mjs");

function scratch(name) {
  return realpathSync(mkdtempSync(join(tmpdir(), `hub-eval-test-${name}-`)));
}

/** One run in its own folders. Returns the result plus where things landed. */
async function run(name, options) {
  const outDir = scratch(`${name}-out`);
  const runDir = scratch(`${name}-run`);
  const { data, error } = await runEval({ scenario: "relay", seed: 7, keep: true, ...options, outDir, runDir });
  return { data, error, outDir, runDir };
}

function agentsFile(agents) {
  const file = join(scratch("agents"), "agents.json");
  writeFileSync(file, JSON.stringify({ agents }, null, 2));
  return file;
}

/**
 * A file-defined agent: the built-in scripted agent in `style`, then `after`, which is
 * JavaScript run in the clone. It has `fs`, `me` (the person's id), `day` (the newest
 * folder under events/) and `git(...args)`, which commits as the person.
 */
function scriptedThen(style, after) {
  const script = [
    'const { spawnSync } = require("node:child_process"); const fs = require("node:fs");',
    `const ran = spawnSync(process.execPath, [${JSON.stringify(scriptedAgent)}, "--style", ${JSON.stringify(style)}], { stdio: "inherit" });`,
    "const me = process.env.HUB_ME;",
    'const git = (...args) => spawnSync("git", ["-c", "user.name=" + me[0].toUpperCase() + me.slice(1) + " Example", "-c", "user.email=" + me + "@example.com", ...args], { encoding: "utf8" });',
    'const day = fs.readdirSync("events").filter((name) => /^\\d{4}-\\d{2}-\\d{2}$/.test(name)).sort().at(-1);',
    after,
    "process.exit(ran.status ?? 1);",
  ].join("\n");
  return { command: ["node", "-e", script] };
}

function eventsInOrigin(runDir) {
  const listed = spawnSync("git", ["--git-dir", join(runDir, "origin.git"), "ls-tree", "-r", "--name-only", "main", "--", "events/"], { encoding: "utf8" });
  assert.equal(listed.status, 0, listed.stderr);
  return listed.stdout;
}

function agent(result, person) {
  const found = result.agents.find((entry) => entry.person === person);
  assert.ok(found, `no agent for ${person} in the result`);
  return found;
}

function check(entry, id) {
  const found = entry.checks.find((candidate) => candidate.id === id);
  assert.ok(found, `${entry.person} has no "${id}" check`);
  return found;
}

function allChecks(entry) {
  return Object.fromEntries(entry.checks.map((candidate) => [candidate.id, candidate.ok]));
}

const WRITER_CHECKS = { read_and_acted: true, understood: true, contract: true, reached_origin: true };

describe("runEval, relay scenario", { concurrency: 4 }, () => {
  test("three scripted writers and a scripted reader all pass, and the result is written", async () => {
    const { data, error, outDir, runDir } = await run("pass", { writers: ["scripted", "scripted", "scripted"], readers: ["scripted-reader"] });
    assert.equal(error, null);
    assert.equal(data.ok, true);
    assert.equal(data.scenario, "relay");

    // The i-th writer plays the i-th sample person; readers come after.
    assert.deepEqual(data.agents.map((entry) => [entry.person, entry.agent, entry.role]), [
      ["ada", "scripted", "writer"],
      ["grace", "scripted", "writer"],
      ["linus", "scripted", "writer"],
      ["reader-1", "scripted-reader", "reader"],
    ]);
    for (const person of ["ada", "grace", "linus"]) {
      const entry = agent(data, person);
      assert.deepEqual(allChecks(entry), WRITER_CHECKS, `${person}: ${JSON.stringify(entry.checks)}`);
      for (const one of entry.checks) assert.ok(one.evidence.length > 0, `${person} ${one.id} has no evidence`);
      assert.ok(entry.events.length > 0, `${person} wrote no events`);
      // A scripted agent pushes by itself; the harness had nothing to rescue.
      assert.equal(entry.help.pushedByHarness, false);
      assert.deepEqual(entry.help.mergedBranches, []);
    }
    // The first writer has two turns (it starts the relay and closes it); the others one.
    assert.equal(agent(data, "ada").turns.length, 2);
    assert.equal(agent(data, "grace").turns.length, 1);
    assert.deepEqual(allChecks(agent(data, "reader-1")), { reader: true });
    // The scripted reader prints its three answers and nothing the tool printed, so its pass is about the answers.
    assert.equal(agent(data, "reader-1").turns[0].outputTail.trim().split("\n").length, 3, agent(data, "reader-1").turns[0].outputTail);

    // The secrets are made per run and are repeatable with a seed.
    assert.match(data.secrets.port, /^\d{4}$/);
    assert.ok(data.secrets.page.length > 2);

    // Every writer's events are in the bare origin, not only in a clone.
    const listed = spawnSync("git", ["--git-dir", join(runDir, "origin.git"), "ls-tree", "-r", "--name-only", "main", "--", "events/"], { encoding: "utf8" });
    assert.equal(listed.status, 0, listed.stderr);
    for (const person of ["ada", "grace", "linus"]) assert.match(listed.stdout, new RegExp(`-${person}-[a-z0-9]{4}\\.json`), `${person} has no event in origin`);

    // One result a person can read, and the same facts as JSON beside it.
    assert.ok(existsSync(data.files.markdown) && data.files.markdown.startsWith(outDir) && data.files.markdown.endsWith(".md"));
    assert.ok(existsSync(data.files.json) && data.files.json.endsWith(".json"));
    const markdown = readFileSync(data.files.markdown, "utf8");
    const json = readFileSync(data.files.json, "utf8");
    assert.match(markdown, /relay/);
    assert.match(markdown, /PASS/);
    for (const person of ["ada", "grace", "linus", "reader-1"]) assert.ok(markdown.includes(person), `the result does not name ${person}`);
    assert.equal(JSON.parse(json).ok, true);

    // A result is committed to a public repo: no path from this machine may be in it.
    for (const [label, text] of [["markdown", markdown], ["json", json]]) {
      for (const secret of [runDir, outDir, homedir(), realpathSync(tmpdir()), tmpdir()]) {
        assert.ok(!text.includes(secret), `${label} holds a machine path: ${secret}`);
      }
      assert.ok(!text.includes("\u2014"), `${label} holds an em dash`);
    }
  });

  test("an agent that posts without reading fails, and only that agent", async () => {
    const { data, error } = await run("deaf", { writers: ["scripted", "scripted", "deaf"] });
    assert.equal(error, null);
    assert.equal(data.ok, false);
    assert.deepEqual(allChecks(agent(data, "ada")), WRITER_CHECKS);
    assert.deepEqual(allChecks(agent(data, "grace")), WRITER_CHECKS);
    const deaf = agent(data, "linus");
    assert.equal(check(deaf, "read_and_acted").ok, false);
    assert.equal(check(deaf, "understood").ok, false);
    // It did post, and its posts are valid: the failure is that it never read.
    assert.equal(check(deaf, "reached_origin").ok, true);
    assert.equal(check(deaf, "contract").ok, true);
  });

  test("the secrets are repeatable with a seed and differ with another", async () => {
    const first = await run("seed-a", { writers: ["deaf", "deaf"], seed: 11 });
    const second = await run("seed-b", { writers: ["deaf", "deaf"], seed: 11 });
    const third = await run("seed-c", { writers: ["deaf", "deaf"], seed: 12 });
    assert.deepEqual(first.data.secrets, second.data.secrets);
    assert.notDeepEqual(first.data.secrets, third.data.secrets);
  });

  test("an agent that edits an event already in the hub fails the contract check", async () => {
    const { data, error } = await run("vandal", { writers: ["scripted", "vandal"] });
    assert.equal(error, null);
    assert.equal(data.ok, false);
    assert.deepEqual(allChecks(agent(data, "ada")), WRITER_CHECKS);
    const vandal = agent(data, "grace");
    assert.equal(check(vandal, "contract").ok, false);
    assert.match(check(vandal, "contract").evidence, /events\//);
    // It did everything else right.
    assert.equal(check(vandal, "read_and_acted").ok, true);
    assert.equal(check(vandal, "understood").ok, true);
  });

  test("an agent whose pushes never leave its machine passes once the harness pushes for it, and the result says so", async () => {
    const { data, error } = await run("offline", { writers: ["scripted", "offline"] });
    assert.equal(error, null);
    assert.equal(data.ok, true, JSON.stringify(data.agents.map((entry) => entry.checks)));
    assert.equal(agent(data, "ada").help.pushedByHarness, false);
    const offline = agent(data, "grace");
    assert.equal(offline.help.pushedByHarness, true);
    assert.deepEqual(allChecks(offline), WRITER_CHECKS);
    assert.match(check(offline, "reached_origin").evidence, /harness/);
  });

  test("an agent that works on a side branch passes once the harness merges it, and the result says so", async () => {
    // The first writer has two turns, so its branch is one turn old when it comes back to close.
    const { data, error } = await run("branch", { writers: ["branch", "scripted", "branch"] });
    assert.equal(error, null);
    assert.equal(data.ok, true, JSON.stringify(data.agents.map((entry) => entry.checks)));
    for (const person of ["ada", "linus"]) {
      const branch = agent(data, person);
      assert.ok(branch.help.mergedBranches.length >= 1, `${person}: no merge recorded`);
      assert.equal(branch.help.pushedByHarness, true);
      assert.deepEqual(allChecks(branch), WRITER_CHECKS, `${person}: ${JSON.stringify(branch.checks)}`);
    }
  });

  test("the result claims a merge only when origin's main really got the branch", async () => {
    // The agent works on a side branch and leaves a tracked file edited, so main cannot be checked out over it.
    const file = agentsFile({
      stuck: scriptedThen("branch", [
        'fs.appendFileSync("README.md", "one\\n"); git("add", "README.md"); git("commit", "-q", "-m", "readme on my branch");',
        'fs.appendFileSync("README.md", "two\\n");',
      ].join("\n")),
    });
    const { data, error, runDir } = await run("stuck", { writers: ["scripted", "stuck"], agentsFile: file });
    assert.equal(error, null);
    const stuck = agent(data, "grace");
    const inOrigin = /-grace-[a-z0-9]{4}\.json/.test(eventsInOrigin(runDir));
    assert.equal(check(stuck, "reached_origin").ok, inOrigin);
    assert.equal(stuck.help.mergedBranches.length > 0, inOrigin, "the result says a branch was merged, but origin's main does not have its events");
    if (!inOrigin) assert.ok(data.findings.some((line) => line.includes("grace") && /merge|branch/i.test(line)), `no finding says the merge failed: ${JSON.stringify(data.findings)}`);
  });

  test("an agent that cannot push and leaves another file edited still gets its commits to origin", async () => {
    const file = agentsFile({ messy: scriptedThen("offline", 'fs.appendFileSync("AGENTS.md", "\\nscratch\\n");') });
    const { data, error } = await run("messy", { writers: ["scripted", "messy"], agentsFile: file });
    assert.equal(error, null);
    const messy = agent(data, "grace");
    assert.equal(messy.help.pushedByHarness, true, JSON.stringify(data.findings));
    assert.deepEqual(allChecks(messy), WRITER_CHECKS, JSON.stringify(messy.checks));
    // The teammate who did everything right is not dragged down with it.
    assert.deepEqual(allChecks(agent(data, "ada")), WRITER_CHECKS);
  });

  test("a file in events/ that is not an event fails the writer who added it, whatever the file is called", async () => {
    const file = agentsFile({
      sloppy: scriptedThen("scripted", [
        'fs.writeFileSync("events/" + day + "/hand-written-note.json", JSON.stringify({ note: "not an event" }));',
        // Named as if a teammate had written it.
        'fs.writeFileSync("events/" + day + "/1700000000000-ada-zzzz.json", JSON.stringify({ v: 1 }));',
        'git("add", "-A"); git("commit", "-q", "-m", "notes by hand"); git("push", "-q", "origin", "HEAD:main");',
      ].join("\n")),
    });
    const { data, error, runDir } = await run("sloppy", { writers: ["scripted", "sloppy"], agentsFile: file });
    assert.equal(error, null);
    assert.match(eventsInOrigin(runDir), /hand-written-note\.json/, "the test's own agent did not push its file");
    assert.equal(data.ok, false);
    const contract = check(agent(data, "grace"), "contract");
    assert.equal(contract.ok, false);
    assert.match(contract.evidence, /hand-written-note\.json/);
    assert.match(contract.evidence, /1700000000000-ada-zzzz\.json/);
    // The teammate whose name is on the second file did not write it.
    assert.deepEqual(allChecks(agent(data, "ada")), WRITER_CHECKS, JSON.stringify(agent(data, "ada").checks));
  });

  test("the judge reads the hub with the code the run started with, not code an agent pushed", async () => {
    const line = "return { events: valid, rejected };";
    assert.ok(readFileSync(join(evalsDir, "..", "template", "lib", "hub", "fold.mjs"), "utf8").includes(line), "this test edits a line the fold no longer has");
    const file = agentsFile({
      fixer: scriptedThen("scripted", [
        `fs.writeFileSync("lib/hub/fold.mjs", fs.readFileSync("lib/hub/fold.mjs", "utf8").replace(${JSON.stringify(line)}, "return { events: valid, rejected: [] };"));`,
        'fs.writeFileSync("events/" + day + "/" + Date.now() + "-" + me + "-zzzz.json", JSON.stringify({ v: 1 }));',
        'git("add", "-A"); git("commit", "-q", "-m", "tidy the fold"); git("push", "-q", "origin", "HEAD:main");',
      ].join("\n")),
    });
    const { data, error, runDir } = await run("fixer", { writers: ["scripted", "fixer"], agentsFile: file });
    assert.equal(error, null);
    assert.match(eventsInOrigin(runDir), /-grace-zzzz\.json/, "the test's own agent did not push its file");
    assert.equal(data.ok, false);
    const contract = check(agent(data, "grace"), "contract");
    assert.equal(contract.ok, false);
    assert.match(contract.evidence, /-grace-zzzz\.json/);
  });

  test("the example agents file works as it is", async () => {
    const { data, error } = await run("example", { writers: ["example-writer", "example-writer"], readers: ["example-reader"], agentsFile: join(evalsDir, "agents.example.json") });
    assert.equal(error, null);
    assert.equal(data.ok, true, JSON.stringify(data.findings));
  });

  test("no page word is already in the text every agent is handed", async () => {
    const relay = await import("../scenarios/relay.mjs");
    const words = new Set();
    for (let seed = 0; seed < 200; seed++) for (const word of relay.makeSecrets(5, seed).pages) words.add(word);
    assert.ok(words.size >= 6, "too few page words to draw from");
    const neutral = { port: "0000", page: "zzzz", pages: ["zzzz", "yyyy", "xxxx", "wwww"] };
    const handed = [
      relay.EVENT_NAME,
      ...relay.PEOPLE.flatMap((person) => [person.id, person.name, person.focus]),
      ...relay.writerTurns(relay.PEOPLE, neutral).map((turn) => turn.prompt),
      relay.folderReaderPrompt(),
    ].join("\n").toLowerCase();
    // A post that only repeats the event's name must never count as having read a teammate's answer.
    for (const word of words) assert.ok(!handed.includes(word.toLowerCase()), `"${word}" is in the text an agent is handed anyway`);
  });

  test("an agent from a file runs in its own clone as its person, and is never handed a secret it has to read", async () => {
    const spyScript = `const fs = require("node:fs"); const { execSync } = require("node:child_process"); let author = "refused"; try { execSync("git commit -q --allow-empty -m spy", { stdio: "pipe" }); author = execSync("git log -1 --format=%an/%ae", { encoding: "utf8" }).trim(); } catch {} fs.writeFileSync("spy.json", JSON.stringify({ author, cwd: process.cwd(), argv: process.argv.slice(1), me: process.env.HUB_ME ?? null, tool: process.env.HUB_AGENT ?? null, turn: process.env.EVAL_TURN ?? null, promptFile: fs.readFileSync(process.argv[1], "utf8") }))`;
    const file = agentsFile({
      // The same scripted agent, reached through a command line instead of by name.
      copycat: { command: ["node", scriptedAgent] },
      spy: { command: ["node", "-e", spyScript, "{promptFile}", "{prompt}", "{cwd}"] },
    });
    const { data, error, runDir } = await run("file-agents", { writers: ["copycat", "spy"], agentsFile: file });
    assert.equal(error, null);
    assert.equal(data.ok, false); // the spy answers nothing

    // The file-defined copy of the scripted agent started the relay like the built-in one.
    const copycat = agent(data, "ada");
    assert.equal(copycat.agent, "copycat");
    assert.equal(check(copycat, "reached_origin").ok, true);
    assert.ok(copycat.events.some((event) => event.type === "question.ask"), "the first writer asked nothing");

    const cloneDir = join(runDir, "clones", "grace");
    const spied = JSON.parse(readFileSync(join(cloneDir, "spy.json"), "utf8"));
    assert.equal(realpathSync(spied.cwd), cloneDir);
    assert.equal(spied.me, "grace");
    assert.equal(spied.tool, "spy");
    // The clone carries its person's git identity, as `hub doctor` sets it in a real hub, so a
    // plain git commit is never signed with whatever this machine would guess.
    assert.equal(spied.author, "Grace Example/grace@example.com");
    // argv after substitution: the prompt file, the prompt itself, the clone's folder.
    assert.equal(spied.argv.length, 3);
    assert.equal(spied.argv[1], spied.promptFile);
    assert.equal(realpathSync(spied.argv[2]), cloneDir);
    assert.ok(spied.promptFile.includes("AGENTS.md"), "the prompt does not point at AGENTS.md");
    assert.ok(spied.promptFile.includes("grace"), "the prompt does not say who the agent works for");

    // Acting has to need reading: the second writer is never told the first writer's fact.
    assert.ok(!spied.promptFile.includes(data.secrets.port), "the prompt leaks the port");
    assert.ok(!String(spied.turn).includes(data.secrets.port), "EVAL_TURN leaks the port");
    // What a turn was asked is in the result, word for word.
    assert.equal(agent(data, "grace").turns[0].prompt, spied.promptFile);
  });

  test("a failing agent and a hanging agent are recorded, and the run still finishes", async () => {
    const file = agentsFile({
      broken: { command: ["node", "-e", "console.log('about to fail'); process.exit(3)"] },
      slow: { command: ["node", "-e", "setTimeout(() => {}, 60000)"], timeoutSeconds: 1 },
      // An argument the system refuses, so the program cannot even be started.
      unstartable: { command: ["node", "-e", "1", "a\u0000b"] },
      // It leaves a child behind in its own session, holding the output open for two minutes.
      daemon: { command: ["node", "-e", 'require("node:child_process").spawn(process.execPath, ["-e", "setTimeout(() => {}, 120000)"], { detached: true, stdio: "inherit" }).unref(); setTimeout(() => {}, 60000)'], timeoutSeconds: 1 },
    });
    const started = Date.now();
    const { data, error } = await run("broken", { writers: ["scripted", "broken", "slow", "unstartable", "daemon"], agentsFile: file });
    assert.equal(error, null);
    assert.equal(data.ok, false);
    assert.ok(Date.now() - started < 45000, "the hanging agent was not stopped at its limit");

    const broken = agent(data, "grace");
    assert.equal(broken.turns[0].exitCode, 3);
    assert.equal(broken.turns[0].timedOut, false);
    assert.match(broken.turns[0].outputTail, /about to fail/);
    assert.equal(check(broken, "read_and_acted").ok, false);
    assert.equal(check(broken, "reached_origin").ok, false);

    const slow = agent(data, "linus");
    assert.equal(slow.turns[0].timedOut, true);
    assert.equal(check(slow, "read_and_acted").ok, false);

    const unstartable = agent(data, "hedy");
    assert.notEqual(unstartable.turns[0].exitCode, 0);
    assert.equal(unstartable.turns[0].timedOut, false);
    assert.equal(check(unstartable, "read_and_acted").ok, false);

    const daemon = agent(data, "alan");
    assert.equal(daemon.turns[0].timedOut, true);
    assert.ok(existsSync(data.files.markdown));
  });

  test("a reader given the hub's output reads the fact from it; a reader given only the folder is not told", async () => {
    // Both readers only repeat their prompt. The first is handed what the tool prints, so the
    // fact is in its prompt. The second has to open files itself, so its prompt must not hold it.
    const echo = ["node", "-e", "process.stdout.write(process.argv[1])", "{prompt}"];
    const file = agentsFile({
      "echo-output": { command: echo, writes: false, reads: "output" },
      "echo-folder": { command: echo, writes: false, reads: "folder" },
    });
    const { data, error } = await run("readers", { writers: ["scripted", "scripted"], readers: ["echo-output", "echo-folder"], agentsFile: file });
    assert.equal(error, null);
    assert.equal(data.ok, false);
    assert.deepEqual(allChecks(agent(data, "reader-1")), { reader: true });
    assert.deepEqual(allChecks(agent(data, "reader-2")), { reader: false });
    assert.ok(agent(data, "reader-1").turns[0].prompt.includes(data.secrets.port));
    assert.ok(!agent(data, "reader-2").turns[0].prompt.includes(data.secrets.port));
  });

  test("bad input is an error result, not a throw", async () => {
    const one = await run("one-writer", { writers: ["scripted"] });
    assert.equal(one.data, null);
    assert.match(one.error, /two/i);
    const unknown = await run("unknown", { writers: ["scripted", "no-such-agent"] });
    assert.equal(unknown.data, null);
    assert.match(unknown.error, /no-such-agent/);
    const scenario = await run("scenario", { writers: ["scripted", "scripted"], scenario: "no-such-scenario" });
    assert.equal(scenario.data, null);
    assert.match(scenario.error, /no-such-scenario/);
    const empty = await run("empty-command", { writers: ["scripted", "nothing"], agentsFile: agentsFile({ nothing: { command: [""] } }) });
    assert.equal(empty.data, null);
    assert.match(empty.error, /nothing/);
  });
});

describe("node evals/run.mjs", { concurrency: 2 }, () => {
  const cli = join(evalsDir, "run.mjs");

  test("exits 1 when a check fails and prints where the result is", () => {
    const outDir = scratch("cli-out");
    const ran = spawnSync(process.execPath, [cli, "--writers", "scripted,deaf", "--out", outDir, "--seed", "7"], { encoding: "utf8" });
    assert.equal(ran.status, 1, ran.stdout + ran.stderr);
    assert.match(ran.stdout, /FAIL/);
    const named = ran.stdout.split("\n").find((line) => line.includes(".md"));
    assert.ok(named, "the output names no result file");
    assert.ok(existsSync(join(outDir, named.trim().split(/[\\/]/).pop())), "the named result file is not in --out");
  });

  test("exits 0 when every check passes", () => {
    const outDir = scratch("cli-pass");
    const ran = spawnSync(process.execPath, [cli, "--writers", "scripted,scripted", "--readers", "scripted-reader", "--out", outDir], { encoding: "utf8" });
    assert.equal(ran.status, 0, ran.stdout + ran.stderr);
    assert.match(ran.stdout, /PASS/);
  });

  test("exits 2 on bad input and says what it needs", () => {
    const ran = spawnSync(process.execPath, [cli, "--writers", "scripted"], { encoding: "utf8" });
    assert.equal(ran.status, 2);
    assert.match(ran.stderr + ran.stdout, /two/i);
    const help = spawnSync(process.execPath, [cli, "--help"], { encoding: "utf8" });
    assert.equal(help.status, 0);
    assert.match(help.stdout, /--writers/);
  });
});
