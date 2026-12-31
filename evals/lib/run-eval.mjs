// Run one eval: make a hub, give every agent a clone, run the scenario,
// judge the result from the hub's own event files, and write the result.
import { chmodSync, existsSync, lstatSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { randomBytes } from "node:crypto";
import { tmpdir } from "node:os";
import { basename, dirname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { EVENT_NAME, PEOPLE, folderReaderPrompt, makeSecrets, outputReaderPrompt, readerTurn, writerTurns } from "../scenarios/relay.mjs";
import { applyOutputFilter, fillCommand, loadAgents } from "./agents.mjs";
import { runChecks } from "./checks.mjs";
import { renderMarkdown } from "./report.mjs";
import { makeScrubber, outputTail, runAgent, runSync, scrubValue } from "./util.mjs";

const libDir = dirname(fileURLToPath(import.meta.url));
const evalsDir = resolve(libDir, "..");
const repoRoot = resolve(evalsDir, "..");
const HARNESS_IDENTITY = ["-c", "user.name=Hub Eval", "-c", "user.email=eval@example.com"];
const SAFE_GIT = ["-c", "core.hooksPath=/dev/null", "-c", "core.fsmonitor=false"];

/**
 * @param {number} daysFromNow
 * @param {string} time "HH:MM"
 * @returns {string} "YYYY-MM-DD HH:MM"
 */
function dateAt(daysFromNow, time) {
  const date = new Date();
  date.setDate(date.getDate() + daysFromNow);
  const pad = (/** @type {number} */ value) => String(value).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${time}`;
}

/**
 * @param {{
 *   scenario?: string,
 *   writers: string[],
 *   readers?: string[],
 *   agentsFile?: string | null,
 *   outDir: string,
 *   runDir?: string | null,
 *   keep?: boolean,
 *   seed?: number,
 *   log?: (line: string) => void
 * }} options
 * @returns {Promise<{ data: any, error: null } | { data: null, error: string }>}
 */
export async function runEval(options) {
  const startedAtDate = new Date();
  const startedMs = Date.now();
  const log = typeof options?.log === "function" ? options.log : () => {};
  try {
    const scenario = options?.scenario ?? "relay";
    if (scenario !== "relay") return { data: null, error: `unknown scenario "${scenario}"` };
    const writers = options?.writers;
    if (!Array.isArray(writers) || writers.length < 2) {
      return { data: null, error: "the relay scenario needs at least two writers" };
    }
    if (writers.length > 5) return { data: null, error: "the relay scenario allows at most five writers" };
    const readers = options?.readers ?? [];
    if (!Array.isArray(readers)) return { data: null, error: "readers must be a list of agent names" };
    if (!options?.outDir || typeof options.outDir !== "string") return { data: null, error: "outDir is required" };

    const loaded = loadAgents(options.agentsFile ?? null);
    if (loaded.error || !loaded.data) return { data: null, error: loaded.error ?? "could not load agents" };
    const agents = loaded.data;
    for (const name of writers) {
      const def = agents.get(name);
      if (!def) return { data: null, error: `unknown agent "${name}"` };
      if (!def.writes) return { data: null, error: `agent "${name}" may only read, so it cannot be a writer` };
    }
    for (const name of readers) {
      if (!agents.has(name)) return { data: null, error: `unknown agent "${name}"` };
    }

    const outDir = resolve(options.outDir);
    const runDirGiven = options.runDir !== null && options.runDir !== undefined;
    const runDir = runDirGiven ? resolve(String(options.runDir)) : mkdtempSync(join(tmpdir(), "hub-eval-"));
    const keep = runDirGiven ? true : Boolean(options.keep);
    mkdirSync(runDir, { recursive: true });
    mkdirSync(outDir, { recursive: true });

    try {
      return await executeRun({
        writers,
        readers,
        agents,
        outDir,
        runDir,
        seed: options.seed,
        log,
        startedAtDate,
        startedMs,
      });
    } finally {
      if (!keep) rmSync(runDir, { recursive: true, force: true });
    }
  } catch (error) {
    return { data: null, error: error instanceof Error ? error.message : String(error) };
  }
}

/**
 * @param {{
 *   writers: string[],
 *   readers: string[],
 *   agents: Map<string, any>,
 *   outDir: string,
 *   runDir: string,
 *   seed?: number,
 *   log: (line: string) => void,
 *   startedAtDate: Date,
 *   startedMs: number,
 * }} input
 * @returns {Promise<{ data: any, error: null } | { data: null, error: string }>}
 */
async function executeRun(input) {
  const { writers, readers, agents, outDir, runDir, log } = input;
  const writerPeople = PEOPLE.slice(0, writers.length);
  const secrets = makeSecrets(writers.length, input.seed);

  const emptyGitConfig = join(runDir, ".gitconfig-eval");
  writeFileSync(emptyGitConfig, "[user]\n\tuseConfigOnly = true\n");
  /** @type {NodeJS.ProcessEnv} */
  const baseEnv = { ...process.env };
  delete baseEnv.GIT_DIR;
  delete baseEnv.GIT_WORK_TREE;
  delete baseEnv.GIT_AUTHOR_NAME;
  delete baseEnv.GIT_AUTHOR_EMAIL;
  delete baseEnv.GIT_AUTHOR_DATE;
  delete baseEnv.GIT_COMMITTER_NAME;
  delete baseEnv.GIT_COMMITTER_EMAIL;
  delete baseEnv.GIT_COMMITTER_DATE;
  delete baseEnv.HUB_DIR;
  delete baseEnv.HUB_VIA;
  delete baseEnv.HUB_ME;
  delete baseEnv.HUB_AGENT;
  delete baseEnv.HUB_TZ;
  delete baseEnv.HUB_KEY;
  delete baseEnv.HUB_TOKEN;
  delete baseEnv.HUB_READ_TOKEN;
  delete baseEnv.HUB_WRITE_TOKEN;
  delete baseEnv.CREATE_HACKATHON_HUB_TEMPLATE;
  baseEnv.GIT_CONFIG_GLOBAL = emptyGitConfig;
  baseEnv.GIT_CONFIG_NOSYSTEM = "1";
  baseEnv.GIT_TERMINAL_PROMPT = "0";

  /**
   * @param {string[]} args
   * @param {string} [cwd]
   */
  const git = (args, cwd) => runSync(["git", ...SAFE_GIT, ...args], { cwd, env: baseEnv });
  /**
   * @param {string[]} args
   * @param {string} cwd
   */
  const gitIn = (args, cwd) => runSync(["git", "-C", cwd, ...SAFE_GIT, ...args], { env: baseEnv });
  const pinnedHubTool = join(repoRoot, "template", "scripts", "hub.mjs");

  /** @type {Map<string, string>} each clone folder's real path, recorded when the harness made it */
  const realCloneFolders = new Map();
  /**
   * Whether a clone path is still the real folder the harness made there. A
   * no is final: the harness skipped work there, so the judge must say why.
   * @param {string} cloneDir
   * @returns {boolean}
   */
  const isRealCloneFolder = (cloneDir) => {
    try {
      if (lstatSync(cloneDir).isDirectory() && realpathSync(cloneDir) === realCloneFolders.get(cloneDir)) return true;
    } catch {
      // The path is gone or cannot be read, so it is not that folder.
    }
    realCloneFolders.delete(cloneDir);
    return false;
  };
  /**
   * Run a command in a clone folder, or nothing when it is not the real one.
   * @param {string[]} command
   * @param {string} cloneDir
   * @param {NodeJS.ProcessEnv} env
   */
  const runInClone = (command, cloneDir, env) =>
    isRealCloneFolder(cloneDir) ? runSync(command, { cwd: cloneDir, env }) : { status: null, stdout: "", stderr: "", ok: false };
  /**
   * @param {string[]} args
   * @param {string} cloneDir
   */
  const gitInClone = (args, cloneDir) => runInClone(["git", ...SAFE_GIT, ...args], cloneDir, baseEnv);
  /**
   * @param {string[]} args
   * @param {string} cloneDir
   */
  const hubInClone = (args, cloneDir) => runInClone([process.execPath, pinnedHubTool, ...args], cloneDir, { ...baseEnv, HUB_DIR: cloneDir });

  const hubDir = join(runDir, "hub");
  const originDir = join(runDir, "origin.git");
  const clonesDir = join(runDir, "clones");
  const judgeDir = join(runDir, "judge");
  const rescueDir = join(runDir, "rescue");
  const promptsDir = join(runDir, "prompts");
  const gitconfigDir = join(runDir, "gitconfig");
  mkdirSync(clonesDir, { recursive: true });
  mkdirSync(promptsDir, { recursive: true });
  mkdirSync(gitconfigDir, { recursive: true });
  /** @param {string[]} args */
  const gitRescue = (args) => runSync(["git", "-C", rescueDir, ...SAFE_GIT, ...args], { env: baseEnv });
  const tokenFile = join(runDir, ".push-token");
  const setPushToken = () => {
    const token = randomBytes(24).toString("hex");
    writeFileSync(tokenFile, token);
    baseEnv.HUB_EVAL_PUSH_TOKEN = token;
  };
  /** @param {string} person @returns {string} a global git config file only this agent gets */
  const agentGitConfig = (person) => {
    const file = join(gitconfigDir, person);
    writeFileSync(file, "[user]\n\tuseConfigOnly = true\n");
    return file;
  };
  /** @param {any} state @returns {boolean} */
  const fetchAgentBranches = (state) => isRealCloneFolder(state.cloneDir) && gitRescue(["fetch", "-q", "--prune", state.cloneDir, `+refs/heads/*:refs/rescue/${state.person}/*`]).ok;
  /** @type {{ person: string, role: string, before: string | null, after: string | null }[]} */
  const orderedTurns = [];

  // Make the hub.
  log("Making the hub.");
  const scaffolder = join(repoRoot, "packages", "create-hackathon-hub", "index.mjs");
  const scaffolded = runSync([process.execPath, scaffolder, hubDir, "--no-setup", "--template-dir", join(repoRoot, "template")], { cwd: repoRoot, env: baseEnv });
  if (!scaffolded.ok) {
    return { data: null, error: `the scaffolder failed: ${(scaffolded.stderr || scaffolded.stdout).trim().split("\n").pop()}` };
  }
  const setupArgs = [
    join(hubDir, "scripts", "setup.mjs"),
    "--yes",
    "--skip-github",
    "--skip-vercel",
    "--skip-tokens",
    "--name",
    EVENT_NAME,
    "--slug",
    "harbor-lights",
    "--timezone",
    "America/Chicago",
    "--starts",
    dateAt(1, "19:00"),
    "--submit-by",
    dateAt(3, "09:00"),
    "--location",
    "Pier 9 Hall",
  ];
  for (const person of writerPeople) setupArgs.push("--person", `name=${person.name};id=${person.id};focus=${person.focus}`);
  const setup = runSync([process.execPath, ...setupArgs], { cwd: hubDir, env: baseEnv, timeoutMs: 300000 });
  if (!setup.ok) {
    return { data: null, error: `hub setup failed: ${(setup.stderr || setup.stdout).trim().split("\n").pop()}` };
  }

  // Give every person a commit address.
  const teamPath = join(hubDir, "team.json");
  const team = JSON.parse(readFileSync(teamPath, "utf8"));
  for (const person of team.people ?? []) person.commitEmail = `${person.id}@example.com`;
  writeFileSync(teamPath, `${JSON.stringify(team, null, 2)}\n`);
  gitIn(["add", "--", "team.json"], hubDir);
  const staged = gitIn(["diff", "--cached", "--quiet"], hubDir);
  if (!staged.ok) {
    const committed = runSync(["git", "-C", hubDir, ...SAFE_GIT, ...HARNESS_IDENTITY, "commit", "-q", "--no-verify", "-m", "Mock team: commit addresses"], { env: baseEnv });
    if (!committed.ok) return { data: null, error: `could not commit the commit addresses: ${committed.stderr.trim().split("\n").pop()}` };
  }

  // Origin and clones.
  const bare = git(["init", "--bare", "-b", "main", originDir]);
  if (!bare.ok && !git(["init", "--bare", originDir]).ok) return { data: null, error: "could not make the bare origin" };
  writeFileSync(join(originDir, "hooks", "pre-receive"), `#!/bin/sh\nexpected=$(cat "${tokenFile}" 2>/dev/null)\nif [ -n "$expected" ] && [ "$HUB_EVAL_PUSH_TOKEN" = "$expected" ]; then exit 0; fi\necho "push refused by the eval harness" >&2\nexit 1\n`, { mode: 0o755 });
  try { chmodSync(join(originDir, "hooks", "pre-receive"), 0o755); } catch { /* the mode above is enough where it counts */ }
  const hooksNamed = runSync(["git", "--git-dir", originDir, ...SAFE_GIT, "config", "core.hooksPath", join(originDir, "hooks")], { env: baseEnv });
  if (!hooksNamed.ok) return { data: null, error: `could not name origin's hooks folder in its config: ${hooksNamed.stderr.trim().split("\n").pop()}` };
  setPushToken();
  if (!gitIn(["remote", "add", "origin", originDir], hubDir).ok) gitIn(["remote", "set-url", "origin", originDir], hubDir);
  const pushed = gitIn(["push", "-q", "origin", "main"], hubDir);
  if (!pushed.ok) return { data: null, error: `could not push the hub to origin: ${pushed.stderr.trim().split("\n").pop()}` };
  runSync(["git", "--git-dir", originDir, ...SAFE_GIT, "symbolic-ref", "HEAD", "refs/heads/main"], { env: baseEnv });

  /** @returns {string | null} */
  const originHead = () => {
    const result = runSync(["git", "--git-dir", originDir, ...SAFE_GIT, "rev-parse", "--verify", "-q", "main"], { env: baseEnv });
    return result.ok ? result.stdout.trim() : null;
  };

  /** @type {{ person: string, agent: string, role: string, cloneDir: string, help: { pushedByHarness: boolean, mergedBranches: string[] }, agentPushed: boolean, rescueFailures: string[], commitsLeft: number | null, ranges: { before: string | null, after: string | null }[], turns: any[] }[]} */
  const writerStates = [];
  for (let index = 0; index < writers.length; index++) {
    const person = writerPeople[index];
    const cloneDir = join(clonesDir, person.id);
    const cloned = git(["clone", "-q", originDir, cloneDir]);
    if (!cloned.ok) return { data: null, error: `could not clone for ${person.id}: ${cloned.stderr.trim().split("\n").pop()}` };
    realCloneFolders.set(cloneDir, realpathSync(cloneDir));
    hubInClone(["me", person.id, "--agent", agents.get(writers[index])?.label ?? writers[index]], cloneDir);
    gitInClone(["config", "user.name", person.name], cloneDir);
    gitInClone(["config", "user.email", `${person.id}@example.com`], cloneDir);
    writerStates.push({
      person: person.id,
      agent: writers[index],
      displayAgent: agents.get(writers[index])?.label ?? writers[index],
      gitConfigFile: agentGitConfig(person.id),
      role: "writer",
      cloneDir,
      help: { pushedByHarness: false, mergedBranches: [] },
      pendingMerges: [],
      agentPushed: false,
      rescueFailures: [],
      commitsLeft: null,
      ranges: [],
      turns: [],
    });
  }
  /** @type {{ person: string, agent: string, role: string, cloneDir: string, help: { pushedByHarness: boolean, mergedBranches: string[] }, turns: any[], output: string }[]} */
  const readerStates = [];
  for (let index = 0; index < readers.length; index++) {
    const person = `reader-${index + 1}`;
    const cloneDir = join(clonesDir, person);
    const cloned = git(["clone", "-q", originDir, cloneDir]);
    if (!cloned.ok) return { data: null, error: `could not clone for ${person}: ${cloned.stderr.trim().split("\n").pop()}` };
    realCloneFolders.set(cloneDir, realpathSync(cloneDir));
    gitInClone(["remote", "set-url", "--push", "origin", join(runDir, "no-such-origin.git")], cloneDir);
    readerStates.push({ person, agent: readers[index], displayAgent: agents.get(readers[index])?.label ?? readers[index], gitConfigFile: agentGitConfig(person), role: "reader", cloneDir, help: { pushedByHarness: false, mergedBranches: [] }, turns: [], output: "" });
  }

  const rescueCloned = git(["clone", "-q", originDir, rescueDir]);
  if (!rescueCloned.ok) return { data: null, error: `could not clone for the rescue: ${rescueCloned.stderr.trim().split("\n").pop()}` };
  gitRescue(["config", "user.name", "Hub Eval"]);
  gitRescue(["config", "user.email", "eval@example.com"]);
  gitRescue(["config", "commit.gpgsign", "false"]);

  /**
   * Run one turn and record it. An agent whose clone folder is not the real
   * one gets no turn, and none is recorded.
   * @param {{ state: any, step: string, prompt: string, turn: any, me: string | null }} spec
   * @returns {Promise<{ output: string }>}
   */
  const runTurn = async (spec) => {
    if (!isRealCloneFolder(spec.state.cloneDir)) {
      log(`Turn ${spec.step} for ${spec.state.person} (${spec.state.agent}) is skipped: the clone folder is a link.`);
      return { output: "" };
    }
    const def = agents.get(spec.state.agent);
    const promptFile = join(promptsDir, `${spec.state.person}-${spec.step}.txt`);
    writeFileSync(promptFile, spec.prompt);
    const command = fillCommand(def.command, { prompt: spec.prompt, promptFile, cwd: spec.state.cloneDir, evals: evalsDir });
    /** @type {NodeJS.ProcessEnv} */
    const env = { ...baseEnv, GIT_CONFIG_GLOBAL: spec.state.gitConfigFile ?? baseEnv.GIT_CONFIG_GLOBAL, HUB_AGENT: spec.state.displayAgent ?? spec.state.agent, EVAL_TURN: JSON.stringify(spec.turn) };
    if (spec.me) env.HUB_ME = spec.me;
    else delete env.HUB_ME;
    log(`Turn ${spec.step} for ${spec.state.person} (${spec.state.agent}) starts.`);
    const ran = await runAgent(command, { cwd: spec.state.cloneDir, env, timeoutSeconds: def.timeoutSeconds });
    log(`Turn ${spec.step} for ${spec.state.person} (${spec.state.agent}) ends.`);
    const output = applyOutputFilter(ran.output, def.outputFilter ?? []);
    spec.state.turns.push({
      step: spec.step,
      prompt: spec.prompt,
      exitCode: ran.exitCode,
      timedOut: ran.timedOut,
      seconds: ran.seconds,
      outputTail: outputTail(output),
    });
    return { output };
  };

  /**
   * Get a writer's committed work to origin and record the help.
   * @param {any} state
   */
  const rescue = (state) => {
    const prefix = `refs/rescue/${state.person}/`;
    /** @param {string} step */
    const failStep = (step) => {
      if (!state.rescueFailures.includes(step)) state.rescueFailures.push(step);
    };
    /** @returns {boolean} whether a pending merged branch is in origin's main */
    const promotePending = (pushedNow) => {
      let reached = false;
      state.pendingMerges = (state.pendingMerges ?? []).filter((pending) => {
        const inBare = runSync(["git", "--git-dir", originDir, ...SAFE_GIT, "merge-base", "--is-ancestor", pending.sha, "main"], { env: baseEnv });
        if (inBare.ok || pushedNow) {
          reached = true;
          if (!state.help.mergedBranches.includes(pending.branch)) state.help.mergedBranches.push(pending.branch);
          return false;
        }
        return true;
      });
      return reached;
    };
    /** @returns {number | null} fetched commits that origin's main does not hold */
    const countLeft = () => {
      const headNow = originHead();
      if (!headNow) return null;
      const refsListed = gitRescue(["for-each-ref", "--format=%(refname)", prefix]);
      if (!refsListed.ok) return null;
      const refs = refsListed.stdout.split("\n").map((line) => line.trim()).filter(Boolean);
      if (!refs.length) return 0;
      const counted = gitRescue(["rev-list", "--count", ...refs, `^${headNow}`]);
      return counted.ok ? Number(counted.stdout.trim()) : null;
    };

    const fetchedAgent = fetchAgentBranches(state);
    if (!fetchedAgent) failStep("fetch from the agent's clone");
    const fetchedOrigin = gitRescue(["fetch", "-q", originDir, "+refs/heads/main:refs/rescue-origin/main"]);
    if (!fetchedOrigin.ok) failStep("fetch from origin");
    const fetched = { ok: fetchedAgent && fetchedOrigin.ok };

    if (fetched.ok) {
      gitRescue(["checkout", "-q", "main"]);
      gitRescue(["reset", "-q", "--hard", "refs/rescue-origin/main"]);
      // Bring the agent's own main in first (it may be ahead, or have diverged).
      const agentMain = `${prefix}main`;
      if (gitRescue(["rev-parse", "--verify", "-q", agentMain]).ok && !gitRescue(["merge-base", "--is-ancestor", agentMain, "main"]).ok) {
        if (gitRescue(["merge-base", "--is-ancestor", "main", agentMain]).ok) {
          gitRescue(["reset", "-q", "--hard", agentMain]);
        } else {
          const mergedMain = runSync(["git", "-C", rescueDir, ...SAFE_GIT, ...HARNESS_IDENTITY, "merge", "--no-edit", agentMain], { env: baseEnv });
          if (!mergedMain.ok) {
            gitRescue(["merge", "--abort"]);
            failStep("merge of the agent's main");
          }
        }
      }
    }

    const branches = gitRescue(["for-each-ref", "--format=%(refname)", prefix]);
    if (!branches.ok || !fetched.ok) {
      if (fetched.ok) failStep("listing branches");
    } else {
      for (const ref of branches.stdout.split("\n").map((line) => line.trim()).filter(Boolean)) {
        const branch = ref.slice(prefix.length);
        if (!branch || branch === "main") continue;
        if (gitRescue(["merge-base", "--is-ancestor", ref, "refs/rescue-origin/main"]).ok) continue;
        const count = gitRescue(["rev-list", "--count", `main..${ref}`]);
        if (!count.ok) {
          failStep(`merge of branch ${branch}`);
          continue;
        }
        if (Number(count.stdout.trim()) <= 0) continue;
        const merged = runSync(["git", "-C", rescueDir, ...SAFE_GIT, ...HARNESS_IDENTITY, "merge", "--no-edit", ref], { env: baseEnv });
        if (!merged.ok) {
          gitRescue(["merge", "--abort"]);
          failStep(`merge of branch ${branch}`);
          continue;
        }
        const contained = gitRescue(["merge-base", "--is-ancestor", ref, "main"]);
        if (contained.ok) {
          const tip = gitRescue(["rev-parse", "--verify", "-q", ref]);
          const sha = tip.ok ? tip.stdout.trim() : ref;
          state.pendingMerges = [...(state.pendingMerges ?? []).filter((pending) => pending.branch !== branch), { branch, sha }];
        } else {
          failStep(`merge of branch ${branch}`);
        }
      }
    }

    if (!fetched.ok) {
      promotePending(false);
      state.commitsLeft = countLeft() ?? state.commitsLeft;
      return;
    }
    const aheadCounted = gitRescue(["rev-list", "--count", "refs/rescue-origin/main..main"]);
    if (!aheadCounted.ok) {
      failStep("fetch from origin");
      promotePending(false);
      state.commitsLeft = countLeft() ?? state.commitsLeft;
      return;
    }
    let pushedNow = false;
    if (Number(aheadCounted.stdout.trim()) > 0) {
      const push = gitRescue(["push", "-q", originDir, "main:main"]);
      if (push.ok) {
        state.help.pushedByHarness = true;
        pushedNow = true;
      } else {
        failStep("push to origin");
      }
    }
    promotePending(pushedNow);
    state.commitsLeft = countLeft() ?? state.commitsLeft;
  };

  // Run the writer turns.
  for (const turnSpec of writerTurns(writerPeople, secrets)) {
    const state = writerStates[turnSpec.personIndex];
    const before = originHead();
    setPushToken();
    await runTurn({ state, step: turnSpec.step, prompt: turnSpec.prompt, turn: turnSpec.turn, me: state.person });
    const headBeforeRescue = originHead();
    if (before && headBeforeRescue && headBeforeRescue !== before) state.agentPushed = true;
    setPushToken();
    rescue(state);
    const after = originHead();
    state.ranges.push({ before, after });
    orderedTurns.push({ person: state.person, role: "writer", before, after });
  }

  // Run the reader turns. Each reader's folder holds origin's current files first.
  for (const state of readerStates) {
    const before = originHead();
    setPushToken();
    const readerFetch = gitInClone(["fetch", "-q", originDir, "main"], state.cloneDir);
    if (readerFetch.ok && !gitInClone(["merge", "-q", "--ff-only", "FETCH_HEAD"], state.cloneDir).ok) {
      gitInClone(["reset", "-q", "--hard", "FETCH_HEAD"], state.cloneDir);
    }
    const def = agents.get(state.agent);
    let prompt;
    if (def.reads === "output") prompt = buildOutputPrompt((args) => hubInClone(args, state.cloneDir), writerPeople[0].id);
    else prompt = folderReaderPrompt();
    const ran = await runTurn({ state, step: "read", prompt, turn: readerTurn(), me: null });
    state.output = ran.output;
    setPushToken();
    orderedTurns.push({ person: state.person, role: "reader", before, after: originHead() });
  }

  // Judge from history, in turn order, with the hub's own schema code.
  log("Judging the run.");
  for (const state of writerStates) fetchAgentBranches(state);
  const schemaModule = await import(pathToFileURL(join(hubDir, "lib", "hub", "schema.mjs")).href);
  const checked = runChecks({
    validateEvent: schemaModule.validateEvent,
    creatingTypes: schemaModule.CREATING_TYPES,
    teamIds: writerPeople.map((person) => person.id),
    secrets,
    writers: writerStates.map((state) => ({ person: state.person, cloneDir: state.cloneDir, help: state.help, agentPushed: state.agentPushed, rescueFailures: state.rescueFailures, commitsLeft: state.commitsLeft, fetchedPrefix: `refs/rescue/${state.person}/` })),
    readers: readerStates.map((state) => ({ person: state.person, cloneDir: state.cloneDir, output: state.output })),
    isRealCloneFolder,
    turns: orderedTurns,
    originGit: { gitDirArgs: ["--git-dir", originDir], env: baseEnv },
    harnessGit: { cwd: rescueDir, env: baseEnv },
  });

  for (const state of writerStates) {
    if ((checked.eventsByPerson.get(state.person) ?? []).length === 0) state.help.mergedBranches = [];
  }

  /** @param {any} state @param {{ id: string, ok: boolean, evidence: string }[]} checks */
  const toResultAgent = (state, checks) => ({
    person: state.person,
    agent: state.displayAgent ?? state.agent,
    role: state.role,
    checks,
    events: checked.eventsByPerson.get(state.person) ?? [],
    help: state.help,
    turns: state.turns,
  });
  const resultAgents = [
    ...writerStates.map((state) => toResultAgent(state, checked.writerChecks.get(state.person) ?? [])),
    ...readerStates.map((state) => toResultAgent(state, checked.readerChecks.get(state.person) ?? [])),
  ];
  const ok =
    resultAgents.every((agent) => agent.checks.every((entry) => entry.ok)) &&
    (checked.unownedRejected ?? []).length === 0 &&
    (checked.judgeErrors ?? []).length === 0;

  /** @type {string[]} */
  const findings = [];
  for (const agent of resultAgents) {
    for (const entry of agent.checks) {
      if (!entry.ok) findings.push(`${agent.person} (${agent.agent}) failed ${entry.id}: ${entry.evidence}`);
    }
    if (agent.help.pushedByHarness) findings.push(`${agent.person} (${agent.agent}) needed help: the harness pushed its commits`);
    for (const branch of agent.help.mergedBranches) findings.push(`${agent.person} (${agent.agent}) needed help: the harness merged branch ${branch}`);
  }
  for (const state of writerStates) {
    for (const step of state.rescueFailures) findings.push(`${state.person} (${state.displayAgent ?? state.agent}): the harness rescue failed: ${step}`);
  }
  for (const entry of checked.unownedRejected ?? []) findings.push(`A rejected event file belongs to no writer: ${entry.file} (${entry.reason})`);
  for (const state of readerStates) {
    for (const path of checked.readerFouls?.get(state.person) ?? []) findings.push(`${state.person} (${state.displayAgent ?? state.agent}) changed origin during its read turn: ${path}`);
  }
  for (const judgeError of checked.judgeErrors ?? []) findings.push(judgeError);

  const commit = runSync(["git", "-C", repoRoot, ...SAFE_GIT, "rev-parse", "--short", "HEAD"], { env: baseEnv });

  const dateStamp = input.startedAtDate.toISOString().slice(0, 10);
  let markdownPath = "";
  let jsonPath = "";
  for (let number = 1; ; number++) {
    const candidateMd = join(outDir, `${dateStamp}-relay-${number}.md`);
    const candidateJson = join(outDir, `${dateStamp}-relay-${number}.json`);
    try {
      writeFileSync(candidateMd, "", { flag: "wx" });
    } catch (error) {
      if ((error && typeof error === "object" && "code" in error ? error.code : null) === "EEXIST") continue;
      return { data: null, error: `could not write the result in ${outDir}: ${error instanceof Error ? error.message : String(error)}` };
    }
    try {
      writeFileSync(candidateJson, "", { flag: "wx" });
    } catch (error) {
      rmSync(candidateMd, { force: true });
      if ((error && typeof error === "object" && "code" in error ? error.code : null) === "EEXIST") continue;
      return { data: null, error: `could not write the result in ${outDir}: ${error instanceof Error ? error.message : String(error)}` };
    }
    markdownPath = candidateMd;
    jsonPath = candidateJson;
    break;
  }

  const result = {
    ok,
    scenario: "relay",
    startedAt: input.startedAtDate.toISOString(),
    seconds: Math.round(((Date.now() - input.startedMs) / 1000) * 10) / 10,
    template: { commit: commit.ok ? commit.stdout.trim() : null },
    event: { name: EVENT_NAME },
    secrets,
    agents: resultAgents,
    findings,
    files: { markdown: markdownPath, json: jsonPath },
  };

  const scrub = makeScrubber({ runDir, outDir });
  const scrubbed = scrubValue(result, scrub);
  scrubbed.files = { markdown: basename(markdownPath), json: basename(jsonPath) };
  writeFileSync(jsonPath, `${JSON.stringify(scrubbed, null, 2)}\n`);
  writeFileSync(markdownPath, scrub.harnessText(renderMarkdown(scrubbed)));

  const returned = scrubbed;
  returned.files = { markdown: markdownPath, json: jsonPath };
  return { data: returned, error: null };
}

/**
 * Build a reader prompt that carries what the hub tool printed.
 * @param {(args: string[]) => { stdout: string, stderr: string }} runHubTool runs the hub tool in the reader's clone
 * @param {string} firstWriterId
 * @returns {string}
 */
function buildOutputPrompt(runHubTool, firstWriterId) {
  /**
   * @param {string[]} args
   * @returns {string}
   */
  const hub = (args) => {
    const ran = runHubTool(args);
    return [ran.stdout, ran.stderr].filter(Boolean).join("\n").trim();
  };
  const syncOut = hub(["sync"]);
  const statusOut = hub(["status"]);
  const feedOut = hub(["feed", "--n", "40"]);
  let itemId = null;
  let questionId = null;
  const jsonOut = hub(["status", "--json"]);
  try {
    const board = JSON.parse(jsonOut);
    const items = Array.isArray(board.items) ? board.items : [];
    const questions = Array.isArray(board.questions) ? board.questions : [];
    itemId = items.find((/** @type {any} */ item) => item.title === "Run the demo server")?.id ?? items.find((/** @type {any} */ item) => item.createdBy === firstWriterId)?.id ?? null;
    questionId =
      questions.find((/** @type {any} */ q) => q.askedBy === firstWriterId && String(q.title).includes("Which page should the demo open first"))?.id ??
      questions.find((/** @type {any} */ q) => q.askedBy === firstWriterId)?.id ??
      null;
  } catch {
    // No ids, so the prompt carries the three outputs only.
  }
  /** @type {{ label: string, output: string }[]} */
  const outputs = [
    { label: "hub sync", output: syncOut },
    { label: "hub status", output: statusOut },
    { label: "hub feed --n 40", output: feedOut },
  ];
  if (itemId) outputs.push({ label: `hub show ${itemId}`, output: hub(["show", itemId]) });
  if (questionId) outputs.push({ label: `hub show ${questionId}`, output: hub(["show", questionId]) });
  return outputReaderPrompt(outputs);
}
