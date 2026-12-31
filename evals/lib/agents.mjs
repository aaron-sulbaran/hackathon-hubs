// The agent registry: the built-in agents plus any from an agents file.
import { readFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const evalsDir = resolve(dirname(fileURLToPath(import.meta.url)), "..");
export const scriptedAgentPath = join(evalsDir, "agents", "scripted.mjs");

/**
 * @typedef {{ command: string[], writes: boolean, reads: string, timeoutSeconds: number }} AgentDef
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
    });
  }
  agents.set("scripted-reader", {
    command: [process.execPath, scriptedAgentPath, "--style", "reader"],
    writes: false,
    reads: "folder",
    timeoutSeconds: 600,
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
  const timeoutSeconds = raw.timeoutSeconds === undefined ? 600 : Number(raw.timeoutSeconds);
  if (!Number.isFinite(timeoutSeconds) || timeoutSeconds <= 0) {
    return { data: null, error: `agent "${name}" in the agents file has a bad timeoutSeconds` };
  }
  const reads = raw.reads === undefined ? "folder" : String(raw.reads);
  if (reads !== "folder" && reads !== "output") {
    return { data: null, error: `agent "${name}" in the agents file has a bad reads value "${reads}"` };
  }
  return {
    data: {
      command: raw.command.map(String),
      writes: raw.writes === undefined ? true : Boolean(raw.writes),
      reads,
      timeoutSeconds,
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

/**
 * Fill the placeholders in a command and expand a leading ~/ in the program.
 * @param {string[]} command
 * @param {{ prompt: string, promptFile: string, cwd: string }} values
 * @returns {string[]}
 */
export function fillCommand(command, values) {
  const filled = command.map((part) =>
    part.split("{promptFile}").join(values.promptFile).split("{prompt}").join(values.prompt).split("{cwd}").join(values.cwd),
  );
  if (filled[0] && filled[0].startsWith("~/")) filled[0] = join(homedir(), filled[0].slice(2));
  return filled;
}
