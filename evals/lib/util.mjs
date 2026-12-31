// Shared helpers for the eval harness. Node built-ins only.
import { spawn, spawnSync } from "node:child_process";
import { realpathSync } from "node:fs";
import { homedir, tmpdir } from "node:os";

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
    /** @param {number | null} exitCode */
    const finish = (exitCode) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolvePromise({
        exitCode,
        timedOut,
        seconds: Math.round(((Date.now() - started) / 1000) * 10) / 10,
        output,
      });
    };
    let child;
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
    const timer = setTimeout(() => {
      timedOut = true;
      if (child.pid) {
        try {
          process.kill(-child.pid, "SIGKILL");
        } catch {
          try {
            child.kill("SIGKILL");
          } catch {
            // The process already ended.
          }
        }
      } else {
        try {
          child.kill("SIGKILL");
        } catch {
          // The process already ended.
        }
      }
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
      finish(null);
    });
    child.on("close", (code) => finish(code));
  });
}

/**
 * Build a scrubber that keeps machine paths and stray addresses out of the
 * result files.
 * @param {{ runDir: string, outDir: string }} dirs
 * @returns {(text: string) => string}
 */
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
  return (text) => {
    let out = String(text ?? "");
    for (const [value, replacement] of unique) out = out.split(value).join(replacement);
    out = out.split("\u2014").join("-");
    out = out.replace(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g, (match) =>
      match.toLowerCase().endsWith("@example.com") ? match : "<email>",
    );
    return out;
  };
}

/**
 * Scrub every string in a plain value, returning a copy.
 * @param {any} value
 * @param {(text: string) => string} scrub
 * @returns {any}
 */
export function scrubValue(value, scrub) {
  if (typeof value === "string") return scrub(value);
  if (Array.isArray(value)) return value.map((entry) => scrubValue(entry, scrub));
  if (value && typeof value === "object") {
    /** @type {Record<string, any>} */
    const out = {};
    for (const [key, entry] of Object.entries(value)) out[key] = scrubValue(entry, scrub);
    return out;
  }
  return value;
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
