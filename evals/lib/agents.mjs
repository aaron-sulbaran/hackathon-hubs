// The agent registry: the built-in agents plus any from an agents file.
import { readFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const evalsDir = resolve(dirname(fileURLToPath(import.meta.url)), "..");
export const scriptedAgentPath = join(evalsDir, "agents", "scripted.mjs");

/**
 * @typedef {{ command: string[], writes: boolean, reads: string, timeoutSeconds: number, outputFilter: string[], label: string | null }} AgentDef
 */

/** @returns {Map<string, AgentDef>} */
export function builtinAgents() {
  /** @type {Map<string, AgentDef>} */
  const agents = new Map();
  for (const style of ["scripted", "deaf", "vandal", "offline", "branch"]) {
    agents.set(style, {
      command: [process.execPath, scriptedAgentPath, "--style", style],
      writes: true,
      reads: "folder",
      timeoutSeconds: 600,
      outputFilter: [],
      label: null,
    });
  }
  agents.set("scripted-reader", {
    command: [process.execPath, scriptedAgentPath, "--style", "reader"],
    writes: false,
    reads: "folder",
    timeoutSeconds: 600,
    outputFilter: [],
    label: null,
  });
  return agents;
}

/**
 * Normalize one agents-file entry.
 * @param {string} name
 * @param {any} raw
 * @returns {{ data: AgentDef, error: null } | { data: null, error: string }}
 */
function normalizeAgent(name, raw) {
  if (!raw || typeof raw !== "object" || !Array.isArray(raw.command) || raw.command.length === 0 || raw.command.some((/** @type {any} */ part) => typeof part !== "string")) {
    return { data: null, error: `agent "${name}" in the agents file needs a command array of strings` };
  }
  if (!String(raw.command[0]).trim()) {
    return { data: null, error: `agent "${name}" in the agents file has an empty program` };
  }
  const timeoutSeconds = raw.timeoutSeconds === undefined ? 600 : Number(raw.timeoutSeconds);
  if (!Number.isFinite(timeoutSeconds) || timeoutSeconds <= 0) {
    return { data: null, error: `agent "${name}" in the agents file has a bad timeoutSeconds` };
  }
  const reads = raw.reads === undefined ? "folder" : String(raw.reads);
  if (reads !== "folder" && reads !== "output") {
    return { data: null, error: `agent "${name}" in the agents file has a bad reads value "${reads}"` };
  }
  const outputFilter = raw.outputFilter === undefined ? [] : raw.outputFilter;
  if (!Array.isArray(outputFilter) || outputFilter.some((entry) => typeof entry !== "string")) {
    return { data: null, error: `agent "${name}" in the agents file has a bad outputFilter` };
  }
  for (const pattern of outputFilter) {
    try {
      new RegExp(pattern, "u");
    } catch {
      return { data: null, error: `agent "${name}" in the agents file has a bad outputFilter pattern` };
    }
  }
  const label = raw.label === undefined ? null : raw.label;
  if (label !== null && (typeof label !== "string" || !label.trim())) {
    return { data: null, error: `agent "${name}" in the agents file has a bad label` };
  }
  return {
    data: {
      command: raw.command.map(String),
      writes: raw.writes === undefined ? true : Boolean(raw.writes),
      reads,
      timeoutSeconds,
      outputFilter: [...outputFilter],
      label,
    },
    error: null,
  };
}

/**
 * Load the registry, with agents-file entries replacing built-ins of the same name.
 * @param {string | null | undefined} agentsFile
 * @returns {{ data: Map<string, AgentDef>, error: null } | { data: null, error: string }}
 */
export function loadAgents(agentsFile) {
  const agents = builtinAgents();
  if (agentsFile === null || agentsFile === undefined) return { data: agents, error: null };
  let parsed;
  try {
    parsed = JSON.parse(readFileSync(agentsFile, "utf8"));
  } catch (error) {
    return { data: null, error: `could not read the agents file: ${error instanceof Error ? error.message : String(error)}` };
  }
  const entries = parsed && typeof parsed === "object" && parsed.agents && typeof parsed.agents === "object" ? parsed.agents : null;
  if (!entries) return { data: null, error: "the agents file must hold an object with an agents key" };
  for (const [name, raw] of Object.entries(entries)) {
    const normalized = normalizeAgent(name, raw);
    if (normalized.error || !normalized.data) return { data: null, error: normalized.error ?? `bad agent "${name}"` };
    agents.set(name, normalized.data);
  }
  return { data: agents, error: null };
}

export const evalsFolder = evalsDir;

/**
 * Drop the lines of an agent's output that match any of its filter patterns.
 * @param {string} output
 * @param {string[]} patterns regular expressions as strings
 * @returns {string}
 */
export function applyOutputFilter(output, patterns) {
  if (!patterns?.length) return String(output ?? "");
  const regexes = patterns.map((pattern) => new RegExp(pattern, "u"));
  return String(output ?? "")
    .split("\n")
    .filter((line) => !regexes.some((regex) => regex.test(line)))
    .join("\n");
}

/**
 * Fill the placeholders in a command in one pass per element, and expand a
 * leading ~/ in the program. One pass means placeholder-like text inside a
 * filled value, such as the prompt, is left alone.
 * @param {string[]} command
 * @param {{ prompt: string, promptFile: string, cwd: string, evals: string }} values
 * @returns {string[]}
 */
export function fillCommand(command, values) {
  const filled = command.map((part) =>
    part.replace(/\{(prompt|promptFile|cwd|evals)\}/gu, (_match, /** @type {string} */ key) => values[/** @type {"prompt" | "promptFile" | "cwd" | "evals"} */ (key)]),
  );
  if (filled[0] && filled[0].startsWith("~/")) filled[0] = join(homedir(), filled[0].slice(2));
  return filled;
}
