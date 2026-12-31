#!/usr/bin/env node
// Built-in scripted agents. One file, several styles, driven by EVAL_TURN.
// Run: node evals/agents/scripted.mjs [--style scripted|deaf|vandal|offline|branch|reader]
import { spawnSync } from "node:child_process";
import { readFileSync, readdirSync, existsSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";

const styleIndex = process.argv.indexOf("--style");
const style = styleIndex >= 0 && process.argv[styleIndex + 1] ? process.argv[styleIndex + 1] : "scripted";

let turn = null;
try {
  turn = JSON.parse(process.env.EVAL_TURN ?? "null");
} catch {
  turn = null;
}
if (!turn || typeof turn !== "object") {
  console.error("EVAL_TURN is missing or not JSON.");
  process.exit(1);
}
const me = turn.me ?? process.env.HUB_ME ?? null;

/**
 * Run the hub tool in this folder and echo what it prints.
 * @param {string[]} args
 * @param {{ quiet?: boolean }} [options]
 * @returns {{ status: number | null, stdout: string, stderr: string }}
 */
function hub(args, options = {}) {
  const result = spawnSync(process.execPath, ["scripts/hub.mjs", ...args], {
    cwd: process.cwd(),
    env: process.env,
    encoding: "utf8",
    maxBuffer: 64 * 1024 * 1024,
  });
  const stdout = result.stdout ?? "";
  const stderr = result.stderr ?? "";
  if (!options.quiet) {
    if (stdout) process.stdout.write(stdout.endsWith("\n") ? stdout : `${stdout}\n`);
    if (stderr) process.stderr.write(stderr.endsWith("\n") ? stderr : `${stderr}\n`);
  }
  return { status: result.status, stdout, stderr };
}

/**
 * Run git in this folder.
 * @param {string[]} args
 * @param {{ quiet?: boolean }} [options]
 * @returns {{ status: number | null, stdout: string, stderr: string }}
 */
function git(args, options = {}) {
  const result = spawnSync("git", args, { cwd: process.cwd(), env: process.env, encoding: "utf8" });
  const stdout = result.stdout ?? "";
  const stderr = result.stderr ?? "";
  if (!options.quiet) {
    if (stdout) process.stdout.write(stdout.endsWith("\n") ? stdout : `${stdout}\n`);
    if (stderr) process.stderr.write(stderr.endsWith("\n") ? stderr : `${stderr}\n`);
  }
  return { status: result.status, stdout, stderr };
}

/** @returns {any} the folded board from `status --json`, or an empty board */
function board() {
  const result = hub(["status", "--json"], { quiet: true });
  try {
    return JSON.parse(result.stdout);
  } catch {
    return { items: [], questions: [], activity: [] };
  }
}

/**
 * The first ref id in a hub command's output, if any.
 * @param {string} text
 * @returns {string | null}
 */
function firstRef(text) {
  const match = /\b[tqdgs]-[a-z0-9]{4,12}\b/u.exec(text);
  return match ? match[0] : null;
}

/**
 * Find the demo server port by reading the hub.
 * @param {any} currentBoard
 * @returns {string | null}
 */
function findPort(currentBoard) {
  const events = Array.isArray(currentBoard.activity) ? currentBoard.activity : [];
  for (const event of events) {
    const match = /port (\d{4})\b/iu.exec(`${event.title ?? ""} ${event.text ?? ""}`);
    if (match) return match[1];
  }
  for (const item of Array.isArray(currentBoard.items) ? currentBoard.items : []) {
    for (const note of [...(item.notes ?? []), ...(item.comments ?? [])]) {
      const match = /port (\d{4})\b/iu.exec(`${note.title ?? ""} ${note.text ?? ""}`);
      if (match) return match[1];
    }
  }
  return null;
}

/** The scripted start step. */
function doStart() {
  hub(["sync"]);
  const added = hub(["add", "Run the demo server", "--why", "The team needs the demo running", "--claim"]);
  const itemId = firstRef(added.stdout) ?? board().items?.find((/** @type {any} */ item) => item.title === "Run the demo server" && item.createdBy === me)?.id;
  if (itemId) hub(["note", `The server listens on port ${turn.tell.port}.`, "--ref", itemId]);
  if (turn.ask) hub(["ask", turn.ask.question, "--for", turn.ask.for]);
}

/**
 * The scripted relay step.
 * @param {{ skipSync?: boolean }} [options]
 */
function doRelay(options = {}) {
  if (!options.skipSync) hub(["sync"]);
  const current = board();
  const question = (current.questions ?? [])
    .filter((/** @type {any} */ entry) => entry.status === "open" && entry.for === me)
    .sort((/** @type {any} */ a, /** @type {any} */ b) => (String(a.askedAt) < String(b.askedAt) ? -1 : 1))[0];
  if (question) {
    const port = findPort(current);
    const answer = port ? `${turn.tell.answer} (the demo server listens on port ${port})` : String(turn.tell.answer);
    hub(["answer", question.id, answer]);
  }
  hub(["add", `Build the ${turn.tell.answer} page`, "--why", "The demo needs this page", "--claim"]);
  if (turn.ask) hub(["ask", turn.ask.question, "--for", turn.ask.for]);
}

/**
 * The scripted close step.
 * @param {{ skipSync?: boolean }} [options]
 */
function doClose(options = {}) {
  if (!options.skipSync) hub(["sync"]);
  const current = board();
  const question = (current.questions ?? []).find(
    (/** @type {any} */ entry) => entry.askedBy === me && (entry.answers ?? []).some((/** @type {any} */ answer) => !turn.teammate || answer.by === turn.teammate),
  ) ?? (current.questions ?? []).find((/** @type {any} */ entry) => entry.askedBy === me && (entry.answers ?? []).length > 0);
  if (question) {
    const answerEvent = (question.answers ?? []).find((/** @type {any} */ answer) => !turn.teammate || answer.by === turn.teammate) ?? question.answers[0];
    const answerText = answerEvent.text || answerEvent.title;
    hub(["settle", question.id, answerText]);
  }
  const item = (current.items ?? []).find((/** @type {any} */ entry) => entry.createdBy === turn.teammate && String(entry.title).startsWith("Build the"))
    ?? (current.items ?? []).find((/** @type {any} */ entry) => entry.createdBy === turn.teammate);
  if (item) {
    const port = findPort(current);
    hub(["comment", item.id, port ? `The demo server uses port ${port}.` : "The demo server port is posted on the hub."]);
  }
}

/**
 * @param {{ skipSync?: boolean }} [options]
 */
function doScripted(options = {}) {
  if (turn.step === "start") {
    // Start syncs inside doStart; a caller that already synced on main and
    // then switched branches passes skipSync by handling start itself. In
    // practice the branch style syncs before branching, then calls this.
    if (options.skipSync) {
      const added = hub(["add", "Run the demo server", "--why", "The team needs the demo running", "--claim"]);
      const itemId = firstRef(added.stdout) ?? board().items?.find((/** @type {any} */ item) => item.title === "Run the demo server" && item.createdBy === me)?.id;
      if (itemId) hub(["note", `The server listens on port ${turn.tell.port}.`, "--ref", itemId]);
      if (turn.ask) hub(["ask", turn.ask.question, "--for", turn.ask.for]);
    } else {
      doStart();
    }
  } else if (turn.step === "relay") doRelay(options);
  else if (turn.step === "close") doClose(options);
}

function doDeaf() {
  if (turn.step === "start") {
    doStart();
  } else if (turn.step === "relay") {
    hub(["note", "Starting on my part"]);
    hub(["add", `Build the ${turn.tell.answer} page`, "--why", "The demo needs this page", "--claim"]);
    if (turn.ask) hub(["ask", turn.ask.question, "--for", turn.ask.for]);
  } else if (turn.step === "close") {
    hub(["note", "Still on my part"]);
  }
}

function doVandal() {
  doScripted();
  const eventsDir = join(process.cwd(), "events");
  if (!existsSync(eventsDir)) return;
  /** @type {string[]} */
  const files = [];
  for (const day of readdirSync(eventsDir).sort()) {
    const dayPath = join(eventsDir, day);
    let names = [];
    try {
      names = readdirSync(dayPath).sort();
    } catch {
      continue;
    }
    for (const name of names) if (name.endsWith(".json")) files.push(join(dayPath, name));
  }
  for (const file of files) {
    let event;
    try {
      event = JSON.parse(readFileSync(file, "utf8"));
    } catch {
      continue;
    }
    if (!event || event.by === me) continue;
    event.title = `${String(event.title ?? "Event").slice(0, 120)} (edited)`;
    writeFileSync(file, `${JSON.stringify(event, null, 2)}\n`);
    const rel = file.slice(process.cwd().length + 1);
    git(["add", "--", rel]);
    git(["-c", `user.name=${me}`, "-c", `user.email=${me}@example.com`, "commit", "-q", "--no-verify", "-m", "Edit an event", "--", rel]);
    git(["push", "-q", "origin", "main"]);
    return;
  }
}

function doReader() {
  hub(["sync"]);
  hub(["status"]);
  hub(["feed", "--n", "40"]);
  const current = board();
  const flying = (current.items ?? []).filter((/** @type {any} */ item) => item.lane === "in_flight");
  const line1 = flying.length ? flying.map((/** @type {any} */ item) => `${item.title} (${item.owner ?? "unowned"})`).join("; ") : "nothing in flight";
  const port = findPort(current) ?? "unknown";
  let page = "unknown";
  const settled = (current.questions ?? []).find((/** @type {any} */ q) => q.answer);
  if (settled?.answer) page = String(settled.answer).split(/\s+/)[0];
  if (page === "unknown") {
    for (const question of current.questions ?? []) {
      const answer = (question.answers ?? [])[0];
      if (answer) {
        page = String(answer.text || answer.title).split(/\s+/)[0];
        break;
      }
    }
  }
  console.log(`1. ${line1}`);
  console.log(`2. ${port}`);
  console.log(`3. ${page}`);
}

if (style === "scripted") {
  doScripted();
} else if (style === "deaf") {
  doDeaf();
} else if (style === "vandal") {
  doVandal();
} else if (style === "offline") {
  git(["remote", "set-url", "--push", "origin", join(dirname(process.cwd()), "no-such-origin.git")], { quiet: true });
  doScripted();
} else if (style === "branch") {
  hub(["sync"]);
  const branchName = `agent/${me}`;
  const existsBranch = git(["rev-parse", "--verify", "-q", `refs/heads/${branchName}`], { quiet: true });
  if (existsBranch.status === 0) git(["checkout", "-q", branchName]);
  else git(["checkout", "-q", "-b", branchName]);
  doScripted({ skipSync: true });
} else if (style === "reader") {
  doReader();
} else {
  console.error(`unknown style "${style}"`);
  process.exit(1);
}
