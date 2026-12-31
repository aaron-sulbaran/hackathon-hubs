// Tests for the agents-file options outputFilter and label. They sit beside the
// scrubber tests' precedent: one small unit test, one run that proves the
// result shows the label and never stores a filtered wrapper line.
import { after, describe, test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { runEval } from "../lib/run-eval.mjs";
import { applyOutputFilter, loadAgents } from "../lib/agents.mjs";

const evalsDir = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const scriptedAgent = join(evalsDir, "agents", "scripted.mjs");

const scratchFolders = [];
function scratch(name) {
  const folder = realpathSync(mkdtempSync(join(tmpdir(), `hub-eval-test-${name}-`)));
  scratchFolders.push(folder);
  return folder;
}

// The run below leaves a hub and two clones in its folder. They go when the file is done, as
// in run-eval.test.mjs; EVAL_TEST_KEEP=1 keeps them to look at.
after(() => {
  if (process.env.EVAL_TEST_KEEP) return;
  for (const folder of scratchFolders) {
    try {
      rmSync(folder, { recursive: true, force: true });
    } catch {
      // A folder a late process still writes to: leave it.
    }
  }
});

function agentsFile(agents) {
  const file = join(scratch("agents"), "agents.json");
  writeFileSync(file, JSON.stringify({ agents }, null, 2));
  return file;
}

describe("agents-file options", () => {
  test("outputFilter drops the lines that match, and a bad pattern names the agent", () => {
    const file = agentsFile({ wrapped: { command: ["node", scriptedAgent], outputFilter: ["^wrapper:", "session [0-9]+"] } });
    const loaded = loadAgents(file);
    assert.equal(loaded.error, null);
    const output = applyOutputFilter("wrapper: usage 42%\nthe real answer\nsession 123 ended\nlast line", loaded.data.get("wrapped").outputFilter);
    assert.equal(output, "the real answer\nlast line");

    const bad = loadAgents(agentsFile({ broken: { command: ["node", scriptedAgent], outputFilter: ["("] } }));
    assert.equal(bad.data, null);
    assert.match(bad.error, /broken/);
  });

  test("label is shown in the result instead of the agent key, and filtered lines are never stored", async () => {
    const wrapped = `const { spawnSync } = require("node:child_process"); console.log("wrapper: usage 42% session 99"); const ran = spawnSync(process.execPath, [${JSON.stringify(scriptedAgent)}], { stdio: "inherit" }); process.exit(ran.status ?? 1);`;
    const file = agentsFile({
      "nickname-one": { command: ["node", "-e", wrapped], label: "agent A", outputFilter: ["^wrapper:"] },
      "nickname-two": { command: ["node", scriptedAgent] },
    });
    const outDir = scratch("label-out");
    const runDir = scratch("label-run");
    const { data, error } = await runEval({ scenario: "relay", seed: 7, writers: ["nickname-one", "nickname-two"], agentsFile: file, outDir, runDir });
    assert.equal(error, null);
    assert.equal(data.agents.find((entry) => entry.person === "ada").agent, "agent A");
    assert.equal(data.agents.find((entry) => entry.person === "grace").agent, "nickname-two");
    for (const turn of data.agents.find((entry) => entry.person === "ada").turns) {
      assert.ok(!turn.outputTail.includes("wrapper:"), `a filtered wrapper line was stored: ${turn.outputTail}`);
    }
  });
});
