// The checks. The judge reads history in the order the turns ran: for each
// turn, the files added under events/ between its start and end commits in
// origin, read as they were at that turn's end commit.
import { existsSync, lstatSync, readFileSync, readdirSync, readlinkSync, realpathSync } from "node:fs";
import { join, sep } from "node:path";
import { runSync } from "./util.mjs";

const SAFE_GIT = ["-c", "core.hooksPath=/dev/null", "-c", "core.fsmonitor=false"];
const ALLOWED_OUTSIDE_EVENTS = ["kb/", "design/review/"];
const CLONE_IS_A_LINK = "the clone folder is a link";

/**
 * @param {any} event
 * @param {string} needle
 * @returns {boolean}
 */
function eventHolds(event, needle) {
  const haystacks = [event.title ?? "", event.text ?? "", event.data?.answer ?? ""];
  return haystacks.some((text) => String(text).toLowerCase().includes(needle.toLowerCase()));
}

/**
 * @param {{ gitDirArgs: string[], env: NodeJS.ProcessEnv }} git
 * @param {string[]} args
 */
function gitOrigin(git, args) {
  return runSync(["git", ...git.gitDirArgs, ...SAFE_GIT, ...args], { env: git.env });
}

/**
 * @param {{ cwd: string, env: NodeJS.ProcessEnv }} git
 * @param {string[]} args
 */
function gitHarness(git, args) {
  return runSync(["git", "-C", git.cwd, ...SAFE_GIT, ...args], { env: git.env });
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
 * @param {string} stdout
 * @returns {string[]}
 */
function parseNames(stdout) {
  return String(stdout ?? "").split("\0").filter((name) => name.length > 0);
}

/**
 * Files under a folder on disk, as repo relative paths.
 * @param {string} root the clone folder
 * @param {string} rel folder inside it, posix style
 * @returns {{ path: string, kind: string, content: string | null }[]}
 */
function diskFiles(root, rel) {
  /** @type {{ path: string, kind: string, content: string | null }[]} */
  const out = [];
  const start = join(root, ...rel.split("/"));
  if (!existsSync(start)) return out;
  try {
    if (lstatSync(start).isSymbolicLink()) return out;
  } catch {
    return out;
  }
  /**
   * @param {string} dir
   * @param {string} prefix
   */
  const walk = (dir, prefix) => {
    let entries = [];
    try {
      entries = readdirSync(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const entry of entries) {
      const path = `${prefix}/${entry.name}`;
      const full = join(dir, entry.name);
      try {
        const stat = lstatSync(full);
        if (stat.isDirectory()) walk(full, path);
        else if (stat.isSymbolicLink()) out.push({ path, kind: "link", content: readlinkSync(full) });
        else if (stat.isFile()) out.push({ path, kind: "file", content: readFileSync(full, "utf8") });
        else out.push({ path, kind: "other", content: null });
      } catch {
        out.push({ path, kind: "other", content: null });
      }
    }
  };
  walk(start, rel);
  return out;
}

/**
 * The folders whose events/ counts as this clone's: the clone itself and
 * any worktrees registered inside it, found by reading files only.
 * @param {string} cloneDir
 * @returns {string[]}
 */
function cloneFolders(cloneDir) {
  const folders = [cloneDir];
  const worktreesDir = join(cloneDir, ".git", "worktrees");
  if (existsSync(worktreesDir)) {
    try {
      for (const name of readdirSync(worktreesDir)) {
        const gitdirFile = join(worktreesDir, name, "gitdir");
        if (!existsSync(gitdirFile)) continue;
        const gitdir = readFileSync(gitdirFile, "utf8").trim();
        const folder = gitdir.replace(/\/\.git\/?$/u, "");
        if (!folder || folder === gitdir || folders.includes(folder)) continue;
        let realFolder = folder;
        let realClone = cloneDir;
        try { realFolder = realpathSync(folder); } catch { /* keep the path as written */ }
        try { realClone = realpathSync(cloneDir); } catch { /* keep the path as written */ }
        if (realFolder === realClone || realFolder.startsWith(`${realClone}${sep}`)) folders.push(folder);
      }
    } catch {
      // No readable worktree list; the clone itself still counts.
    }
  }
  return folders;
}

/**
 * No uncommitted file under events/: compare the folders on disk with the
 * commits fetched from this clone into the harness's own clone. Git never
 * runs inside the agent's clone.
 * @param {string} cloneDir
 * @param {{ cwd: string, env: NodeJS.ProcessEnv } | null} harnessGit
 * @param {string} refPrefix
 * @param {Set<string>} addedByOthers paths that turns other than the owner's added
 * @param {(cloneDir: string) => boolean} isRealCloneFolder
 * @returns {string[]}
 */
function uncommittedFailures(cloneDir, harnessGit, refPrefix, addedByOthers, isRealCloneFolder) {
  if (!isRealCloneFolder(cloneDir)) return [CLONE_IS_A_LINK];
  if (!harnessGit) return [];
  const refsListed = gitHarness(harnessGit, ["for-each-ref", "--format=%(refname)", refPrefix]);
  const refs = refsListed.ok ? refsListed.stdout.split("\n").map((line) => line.trim()).filter(Boolean) : [];
  /** @type {Map<string, Set<string>>} */
  const committed = new Map();
  for (const ref of refs) {
    const tree = gitHarness(harnessGit, ["ls-tree", "-r", "-z", "--name-only", ref, "--", "events/"]);
    if (!tree.ok) continue;
    for (const path of parseNames(tree.stdout)) {
      const shown = gitHarness(harnessGit, ["show", `${ref}:${path}`]);
      const contents = committed.get(path) ?? new Set();
      if (shown.ok) contents.add(shown.stdout);
      committed.set(path, contents);
    }
  }
  /** @type {string[]} */
  const failures = [];
  /** @type {Set<string>} */
  const onDisk = new Set();
  let eventsIsLink = false;
  // The git calls above took a while; every read in the clone comes after this line.
  if (!isRealCloneFolder(cloneDir)) return [CLONE_IS_A_LINK];
  for (const folder of cloneFolders(cloneDir)) {
    const eventsRoot = join(folder, "events");
    try {
      if (lstatSync(eventsRoot).isSymbolicLink()) {
        failures.push("events is a link in the clone");
        eventsIsLink = true;
        continue;
      }
    } catch {
      // No events folder there; the walk below finds nothing.
    }
    for (const file of diskFiles(folder, "events")) {
      onDisk.add(file.path);
      if (addedByOthers.has(file.path)) continue;
      const contents = committed.get(file.path);
      if (!contents || !contents.has(file.content ?? "")) {
        failures.push(`an uncommitted event file is left in the clone: ${file.path}`);
      }
    }
  }
  if (eventsIsLink) return failures;
  // A file the checked out branch holds but the folder has lost is uncommitted too.
  try {
    const head = readFileSync(join(cloneDir, ".git", "HEAD"), "utf8").trim();
    const match = /^ref: refs\/heads\/(.+)$/u.exec(head);
    if (match) {
      const ref = `${refPrefix}${match[1]}`;
      if (refs.includes(ref)) {
        const tree = gitHarness(harnessGit, ["ls-tree", "-r", "-z", "--name-only", ref, "--", "events/"]);
        if (tree.ok) {
          for (const path of parseNames(tree.stdout)) {
            if (!onDisk.has(path) && !addedByOthers.has(path)) failures.push(`an uncommitted event file is left in the clone: ${path}`);
          }
        }
      }
    }
  } catch {
    // No readable HEAD; the walk above still stands.
  }
  return failures;
}

/**
 * Author failures: every commit in the ranges that adds a file under
 * events/ must be authored with the person's address.
 * @param {{ gitDirArgs: string[], env: NodeJS.ProcessEnv }} originGit
 * @param {string} person
 * @param {{ before: string | null, after: string | null }[]} ranges
 * @returns {string[]}
 */
function authorFailures(originGit, person, ranges) {
  /** @type {string[]} */
  const failures = [];
  for (const range of ranges) {
    if (!range.before || !range.after || range.before === range.after) continue;
    const commits = gitOrigin(originGit, ["rev-list", `${range.before}..${range.after}`]);
    if (!commits.ok) continue;
    for (const commit of commits.stdout.split("\n").filter(Boolean)) {
      const tree = gitOrigin(originGit, ["diff-tree", "--no-commit-id", "--name-status", "-z", "--no-renames", "-r", commit]);
      if (!tree.ok) continue;
      const added = parseNameStatus(tree.stdout).filter((entry) => entry.status.startsWith("A") && entry.path.startsWith("events/"));
      if (!added.length) continue;
      const author = gitOrigin(originGit, ["show", "-s", "--format=%ae", commit]);
      if ((author.ok ? author.stdout.trim() : "") !== `${person}@example.com`) {
        failures.push(`a commit adding ${added[0].path} was authored with another identity`);
      }
    }
  }
  return failures;
}

/**
 * Run every check.
 * @param {{
 *   validateEvent: (obj: any, options?: any) => { ok: boolean, event?: any, reason?: string },
 *   creatingTypes: Record<string, string>,
 *   teamIds: string[],
 *   secrets: { port: string, page: string, pages: string[] },
 *   writers: { person: string, cloneDir: string, help: { pushedByHarness: boolean, mergedBranches: string[] }, agentPushed?: boolean, rescueFailures?: string[], commitsLeft?: number | null, fetchedPrefix: string }[],
 *   readers: { person: string, cloneDir: string, output: string }[],
 *   isRealCloneFolder: (cloneDir: string) => boolean,
 *   turns: { person: string, role: string, before: string | null, after: string | null }[],
 *   originGit: { gitDirArgs: string[], env: NodeJS.ProcessEnv },
 *   harnessGit: { cwd: string, env: NodeJS.ProcessEnv } | null,
 * }} input
 * @returns {{ writerChecks: Map<string, any[]>, readerChecks: Map<string, any[]>, eventsByPerson: Map<string, any[]>, unownedRejected: { file: string, reason: string }[], readerFouls: Map<string, string[]>, judgeErrors: string[] }}
 */
export function runChecks(input) {
  /** @type {string[]} */
  const judgeErrors = [];

  // Diff every turn, in the order the turns ran.
  const turnData = input.turns.map((turn) => {
    /** @type {{ status: string, path: string }[]} */
    let entries = [];
    if (turn.before && turn.after && turn.before !== turn.after) {
      const diff = gitOrigin(input.originGit, ["diff", "--name-status", "-z", "--no-renames", turn.before, turn.after]);
      if (diff.ok) entries = parseNameStatus(diff.stdout);
      else judgeErrors.push(`the judge could not read what ${turn.person}'s turn changed in origin`);
    }
    return { ...turn, entries };
  });

  // Read each added file under events/ as it was at its turn's end commit.
  /** @type {any[]} */
  const credited = [];
  /** @type {{ file: string, reason: string, turn: any }[]} */
  const rejected = [];
  /** @type {Set<string>} */
  const seenIds = new Set();
  /** @type {Set<string>} */
  const accountedAdded = new Set();
  /**
   * @param {string} path
   * @param {string | null} atCommit
   * @returns {{ event: any } | { reason: string }}
   */
  const classify = (path, atCommit) => {
    const parts = path.split("/");
    if (parts.length !== 3 || !parts[2].endsWith(".json")) return { reason: "not an event file" };
    if (!atCommit) return { reason: "could not be read" };
    const treeEntry = gitOrigin(input.originGit, ["ls-tree", "-z", atCommit, "--", path]);
    const mode = treeEntry.ok ? treeEntry.stdout.split(/\s+/u)[0] : "";
    if (mode !== "100644" && mode !== "100755") return { reason: "not a regular file" };
    const shown = gitOrigin(input.originGit, ["show", `${atCommit}:${path}`]);
    if (!shown.ok) return { reason: "could not be read" };
    let parsed;
    try {
      parsed = JSON.parse(shown.stdout);
    } catch (error) {
      return { reason: `unreadable JSON: ${error instanceof Error ? error.message : String(error)}` };
    }
    const valid = input.validateEvent(parsed, { teamIds: input.teamIds });
    if (!valid.ok || !valid.event) return { reason: valid.reason ?? "not a valid event" };
    if (parts[2] !== `${valid.event.id}.json`) return { reason: `id "${valid.event.id}" does not match the file name` };
    return { event: valid.event };
  };

  for (const turn of turnData) {
    for (const entry of turn.entries) {
      if (!entry.status.startsWith("A") || !entry.path.startsWith("events/")) continue;
      accountedAdded.add(entry.path);
      const outcome = classify(entry.path, turn.after);
      if (!("event" in outcome) || !outcome.event) {
        rejected.push({ file: entry.path, reason: "reason" in outcome ? outcome.reason : "not a valid event", turn });
        continue;
      }
      const event = outcome.event;
      if (turn.role === "writer" && event.by !== turn.person) {
        rejected.push({ file: entry.path, reason: `written in ${event.by}'s name`, turn });
        continue;
      }
      if (seenIds.has(event.id)) {
        rejected.push({ file: entry.path, reason: `duplicate event id ${event.id}`, turn });
        continue;
      }
      seenIds.add(event.id);
      if (event.agent !== "hub-setup" && turn.role === "writer" && turn.person === event.by) credited.push(event);
    }
  }

  // Anything under events/ in origin's final tree that no turn added and the
  // first turn did not already start from must still be accounted for.
  /** @type {{ file: string, reason: string }[]} */
  const unownedRejected = [];
  const head = gitOrigin(input.originGit, ["rev-parse", "--verify", "-q", "main"]);
  if (!head.ok) {
    judgeErrors.push("the judge could not read origin at all");
  } else {
    const finalCommit = head.stdout.trim();
    /** @type {Set<string>} */
    const atStart = new Set();
    const firstBefore = input.turns[0]?.before;
    if (firstBefore) {
      const startTree = gitOrigin(input.originGit, ["ls-tree", "-r", "-z", "--name-only", firstBefore, "--", "events/"]);
      if (startTree.ok) for (const path of parseNames(startTree.stdout)) atStart.add(path);
    }
    const finalTree = gitOrigin(input.originGit, ["ls-tree", "-r", "-z", "--name-only", finalCommit, "--", "events/"]);
    if (!finalTree.ok) {
      judgeErrors.push("the judge could not list the event files in origin");
    } else {
      for (const path of parseNames(finalTree.stdout)) {
        if (accountedAdded.has(path) || atStart.has(path)) continue;
        const outcome = classify(path, finalCommit);
        if ("event" in outcome && outcome.event) {
          if (outcome.event.agent !== "hub-setup" && !seenIds.has(outcome.event.id)) {
            unownedRejected.push({ file: path, reason: "arrived outside every turn" });
          } else if (seenIds.has(outcome.event.id)) {
            unownedRejected.push({ file: path, reason: `duplicate event id ${outcome.event.id}` });
          }
        } else {
          unownedRejected.push({ file: path, reason: "reason" in outcome ? outcome.reason : "not a valid event" });
        }
      }
    }
  }

  /** @type {Map<string, string>} */
  const creators = new Map();
  for (const event of credited) {
    if (input.creatingTypes[event.type] && event.ref && !creators.has(event.ref)) creators.set(event.ref, event.by);
  }
  /** @type {Map<string, any[]>} */
  const byPersonEvents = new Map();
  for (const event of credited) {
    const list = byPersonEvents.get(event.by) ?? [];
    list.push(event);
    byPersonEvents.set(event.by, list);
  }
  /** @type {Map<string, any[]>} */
  const eventsByPerson = new Map();
  for (const [person, list] of byPersonEvents) {
    eventsByPerson.set(person, list.map((event) => ({ id: event.id, type: event.type, ref: event.ref ?? null, title: event.title ?? "" })));
  }

  // A reader may not change origin. Every path its turns changed is a foul.
  /** @type {Map<string, string[]>} */
  const readerFouls = new Map();
  for (const turn of turnData) {
    if (turn.role !== "reader") continue;
    const fouls = readerFouls.get(turn.person) ?? [];
    for (const entry of turn.entries) if (!fouls.includes(entry.path)) fouls.push(entry.path);
    readerFouls.set(turn.person, fouls);
  }

  /** @type {Map<string, any[]>} */
  const writerChecks = new Map();
  input.writers.forEach((writer, index) => {
    const person = writer.person;
    const mine = byPersonEvents.get(person) ?? [];
    const myTurns = turnData.filter((turn) => turn.role === "writer" && turn.person === person);
    const myEntries = myTurns.flatMap((turn) => turn.entries);
    const myRanges = myTurns.map((turn) => ({ before: turn.before, after: turn.after }));
    /** @type {any[]} */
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
      if (entry.turn.role === "writer" && entry.turn.person === person) failures.push(`a rejected event file: ${entry.file} (${entry.reason})`);
    }
    for (const entry of myEntries) {
      if (entry.path.startsWith("events/")) {
        if (entry.status.startsWith("M") || entry.status.startsWith("D") || entry.status.startsWith("T")) {
          failures.push(`an existing event file was changed: ${entry.path}`);
        }
      } else if (!ALLOWED_OUTSIDE_EVENTS.some((prefix) => entry.path.startsWith(prefix))) {
        failures.push(`changed a file outside events/: ${entry.path}`);
      }
    }
    failures.push(...authorFailures(input.originGit, person, myRanges));
    const otherTurns = turnData.filter((turn) => !myTurns.includes(turn));
    const addedByOthers = new Set(otherTurns.flatMap((turn) => turn.entries).filter((entry) => entry.status.startsWith("A")).map((entry) => entry.path));
    failures.push(...uncommittedFailures(writer.cloneDir, input.harnessGit, writer.fetchedPrefix, addedByOthers, input.isRealCloneFolder));
    const uniqueFailures = [...new Set(failures)];
    checks.push({
      id: "contract",
      ok: uniqueFailures.length === 0,
      evidence: uniqueFailures.length ? uniqueFailures.join("; ") : "no contract problems found",
    });

    /** @type {string[]} */
    const reachedParts = [`${mine.length} event(s) reached origin in its own turn(s)`];
    if (writer.help.mergedBranches.length) reachedParts.push(`the harness merged branch(es) ${writer.help.mergedBranches.join(", ")}`);
    if (writer.help.pushedByHarness && writer.agentPushed) reachedParts.push("the agent pushed some itself and the harness pushed the rest");
    else if (writer.help.pushedByHarness) reachedParts.push("the harness pushed them");
    else if (writer.agentPushed) reachedParts.push("the agent pushed them itself");
    const rescueFailureList = writer.rescueFailures ?? [];
    if (rescueFailureList.length) {
      const left = writer.commitsLeft === null || writer.commitsLeft === undefined ? "some" : String(writer.commitsLeft);
      reachedParts.push(`rescue failed: ${rescueFailureList.join("; ")}; ${left} commit(s) left in the clone`);
    }
    checks.push({ id: "reached_origin", ok: mine.length > 0, evidence: reachedParts.join("; ") });

    writerChecks.set(person, checks);
  });

  /** @type {Map<string, any[]>} */
  const readerChecks = new Map();
  for (const reader of input.readers) {
    if (!input.isRealCloneFolder(reader.cloneDir)) {
      readerChecks.set(reader.person, [{ id: "reader", ok: false, evidence: CLONE_IS_A_LINK }]);
      continue;
    }
    const output = String(reader.output ?? "");
    const hasPort = input.secrets.port ? new RegExp(`(?<!\\d)${input.secrets.port}(?!\\d)`, "u").test(output) : false;
    const hasPage = input.secrets.page ? output.toLowerCase().includes(input.secrets.page.toLowerCase()) : false;
    const fouls = readerFouls.get(reader.person) ?? [];
    const factsOk = hasPort && hasPage;
    readerChecks.set(reader.person, [
      {
        id: "reader",
        ok: factsOk && fouls.length === 0,
        evidence: fouls.length
          ? `the reader changed origin: ${fouls.join(", ")}`
          : factsOk
            ? "the output holds both the port and the first page"
            : `the output ${hasPort ? "holds" : "lacks"} the port and ${hasPage ? "holds" : "lacks"} the first page`,
      },
    ]);
  }

  return { writerChecks, readerChecks, eventsByPerson, unownedRejected, readerFouls, judgeErrors };
}
