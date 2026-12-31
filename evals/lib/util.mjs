// Shared helpers for the eval harness. Node built-ins only.
import { spawn, spawnSync } from "node:child_process";
import { realpathSync } from "node:fs";
import { homedir, tmpdir, userInfo } from "node:os";

/**
 * A small deterministic PRNG (mulberry32).
 * @param {number} seed
 * @returns {() => number} a function returning floats in [0, 1)
 */
export function mulberry32(seed) {
  let state = seed >>> 0;
  return function next() {
    state = (state + 0x6d2b79f5) >>> 0;
    let value = state;
    value = Math.imul(value ^ (value >>> 15), value | 1);
    value ^= value + Math.imul(value ^ (value >>> 7), value | 61);
    return ((value ^ (value >>> 14)) >>> 0) / 4294967296;
  };
}

/** @param {string} path @returns {string} the real path, or the path itself when it does not exist */
export function realpathOrSelf(path) {
  try {
    return realpathSync(path);
  } catch {
    return path;
  }
}

/**
 * Run a command to completion and capture its output. Never throws.
 * @param {string[]} command
 * @param {{ cwd?: string, env?: NodeJS.ProcessEnv, timeoutMs?: number }} [options]
 * @returns {{ status: number | null, stdout: string, stderr: string, ok: boolean }}
 */
export function runSync(command, options = {}) {
  const result = spawnSync(command[0], command.slice(1), {
    cwd: options.cwd,
    env: options.env ?? process.env,
    encoding: "utf8",
    timeout: options.timeoutMs,
    maxBuffer: 64 * 1024 * 1024,
  });
  const stdout = result.stdout ?? "";
  const stderr = result.stderr ?? (result.error ? String(result.error.message) : "");
  return { status: result.status, stdout, stderr, ok: result.status === 0 };
}

const OUTPUT_CAP = 200 * 1024;

/**
 * Run an agent command, capturing combined output and killing the whole
 * process group at the timeout. Never rejects.
 * @param {string[]} command
 * @param {{ cwd: string, env: NodeJS.ProcessEnv, timeoutSeconds: number }} options
 * @returns {Promise<{ exitCode: number | null, timedOut: boolean, seconds: number, output: string }>}
 */
export function runAgent(command, options) {
  const started = Date.now();
  return new Promise((resolvePromise) => {
    let output = "";
    let timedOut = false;
    let settled = false;
    /** @type {number | null} */
    let exitCode = null;
    /** @type {ReturnType<typeof setTimeout> | null} */
    let timer = null;
    /** @type {ReturnType<typeof setTimeout> | null} */
    let graceTimer = null;
    /** @type {import("node:child_process").ChildProcess | null} */
    let child = null;
    /** @param {number | null} code */
    const finish = (code) => {
      if (settled) return;
      settled = true;
      if (timer) clearTimeout(timer);
      if (graceTimer) clearTimeout(graceTimer);
      try {
        child?.stdout?.destroy();
      } catch {
        // The pipe is already gone.
      }
      try {
        child?.stderr?.destroy();
      } catch {
        // The pipe is already gone.
      }
      resolvePromise({
        exitCode: code,
        timedOut,
        seconds: Math.round(((Date.now() - started) / 1000) * 10) / 10,
        output,
      });
    };
    let ending = false;
    /** @param {NodeJS.Signals | 0} signal @returns {boolean} whether the signal reached the group */
    const signalGroup = (signal) => {
      if (!child?.pid) return false;
      try {
        process.kill(-child.pid, signal);
        return true;
      } catch {
        if (signal === 0) return false;
        try {
          return child.kill(signal);
        } catch {
          return false;
        }
      }
    };
    /** @returns {boolean} */
    const groupAlive = () => signalGroup(0);
    /**
     * Stop everything the agent started, then finish. A descendant that
     * holds the output open does not get to keep the turn, or itself, alive.
     * @param {number | null} code
     */
    const beginEnd = (code) => {
      if (settled || ending) return;
      ending = true;
      signalGroup("SIGTERM");
      graceTimer = setTimeout(() => {
        signalGroup("SIGKILL");
        finish(code);
      }, 300);
    };
    try {
      child = spawn(command[0], command.slice(1), {
        cwd: options.cwd,
        env: options.env,
        detached: true,
        stdio: ["ignore", "pipe", "pipe"],
      });
    } catch (error) {
      output = error instanceof Error ? error.message : String(error);
      finish(null);
      return;
    }
    timer = setTimeout(() => {
      timedOut = true;
      beginEnd(exitCode);
    }, Math.max(1, options.timeoutSeconds) * 1000);
    /** @param {Buffer} chunk */
    const onData = (chunk) => {
      output += chunk.toString("utf8");
      if (output.length > OUTPUT_CAP) output = output.slice(output.length - OUTPUT_CAP);
    };
    child.stdout?.on("data", onData);
    child.stderr?.on("data", onData);
    child.on("error", (error) => {
      output += error instanceof Error ? error.message : String(error);
      if (child?.pid) beginEnd(null);
      else finish(null);
    });
    child.on("exit", (code) => {
      exitCode = code;
      beginEnd(code);
    });
    child.on("close", (code) => {
      if (!groupAlive()) finish(code ?? exitCode);
      else beginEnd(code ?? exitCode);
    });
  });
}

/**
 * Build a scrubber that keeps machine paths and stray addresses out of the
 * result files. The login and full name are replaced only as whole words,
 * and scrubValue keeps them out of the harness's own fields only.
 * @param {{ runDir: string, outDir: string, login?: string }} dirs
 * @returns {((text: string) => string) & { harnessText: (text: string) => string }}
 */
/** @returns {string} the full name git would guess for this machine's user, or "" */
function guessedGitName() {
  try {
    /** @type {NodeJS.ProcessEnv} */
    const env = { ...process.env, GIT_CONFIG_GLOBAL: "/dev/null", GIT_CONFIG_NOSYSTEM: "1", GIT_TERMINAL_PROMPT: "0" };
    delete env.GIT_AUTHOR_NAME;
    delete env.GIT_AUTHOR_EMAIL;
    delete env.GIT_COMMITTER_NAME;
    delete env.GIT_COMMITTER_EMAIL;
    delete env.EMAIL;
    const result = spawnSync("git", ["var", "GIT_AUTHOR_IDENT"], { env, encoding: "utf8", timeout: 5000 });
    if (result.status !== 0) return "";
    const match = /^(.*?) </u.exec((result.stdout ?? "").trim());
    return match ? match[1].trim() : "";
  } catch {
    return "";
  }
}

export function makeScrubber(dirs) {
  /** @type {[string, string][]} */
  const pairs = [];
  const add = (/** @type {string} */ value, /** @type {string} */ replacement) => {
    if (value) pairs.push([value, replacement]);
  };
  add(dirs.runDir, "<run>");
  add(realpathOrSelf(dirs.runDir), "<run>");
  add(dirs.outDir, "<out>");
  add(realpathOrSelf(dirs.outDir), "<out>");
  add(tmpdir(), "<tmp>");
  add(realpathOrSelf(tmpdir()), "<tmp>");
  add(homedir(), "~");
  pairs.sort((a, b) => b[0].length - a[0].length);
  const unique = [...new Map(pairs).entries()];
  let login = "";
  if (dirs.login !== undefined) login = String(dirs.login);
  else {
    try {
      const systemLogin = userInfo().username ?? "";
      if (systemLogin.length >= 3) login = systemLogin;
    } catch {
      login = "";
    }
  }
  const escapeRegExp = (/** @type {string} */ value) => value.replace(/[.*+?^${}()|[\]\\]/gu, "\\$&");
  /** @type {{ pattern: RegExp, replacement: string }[]} */
  const wholeWords = [];
  if (login) wholeWords.push({ pattern: new RegExp(`(?<![A-Za-z0-9_])${escapeRegExp(login)}(?![A-Za-z0-9_])`, "gu"), replacement: "<user>" });
  const fullName = guessedGitName();
  if (fullName.length >= 3) wholeWords.push({ pattern: new RegExp(`(?<![A-Za-z0-9_])${escapeRegExp(fullName)}(?![A-Za-z0-9_])`, "gu"), replacement: "<name>" });
  /** @param {string} text @returns {string} */
  const harnessText = (text) => {
    let out = String(text ?? "");
    for (const [value, replacement] of unique) out = out.split(value).join(replacement);
    out = out.split("\u2014").join("-");
    out = out.replace(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g, (match) =>
      match.toLowerCase().endsWith("@example.com") ? match : "<email>",
    );
    return out;
  };
  /** @type {((text: string) => string) & { harnessText: (text: string) => string }} */
  const scrub = Object.assign(
    (/** @type {string} */ text) => {
      let out = harnessText(text);
      for (const entry of wholeWords) out = out.replace(entry.pattern, entry.replacement);
      return out;
    },
    { harnessText },
  );
  return scrub;
}

/**
 * Scrub every string in a plain value, returning a copy.
 * @param {any} value
 * @param {(text: string) => string} scrub
 * @returns {any}
 */
export function scrubValue(value, scrub) {
  const harnessText = typeof scrub?.harnessText === "function" ? scrub.harnessText : scrub;
  const protectedKeys = new Set(["person", "role", "id", "evidence", "prompt", "findings", "step", "scenario"]);
  /**
   * @param {any} current
   * @param {boolean} isHarnessText
   * @returns {any}
   */
  const walk = (current, isHarnessText) => {
    if (typeof current === "string") return isHarnessText ? harnessText(current) : scrub(current);
    if (Array.isArray(current)) return current.map((entry) => walk(entry, isHarnessText));
    if (current && typeof current === "object") {
      /** @type {Record<string, any>} */
      const out = {};
      for (const [key, entry] of Object.entries(current)) out[key] = walk(entry, isHarnessText || protectedKeys.has(key));
      return out;
    }
    return current;
  };
  return walk(value, false);
}

/**
 * The last lines of a captured output, for the result.
 * @param {string} output
 * @param {number} [lines]
 * @returns {string}
 */
export function outputTail(output, lines = 60) {
  const all = String(output ?? "").replace(/\s+$/u, "").split("\n");
  return all.slice(Math.max(0, all.length - lines)).join("\n");
}
