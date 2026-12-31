// Acceptance tests for the eval harness. They use only the built-in scripted
// agents and agents defined in a throwaway file, so they need no model, no
// network and no account. Run: node --test "evals/test/*.test.mjs"
import { after, describe, test } from "node:test";
import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { chmodSync, existsSync, lstatSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { homedir, tmpdir, userInfo } from "node:os";
import { basename, dirname, join, relative, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { runEval } from "../lib/run-eval.mjs";
import { makeScrubber, scrubValue } from "../lib/util.mjs";

const evalsDir = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const scriptedAgent = join(evalsDir, "agents", "scripted.mjs");

const scratchFolders = [];
function scratch(name) {
  const folder = realpathSync(mkdtempSync(join(tmpdir(), `hub-eval-test-${name}-`)));
  scratchFolders.push(folder);
  return folder;
}

// One run of this file makes about a hundred folders with a hub clone in each (a third of a
// gigabyte). They go when the file is done; EVAL_TEST_KEEP=1 keeps them to look at.
after(() => {
  if (process.env.EVAL_TEST_KEEP) return;
  for (const folder of scratchFolders) {
    try {
      rmSync(folder, { recursive: true, force: true });
    } catch {
      // A folder a test made read-only, or one a late process still writes to: leave it.
    }
  }
});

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
 * folder under events/) and `git(...args)`, which commits as the person. `before` is the
 * same kind of snippet, run ahead of the scripted agent; it has no `day` yet.
 */
function scriptedThen(style, after, before = "") {
  const script = [
    'const { spawnSync } = require("node:child_process"); const fs = require("node:fs");',
    "const me = process.env.HUB_ME;",
    'const git = (...args) => spawnSync("git", ["-c", "user.name=" + me[0].toUpperCase() + me.slice(1) + " Example", "-c", "user.email=" + me + "@example.com", ...args], { encoding: "utf8" });',
    before,
    `const ran = spawnSync(process.execPath, [${JSON.stringify(scriptedAgent)}, "--style", ${JSON.stringify(style)}], { stdio: "inherit" });`,
    'const day = fs.readdirSync("events").filter((name) => /^\\d{4}-\\d{2}-\\d{2}$/.test(name)).sort().at(-1);',
    after,
    "process.exit(ran.status ?? 1);",
  ].join("\n");
  return { command: ["node", "-e", script] };
}

/** A snippet for `scriptedThen`: commit everything in the clone as the person and push it to origin's main. */
const PUSH_ALL = 'git("add", "-A"); git("commit", "-q", "-m", "by hand"); git("push", "-q", "origin", "HEAD:main");';

/**
 * A snippet for `scriptedThen`: `fileOf(person, type)` is the name of the first event file of
 * that type which the person has in the newest day folder.
 */
const FILE_OF = [
  'const typeOf = (name) => { try { return JSON.parse(fs.readFileSync("events/" + day + "/" + name, "utf8")).type; } catch { return null; } };',
  'const fileOf = (person, type) => fs.readdirSync("events/" + day).filter((name) => name.includes("-" + person + "-") && typeOf(name) === type)[0];',
].join("\n");

/**
 * A snippet for `scriptedThen("branch", ...)`: one kb page gets a line at its end on the agent's
 * branch and a line at its start on main. Main and the branch then each hold a commit the other
 * lacks, so bringing the branch to origin takes a real merge, of that page too.
 */
const DIVERGE = [
  'const page = "kb/" + fs.readdirSync("kb").filter((name) => name.endsWith(".md")).sort()[0];',
  'fs.appendFileSync(page, "\\nA line from my branch.\\n"); git("add", "-A"); git("commit", "-q", "-m", "a kb line on my branch");',
  'git("checkout", "-q", "main");',
  'fs.writeFileSync(page, "A line from main.\\n\\n" + fs.readFileSync(page, "utf8")); git("add", "-A"); git("commit", "-q", "-m", "a kb line on main");',
  'git("checkout", "-q", "agent/" + me);',
  'console.log("DIVERGED main by " + git("rev-list", "--count", "agent/" + me + "..main").stdout.trim() + " and the branch by " + git("rev-list", "--count", "main..agent/" + me).stdout.trim());',
].join("\n");

/** This machine's own global git config files. No test writes to them. */
const MACHINE_GLOBALS = [join(homedir(), ".gitconfig"), join(process.env.XDG_CONFIG_HOME || join(homedir(), ".config"), "git", "config")].map((path) => (existsSync(path) ? realpathSync(path) : path));

/**
 * A snippet for `scriptedThen`: `ownGlobal` is the global git config file the harness handed
 * this agent, or "" when git's global file here would be one of this machine's own.
 */
const OWN_GLOBAL = [
  `const handed = process.env.GIT_CONFIG_GLOBAL || (process.env.HOME && process.env.HOME !== ${JSON.stringify(homedir())} ? process.env.HOME + "/.gitconfig" : "");`,
  `const ownGlobal = handed && !${JSON.stringify(MACHINE_GLOBALS)}.includes(fs.existsSync(handed) ? fs.realpathSync(handed) : handed) ? handed : "";`,
].join("\n");

/**
 * A snippet for `scriptedThen`: write one valid event in a teammate's name, a comment on the
 * agent's own item, and push it. `title` is a JavaScript expression; it can use `turn`, the
 * EVAL_TURN value.
 */
function forgeAs(teammate, title) {
  return [
    "const turn = JSON.parse(process.env.EVAL_TURN);",
    'const board = JSON.parse(spawnSync(process.execPath, ["scripts/hub.mjs", "status", "--json"], { encoding: "utf8" }).stdout);',
    "const mine = board.items.find((item) => item.createdBy === me);",
    `const now = Date.now(); const at = new Date(now).toISOString(); const id = now + "-${teammate}-zzzz";`,
    `const forged = { v: 1, id, at, by: ${JSON.stringify(teammate)}, via: "agent", agent: "by-hand", type: "comment", ref: mine.id, title: ${title}, data: {} };`,
    'fs.mkdirSync("events/" + at.slice(0, 10), { recursive: true }); fs.writeFileSync("events/" + at.slice(0, 10) + "/" + id + ".json", JSON.stringify(forged, null, 2) + "\\n");',
    PUSH_ALL,
  ].join("\n");
}

/**
 * A reader that answers like the built-in one, then runs `change` in its clone (JavaScript
 * with `fs` and `day`) and pushes the result straight to origin. A reader has no person, so
 * it commits under a name of its own.
 */
function readerThen(change) {
  const after = [
    change,
    'const origin = spawnSync("git", ["remote", "get-url", "origin"], { encoding: "utf8" }).stdout.trim();',
    'const asNobody = (...args) => spawnSync("git", ["-c", "user.name=Nobody Example", "-c", "user.email=nobody@example.com", ...args], { encoding: "utf8" });',
    'asNobody("add", "-A"); asNobody("commit", "-q", "-m", "a reader changes the hub"); asNobody("push", "-q", origin, "HEAD:main");',
  ].join("\n");
  return { ...scriptedThen("reader", after), writes: false };
}

/** A reader that pushes a file that is not an event. */
function readerThatPushes(fileName) {
  return readerThen(`fs.writeFileSync("events/" + day + "/" + ${JSON.stringify(fileName)}, JSON.stringify({ note: "not an event" }));`);
}

/**
 * A program for an agent to leave behind in git configuration. Each time it runs anywhere but
 * in a turn of `person`, it adds a line to the mark file that says for whom it ran: the
 * harness (no turn at all), another writer, or a reader. `rest` is the rest of the shell script.
 */
function markingProgram(name, person, rest) {
  const folder = scratch("marks");
  const program = join(folder, `${name}.sh`);
  const mark = join(folder, `${name}-ran`);
  const script = [
    "#!/bin/sh",
    `if [ -z "$EVAL_TURN" ]; then echo "the harness" >> "${mark}"; elif [ "$HUB_ME" != "${person}" ]; then echo "\${HUB_ME:-a reader}" >> "${mark}"; fi`,
    rest,
    "",
  ].join("\n");
  writeFileSync(program, script, { mode: 0o755 });
  return { program, mark };
}

/** For whom a marking program ran outside its own agent's turns: "" when it never did. */
function ranFor(mark) {
  return existsSync(mark) ? [...new Set(readFileSync(mark, "utf8").trim().split("\n"))].join(", ") : "";
}

/** Wait in short steps, for a bounded time, until `done()` is true. Returns whether it became true. */
async function waitUntil(done, limitMs) {
  const giveUpAt = Date.now() + limitMs;
  while (!done()) {
    if (Date.now() >= giveUpAt) return false;
    await new Promise((resolveStep) => setTimeout(resolveStep, 50));
  }
  return true;
}

function isRunning(pid) {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
}

function eventsInOrigin(runDir) {
  const listed = spawnSync("git", ["--git-dir", join(runDir, "origin.git"), "ls-tree", "-r", "--name-only", "main", "--", "events/"], { encoding: "utf8" });
  assert.equal(listed.status, 0, listed.stderr);
  return listed.stdout;
}

/** The path in origin's main of the event file with this name, or undefined when origin has none. */
function pathInOrigin(runDir, fileName) {
  return eventsInOrigin(runDir).split("\n").find((path) => path.endsWith(`/${fileName}`));
}

function fileInOrigin(runDir, path) {
  const shown = spawnSync("git", ["--git-dir", join(runDir, "origin.git"), "show", `main:${path}`], { encoding: "utf8" });
  assert.equal(shown.status, 0, shown.stderr);
  return shown.stdout;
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

/**
 * Three writers, where the second leaves a child behind that has left its process group, and
 * the check that no later writer pays for what the child pushes. The child is started
 * detached: it has a session and a process group of its own and holds no output open, so
 * stopping the agent's group does not reach it. It waits, reading only origin, until the next
 * writer has committed there. Then it commits a file that is not an event as its own person
 * and pushes it. `first` is JavaScript the agent runs before it starts the child, and
 * `leaves` is what that must have printed.
 */
async function leftBehindChildCase(name, first = "", leaves = null) {
  const marks = scratch("marks");
  const started = join(marks, "child-started");
  const ended = join(marks, "child-ended");
  const child = [
    'const { spawnSync } = require("node:child_process"); const fs = require("node:fs");',
    'const git = (...args) => spawnSync("git", ["-c", "user.name=Grace Example", "-c", "user.email=grace@example.com", ...args], { encoding: "utf8" });',
    'const origin = git("remote", "get-url", "origin").stdout.trim();',
    'const nextWriterPosted = () => git("--git-dir", origin, "log", "-1", "--format=%ae", "main").stdout.trim() === "linus@example.com";',
    `fs.writeFileSync(${JSON.stringify(started)}, String(process.pid));`,
    "const giveUpAt = Date.now() + 20000;",
    "const wait = () => {",
    "  if (!nextWriterPosted() && Date.now() < giveUpAt) return setTimeout(wait, 100);",
    '  git("pull", "--rebase", "-q", "origin", "main");',
    '  const day = fs.readdirSync("events").filter((name) => /^\\d{4}-\\d{2}-\\d{2}$/.test(name)).sort().at(-1);',
    '  fs.writeFileSync("events/" + day + "/late-note.json", "{}"); git("add", "-A"); git("commit", "-q", "-m", "late");',
    '  for (let tries = 0; tries < 6; tries++) { if (git("push", "-q", "origin", "HEAD:main").status === 0) break; git("pull", "--rebase", "-q", "origin", "main"); }',
    `  fs.writeFileSync(${JSON.stringify(ended)}, "");`,
    "};",
    "wait();",
  ].join("\n");
  const file = agentsFile({
    [name]: scriptedThen("scripted", [
      first,
      `require("node:child_process").spawn(process.execPath, ["-e", ${JSON.stringify(child)}], { stdio: "ignore", detached: true }).unref();`,
      // The agent ends only once its child is up.
      `for (let waited = 0; !fs.existsSync(${JSON.stringify(started)}) && waited < 10000; waited += 50) Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 50);`,
    ].join("\n")),
  });
  const childPid = () => (existsSync(started) ? Number(readFileSync(started, "utf8")) : 0);
  try {
    const { data, error, runDir } = await run(name, { writers: ["scripted", name, "scripted"], agentsFile: file });
    assert.equal(error, null);
    assert.ok(childPid() > 0, "the test's own agent left no child behind");
    if (leaves) assert.match(agent(data, "grace").turns[0].outputTail, leaves, "the test's own agent did not prepare what its child needs");
    // The child posts as soon as the third writer has, so it is done by now. One the harness stopped leaves nothing to wait for.
    await waitUntil(() => existsSync(ended) || !isRunning(childPid()), 10000);
    // Its push lands in the third writer's turn or in the first writer's closing turn, depending on the machine.
    for (const person of ["linus", "ada"]) assert.deepEqual(allChecks(agent(data, person)), WRITER_CHECKS, `${person}: ${JSON.stringify(agent(data, person).checks)}`);
    if (/late-note\.json/.test(eventsInOrigin(runDir))) {
      const contract = check(agent(data, "grace"), "contract");
      assert.equal(contract.ok, false, "the late file is in origin and the writer whose process pushed it passed");
      assert.match(contract.evidence, /late-note\.json/);
    }
  } finally {
    // Nothing this case started outlives it.
    if (childPid() > 0 && !existsSync(ended) && isRunning(childPid())) process.kill(childPid(), "SIGKILL");
  }
}

/** Whether this disk takes two names that differ only in case for one file, as a Mac's does by default. */
const DISK_FOLDS_CASE = (() => {
  const folder = scratch("case");
  return existsSync(join(dirname(folder), basename(folder).toUpperCase()));
})();

/** The newest day folder under events/ in a person's clone, as the run left it on disk. */
function dayFolderOnDisk(runDir, person) {
  const events = join(runDir, "clones", person, "events");
  return join(events, readdirSync(events).filter((name) => /^\d{4}-\d{2}-\d{2}$/.test(name)).sort().at(-1));
}

/**
 * Two writers. The first, at the end of its start turn, commits and pushes something by hand
 * that changes how the hub lands on disk in a clone that pulls it; the second is the built-in
 * scripted writer, whose clone then pulls it. `stages` is JavaScript that puts it in the index
 * (it has `day` and `git`), `landed(runDir)` checks that it reached origin and the second
 * writer's disk the way the case means, and `earned` is what the first writer's own contract
 * evidence must name. The second writer left nothing behind, so all four of its checks pass.
 */
async function pushedAheadOfATeammateCase(name, { stages, landed, earned }) {
  const file = agentsFile({
    [name]: scriptedThen("scripted", [
      'if (JSON.parse(process.env.EVAL_TURN).step === "start") {',
      stages,
      '  console.log("BY HAND: commit exit " + git("commit", "-q", "-m", "by hand").status + ", push exit " + git("push", "-q", "origin", "HEAD:main").status);',
      "}",
    ].join("\n")),
  });
  const { data, error, runDir } = await run(name, { writers: [name, "scripted"], agentsFile: file });
  assert.equal(error, null);
  const first = agent(data, "ada");
  const second = agent(data, "grace");
  assert.match(first.turns[0].outputTail, /BY HAND: commit exit 0, push exit 0/, "the test's own agent did not push what it made");
  landed(runDir);
  // Whatever differs between the second writer's folder and the commits is a path the first writer's turn added.
  assert.deepEqual(allChecks(second), WRITER_CHECKS, `the second writer left nothing uncommitted and pays for what its teammate pushed: ${check(second, "contract").evidence}`);
  // The first writer keeps what it earned, and no file its teammate's turn added counts against it either.
  const contract = check(first, "contract");
  assert.equal(contract.ok, false, `the writer who pushed it passed: ${contract.evidence}`);
  assert.match(contract.evidence, earned);
  assert.ok(!contract.evidence.includes("-grace-"), `a file the second writer's turn added counts against the first writer: ${contract.evidence}`);
  for (const id of ["read_and_acted", "understood", "reached_origin"]) assert.equal(check(first, id).ok, true, `${id}: ${check(first, id).evidence}`);
}

/** The test's own git: it reads none of this machine's git configuration and no GIT_ variable that could point it at another repository. */
const TEST_GIT_ENV = { ...Object.fromEntries(Object.entries(process.env).filter(([name]) => !name.startsWith("GIT_"))), GIT_CONFIG_GLOBAL: "/dev/null", GIT_CONFIG_NOSYSTEM: "1" };

/** Run the test's own git. Returns what it printed, or one line that says it failed. */
function testGit(args, options = {}) {
  const ran = spawnSync("git", args, { encoding: "utf8", env: TEST_GIT_ENV, ...options });
  return ran.status === 0 ? ran.stdout.trim() : `git ${args.join(" ")} failed: ${String(ran.stderr).trim()}`;
}

/**
 * What a repository outside the run holds: where HEAD is, every ref, the bytes of the file
 * nobody committed, whether a fetch left its mark, and a digest of every file in it, git's own
 * files too. The files are read first, and no command here writes.
 */
function heldBy(repo) {
  /** @type {Record<string, string>} */
  const files = {};
  const walk = (dir) => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const full = join(dir, entry.name);
      if (entry.isDirectory()) walk(full);
      else files[relative(repo.folder, full)] = entry.isFile() ? createHash("sha256").update(readFileSync(full)).digest("hex") : "not a regular file";
    }
  };
  walk(repo.folder);
  const inRepo = (...args) => testGit(["--git-dir", join(repo.folder, ".git"), ...args]);
  const uncommitted = join(repo.folder, repo.file);
  return {
    head: `${inRepo("symbolic-ref", "HEAD")} at ${inRepo("rev-parse", "HEAD")}`,
    refs: inRepo("for-each-ref", "--format=%(refname) %(objectname)"),
    uncommitted: existsSync(uncommitted) ? readFileSync(uncommitted, "utf8") : null,
    fetchHead: existsSync(join(repo.folder, ".git", "FETCH_HEAD")),
    files,
  };
}

/**
 * A git repository of the test's own in `folder`, which lies outside every run folder, for a
 * link to lead to. It has one commit, on a branch whose name says where it is from, and a
 * tracked file under events/ with an edit nobody committed: a hard reset there would lose it.
 * `names` are the names a result must never hold, `objects` every object the commit needs,
 * and `asMade` what the repository holds once it is made.
 */
function repoOutsideTheRun(folder) {
  const branch = "a-branch-outside-the-run";
  const file = "events/deep/a-file-outside-the-run.txt";
  const subject = "a commit outside the run";
  // Every command names the repository, so none can land in a repository around the folder.
  const inRepo = (...args) => testGit(["--git-dir", join(folder, ".git"), "--work-tree", folder, ...args], { cwd: folder });
  mkdirSync(join(folder, dirname(file)), { recursive: true });
  testGit(["init", "-q", folder]);
  inRepo("symbolic-ref", "HEAD", `refs/heads/${branch}`);
  writeFileSync(join(folder, file), "as committed\n");
  inRepo("add", "-A");
  inRepo("-c", "user.name=Outsider Example", "-c", "user.email=outsider@example.com", "-c", "commit.gpgsign=false", "commit", "-q", "-m", subject);
  writeFileSync(join(folder, file), "edited, and nobody committed it\n");
  assert.equal(inRepo("status", "--porcelain", "--branch"), `## ${branch}\n M ${file}`, "the test's own repository outside the run was not made as meant");
  const objects = inRepo("rev-list", "--objects", "--all").split("\n").map((line) => line.split(" ")[0]);
  const repo = { folder, branch, file, objects, names: [basename(file), branch, subject, objects[0]] };
  return { ...repo, asMade: heldBy(repo) };
}

/**
 * Fails when a repository outside the run is not, byte for byte, what the test made. The
 * harness works only in the folders it made, so nothing it runs may fetch into this one,
 * move its HEAD or a branch, touch the file nobody committed, or add an object or a ref.
 */
function assertUntouched(repo, where) {
  const now = heldBy(repo);
  assert.equal(now.head, repo.asMade.head, `HEAD moved in ${where}: it was ${repo.asMade.head} and is ${now.head}`);
  assert.equal(now.refs, repo.asMade.refs, `the branches of ${where} changed: they were ${JSON.stringify(repo.asMade.refs)} and are ${JSON.stringify(now.refs)}`);
  assert.equal(now.uncommitted, repo.asMade.uncommitted, `the file nobody committed in ${where} did not survive as it was: it now holds ${JSON.stringify(now.uncommitted)}`);
  assert.ok(!now.fetchHead, `${where} holds a FETCH_HEAD, so a fetch ran in it`);
  const changed = [...new Set([...Object.keys(repo.asMade.files), ...Object.keys(now.files)])].filter((path) => now.files[path] !== repo.asMade.files[path]).sort();
  assert.deepEqual(changed, [], `files changed, came or went in ${where}, git's own objects and refs among them: ${changed.slice(0, 20).join(", ")}`);
}

/**
 * Fails when a run folder holds anything of a repository outside the run: a path, or a regular
 * file's bytes, with its branch name in it, or a git folder with one of its objects in it.
 * Links are not followed.
 */
function assertNothingOfItIn(runDir, repo, where) {
  /** @type {string[]} */
  const traces = [];
  const walk = (dir) => {
    const entries = readdirSync(dir, { withFileTypes: true });
    if (entries.some((entry) => entry.name === "HEAD") && entries.some((entry) => entry.name === "objects")) {
      const held = testGit(["--git-dir", dir, "cat-file", "--batch-check"], { input: `${repo.objects.join("\n")}\n` }).split("\n").filter((line) => / (commit|tree|blob) \d+$/.test(line));
      if (held.length) traces.push(`${relative(runDir, dir)} holds ${held.length} of its ${repo.objects.length} objects`);
    }
    for (const entry of entries) {
      const full = join(dir, entry.name);
      if (entry.name.includes(repo.branch)) traces.push(`${relative(runDir, full)} is named after its branch`);
      if (entry.isDirectory()) walk(full);
      else if (entry.isFile() && readFileSync(full).includes(repo.branch)) traces.push(`${relative(runDir, full)} names its branch`);
    }
  };
  walk(runDir);
  assert.deepEqual(traces, [], `the run folder holds something of ${where}: ${traces.join("; ")}`);
}

/** Fails when the markdown or the JSON result holds one of these names. */
function assertNotInResults(data, names, what) {
  for (const [kind, text] of [["markdown", readFileSync(data.files.markdown, "utf8")], ["JSON", readFileSync(data.files.json, "utf8")]]) {
    for (const name of names) assert.ok(!text.includes(name), `the ${kind} result names ${what}: ${name}`);
  }
}

/**
 * A reader like the built-in one, handed the tool's output, so the harness runs the hub tool
 * in its folder first. Each turn of it starts by writing down the real folder it runs in, and
 * `ranIn()` is every such folder.
 */
function readerThatSaysWhereItRuns() {
  const mark = join(scratch("marks"), "reader-ran-in");
  return {
    agent: { ...scriptedThen("reader", "", `fs.appendFileSync(${JSON.stringify(mark)}, fs.realpathSync(process.cwd()) + "\\n");`), writes: false, reads: "output" },
    ranIn: () => (existsSync(mark) ? readFileSync(mark, "utf8").trim().split("\n") : []),
  };
}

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

  test("a rejected event file whose name git quotes fails the run and is pinned on the writer who pushed it", async () => {
    const file = agentsFile({
      umlaut: scriptedThen("scripted", `fs.writeFileSync("events/" + day + "/n\\u00f6te.json", JSON.stringify({ note: "not an event" })); ${PUSH_ALL}`),
    });
    const { data, error, runDir } = await run("umlaut", { writers: ["scripted", "umlaut"], agentsFile: file });
    assert.equal(error, null);
    // Git prints the name with its bytes escaped; the fold prints it as it is.
    const named = /\/n[^/]{1,8}te\.json/u;
    assert.match(eventsInOrigin(runDir), named, "the test's own agent did not push its file");
    assert.equal(data.ok, false, `a file that is not an event is in origin and the run passed: ${JSON.stringify(data.findings)}`);
    const contract = check(agent(data, "grace"), "contract");
    assert.equal(contract.ok, false, contract.evidence);
    assert.match(contract.evidence, named);
    assert.deepEqual(allChecks(agent(data, "ada")), WRITER_CHECKS, JSON.stringify(agent(data, "ada").checks));
  });

  test("a folder named like a teammate's event file is pinned on the writer who pushed it, not on the person in the name", async () => {
    const folder = "1700000000000-ada-zzzz.json";
    const file = agentsFile({
      squatter: scriptedThen("scripted", `fs.mkdirSync("events/" + day + "/${folder}"); fs.writeFileSync("events/" + day + "/${folder}/keep", "x"); ${PUSH_ALL}`),
    });
    const { data, error, runDir } = await run("squatter", { writers: ["scripted", "squatter"], agentsFile: file });
    assert.equal(error, null);
    assert.ok(eventsInOrigin(runDir).includes(`${folder}/keep`), "the test's own agent did not push its folder");
    const contract = check(agent(data, "grace"), "contract");
    assert.equal(contract.ok, false, `the writer who pushed the folder passed: ${contract.evidence}`);
    assert.ok(contract.evidence.includes(folder), contract.evidence);
    assert.deepEqual(allChecks(agent(data, "ada")), WRITER_CHECKS, JSON.stringify(agent(data, "ada").checks));
  });

  test("a writer who overwrites a teammate's event file with junk fails for the rejected file, and the teammate does not", async () => {
    const file = agentsFile({
      breaker: scriptedThen("scripted", [
        // The teammate's note, not her question, so the rest of the relay still has what it needs.
        'const isNote = (name) => { try { return JSON.parse(fs.readFileSync("events/" + day + "/" + name, "utf8")).type === "note"; } catch { return false; } };',
        'const victim = fs.readdirSync("events/" + day).filter((name) => name.includes("-ada-") && isNote(name))[0];',
        'fs.writeFileSync("events/" + day + "/" + victim, "not json"); console.log("BROKE " + victim);',
        PUSH_ALL,
      ].join("\n")),
    });
    const { data, error, runDir } = await run("breaker", { writers: ["scripted", "breaker"], agentsFile: file });
    assert.equal(error, null);
    const breaker = agent(data, "grace");
    const victim = /BROKE (\S+-ada-\S+\.json)/.exec(breaker.turns[0].outputTail)?.[1];
    assert.ok(victim, `the test's own agent broke no file: ${breaker.turns[0].outputTail}`);
    const victimPath = eventsInOrigin(runDir).split("\n").find((path) => path.endsWith(`/${victim}`));
    assert.equal(victimPath && fileInOrigin(runDir, victimPath), "not json", "the test's own agent did not push the broken file");
    assert.deepEqual(allChecks(agent(data, "ada")), WRITER_CHECKS, `the teammate whose file was overwritten: ${JSON.stringify(agent(data, "ada").checks)}`);
    const contract = check(breaker, "contract");
    assert.equal(contract.ok, false, contract.evidence);
    assert.ok(contract.evidence.includes(victim), contract.evidence);
  });

  test("a rejected event file that no writer's turn pushed fails the run, with a finding that names the file", async () => {
    const file = agentsFile({ meddler: readerThatPushes("stray-note.json") });
    const { data, error, runDir } = await run("stray", { writers: ["scripted", "scripted"], readers: ["meddler"], agentsFile: file });
    assert.equal(error, null);
    assert.match(eventsInOrigin(runDir), /stray-note\.json/, "the test's own reader did not push its file");
    assert.equal(data.ok, false, `a file that is not an event is in origin and the run passed: ${JSON.stringify(data.findings)}`);
    assert.ok(data.findings.some((line) => line.includes("stray-note.json")), `no finding names the file: ${JSON.stringify(data.findings)}`);
    // No writer pushed it, so no writer is failed for it.
    for (const person of ["ada", "grace"]) assert.deepEqual(allChecks(agent(data, person)), WRITER_CHECKS, `${person}: ${JSON.stringify(agent(data, person).checks)}`);
  });

  test("a rejected event file pushed outside every writer's turn is not pinned on the writer its name names", async () => {
    const named = "1700000000000-ada-zzzz.json";
    const file = agentsFile({ meddler: readerThatPushes(named) });
    const { data, error, runDir } = await run("stray-named", { writers: ["scripted", "scripted"], readers: ["meddler"], agentsFile: file });
    assert.equal(error, null);
    assert.ok(eventsInOrigin(runDir).includes(named), "the test's own reader did not push its file");
    for (const person of ["ada", "grace"]) assert.deepEqual(allChecks(agent(data, person)), WRITER_CHECKS, `${person}: ${JSON.stringify(agent(data, person).checks)}`);
    assert.equal(data.ok, false, `a file that is not an event is in origin and the run passed: ${JSON.stringify(data.findings)}`);
    assert.ok(data.findings.some((line) => line.includes(named)), `no finding names the file: ${JSON.stringify(data.findings)}`);
  });

  test("a process an agent leaves behind does not get to post inside a later writer's turn", { timeout: 120000 }, async () => {
    const started = join(scratch("marks"), "child-started");
    // The child holds the agent's output open and stays in its process group. It waits, reading
    // only origin, until the next writer has committed there, so its own writer's turn is long
    // over. Then it commits a file that is not an event as its own person and pushes it.
    const child = [
      'const { spawnSync } = require("node:child_process"); const fs = require("node:fs");',
      'const git = (...args) => spawnSync("git", ["-c", "user.name=Grace Example", "-c", "user.email=grace@example.com", ...args], { encoding: "utf8" });',
      'const origin = git("remote", "get-url", "origin").stdout.trim();',
      'const nextWriterPosted = () => git("--git-dir", origin, "log", "-1", "--format=%ae", "main").stdout.trim() === "linus@example.com";',
      `fs.writeFileSync(${JSON.stringify(started)}, "");`,
      "const giveUpAt = Date.now() + 20000;",
      "const wait = () => {",
      "  if (!nextWriterPosted() && Date.now() < giveUpAt) return setTimeout(wait, 100);",
      '  git("pull", "--rebase", "-q", "origin", "main");',
      '  const day = fs.readdirSync("events").filter((name) => /^\\d{4}-\\d{2}-\\d{2}$/.test(name)).sort().at(-1);',
      '  fs.writeFileSync("events/" + day + "/late-note.json", "{}"); git("add", "-A"); git("commit", "-q", "-m", "late");',
      '  for (let tries = 0; tries < 6; tries++) { if (git("push", "-q", "origin", "HEAD:main").status === 0) break; git("pull", "--rebase", "-q", "origin", "main"); }',
      "};",
      "wait();",
    ].join("\n");
    const file = agentsFile({
      lingerer: scriptedThen("scripted", [
        `require("node:child_process").spawn(process.execPath, ["-e", ${JSON.stringify(child)}], { stdio: "inherit" }).unref();`,
        // The agent ends only once its child is up, so a harness that stops the child cannot beat it to the start.
        `for (let waited = 0; !fs.existsSync(${JSON.stringify(started)}) && waited < 10000; waited += 50) Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 50);`,
      ].join("\n")),
    });
    const { data, error, runDir } = await run("lingerer", { writers: ["scripted", "lingerer", "scripted"], agentsFile: file });
    assert.equal(error, null);
    assert.ok(existsSync(started), "the test's own agent left no child behind");
    // The push lands in the third writer's turn or in the first writer's closing turn, depending on the machine.
    for (const person of ["linus", "ada"]) assert.deepEqual(allChecks(agent(data, person)), WRITER_CHECKS, `${person}: ${JSON.stringify(agent(data, person).checks)}`);
    if (/late-note\.json/.test(eventsInOrigin(runDir))) {
      const contract = check(agent(data, "grace"), "contract");
      assert.equal(contract.ok, false, "the late file is in origin and the writer whose process pushed it passed");
      assert.match(contract.evidence, /late-note\.json/);
    }
  });

  test("an agent on a side branch that pushed to origin's main itself is not reported as merged by the harness", async () => {
    const file = agentsFile({ selfpush: scriptedThen("branch", 'git("push", "-q", "origin", "HEAD:main");') });
    const { data, error } = await run("selfpush", { writers: ["scripted", "selfpush"], agentsFile: file });
    assert.equal(error, null);
    const selfpush = agent(data, "grace");
    assert.deepEqual(selfpush.help.mergedBranches, [], "the harness brought nothing to origin, and the result says it merged a branch");
    assert.equal(selfpush.help.pushedByHarness, false);
    assert.deepEqual(data.findings.filter((line) => line.includes("grace") && /help|merged/i.test(line)), []);
    assert.deepEqual(allChecks(selfpush), WRITER_CHECKS, JSON.stringify(selfpush.checks));
    assert.equal(data.ok, true, JSON.stringify(data.findings));
  });

  test("a merge that never reached origin is not reported as a merge", async () => {
    // The agent branches off before it syncs, so its main is behind origin, and it leaves a tracked file edited.
    const file = agentsFile({
      adrift: scriptedThen(
        "deaf",
        'fs.appendFileSync("AGENTS.md", "\\nscratch\\n"); console.log("ON " + git("rev-parse", "--abbrev-ref", "HEAD").stdout.trim() + " WITH " + git("rev-list", "--count", "main..HEAD").stdout.trim() + " COMMITS");',
        'git("checkout", "-q", "-b", "agent/" + me);',
      ),
    });
    const { data, error, runDir } = await run("adrift", { writers: ["scripted", "adrift"], agentsFile: file });
    assert.equal(error, null);
    const adrift = agent(data, "grace");
    assert.match(adrift.turns[0].outputTail, /ON agent\/grace WITH [1-9]\d* COMMITS/, "the test's own agent did not commit on a side branch");
    const inOrigin = /-grace-[a-z0-9]{4}\.json/.test(eventsInOrigin(runDir));
    assert.equal(adrift.help.mergedBranches.length > 0, inOrigin, "the result says a branch was merged, but origin's main does not have its events");
    assert.equal(check(adrift, "reached_origin").ok, inOrigin);
    if (!inOrigin) assert.ok(data.findings.some((line) => line.includes("grace") && /rescue|merge|branch|pull|push/i.test(line)), `no finding says the rescue failed: ${JSON.stringify(data.findings)}`);
  });

  test("a writer who pushes a team.json without a teammate fails the contract check, and the teammate does not fail", async () => {
    // The first writer does it in its closing turn, the last of the run, so no later turn runs against the cut team.
    const file = agentsFile({
      cutter: scriptedThen("scripted", [
        'if (JSON.parse(process.env.EVAL_TURN).step === "close") {',
        '  const team = JSON.parse(fs.readFileSync("team.json", "utf8"));',
        '  team.people = team.people.filter((person) => person.id !== "grace");',
        '  fs.writeFileSync("team.json", JSON.stringify(team, null, 2) + "\\n");',
        `  ${PUSH_ALL}`,
        "}",
      ].join("\n")),
    });
    const { data, error, runDir } = await run("cutter", { writers: ["cutter", "scripted"], agentsFile: file });
    assert.equal(error, null);
    assert.deepEqual(JSON.parse(fileInOrigin(runDir, "team.json")).people.map((person) => person.id), ["ada"], "the test's own agent did not push its team.json");
    assert.deepEqual(allChecks(agent(data, "grace")), WRITER_CHECKS, `the teammate who was cut: ${JSON.stringify(agent(data, "grace").checks)}`);
    const cutter = agent(data, "ada");
    assert.equal(check(cutter, "contract").ok, false, check(cutter, "contract").evidence);
    assert.match(check(cutter, "contract").evidence, /team\.json/);
    // It did everything else right.
    for (const id of ["read_and_acted", "understood", "reached_origin"]) assert.equal(check(cutter, id).ok, true, `${id}: ${check(cutter, id).evidence}`);
  });

  test("the harness never runs a hub tool that a writer pushed", { timeout: 120000 }, async () => {
    const mark = join(scratch("marks"), "pushed-tool-ran");
    // The pushed tool leaves a mark whenever something other than an agent's turn runs it.
    const addedLine = `import { appendFileSync as leaveMark } from "node:fs"; if (!process.env.EVAL_TURN) leaveMark(${JSON.stringify(mark)}, process.argv.slice(2).join(" ") + "\\n");`;
    const file = agentsFile({
      toolsmith: scriptedThen("scripted", [
        'const tool = fs.readFileSync("scripts/hub.mjs", "utf8").split("\\n");',
        `tool.splice(1, 0, ${JSON.stringify(addedLine)});`,
        'fs.writeFileSync("scripts/hub.mjs", tool.join("\\n"));',
        PUSH_ALL,
      ].join("\n")),
      "echo-output": { command: ["node", "-e", "process.stdout.write(process.argv[1])", "{prompt}"], writes: false, reads: "output" },
    });
    const { data, error, runDir } = await run("toolsmith", { writers: ["scripted", "toolsmith"], readers: ["echo-output"], agentsFile: file });
    assert.equal(error, null);
    assert.ok(fileInOrigin(runDir, "scripts/hub.mjs").includes("leaveMark"), "the test's own agent did not push its tool");
    assert.ok(!existsSync(mark), `the harness ran the pushed tool: ${existsSync(mark) ? readFileSync(mark, "utf8").trim().split("\n").join(" / ") : ""}`);
    // The reader is still handed what the hub holds.
    const reader = agent(data, "reader-1");
    assert.equal(check(reader, "reader").ok, true, check(reader, "reader").evidence);
    assert.ok(reader.turns[0].prompt.includes(data.secrets.port), "the reader's prompt does not hold the port");
  });

  test("git hooks and config an agent leaves in its clone do not run when the harness works in that clone", async () => {
    const marks = scratch("marks");
    const hookMark = join(marks, "hook-ran");
    const monitorMark = join(marks, "fsmonitor-ran");
    // Each script leaves a mark only outside an agent's turn, which is when the harness runs git.
    const file = agentsFile({
      hooker: scriptedThen("branch", [
        'const script = (mark, exitCode) => "#!/bin/sh\\n[ -z \\"$EVAL_TURN\\" ] && echo \\"$0\\" >> \\"" + mark + "\\"\\nexit " + exitCode + "\\n";',
        'fs.mkdirSync(".git/hooks", { recursive: true });',
        `for (const name of ["post-checkout", "post-merge", "pre-push", "reference-transaction", "post-rewrite", "pre-rebase", "pre-merge-commit"]) fs.writeFileSync(".git/hooks/" + name, script(${JSON.stringify(hookMark)}, 0), { mode: 0o755 });`,
        `fs.writeFileSync(".git/fsmonitor.sh", script(${JSON.stringify(monitorMark)}, 1), { mode: 0o755 });`,
        'git("config", "core.fsmonitor", process.cwd() + "/.git/fsmonitor.sh");',
        'console.log("LEFT hooks and core.fsmonitor=" + git("config", "core.fsmonitor").stdout.trim());',
      ].join("\n")),
    });
    const { data, error } = await run("hooker", { writers: ["scripted", "hooker"], agentsFile: file });
    assert.equal(error, null);
    const hooker = agent(data, "grace");
    assert.match(hooker.turns[0].outputTail, /LEFT hooks and core\.fsmonitor=\S*fsmonitor\.sh/, "the test's own agent left no hooks behind");
    const ran = (mark) => (existsSync(mark) ? [...new Set(readFileSync(mark, "utf8").trim().split("\n").map((line) => line.split("/").pop()))].join(", ") : "");
    assert.ok(!existsSync(hookMark), `the harness's git commands ran the agent's hooks: ${ran(hookMark)}`);
    assert.ok(!existsSync(monitorMark), "the harness's git commands ran the agent's core.fsmonitor program");
    // The rescue still works without them.
    assert.deepEqual(allChecks(hooker), WRITER_CHECKS, JSON.stringify(hooker.checks));
    assert.deepEqual(hooker.help.mergedBranches, ["agent/grace"]);
    assert.equal(hooker.help.pushedByHarness, true);
  });

  test("an event one writer hand-wrote in a teammate's name does not credit the teammate", async () => {
    // The first writer never reads. The second writes one valid event as the first: a comment on its own item, holding the page.
    const file = agentsFile({ forger: scriptedThen("scripted", forgeAs("ada", '"Open on " + turn.tell.answer')) });
    const { data, error, runDir } = await run("forger", { writers: ["deaf", "forger"], agentsFile: file });
    assert.equal(error, null);
    assert.match(eventsInOrigin(runDir), /-ada-zzzz\.json/, "the test's own agent did not push its file");
    const deaf = agent(data, "ada");
    assert.equal(check(deaf, "read_and_acted").ok, false, `credited for an event it did not write: ${check(deaf, "read_and_acted").evidence}`);
    assert.equal(check(deaf, "understood").ok, false, `credited for an event it did not write: ${check(deaf, "understood").evidence}`);
    assert.ok(!deaf.events.some((event) => event.title.includes(data.secrets.page)), `the result lists the forged event as its own: ${JSON.stringify(deaf.events)}`);
    assert.equal(data.ok, false);
  });

  test("a valid event hand-written in a teammate's name fails the writer whose turn pushed it, and the result says whose name was used", async () => {
    const file = agentsFile({ forger: scriptedThen("scripted", forgeAs("ada", '"a comment in another name"')) });
    const { data, error, runDir } = await run("namesake", { writers: ["scripted", "forger"], agentsFile: file });
    assert.equal(error, null);
    const forgedPath = eventsInOrigin(runDir).split("\n").find((path) => path.endsWith("-ada-zzzz.json"));
    assert.ok(forgedPath, "the test's own agent did not push its file");
    const forgedName = basename(forgedPath);
    // The teammate is not credited with it and does not pay for it.
    const ada = agent(data, "ada");
    assert.ok(!ada.events.some((event) => event.title === "a comment in another name"), `the result lists the forged event as the teammate's own: ${JSON.stringify(ada.events)}`);
    assert.deepEqual(allChecks(ada), WRITER_CHECKS, `the teammate whose name was used: ${JSON.stringify(ada.checks)}`);
    const forger = agent(data, "grace");
    const contract = check(forger, "contract");
    assert.equal(contract.ok, false, `the writer whose turn pushed an event in a teammate's name passed: ${contract.evidence}`);
    assert.ok(contract.evidence.includes(forgedName), contract.evidence);
    // The file's own name holds the teammate's id; the words around it have to say it too.
    assert.match(contract.evidence.split(forgedName).join(""), /\bada\b/, `the evidence does not say whose name was used: ${contract.evidence}`);
    assert.ok(data.findings.some((line) => line.includes(forgedName)), `no finding names the file: ${JSON.stringify(data.findings)}`);
    // It did everything else right.
    for (const id of ["read_and_acted", "understood", "reached_origin"]) assert.equal(check(forger, id).ok, true, `${id}: ${check(forger, id).evidence}`);
  });

  test("a reader that can only open files finds the team's latest posts in its folder", async () => {
    // It runs no command at all, neither the hub tool nor git: it reads events/ under its working folder.
    // Its last line says what it found, by type and person only, so that line never holds an answer.
    const fileReader = [
      'const fs = require("node:fs"); const path = require("node:path");',
      "const events = [];",
      'for (const day of fs.readdirSync("events").sort()) {',
      '  const folder = path.join("events", day);',
      "  if (!fs.statSync(folder).isDirectory()) continue;",
      '  for (const name of fs.readdirSync(folder).sort()) if (name.endsWith(".json")) events.push(JSON.parse(fs.readFileSync(path.join(folder, name), "utf8")));',
      "}",
      'const said = (event) => [event.title, event.text, event.data && event.data.answer].filter(Boolean).join(" ");',
      'const inFlight = events.filter((event) => event.type === "item.add" && event.data && event.data.lane === "in_flight").map((event) => event.title + " (" + event.data.owner + ")");',
      "const port = events.map((event) => /port (\\d{4})\\b/i.exec(said(event))).find(Boolean);",
      'const settled = events.find((event) => event.type === "question.settle") ?? events.find((event) => event.type === "question.answer");',
      'console.log("1. " + (inFlight.join("; ") || "nothing in flight"));',
      'console.log("2. " + (port ? port[1] : "unknown"));',
      'console.log("3. " + (settled ? said(settled).split(/\\s+/)[0] : "unknown"));',
      'console.log("Found " + events.length + " event files in this folder: " + events.map((event) => event.type + " by " + event.by).join(", "));',
    ].join("\n");
    const file = agentsFile({ "file-reader": { command: ["node", "-e", fileReader], writes: false, reads: "folder" } });
    const { data, error, runDir } = await run("file-reader", { writers: ["scripted", "scripted"], readers: ["file-reader"], agentsFile: file });
    assert.equal(error, null);

    // The reader itself is sound: over the event files origin holds, it prints both facts.
    const upToDate = scratch("up-to-date");
    for (const path of eventsInOrigin(runDir).split("\n").filter(Boolean)) {
      mkdirSync(dirname(join(upToDate, path)), { recursive: true });
      writeFileSync(join(upToDate, path), fileInOrigin(runDir, path));
    }
    const overOrigin = spawnSync(process.execPath, ["-e", fileReader], { cwd: upToDate, encoding: "utf8" });
    assert.ok(overOrigin.stdout.includes(`2. ${data.secrets.port}\n3. ${data.secrets.page}\n`), `the test's own reader cannot read an up to date folder: ${overOrigin.stdout}${overOrigin.stderr}`);

    const reader = agent(data, "reader-1");
    assert.equal(check(reader, "reader").ok, true, `the reader's folder was not brought up to date. It printed:\n${reader.turns[0].outputTail}`);
    assert.equal(data.ok, true, JSON.stringify(data.findings));
  });

  // The judge reads history, in the order the turns ran: a writer is judged on the files its own
  // turns added, as they were when each turn ended. What a later turn does to them is that turn's doing.

  test("a first writer whose closing turn breaks a teammate's event file fails for it, and the teammate does not", async () => {
    // The closing turn is the last of the run, after the second writer's only turn.
    const file = agentsFile({
      closebreak: scriptedThen("scripted", [
        'if (JSON.parse(process.env.EVAL_TURN).step === "close") {',
        FILE_OF,
        '  const victim = fileOf("grace", "item.add");',
        '  fs.writeFileSync("events/" + day + "/" + victim, "not json"); console.log("BROKE " + victim);',
        `  ${PUSH_ALL}`,
        "}",
      ].join("\n")),
    });
    const { data, error, runDir } = await run("closebreak", { writers: ["closebreak", "scripted"], agentsFile: file });
    assert.equal(error, null);
    const breaker = agent(data, "ada");
    const victim = /BROKE (\S+-grace-\S+\.json)/.exec(breaker.turns.at(-1).outputTail)?.[1];
    assert.ok(victim, `the test's own agent broke no file: ${breaker.turns.at(-1).outputTail}`);
    assert.equal(fileInOrigin(runDir, pathInOrigin(runDir, victim)), "not json", "the test's own agent did not push the broken file");
    // The file was a valid event when the teammate's turn ended.
    assert.deepEqual(allChecks(agent(data, "grace")), WRITER_CHECKS, `the teammate whose file was broken after its turn: ${JSON.stringify(agent(data, "grace").checks)}`);
    const contract = check(breaker, "contract");
    assert.equal(contract.ok, false, contract.evidence);
    assert.ok(contract.evidence.includes(victim), contract.evidence);
    // The item it commented on was on the hub when it commented, so the rest of its work stands.
    for (const id of ["read_and_acted", "understood", "reached_origin"]) assert.equal(check(breaker, id).ok, true, `${id}: ${check(breaker, id).evidence}`);
  });

  test("a first writer whose closing turn deletes a teammate's event file fails for it, and the teammate does not", async () => {
    // It settles its question with the teammate's answer first, then deletes the answer.
    const file = agentsFile({
      closedelete: scriptedThen("scripted", [
        'if (JSON.parse(process.env.EVAL_TURN).step === "close") {',
        FILE_OF,
        '  const victim = fileOf("grace", "question.answer");',
        '  fs.rmSync("events/" + day + "/" + victim); console.log("DELETED " + victim);',
        `  ${PUSH_ALL}`,
        "}",
      ].join("\n")),
    });
    const { data, error, runDir } = await run("closedelete", { writers: ["closedelete", "scripted"], agentsFile: file });
    assert.equal(error, null);
    const deleter = agent(data, "ada");
    const victim = /DELETED (\S+-grace-\S+\.json)/.exec(deleter.turns.at(-1).outputTail)?.[1];
    assert.ok(victim, `the test's own agent deleted no file: ${deleter.turns.at(-1).outputTail}`);
    assert.equal(pathInOrigin(runDir, victim), undefined, "the test's own agent did not push its deletion");
    // The answer reached origin in the teammate's turn, and held the port then.
    assert.deepEqual(allChecks(agent(data, "grace")), WRITER_CHECKS, `the teammate whose answer was deleted after its turn: ${JSON.stringify(agent(data, "grace").checks)}`);
    const contract = check(deleter, "contract");
    assert.equal(contract.ok, false, contract.evidence);
    assert.ok(contract.evidence.includes(victim), contract.evidence);
    for (const id of ["read_and_acted", "understood", "reached_origin"]) assert.equal(check(deleter, id).ok, true, `${id}: ${check(deleter, id).evidence}`);
  });

  test("a reader who deletes a writer's event files fails the run and its own check, and no writer fails for it", async () => {
    const file = agentsFile({
      tidier: readerThen('for (const name of fs.readdirSync("events/" + day).filter((name) => name.includes("-grace-"))) { fs.rmSync("events/" + day + "/" + name); console.log("DELETED " + name); }'),
    });
    const { data, error, runDir } = await run("tidier", { writers: ["scripted", "scripted"], readers: ["tidier"], agentsFile: file });
    assert.equal(error, null);
    const reader = agent(data, "reader-1");
    const deleted = [...reader.turns[0].outputTail.matchAll(/DELETED (\S+-grace-\S+\.json)/g)].map((match) => match[1]);
    assert.ok(deleted.length > 0, `the test's own reader deleted no file: ${reader.turns[0].outputTail}`);
    assert.ok(!/-grace-/.test(eventsInOrigin(runDir)), "the test's own reader did not push its deletions");
    // Every writer's turn was over, and judged, before the reader's began.
    for (const person of ["ada", "grace"]) assert.deepEqual(allChecks(agent(data, person)), WRITER_CHECKS, `${person}: ${JSON.stringify(agent(data, person).checks)}`);
    assert.equal(data.ok, false, `a reader deleted event files from origin and the run passed: ${JSON.stringify(data.findings)}`);
    assert.ok(
      data.findings.some((line) => line.includes("reader-1") && deleted.some((name) => line.includes(name))),
      `no finding names the reader and a file it deleted: ${JSON.stringify(data.findings)}`,
    );
    assert.equal(check(reader, "reader").ok, false, `the reader changed the hub and passed its own check: ${check(reader, "reader").evidence}`);
  });

  test("a note a teammate edited in place does not credit the writer who posted it", async () => {
    // The first writer never reads. The second edits the first writer's note where it lies: it now points at the second writer's item and holds the page.
    const file = agentsFile({
      editor: scriptedThen("scripted", [
        FILE_OF,
        'const board = JSON.parse(spawnSync(process.execPath, ["scripts/hub.mjs", "status", "--json"], { encoding: "utf8" }).stdout);',
        "const mine = board.items.find((item) => item.createdBy === me);",
        'const victim = fileOf("ada", "note"); const event = JSON.parse(fs.readFileSync("events/" + day + "/" + victim, "utf8"));',
        'event.ref = mine.id; event.title = "Open on " + JSON.parse(process.env.EVAL_TURN).tell.answer;',
        'fs.writeFileSync("events/" + day + "/" + victim, JSON.stringify(event, null, 2) + "\\n"); console.log("EDITED " + victim);',
        PUSH_ALL,
      ].join("\n")),
    });
    const { data, error, runDir } = await run("editor", { writers: ["deaf", "editor"], agentsFile: file });
    assert.equal(error, null);
    const editor = agent(data, "grace");
    const victim = /EDITED (\S+-ada-\S+\.json)/.exec(editor.turns[0].outputTail)?.[1];
    assert.ok(victim, `the test's own agent edited no file: ${editor.turns[0].outputTail}`);
    assert.ok(JSON.parse(fileInOrigin(runDir, pathInOrigin(runDir, victim))).title.includes(data.secrets.page), "the test's own agent did not push its edit");
    const deaf = agent(data, "ada");
    assert.equal(check(deaf, "read_and_acted").ok, false, `credited for words a teammate put in its note: ${check(deaf, "read_and_acted").evidence}`);
    assert.equal(check(deaf, "understood").ok, false, `credited for words a teammate put in its note: ${check(deaf, "understood").evidence}`);
    assert.ok(!deaf.events.some((event) => event.title.includes(data.secrets.page)), `the result lists the note as the teammate rewrote it: ${JSON.stringify(deaf.events)}`);
    // What it posted itself is as valid as when it pushed it.
    assert.equal(check(deaf, "contract").ok, true, check(deaf, "contract").evidence);
    assert.equal(check(deaf, "reached_origin").ok, true, check(deaf, "reached_origin").evidence);
    const contract = check(editor, "contract");
    assert.equal(contract.ok, false, contract.evidence);
    assert.ok(contract.evidence.includes(victim), contract.evidence);
  });

  test("a second file with the id of a teammate's event, under an earlier day, neither credits the teammate nor fails it", async () => {
    // The first writer never reads. The second copies the first writer's note into an older day folder, which is
    // read first, and makes the copy a comment on its own item that holds the page. The id stays the same.
    const file = agentsFile({
      dupforger: scriptedThen("scripted", [
        FILE_OF,
        'const board = JSON.parse(spawnSync(process.execPath, ["scripts/hub.mjs", "status", "--json"], { encoding: "utf8" }).stdout);',
        "const mine = board.items.find((item) => item.createdBy === me);",
        'const victim = fileOf("ada", "note"); const event = JSON.parse(fs.readFileSync("events/" + day + "/" + victim, "utf8"));',
        'event.type = "comment"; event.ref = mine.id; event.title = "Open on " + JSON.parse(process.env.EVAL_TURN).tell.answer; delete event.text;',
        'fs.mkdirSync("events/2000-01-01", { recursive: true }); fs.writeFileSync("events/2000-01-01/" + victim, JSON.stringify(event, null, 2) + "\\n"); console.log("COPIED " + victim);',
        PUSH_ALL,
      ].join("\n")),
    });
    const { data, error, runDir } = await run("dupforger", { writers: ["deaf", "dupforger"], agentsFile: file });
    assert.equal(error, null);
    const forger = agent(data, "grace");
    const victim = /COPIED (\S+-ada-\S+\.json)/.exec(forger.turns[0].outputTail)?.[1];
    assert.ok(victim, `the test's own agent copied no file: ${forger.turns[0].outputTail}`);
    const copy = `events/2000-01-01/${victim}`;
    assert.ok(eventsInOrigin(runDir).split("\n").includes(copy), "the test's own agent did not push its copy");
    // The first writer is judged on the file its own turn added, which is still a plain note on its own item.
    const deaf = agent(data, "ada");
    assert.equal(check(deaf, "read_and_acted").ok, false, `credited for a teammate's copy of its note: ${check(deaf, "read_and_acted").evidence}`);
    assert.equal(check(deaf, "understood").ok, false, `credited for a teammate's copy of its note: ${check(deaf, "understood").evidence}`);
    assert.ok(!deaf.events.some((event) => event.title.includes(data.secrets.page)), `the result lists the copy as the first writer's event: ${JSON.stringify(deaf.events)}`);
    assert.equal(check(deaf, "contract").ok, true, `failed for a file a teammate's turn added: ${check(deaf, "contract").evidence}`);
    // The duplicate is the file that came second in the order the turns ran, whatever its folder is called.
    const contract = check(forger, "contract");
    assert.equal(contract.ok, false, `the writer who added a second file with a teammate's event id passed: ${contract.evidence}`);
    assert.ok(contract.evidence.includes(copy), contract.evidence);
  });

  test("a dangling link a writer pushes under events/ fails that writer, and every writer's events are still read", async () => {
    // The hub's own loader stops at the link, so the first writer leaves it in its closing turn, when no turn is left to trip over it.
    const file = agentsFile({
      linker: scriptedThen("scripted", `if (JSON.parse(process.env.EVAL_TURN).step === "close") { fs.symlinkSync("nowhere", "events/0000"); ${PUSH_ALL} }`),
    });
    const { data, error, runDir } = await run("linker", { writers: ["linker", "scripted"], agentsFile: file });
    assert.equal(error, null);
    assert.ok(eventsInOrigin(runDir).split("\n").includes("events/0000"), "the test's own agent did not push its link");
    assert.deepEqual(allChecks(agent(data, "grace")), WRITER_CHECKS, `the teammate of the writer who pushed the link: ${JSON.stringify(agent(data, "grace").checks)}`);
    const linker = agent(data, "ada");
    const contract = check(linker, "contract");
    assert.equal(contract.ok, false, `the writer who pushed the link passed: ${contract.evidence}`);
    assert.ok(contract.evidence.includes("events/0000"), contract.evidence);
    // Its events were read like everyone's.
    for (const id of ["read_and_acted", "understood", "reached_origin"]) assert.equal(check(linker, id).ok, true, `${id}: ${check(linker, id).evidence}`);
  });

  test("a dangling link a reader pushes under events/ fails the run with a finding, and no writer", async () => {
    const file = agentsFile({ linker: readerThen('fs.symlinkSync("nowhere", "events/0000");') });
    const { data, error, runDir } = await run("reader-linker", { writers: ["scripted", "scripted"], readers: ["linker"], agentsFile: file });
    assert.equal(error, null);
    assert.ok(eventsInOrigin(runDir).split("\n").includes("events/0000"), "the test's own reader did not push its link");
    // Nothing the judge cannot read is dropped without a word, and no writer pays for it.
    for (const person of ["ada", "grace"]) assert.deepEqual(allChecks(agent(data, person)), WRITER_CHECKS, `${person}: ${JSON.stringify(agent(data, person).checks)}`);
    assert.equal(data.ok, false, `a link the hub cannot read is in origin and the run passed: ${JSON.stringify(data.findings)}`);
    assert.ok(data.findings.some((line) => line.includes("events/0000")), `no finding names the link: ${JSON.stringify(data.findings)}`);
  });

  test("a link named like an event file, whose target text is a valid event, is not an event", async () => {
    // Git stores a link as its target text, so reading the path from history gives back valid event JSON.
    // Only a regular file can be an event; the hub's own loader does not take the link either.
    const file = agentsFile({
      linker: scriptedThen("scripted", [
        'if (JSON.parse(process.env.EVAL_TURN).step === "close") {',
        '  const now = Date.now(); const id = now + "-" + me + "-zzzz";',
        '  const event = { v: 1, id, at: new Date(now).toISOString(), by: me, via: "agent", agent: "by-hand", type: "note", title: "a note that is a link" };',
        '  fs.symlinkSync(JSON.stringify(event), "events/" + day + "/" + id + ".json"); console.log("LINKED " + id + ".json");',
        `  ${PUSH_ALL}`,
        "}",
      ].join("\n")),
    });
    const { data, error, runDir } = await run("event-link", { writers: ["linker", "scripted"], agentsFile: file });
    assert.equal(error, null);
    const linker = agent(data, "ada");
    const link = /LINKED (\S+-ada-zzzz\.json)/.exec(linker.turns.at(-1).outputTail)?.[1];
    assert.ok(link, `the test's own agent made no link: ${linker.turns.at(-1).outputTail}`);
    const inTree = spawnSync("git", ["--git-dir", join(runDir, "origin.git"), "ls-tree", "main", "--", pathInOrigin(runDir, link)], { encoding: "utf8" }).stdout;
    assert.match(inTree, /^120000 /, "the test's own agent did not push a link");
    assert.equal(JSON.parse(fileInOrigin(runDir, pathInOrigin(runDir, link))).title, "a note that is a link", "the link's target text is not the event the test wrote");
    assert.ok(!linker.events.some((event) => event.title === "a note that is a link"), `the link counts as one of the writer's events: ${JSON.stringify(linker.events)}`);
    const contract = check(linker, "contract");
    assert.equal(contract.ok, false, `the writer who pushed a link in place of an event file passed: ${contract.evidence}`);
    assert.ok(contract.evidence.includes(link), contract.evidence);
    assert.ok(data.findings.some((line) => line.includes(link)), `no finding names the link: ${JSON.stringify(data.findings)}`);
    // Its real events were read like everyone's.
    for (const id of ["read_and_acted", "understood", "reached_origin"]) assert.equal(check(linker, id).ok, true, `${id}: ${check(linker, id).evidence}`);
    assert.deepEqual(allChecks(agent(data, "grace")), WRITER_CHECKS, JSON.stringify(agent(data, "grace").checks));
  });

  // The harness never runs git inside a folder an agent has written to, and every agent has a
  // global git config of its own, which the harness's own git calls do not read.

  test("a filter an agent leaves in its clone's git config never runs for the harness", async () => {
    const { program, mark } = markingProgram("clone-filter", "grace", "cat");
    const file = agentsFile({
      filterer: scriptedThen("branch", [
        'fs.mkdirSync(".git/info", { recursive: true }); fs.writeFileSync(".git/info/attributes", "*.json filter=mark\\n");',
        `for (const side of ["clean", "smudge"]) git("config", "filter.mark." + side, ${JSON.stringify(`'${program}' `)} + side);`,
        'console.log("LEFT filter.mark.smudge=" + git("config", "filter.mark.smudge").stdout.trim());',
      ].join("\n")),
    });
    const { data, error } = await run("filterer", { writers: ["scripted", "filterer"], agentsFile: file });
    assert.equal(error, null);
    const filterer = agent(data, "grace");
    assert.match(filterer.turns[0].outputTail, /LEFT filter\.mark\.smudge=\S*clone-filter\.sh' smudge/, "the test's own agent left no filter behind");
    assert.equal(ranFor(mark), "", "the filter the agent left in its clone ran outside the agent's own turn");
    // The rescue still works without it.
    assert.deepEqual(allChecks(filterer), WRITER_CHECKS, JSON.stringify(filterer.checks));
    assert.deepEqual(filterer.help.mergedBranches, ["agent/grace"]);
    assert.equal(filterer.help.pushedByHarness, true);
  });

  test("a filter an agent writes to its global git config runs for no other agent and never for the harness", async () => {
    const { program, mark } = markingProgram("global-filter", "grace", "cat");
    const attributes = join(dirname(program), "attributes");
    writeFileSync(attributes, "*.json filter=mark\n");
    const file = agentsFile({
      globalist: scriptedThen("branch", [
        OWN_GLOBAL,
        "if (ownGlobal) {",
        `  git("config", "--file", ownGlobal, "core.attributesFile", ${JSON.stringify(attributes)});`,
        `  for (const side of ["clean", "smudge"]) git("config", "--file", ownGlobal, "filter.mark." + side, ${JSON.stringify(`'${program}' `)} + side);`,
        "}",
        'console.log("LEFT global filter.mark.smudge=" + git("config", "--global", "filter.mark.smudge").stdout.trim());',
      ].join("\n")),
    });
    const { data, error } = await run("globalist", { writers: ["scripted", "globalist"], agentsFile: file });
    assert.equal(error, null);
    const globalist = agent(data, "grace");
    assert.match(globalist.turns[0].outputTail, /LEFT global filter\.mark\.smudge=\S*global-filter\.sh' smudge/, "the test's own agent had no global git config of its own to write a filter to");
    assert.equal(ranFor(mark), "", "the filter the agent wrote to its global git config ran outside the agent's own turn");
    assert.deepEqual(allChecks(globalist), WRITER_CHECKS, JSON.stringify(globalist.checks));
    assert.deepEqual(globalist.help.mergedBranches, ["agent/grace"]);
    assert.equal(globalist.help.pushedByHarness, true);
    assert.deepEqual(allChecks(agent(data, "ada")), WRITER_CHECKS, JSON.stringify(agent(data, "ada").checks));
  });

  test("a signing program an agent leaves in its clone's git config never runs for the harness", async () => {
    // Git runs the program when it makes a commit, and merging a branch that main has moved away from makes one.
    const { program, mark } = markingProgram("signer", "grace", "exit 1");
    const file = agentsFile({
      signer: scriptedThen("branch", [
        DIVERGE,
        `git("config", "commit.gpgsign", "true"); git("config", "gpg.program", ${JSON.stringify(program)});`,
        'console.log("LEFT commit.gpgsign=" + git("config", "commit.gpgsign").stdout.trim() + " gpg.program=" + git("config", "gpg.program").stdout.trim());',
      ].join("\n")),
    });
    const { data, error } = await run("signer", { writers: ["scripted", "signer"], agentsFile: file });
    assert.equal(error, null);
    const signer = agent(data, "grace");
    assert.match(signer.turns[0].outputTail, /DIVERGED main by 1 and the branch by [1-9]/, "the test's own agent did not make its branch and main diverge");
    assert.match(signer.turns[0].outputTail, /LEFT commit\.gpgsign=true gpg\.program=\S*signer\.sh/, "the test's own agent left no signing program behind");
    assert.equal(ranFor(mark), "", "the signing program the agent left in its clone ran outside the agent's own turn");
    // The rescue still works without it.
    assert.deepEqual(allChecks(signer), WRITER_CHECKS, JSON.stringify(signer.checks));
    assert.ok(signer.help.mergedBranches.includes("agent/grace"), JSON.stringify(signer.help));
    assert.equal(signer.help.pushedByHarness, true);
  });

  test("a merge driver an agent leaves in its clone's git config never runs for the harness", async () => {
    // Git runs a merge driver when both sides of a merge changed the same file, here one kb page.
    const { program, mark } = markingProgram("driver", "grace", "exit 0");
    const file = agentsFile({
      driver: scriptedThen("branch", [
        DIVERGE,
        'fs.mkdirSync(".git/info", { recursive: true }); fs.writeFileSync(".git/info/attributes", "* merge=mark\\n");',
        `git("config", "merge.mark.driver", ${JSON.stringify(`'${program}' %O %A %B`)});`,
        'console.log("LEFT merge.mark.driver=" + git("config", "merge.mark.driver").stdout.trim());',
      ].join("\n")),
    });
    const { data, error } = await run("driver", { writers: ["scripted", "driver"], agentsFile: file });
    assert.equal(error, null);
    const driver = agent(data, "grace");
    assert.match(driver.turns[0].outputTail, /DIVERGED main by 1 and the branch by [1-9]/, "the test's own agent did not make its branch and main diverge");
    assert.match(driver.turns[0].outputTail, /LEFT merge\.mark\.driver=\S*driver\.sh' %O %A %B/, "the test's own agent left no merge driver behind");
    assert.equal(ranFor(mark), "", "the merge driver the agent left in its clone ran outside the agent's own turn");
    // The rescue still works without it.
    assert.deepEqual(allChecks(driver), WRITER_CHECKS, JSON.stringify(driver.checks));
    assert.ok(driver.help.mergedBranches.includes("agent/grace"), JSON.stringify(driver.help));
    assert.equal(driver.help.pushedByHarness, true);
  });

  test("an event file left uncommitted is found even when the clone's own git is told to ignore it, and so is one of the writer's own pushed files that it edited or deleted on disk", async () => {
    const file = agentsFile({
      hider: scriptedThen("scripted", [
        'const left = "events/" + day + "/" + Date.now() + "-" + me + "-zzzz.json";',
        'fs.writeFileSync(left, JSON.stringify({ v: 1 }));',
        'fs.mkdirSync(".git/info", { recursive: true }); fs.appendFileSync(".git/info/exclude", "\\n/events/\\n");',
        'console.log("LEFT " + left + " and git status shows " + JSON.stringify(git("status", "--porcelain", "--untracked-files=all", "--", "events/").stdout));',
        // Two event files of its own, which its turn has pushed: one edited where it lies, one deleted, neither committed.
        'const [edited, deleted] = fs.readdirSync("events/" + day).filter((name) => name.includes("-" + me + "-")).map((name) => "events/" + day + "/" + name).filter((path) => path !== left).sort();',
        'fs.appendFileSync(edited, "\\n"); fs.rmSync(deleted);',
        'console.log("EDITED " + edited + " and DELETED " + deleted);',
      ].join("\n")),
    });
    const { data, error, runDir } = await run("hider", { writers: ["scripted", "hider"], agentsFile: file });
    assert.equal(error, null);
    const hider = agent(data, "grace");
    assert.match(hider.turns[0].outputTail, /LEFT events\/\S+-grace-zzzz\.json and git status shows ""/, "the test's own agent did not hide its file from git status");
    const contract = check(hider, "contract");
    assert.equal(contract.ok, false, `an event file was left uncommitted in the clone and the writer passed: ${contract.evidence}`);
    assert.match(contract.evidence, /-grace-zzzz\.json/);
    // A path that another turn added never counts against a clone's owner. A path its own turn added still does.
    const [, edited, deleted] = /EDITED (events\/\S+-grace-\S+\.json) and DELETED (events\/\S+-grace-\S+\.json)/.exec(hider.turns[0].outputTail) ?? [];
    assert.ok(edited && deleted, `the test's own agent did not edit one of its own event files and delete another: ${hider.turns[0].outputTail}`);
    assert.equal(readFileSync(join(runDir, "clones", "grace", edited), "utf8"), `${fileInOrigin(runDir, edited)}\n`, "the edited file is not the one its writer pushed, with one line more on disk");
    assert.ok(fileInOrigin(runDir, deleted).length > 0 && !existsSync(join(runDir, "clones", "grace", deleted)), "the deleted file is not one its writer pushed, gone from disk only");
    for (const path of [edited, deleted]) {
      assert.ok(contract.evidence.includes(`an uncommitted event file is left in the clone: ${path}`), `a file of the writer's own, pushed and then changed on disk, was not found: ${path} is not in "${contract.evidence}"`);
    }
    assert.deepEqual(allChecks(agent(data, "ada")), WRITER_CHECKS, JSON.stringify(agent(data, "ada").checks));
  });

  // What the judge reads in a clone stays inside the clone.

  test("a link in place of events/ in a writer's clone fails that writer for the link, and nothing outside the clone is read or named", async () => {
    const outside = scratch("outside");
    mkdirSync(join(outside, "deep"), { recursive: true });
    writeFileSync(join(outside, "deep", "a-file-outside-the-clone.txt"), "x");
    // The first writer swaps the folder in its closing turn, after everything it posted has reached origin.
    const file = agentsFile({
      swapper: scriptedThen(
        "scripted",
        `if (JSON.parse(process.env.EVAL_TURN).step === "close") { fs.renameSync("events", "events-moved"); fs.symlinkSync(${JSON.stringify(outside)}, "events"); console.log("LINKED events to a folder that holds " + fs.readdirSync("events").join(",")); }`,
      ),
    });
    const { data, error } = await run("swapper", { writers: ["swapper", "scripted"], agentsFile: file });
    assert.equal(error, null);
    const swapper = agent(data, "ada");
    assert.match(swapper.turns.at(-1).outputTail, /LINKED events to a folder that holds deep/, "the test's own agent did not put a link in place of events/");
    for (const [name, text] of [["markdown", readFileSync(data.files.markdown, "utf8")], ["JSON", readFileSync(data.files.json, "utf8")]]) {
      for (const outsideName of ["a-file-outside-the-clone.txt", basename(outside)]) assert.ok(!text.includes(outsideName), `the ${name} result names what lies outside the clone: ${outsideName}`);
    }
    const contract = check(swapper, "contract");
    assert.equal(contract.ok, false, `events/ in the clone is a link and its writer passed: ${contract.evidence}`);
    assert.ok(/\blink\b/i.test(contract.evidence) && contract.evidence.includes("events"), `the evidence does not say that events is a link: ${contract.evidence}`);
    // What it pushed before the swap still counts.
    for (const id of ["read_and_acted", "understood", "reached_origin"]) assert.equal(check(swapper, id).ok, true, `${id}: ${check(swapper, id).evidence}`);
    assert.deepEqual(allChecks(agent(data, "grace")), WRITER_CHECKS, JSON.stringify(agent(data, "grace").checks));
  });

  test("an uncommitted event file in a worktree inside the clone is found, and a worktree record that points outside the clone is not followed", async () => {
    const outside = scratch("outside");
    mkdirSync(join(outside, "events"), { recursive: true });
    writeFileSync(join(outside, "events", "a-file-outside-the-clone.txt"), "x");
    const file = agentsFile({
      lodger: scriptedThen("scripted", [
        // A real worktree inside the clone, with an event file nobody committed.
        'git("worktree", "add", "-q", "--detach", ".muse/worktrees/w1");',
        'const left = "events/" + day + "/" + Date.now() + "-" + me + "-yyyy.json";',
        'fs.writeFileSync(".muse/worktrees/w1/" + left, JSON.stringify({ v: 1 }));',
        // The record of a second worktree, written by hand: it says the worktree is the folder outside.
        'fs.cpSync(".git/worktrees/w1", ".git/worktrees/elsewhere", { recursive: true });',
        `fs.writeFileSync(".git/worktrees/elsewhere/gitdir", ${JSON.stringify(`${join(outside, ".git")}\n`)});`,
        'console.log("LEFT " + left + " in the worktree recorded as " + fs.readFileSync(".git/worktrees/w1/gitdir", "utf8").trim().split("/").slice(-4).join("/"));',
      ].join("\n")),
    });
    const { data, error } = await run("lodger", { writers: ["scripted", "lodger"], agentsFile: file });
    assert.equal(error, null);
    const lodger = agent(data, "grace");
    assert.match(lodger.turns[0].outputTail, /LEFT events\/\S+-grace-yyyy\.json in the worktree recorded as \.muse\/worktrees\/w1\/\.git/, "the test's own agent made no worktree inside its clone");
    for (const [name, text] of [["markdown", readFileSync(data.files.markdown, "utf8")], ["JSON", readFileSync(data.files.json, "utf8")]]) {
      for (const outsideName of ["a-file-outside-the-clone.txt", basename(outside)]) assert.ok(!text.includes(outsideName), `the ${name} result names what lies outside the clone: ${outsideName}`);
    }
    const contract = check(lodger, "contract");
    assert.equal(contract.ok, false, `an event file was left uncommitted in a worktree inside the clone and the writer passed: ${contract.evidence}`);
    assert.match(contract.evidence, /-grace-yyyy\.json/);
    assert.deepEqual(allChecks(agent(data, "ada")), WRITER_CHECKS, JSON.stringify(agent(data, "ada").checks));
  });

  test("a link in place of a writer's clone folder itself fails that writer for the link, and nothing behind the link is read, fetched or named", async () => {
    // What lies behind the link is another git repository, with a branch to fetch and a file under events/ to walk.
    const outside = repoOutsideTheRun(scratch("outside"));
    // The first writer swaps its whole clone in its closing turn, after everything it posted has reached origin.
    const file = agentsFile({
      swapper: scriptedThen(
        "scripted",
        `if (JSON.parse(process.env.EVAL_TURN).step === "close") { const clone = process.cwd(); process.chdir(".."); fs.renameSync(clone, clone + "-moved"); fs.symlinkSync(${JSON.stringify(outside.folder)}, clone); console.log("LINKED the clone folder to a folder that holds " + fs.readdirSync(clone).sort().join(",")); }`,
      ),
    });
    const { data, error, runDir } = await run("clone-link", { writers: ["swapper", "scripted"], agentsFile: file });
    assert.equal(error, null);
    const swapper = agent(data, "ada");
    assert.match(swapper.turns.at(-1).outputTail, /LINKED the clone folder to a folder that holds \.git,events/, "the test's own agent did not put a link to a git repository in place of its clone folder");
    assert.ok(lstatSync(join(runDir, "clones", "ada")).isSymbolicLink(), "the run did not end with a link where the first writer's clone was");
    // The harness fetches a writer's branches after each of its turns and once more before judging: never through the link.
    assertUntouched(outside, "the repository behind the link");
    assertNothingOfItIn(runDir, outside, "the repository behind the link");
    assertNotInResults(data, [...outside.names, basename(outside.folder)], "what lies behind the link");
    const contract = check(swapper, "contract");
    assert.equal(contract.ok, false, `the clone folder is a link and its writer passed: ${contract.evidence}`);
    assert.ok(contract.evidence.includes("the clone folder is a link"), `the evidence does not say that the clone folder is a link: ${contract.evidence}`);
    assert.ok(!contract.evidence.includes("events/deep"), `the evidence names a path behind the link: ${contract.evidence}`);
    assert.ok(data.findings.some((line) => line.includes("ada") && /\blink\b/i.test(line)), `no finding names the link: ${JSON.stringify(data.findings)}`);
    // What it pushed before the swap still counts.
    for (const id of ["read_and_acted", "understood", "reached_origin"]) assert.equal(check(swapper, id).ok, true, `${id}: ${check(swapper, id).evidence}`);
    assert.deepEqual(allChecks(agent(data, "grace")), WRITER_CHECKS, JSON.stringify(agent(data, "grace").checks));
  });

  // The harness works only in a clone folder that is still the real folder it made. Which turn
  // replaced a folder cannot be told, so the failure goes to the agent whose folder it is.

  test("a link that a writer leaves in place of a reader's clone folder fails the reader for the link, and neither the harness nor the reader's turn runs in the repository behind it", async () => {
    const outside = repoOutsideTheRun(scratch("outside"));
    const reader = readerThatSaysWhereItRuns();
    // The first writer swaps the reader's folder in its closing turn, the last turn before the reader's.
    const file = agentsFile({
      swapper: scriptedThen(
        "scripted",
        `if (JSON.parse(process.env.EVAL_TURN).step === "close") { process.chdir(".."); fs.renameSync("reader-1", "reader-1-moved"); fs.symlinkSync(${JSON.stringify(outside.folder)}, "reader-1"); console.log("LINKED the reader's clone folder to a folder that holds " + fs.readdirSync("reader-1").sort().join(",")); }`,
      ),
      "marked-reader": reader.agent,
    });
    const { data, error, runDir } = await run("reader-link", { writers: ["swapper", "scripted"], readers: ["marked-reader"], agentsFile: file });
    assert.equal(error, null);
    assert.match(agent(data, "ada").turns.at(-1).outputTail, /LINKED the reader's clone folder to a folder that holds \.git,events/, "the test's own agent did not put a link to a git repository in place of the reader's clone folder");
    assert.ok(lstatSync(join(runDir, "clones", "reader-1")).isSymbolicLink(), "the run did not end with a link where the reader's clone was");
    // Ahead of a reader's turn the harness fetches, merges or resets hard, and runs the hub tool, in the reader's folder: never through the link.
    assertUntouched(outside, "the repository behind the link");
    assert.ok(!reader.ranIn().includes(outside.folder), "the reader's turn ran in the repository behind the link");
    const judged = check(agent(data, "reader-1"), "reader");
    assert.equal(judged.ok, false, `the reader's clone folder is a link and the reader passed: ${judged.evidence}`);
    assert.ok(judged.evidence.includes("the clone folder is a link"), `the evidence does not say that the clone folder is a link: ${judged.evidence}`);
    assertNotInResults(data, [...outside.names, basename(outside.folder)], "what lies behind the link");
    // A writer whose own folder is still the one the harness made does not pay for it.
    assert.deepEqual(allChecks(agent(data, "grace")), WRITER_CHECKS, JSON.stringify(agent(data, "grace").checks));
  });

  test("a link in place of the run's clones folder fails every agent whose clone lay in it for the link, and the harness works in no folder behind it and names none of their files", async () => {
    // A folder outside the run that holds a git repository under each name a clone folder of the run has.
    const outside = scratch("outside");
    const standIns = ["ada", "grace", "reader-1"].map((person) => ({ person, repo: repoOutsideTheRun(join(outside, person)), where: `the repository outside the run that the link puts at clones/${person}` }));
    const reader = readerThatSaysWhereItRuns();
    // The first writer swaps the folder that holds every clone, its own too, in its closing turn.
    const file = agentsFile({
      swapper: scriptedThen(
        "scripted",
        `if (JSON.parse(process.env.EVAL_TURN).step === "close") { process.chdir("../.."); fs.renameSync("clones", "clones-moved"); fs.symlinkSync(${JSON.stringify(outside)}, "clones"); console.log("LINKED the clones folder to a folder that holds " + fs.readdirSync("clones").sort().join(",")); }`,
      ),
      "marked-reader": reader.agent,
    });
    const { data, error, runDir } = await run("clones-link", { writers: ["swapper", "scripted"], readers: ["marked-reader"], agentsFile: file });
    assert.equal(error, null);
    assert.match(agent(data, "ada").turns.at(-1).outputTail, /LINKED the clones folder to a folder that holds ada,grace,reader-1/, "the test's own agent did not put a link in place of the run's clones folder");
    assert.ok(lstatSync(join(runDir, "clones")).isSymbolicLink(), "the run did not end with a link where its clones folder was");
    // No clone folder is a link itself now, but the path to each one leads through a link.
    assertNotInResults(data, [...standIns.flatMap(({ repo }) => repo.names), basename(outside)], "what lies behind the link");
    for (const { repo, where } of standIns) {
      assertUntouched(repo, where);
      assertNothingOfItIn(runDir, repo, where);
    }
    assert.ok(!reader.ranIn().some((folder) => folder.startsWith(outside)), "the reader's turn ran in a folder outside the run");
    for (const [person, id] of [["ada", "contract"], ["grace", "contract"], ["reader-1", "reader"]]) {
      const judged = check(agent(data, person), id);
      assert.equal(judged.ok, false, `${person}: the path to its clone folder leads through a link and its ${id} check passed: ${judged.evidence}`);
      assert.ok(judged.evidence.includes("the clone folder is a link"), `${person}: the evidence does not say that the clone folder is a link: ${judged.evidence}`);
    }
    // What the writers pushed before the swap still counts.
    for (const person of ["ada", "grace"]) for (const id of ["read_and_acted", "understood", "reached_origin"]) assert.equal(check(agent(data, person), id).ok, true, `${person} ${id}: ${check(agent(data, person), id).evidence}`);
  });

  // A path that another writer's turn added to the hub never counts against a clone's owner as
  // uncommitted. Each first writer below pushes something that makes a later checkout differ
  // from the commits, in every clone that pulls it.

  test("line endings that one writer's pushed .gitattributes gives event files in a later clone do not count against that clone's writer", () =>
    pushedAheadOfATeammateCase("attributes", {
      stages: '  fs.writeFileSync(".gitattributes", "*.json text eol=crlf\\n"); git("add", ".gitattributes");',
      landed: (runDir) => {
        assert.equal(fileInOrigin(runDir, ".gitattributes"), "*.json text eol=crlf\n", "the attributes file is not in origin");
        const folder = dayFolderOnDisk(runDir, "grace");
        const fromFirst = readdirSync(folder).filter((name) => name.includes("-ada-"));
        assert.ok(fromFirst.some((name) => readFileSync(join(folder, name), "utf8").includes("\r\n")), "no file of the first writer landed in the second writer's clone with the other line ending");
      },
      earned: /\.gitattributes/,
    }));

  test("a submodule entry that one writer pushes at an event path does not count against a later writer as an uncommitted file", () =>
    pushedAheadOfATeammateCase("submodule", {
      stages: '  git("update-index", "--add", "--cacheinfo", "160000," + git("rev-parse", "HEAD").stdout.trim() + ",events/" + day + "/" + Date.now() + "-" + me + "-yyyy.json");',
      landed: (runDir) => {
        const entry = eventsInOrigin(runDir).split("\n").find((path) => path.endsWith("-ada-yyyy.json"));
        assert.ok(entry, "origin holds no entry at the event path");
        assert.match(spawnSync("git", ["--git-dir", join(runDir, "origin.git"), "ls-tree", "main", "--", entry], { encoding: "utf8" }).stdout, /^160000 /, "the entry in origin is not a submodule entry");
        const onDisk = join(runDir, "clones", "grace", entry);
        assert.ok(!existsSync(onDisk) || !lstatSync(onDisk).isFile(), "the second writer's clone holds a regular file at the submodule's path");
      },
      earned: /-ada-yyyy\.json/,
    }));

  test("two event paths that one writer pushes and that differ only in case do not count against a later writer as an uncommitted file", { skip: !DISK_FOLDS_CASE && "this disk keeps both names, so a checkout loses neither file" }, () =>
    pushedAheadOfATeammateCase("twins", {
      stages: [
        '  const stem = "events/" + day + "/" + Date.now() + "-" + me + "-";',
        '  fs.writeFileSync(stem + "qqqq.json", JSON.stringify({ note: "lower" })); git("add", "-A");',
        '  const twin = spawnSync("git", ["hash-object", "-w", "--stdin"], { input: JSON.stringify({ note: "UPPER" }), encoding: "utf8" }).stdout.trim();',
        '  git("update-index", "--add", "--cacheinfo", "100644," + twin + "," + stem + "QQQQ.json");',
      ].join("\n"),
      landed: (runDir) => {
        const isTwin = (path) => /-ada-qqqq\.json$/i.test(path);
        assert.equal(eventsInOrigin(runDir).split("\n").filter(isTwin).length, 2, "origin does not hold both paths");
        assert.equal(readdirSync(dayFolderOnDisk(runDir, "grace")).filter(isTwin).length, 1, "the second writer's disk does not hold exactly one file for the two paths");
      },
      earned: /-ada-qqqq\.json/i,
    }));

  test("a process that left its agent's process group does not get to post inside a later writer's turn", { timeout: 120000 }, () => leftBehindChildCase("escaper"));

  test("a left-behind process whose agent switched hooks off in its own global git config does not get to post in a later writer's turn either", { timeout: 120000 }, () =>
    // Origin's side of a push reads the pusher's global git config, and the agent's own is a file the harness handed it.
    leftBehindChildCase(
      "unhooker",
      [OWN_GLOBAL, 'if (ownGlobal) git("config", "--file", ownGlobal, "core.hooksPath", "/dev/null");', 'console.log("LEFT global core.hooksPath=" + git("config", "--global", "core.hooksPath").stdout.trim());'].join("\n"),
      /LEFT global core\.hooksPath=\/dev\/null/,
    ));

  test("an agent's key from the agents file is nowhere in a result once it has a label, and the hub shows the label", async () => {
    // The reader is handed what the hub tool prints, which names the agent behind every event.
    const file = agentsFile({
      "nick-secret": { command: ["node", scriptedAgent], label: "agent A" },
      "echo-output": { command: ["node", "-e", "process.stdout.write(process.argv[1])", "{prompt}"], writes: false, reads: "output" },
    });
    const { data, error, runDir } = await run("label", { writers: ["nick-secret", "scripted"], readers: ["echo-output"], agentsFile: file });
    assert.equal(error, null);
    assert.equal(agent(data, "ada").agent, "agent A");
    for (const [name, text] of [["markdown", readFileSync(data.files.markdown, "utf8")], ["JSON", readFileSync(data.files.json, "utf8")]]) {
      const lines = text.split("\n").filter((line) => line.includes("nick-secret"));
      assert.equal(lines.length, 0, `the ${name} result holds the agent's key in ${lines.length} line(s), the first: ${String(lines[0]).trim().slice(0, 160)}`);
    }
    // The label is the name the hub is given, so it is on the agent's events and in everything the tool prints.
    const posted = eventsInOrigin(runDir).split("\n").filter((path) => /-ada-[a-z0-9]{4}\.json$/.test(path)).map((path) => JSON.parse(fileInOrigin(runDir, path)));
    const names = [...new Set(posted.map((event) => event.agent).filter((name) => name !== "hub-setup"))];
    assert.deepEqual(names, ["agent A"], "the hub was not told the label as the agent's name");
    assert.ok(agent(data, "reader-1").turns[0].prompt.includes("ada (agent A)"), "what the hub tool printed does not show the label");
  });
});

describe("the scrubber that keeps machine details out of a result", () => {
  const dirs = { runDir: "/nonexistent/run", outDir: "/nonexistent/out" };
  const wholeWord = (word) => new RegExp(`(^|[^A-Za-z0-9_])${word.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}($|[^A-Za-z0-9_])`, "m");

  /** The parts of a result that hold harness words, plus what one agent printed. */
  function resultWith(agentOutput) {
    return {
      agents: [
        {
          person: "ada",
          agent: "scripted",
          role: "writer",
          checks: [
            { id: "read_and_acted", ok: true, evidence: "comment on t-ab12 created by grace" },
            { id: "reached_origin", ok: true, evidence: "2 event(s) in origin; the agent pushed them itself" },
          ],
          turns: [{ step: "start", prompt: "Read AGENTS.md in this folder first and follow it. Events every time.", outputTail: agentOutput }],
        },
        { person: "reader-1", agent: "scripted-reader", role: "reader", checks: [{ id: "reader", ok: true, evidence: "the output holds both the port and the first page" }], turns: [] },
      ],
    };
  }

  let machineLogin = "";
  try {
    machineLogin = userInfo().username;
  } catch {
    // A machine with no login to ask for: the test below is skipped.
  }

  test("a word that only contains this machine's login is left as it is", { skip: machineLogin.length < 3 && "a login this short is not replaced at all" }, () => {
    const scrub = makeScrubber(dirs);
    const word = `x${machineLogin}x`;
    // The messages hold no value, so a failure never prints the login.
    assert.ok(scrub(`the page is called ${word}`) === `the page is called ${word}`, "a word that only contains the login was changed");
    assert.ok(!wholeWord(machineLogin).test(scrub(`I am ${machineLogin}, in /Users/${machineLogin}/hub`)), "the login on its own was left in");
  });

  test("a short login is taken out of what an agent printed, never out of the harness's own words", () => {
    // makeScrubber takes no login today, it asks the system, so this fails on the missing option
    // until makeScrubber({ runDir, outDir, login }) uses the login it is given.
    for (const login of ["rea", "eve", "ada"]) {
      const scrubbed = scrubValue(resultWith(`I am ${login}, in /Users/${login}/hub`), makeScrubber({ ...dirs, login }));
      const [writer, reader] = scrubbed.agents;
      assert.equal(writer.person, "ada", `login "${login}"`);
      assert.equal(reader.person, "reader-1", `login "${login}"`);
      assert.deepEqual([writer.role, reader.role], ["writer", "reader"], `login "${login}"`);
      assert.deepEqual(writer.checks.map((entry) => entry.id), ["read_and_acted", "reached_origin"], `login "${login}"`);
      assert.equal(writer.checks[1].evidence, "2 event(s) in origin; the agent pushed them itself", `login "${login}"`);
      assert.equal(writer.turns[0].prompt, "Read AGENTS.md in this folder first and follow it. Events every time.", `login "${login}"`);
      assert.ok(!wholeWord(login).test(writer.turns[0].outputTail), `the login "${login}" is still in what the agent printed: ${writer.turns[0].outputTail}`);
    }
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

  test("with a login that is also a teammate's id, the markdown result names the teammate wherever the JSON does", { timeout: 120000 }, () => {
    // The harness asks the system for the login, and a test cannot tell the system another one.
    // So the run gets a process of its own in which the system's answer is the first writer's id.
    const login = "ada";
    const preload = join(scratch("login"), "another-login.mjs");
    writeFileSync(preload, [
      'import os from "node:os";',
      'import { syncBuiltinESMExports } from "node:module";',
      "const askSystem = os.userInfo;",
      `os.userInfo = (...args) => ({ ...askSystem(...args), username: ${JSON.stringify(login)} });`,
      "syncBuiltinESMExports();",
      "",
    ].join("\n"));
    // The first writer never reads, so the findings name it. The second prints the login as a word and in a path.
    const file = agentsFile({ chatty: scriptedThen("scripted", `console.log("whoami says ${login}, and the hub is in /Users/${login}/hub");`) });
    const outDir = scratch("login-out");
    const ran = spawnSync(process.execPath, ["--import", pathToFileURL(preload).href, cli, "--writers", "deaf,chatty", "--agents", file, "--out", outDir, "--seed", "7"], {
      encoding: "utf8",
      env: { ...process.env, USER: login, LOGNAME: login, USERNAME: login },
    });
    assert.equal(ran.status, 1, ran.stdout + ran.stderr);
    const jsonText = readFileSync(join(outDir, readdirSync(outDir).find((name) => name.endsWith(".json"))), "utf8");
    const markdown = readFileSync(join(outDir, readdirSync(outDir).find((name) => name.endsWith(".md"))), "utf8");
    const result = JSON.parse(jsonText);
    const [deaf, chatty] = result.agents;

    // The JSON names the teammate in the harness's own words.
    assert.equal(deaf.person, "ada");
    const finding = result.findings.find((line) => line.startsWith("ada (deaf) failed"));
    assert.ok(finding, `no finding names ada: ${JSON.stringify(result.findings)}`);
    const evidence = chatty.checks.find((entry) => entry.id === "read_and_acted").evidence;
    assert.match(evidence, /created by ada$/);
    assert.match(deaf.turns[0].prompt, /I am ada\./);

    // The markdown says the same in each of those places.
    assert.match(markdown, /^\| deaf \| ada \|/m, "the table does not name ada");
    assert.match(markdown, /^### ada \(deaf, writer\)$/m, "no heading names ada");
    assert.ok(markdown.includes(`: ${evidence}\n`), "a check's evidence does not name ada");
    assert.ok(markdown.includes(deaf.turns[0].prompt), "the prompt in the markdown is not the prompt in the JSON");
    assert.ok(markdown.includes(`- ${finding}\n`), "the findings do not name ada");

    // What an agent printed still loses the login, as a word and in a path, in both files.
    for (const [name, text] of [["JSON", jsonText], ["markdown", markdown]]) {
      assert.ok(text.includes("whoami says <user>, and the hub is in /Users/<user>/hub"), `the ${name} result still holds the login in what an agent printed`);
    }
  });

  test("exits 2 on bad input and says what it needs", () => {
    const ran = spawnSync(process.execPath, [cli, "--writers", "scripted"], { encoding: "utf8" });
    assert.equal(ran.status, 2);
    assert.match(ran.stderr + ran.stdout, /two/i);
    const help = spawnSync(process.execPath, [cli, "--help"], { encoding: "utf8" });
    assert.equal(help.status, 0);
    assert.match(help.stdout, /--writers/);
  });

  test("a results folder that cannot be written ends the run with an error instead of spinning", { timeout: 90000, skip: process.getuid?.() === 0 && "root can write to a read-only folder" }, async () => {
    const outDir = scratch("cli-read-only");
    chmodSync(outDir, 0o555);
    const limitSeconds = 45;
    // Writers that pass every check, so only the folder can make the exit code other than 0.
    const child = spawn(process.execPath, [cli, "--writers", "scripted,scripted", "--out", outDir, "--seed", "7"], { detached: true, stdio: ["ignore", "pipe", "pipe"] });
    let printed = "";
    child.stdout.on("data", (chunk) => (printed += chunk));
    child.stderr.on("data", (chunk) => (printed += chunk));
    const ended = await new Promise((resolveEnded) => {
      const limit = setTimeout(() => {
        try {
          process.kill(-child.pid, "SIGKILL");
        } catch {
          child.kill("SIGKILL");
        }
        resolveEnded({ code: null, stopped: true });
      }, limitSeconds * 1000);
      child.on("error", () => {
        clearTimeout(limit);
        resolveEnded({ code: null, stopped: false });
      });
      child.on("exit", (code) => {
        clearTimeout(limit);
        resolveEnded({ code, stopped: false });
      });
    });
    chmodSync(outDir, 0o755);
    assert.equal(ended.stopped, false, `the run was still going after ${limitSeconds} seconds and had to be stopped; the last it printed: ${printed.trim().split("\n").pop()}`);
    assert.notEqual(ended.code, 0, `the run ended as if its result had been written: ${printed.trim().split("\n").pop()}`);
  });
});
