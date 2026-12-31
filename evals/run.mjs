#!/usr/bin/env node
// The eval command line. Run: node evals/run.mjs --writers a,b [--readers r]
import { existsSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { runEval } from "./lib/run-eval.mjs";
import { renderTable } from "./lib/report.mjs";

const evalsDir = dirname(fileURLToPath(import.meta.url));

const HELP = `Usage: node evals/run.mjs --writers a,b[,c] [--readers r,s] [--agents <file>] [--scenario relay] [--out <dir>] [--run-dir <dir>] [--keep] [--seed <n>] [--help]

Run coding agents against a fresh hackathon hub and check that they can
talk to each other through it.

Options:
  --writers a,b[,c]   Agent names for the writers, two to five, comma separated.
  --readers r,s       Agent names for read-only readers, comma separated.
  --agents <file>     A JSON file with more agents. Defaults to
                      evals/agents.local.json when that file exists.
  --scenario relay    The scenario to run. Only relay exists.
  --out <dir>         Where the result files go. Defaults to evals/results.
  --run-dir <dir>     Where the hub, origin and clones go. Defaults to a
                      new folder under the system temp folder.
  --keep              Keep the run folder afterwards.
  --seed <n>          Make the run's secrets repeatable.
  --help              Show this help.

Exit codes: 0 every check passed, 1 a check failed, 2 bad input.
`;

/**
 * @param {string[]} argv
 * @returns {{ data: any, error: null } | { data: null, error: string }}
 */
function parseArgs(argv) {
  /** @type {Record<string, string | boolean>} */
  const values = {};
  const withValue = new Set(["--writers", "--readers", "--agents", "--scenario", "--out", "--run-dir", "--seed"]);
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === "--help" || arg === "-h") values.help = true;
    else if (arg === "--keep") values.keep = true;
    else if (withValue.has(arg)) {
      const value = argv[i + 1];
      if (value === undefined) return { data: null, error: `${arg} needs a value` };
      values[arg.slice(2)] = value;
      i++;
    } else if (arg.startsWith("--") && arg.includes("=")) {
      const [name, ...rest] = arg.slice(2).split("=");
      values[name] = rest.join("=");
    } else {
      return { data: null, error: `unknown argument "${arg}"` };
    }
  }
  return { data: values, error: null };
}

/**
 * @param {string | undefined} value
 * @returns {string[]}
 */
function nameList(value) {
  if (!value) return [];
  return String(value).split(",").map((name) => name.trim()).filter(Boolean);
}

async function main() {
  const parsed = parseArgs(process.argv.slice(2));
  if (parsed.error || !parsed.data) {
    console.error(parsed.error);
    return 2;
  }
  const args = parsed.data;
  if (args.help) {
    process.stdout.write(HELP);
    return 0;
  }
  let seed;
  if (args.seed !== undefined) {
    seed = Number(args.seed);
    if (!Number.isFinite(seed)) {
      console.error(`--seed "${args.seed}" is not a number`);
      return 2;
    }
  }
  let agentsFile = null;
  if (args.agents !== undefined) agentsFile = resolve(String(args.agents));
  else {
    const local = join(evalsDir, "agents.local.json");
    if (existsSync(local)) agentsFile = local;
  }
  const { data, error } = await runEval({
    scenario: args.scenario ? String(args.scenario) : "relay",
    writers: nameList(args.writers),
    readers: nameList(args.readers),
    agentsFile,
    outDir: args.out ? resolve(String(args.out)) : join(evalsDir, "results"),
    runDir: args["run-dir"] ? resolve(String(args["run-dir"])) : null,
    keep: Boolean(args.keep),
    seed,
    log: (line) => console.log(line),
  });
  if (error || !data) {
    console.error(error ?? "the run failed");
    return 2;
  }
  console.log(renderTable(data));
  console.log(data.files.markdown);
  console.log(data.ok ? "PASS" : "FAIL");
  return data.ok ? 0 : 1;
}

main().then((code) => {
  process.exitCode = code;
});
