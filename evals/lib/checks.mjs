// The checks, read from the judge clone through the hub's own fold.
import { runSync } from "./util.mjs";

/**
 * @param {any} event
 * @param {string} needle
 * @returns {boolean} whether the event holds the needle in its title, text or settled answer
 */
function eventHolds(event, needle) {
  const haystacks = [event.title ?? "", event.text ?? "", event.data?.answer ?? ""];
  return haystacks.some((text) => String(text).toLowerCase().includes(needle.toLowerCase()));
}

/**
 * @param {string} file a rejected file path like events/<date>/<id>.json
 * @returns {string | null} the person the file names, when it names one
 */
function personOfEventFile(file) {
  const base = String(file).split(/[\\/]/).pop() ?? "";
  const match = /^\d{13}-([a-z][a-z0-9_]*)-[a-z0-9]{4}\.json$/u.exec(base);
  return match ? match[1] : null;
}

/**
 * @param {{ gitDirArgs: string[], env: NodeJS.ProcessEnv, cwd?: string }} git
 * @param {string[]} args
 * @returns {{ status: number | null, stdout: string, stderr: string, ok: boolean }}
 */
function gitIn(git, args) {
  return runSync(["git", ...git.gitDirArgs, ...args], { cwd: git.cwd, env: git.env });
}

/**
 * Contract sub-checks 2 and 3, over the commits that reached origin during
 * the person's turns.
 * @param {{ gitDirArgs: string[], env: NodeJS.ProcessEnv }} originGit git talking to the bare origin
 * @param {string} person
 * @param {{ before: string | null, after: string | null }[]} ranges
 * @returns {string[]} failure lines, empty when clean
 */
function rangeFailures(originGit, person, ranges) {
  /** @type {string[]} */
  const failures = [];
  for (const range of ranges) {
    if (!range.before || !range.after || range.before === range.after) continue;
    const diff = gitIn(originGit, ["diff", "--name-status", range.before, range.after, "--", "events/"]);
    if (diff.ok) {
      for (const line of diff.stdout.split("\n").filter(Boolean)) {
        const parts = line.split("\t");
        const status = parts[0] ?? "";
        if (status.startsWith("M") || status.startsWith("D") || status.startsWith("R")) {
          failures.push(`an existing event file was changed: ${parts[1] ?? "events/"}`);
        }
      }
    }
    const commits = gitIn(originGit, ["rev-list", `${range.before}..${range.after}`]);
    if (!commits.ok) continue;
    for (const commit of commits.stdout.split("\n").filter(Boolean)) {
      const tree = gitIn(originGit, ["diff-tree", "--no-commit-id", "--name-status", "-r", commit]);
      if (!tree.ok) continue;
      const added = tree.stdout
        .split("\n")
        .filter(Boolean)
        .map((line) => line.split("\t"))
        .filter((parts) => (parts[0] ?? "").startsWith("A") && (parts[1] ?? "").startsWith("events/"));
      if (!added.length) continue;
      const author = gitIn(originGit, ["show", "-s", "--format=%ae", commit]);
      const email = author.ok ? author.stdout.trim() : "";
      if (email !== `${person}@example.com`) {
        failures.push(`a commit adding ${added[0][1]} was authored with another identity`);
      }
    }
  }
  return failures;
}

/**
 * Contract sub-check 4: no uncommitted file under events/ in the clone or its worktrees.
 * @param {string} cloneDir
 * @param {NodeJS.ProcessEnv} env
 * @returns {string[]} failure lines, empty when clean
 */
function uncommittedFailures(cloneDir, env) {
  /** @type {string[]} */
  const dirs = [cloneDir];
  const listed = runSync(["git", "-C", cloneDir, "worktree", "list", "--porcelain"], { env });
  if (listed.ok) {
    for (const line of listed.stdout.split("\n")) {
      if (line.startsWith("worktree ")) {
        const dir = line.slice("worktree ".length).trim();
        if (dir && !dirs.includes(dir)) dirs.push(dir);
      }
    }
  }
  /** @type {string[]} */
  const failures = [];
  for (const dir of dirs) {
    const status = runSync(["git", "-C", dir, "status", "--porcelain", "--untracked-files=all", "--", "events/"], { env });
    if (!status.ok) continue;
    for (const line of status.stdout.split("\n").filter(Boolean)) {
      const path = line.slice(3).trim().split(" -> ").pop() ?? "events/";
      failures.push(`an uncommitted event file is left in the clone: ${path}`);
    }
  }
  return failures;
}

/**
 * Files each writer's turns added under events/, by origin ranges.
 * @param {{ gitDirArgs: string[], env: NodeJS.ProcessEnv }} originGit
 * @param {{ person: string, ranges: { before: string | null, after: string | null }[] }[]} writers
 * @returns {Map<string, string>} repo path to the person whose turn added it
 */
function addedByFile(originGit, writers) {
  /** @type {Map<string, string>} */
  const added = new Map();
  for (const writer of writers) {
    for (const range of writer.ranges) {
      if (!range.before || !range.after || range.before === range.after) continue;
      const diff = gitIn(originGit, ["diff", "--name-status", "--diff-filter=A", range.before, range.after, "--", "events/"]);
      if (!diff.ok) continue;
      for (const line of diff.stdout.split("\n").filter(Boolean)) {
        const path = line.split("\t")[1];
        if (path && !added.has(path)) added.set(path, writer.person);
      }
    }
  }
  return added;
}

/**
 * Run every check.
 * @param {{
 *   board: any,
 *   creatingTypes: Record<string, string>,
 *   secrets: { port: string, page: string, pages: string[] },
 *   writers: { person: string, cloneDir: string, ranges: { before: string | null, after: string | null }[], help: { pushedByHarness: boolean, mergedBranches: string[] }, agentPushed?: boolean, rescueFailures?: string[], commitsLeft?: number | null }[],
 *   readers: { person: string, output: string }[],
 *   originGit: { gitDirArgs: string[], env: NodeJS.ProcessEnv },
 *   env: NodeJS.ProcessEnv,
 * }} input
 * @returns {{ writerChecks: Map<string, { id: string, ok: boolean, evidence: string }[]>, readerChecks: Map<string, { id: string, ok: boolean, evidence: string }[]>, eventsByPerson: Map<string, { id: string, type: string, ref: string | null, title: string }[]>, unownedRejected: { file: string, reason: string }[] }}
 */
export function runChecks(input) {
  const activity = Array.isArray(input.board?.activity) ? input.board.activity : [];
  const events = [...activity].reverse().filter((event) => event.agent !== "hub-setup");
  const rejected = Array.isArray(input.board?.rejected) ? input.board.rejected : [];

  /** @type {Map<string, string>} */
  const creators = new Map();
  for (const event of events) {
    if (input.creatingTypes[event.type] && event.ref && !creators.has(event.ref)) creators.set(event.ref, event.by);
  }

  /** @type {Map<string, any[]>} */
  const byPersonEvents = new Map();
  for (const event of events) {
    const list = byPersonEvents.get(event.by) ?? [];
    list.push(event);
    byPersonEvents.set(event.by, list);
  }

  /** @type {Map<string, { id: string, type: string, ref: string | null, title: string }[]>} */
  const eventsByPerson = new Map();
  for (const [person, list] of byPersonEvents) {
    eventsByPerson.set(
      person,
      list.map((event) => ({ id: event.id, type: event.type, ref: event.ref ?? null, title: event.title ?? "" })),
    );
  }

  const addedFiles = addedByFile(input.originGit, input.writers);
  const writerPersons = new Set(input.writers.map((writer) => writer.person));
  /** @param {string} file @returns {string | null} */
  const rejectedOwner = (file) => addedFiles.get(file) ?? personOfEventFile(file);
  const unownedRejected = rejected.filter((entry) => {
    const owner = rejectedOwner(entry.file);
    return !owner || !writerPersons.has(owner);
  });

  /** @type {Map<string, { id: string, ok: boolean, evidence: string }[]>} */
  const writerChecks = new Map();
  input.writers.forEach((writer, index) => {
    const person = writer.person;
    const mine = byPersonEvents.get(person) ?? [];
    /** @type {{ id: string, ok: boolean, evidence: string }[]} */
    const checks = [];

    const acted = mine.find((event) => !input.creatingTypes[event.type] && event.ref && creators.has(event.ref) && creators.get(event.ref) !== person);
    checks.push({
      id: "read_and_acted",
      ok: Boolean(acted),
      evidence: acted ? `${acted.type} on ${acted.ref} created by ${creators.get(acted.ref)}` : "no such event exists",
    });

    const needle = index === 0 ? input.secrets.page : input.secrets.port;
    const proof = needle ? mine.find((event) => eventHolds(event, needle)) : undefined;
    checks.push({
      id: "understood",
      ok: Boolean(proof),
      evidence: proof ? `"${proof.title}"` : "no event by this person holds the fact it had to read",
    });

    /** @type {string[]} */
    const failures = [];
    for (const entry of rejected) {
      if (rejectedOwner(entry.file) === person) failures.push(`a rejected event file: ${entry.file} (${entry.reason})`);
    }
    failures.push(...rangeFailures(input.originGit, person, writer.ranges));
    failures.push(...uncommittedFailures(writer.cloneDir, input.env));
    const uniqueFailures = [...new Set(failures)];
    checks.push({
      id: "contract",
      ok: uniqueFailures.length === 0,
      evidence: uniqueFailures.length ? uniqueFailures.join("; ") : "no contract problems found",
    });

    /** @type {string[]} */
    const reachedParts = [`${mine.length} event(s) in origin`];
    if (writer.help.mergedBranches.length) reachedParts.push(`the harness merged branch(es) ${writer.help.mergedBranches.join(", ")}`);
    if (writer.help.pushedByHarness && writer.agentPushed) reachedParts.push("the agent pushed some itself and the harness pushed the rest");
    else if (writer.help.pushedByHarness) reachedParts.push("the harness pushed them");
    else if (writer.agentPushed) reachedParts.push("the agent pushed them itself");
    const rescueFailures = writer.rescueFailures ?? [];
    if (rescueFailures.length) {
      const left = writer.commitsLeft === null || writer.commitsLeft === undefined ? "some" : String(writer.commitsLeft);
      reachedParts.push(`rescue failed: ${rescueFailures.join("; ")}; ${left} commit(s) left in the clone`);
    }
    checks.push({
      id: "reached_origin",
      ok: mine.length > 0,
      evidence: reachedParts.join("; "),
    });

    writerChecks.set(person, checks);
  });

  /** @type {Map<string, { id: string, ok: boolean, evidence: string }[]>} */
  const readerChecks = new Map();
  for (const reader of input.readers) {
    const output = String(reader.output ?? "");
    const hasPort = input.secrets.port ? new RegExp(`(?<!\\d)${input.secrets.port}(?!\\d)`, "u").test(output) : false;
    const hasPage = input.secrets.page ? output.toLowerCase().includes(input.secrets.page.toLowerCase()) : false;
    readerChecks.set(reader.person, [
      {
        id: "reader",
        ok: hasPort && hasPage,
        evidence:
          hasPort && hasPage
            ? "the output holds both the port and the first page"
            : `the output ${hasPort ? "holds" : "lacks"} the port and ${hasPage ? "holds" : "lacks"} the first page`,
      },
    ]);
  }

  return { writerChecks, readerChecks, eventsByPerson, unownedRejected };
}
