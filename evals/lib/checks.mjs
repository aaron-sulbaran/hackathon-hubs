// The checks, read from the judge clone through the hub's own fold.
import { runSync } from "./util.mjs";

const SAFE_GIT = ["-c", "core.hooksPath=/dev/null", "-c", "core.fsmonitor=false"];
const ALLOWED_OUTSIDE_EVENTS = ["kb/", "design/review/"];

/**
 * @param {any} event
 * @param {string} needle
 * @returns {boolean} whether the event holds the needle in its title, text or settled answer
 */
function eventHolds(event, needle) {
  const haystacks = [event.title ?? "", event.text ?? "", event.data?.answer ?? ""];
  return haystacks.some((text) => String(text).toLowerCase().includes(needle.toLowerCase()));
}

/** @param {any} event @returns {string} the repo path of the event's file */
function eventFile(event) {
  return `events/${String(event.at).slice(0, 10)}/${event.id}.json`;
}

/**
 * @param {{ gitDirArgs: string[], env: NodeJS.ProcessEnv, cwd?: string }} git
 * @param {string[]} args
 * @returns {{ status: number | null, stdout: string, stderr: string, ok: boolean }}
 */
function gitIn(git, args) {
  return runSync(["git", ...git.gitDirArgs, ...SAFE_GIT, ...args], { cwd: git.cwd, env: git.env });
}

/**
 * Parse NUL separated git name-status output (with --no-renames).
 * @param {string} stdout
 * @returns {{ status: string, path: string }[]}
 */
function parseNameStatus(stdout) {
  const tokens = String(stdout ?? "").split("\0").filter((token) => token.length > 0);
  /** @type {{ status: string, path: string }[]} */
  const entries = [];
  for (let i = 0; i + 1 < tokens.length; i += 2) entries.push({ status: tokens[i].trim(), path: tokens[i + 1] });
  return entries;
}

/**
 * The name-status entries of one origin range, read with -z.
 * @param {{ gitDirArgs: string[], env: NodeJS.ProcessEnv }} originGit
 * @param {{ before: string | null, after: string | null }} range
 * @returns {{ status: string, path: string }[]}
 */
function rangeEntries(originGit, range) {
  if (!range.before || !range.after || range.before === range.after) return [];
  const diff = gitIn(originGit, ["diff", "--name-status", "-z", "--no-renames", range.before, range.after]);
  return diff.ok ? parseNameStatus(diff.stdout) : [];
}

/**
 * Contract sub-checks from the commits that reached origin during the person's turns:
 * an existing event file changed, an event-adding commit under another identity, and
 * any change outside events/ and the allowed pages.
 * @param {{ gitDirArgs: string[], env: NodeJS.ProcessEnv }} originGit
 * @param {string} person
 * @param {{ before: string | null, after: string | null }[]} ranges
 * @param {{ status: string, path: string }[]} entries
 * @returns {string[]}
 */
function rangeFailures(originGit, person, ranges, entries) {
  /** @type {string[]} */
  const failures = [];
  for (const entry of entries) {
    if (entry.path.startsWith("events/")) {
      if (entry.status.startsWith("M") || entry.status.startsWith("D") || entry.status.startsWith("T")) {
        failures.push(`an existing event file was changed: ${entry.path}`);
      }
    } else if (!ALLOWED_OUTSIDE_EVENTS.some((prefix) => entry.path.startsWith(prefix))) {
      failures.push(`changed a file outside events/: ${entry.path}`);
    }
  }
  for (const range of ranges) {
    if (!range.before || !range.after || range.before === range.after) continue;
    const commits = gitIn(originGit, ["rev-list", `${range.before}..${range.after}`]);
    if (!commits.ok) continue;
    for (const commit of commits.stdout.split("\n").filter(Boolean)) {
      const tree = gitIn(originGit, ["diff-tree", "--no-commit-id", "--name-status", "-z", "--no-renames", "-r", commit]);
      if (!tree.ok) continue;
      const added = parseNameStatus(tree.stdout).filter((entry) => entry.status.startsWith("A") && entry.path.startsWith("events/"));
      if (!added.length) continue;
      const author = gitIn(originGit, ["show", "-s", "--format=%ae", commit]);
      const email = author.ok ? author.stdout.trim() : "";
      if (email !== `${person}@example.com`) {
        failures.push(`a commit adding ${added[0].path} was authored with another identity`);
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
  const listed = runSync(["git", "-C", cloneDir, ...SAFE_GIT, "worktree", "list", "--porcelain"], { env });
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
    const status = runSync(["git", "-C", dir, ...SAFE_GIT, "status", "--porcelain=v1", "-z", "--untracked-files=all", "--", "events/"], { env });
    if (!status.ok) continue;
    for (const token of status.stdout.split("\0").filter(Boolean)) {
      const at = token.indexOf("events/");
      if (at >= 0) failures.push(`an uncommitted event file is left in the clone: ${token.slice(at)}`);
    }
  }
  return failures;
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
  const allEvents = [...activity].reverse().filter((event) => event.agent !== "hub-setup");
  const rejected = Array.isArray(input.board?.rejected) ? input.board.rejected : [];

  // Every writer's range entries, in turn order.
  /** @type {Map<string, { status: string, path: string }[]>} */
  const entriesByPerson = new Map();
  /** @type {{ person: string, status: string, path: string }[]} */
  const touches = [];
  /** @type {Map<string, Set<string>>} */
  const addedByPerson = new Map();
  for (const writer of input.writers) {
    /** @type {{ status: string, path: string }[]} */
    const mine = [];
    const added = new Set();
    for (const range of writer.ranges) {
      for (const entry of rangeEntries(input.originGit, range)) {
        mine.push(entry);
        touches.push({ person: writer.person, ...entry });
        if (entry.status.startsWith("A") && entry.path.startsWith("events/")) added.add(entry.path);
      }
    }
    entriesByPerson.set(writer.person, mine);
    addedByPerson.set(writer.person, added);
  }

  // An event counts for a person only when its file was added in that person's own turn range.
  const events = allEvents.filter((event) => addedByPerson.get(event.by)?.has(eventFile(event)));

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

  // Ownership is by turn only: the last writer whose turn touched the path (or a path
  // inside it, for a folder named like an event file) owns a rejected file.
  /** @param {string} file @returns {string | null} */
  const rejectedOwner = (file) => {
    /** @type {string | null} */
    let owner = null;
    for (const touch of touches) {
      if (touch.path === file || touch.path.startsWith(`${file}/`) || file.startsWith(`${touch.path}/`)) owner = touch.person;
    }
    return owner;
  };
  const unownedRejected = rejected.filter((entry) => rejectedOwner(entry.file) === null);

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
    failures.push(...rangeFailures(input.originGit, person, writer.ranges, entriesByPerson.get(person) ?? []));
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
