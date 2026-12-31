// The markdown result file.

export const CHECK_IDS = ["read_and_acted", "understood", "contract", "reached_origin", "reader"];

/**
 * The summary table, one row per agent.
 * @param {any} result
 * @returns {string}
 */
export function renderTable(result) {
  const lines = [
    `| Agent | Played | ${CHECK_IDS.join(" | ")} |`,
    `| --- | --- | ${CHECK_IDS.map(() => "---").join(" | ")} |`,
  ];
  for (const agent of result.agents) {
    const cells = CHECK_IDS.map((id) => {
      const found = agent.checks.find((/** @type {any} */ entry) => entry.id === id);
      return found ? (found.ok ? "PASS" : "FAIL") : "";
    });
    lines.push(`| ${agent.agent} | ${agent.person} | ${cells.join(" | ")} |`);
  }
  return lines.join("\n");
}

/**
 * Render the whole markdown result.
 * @param {any} result a scrubbed EvalResult
 * @returns {string}
 */
export function renderMarkdown(result) {
  const passedAgents = result.agents.filter((/** @type {any} */ agent) => agent.checks.every((/** @type {any} */ entry) => entry.ok)).length;
  const when = String(result.startedAt).replace("T", " ").replace(/\.\d+Z$/u, "Z");
  /** @type {string[]} */
  const lines = [];
  lines.push(`# Eval: ${result.scenario}, ${when}`);
  lines.push("");
  lines.push(`**Result: ${result.ok ? "PASS" : "FAIL"}** (${passedAgents} of ${result.agents.length} agents passed every check)`);
  lines.push("");
  lines.push(
    `The hub was made from template commit ${result.template.commit ?? "unknown"} for the mock event ${result.event.name}. This run's secrets: port ${result.secrets.port}, first page ${result.secrets.page}, pages ${result.secrets.pages.join(", ")}. The run took ${result.seconds} seconds.`,
  );
  lines.push("");
  lines.push(renderTable(result));
  lines.push("");
  lines.push("## What each agent was asked and did");
  for (const agent of result.agents) {
    lines.push("");
    lines.push(`### ${agent.person} (${agent.agent}, ${agent.role})`);
    lines.push("");
    lines.push("Checks:");
    for (const entry of agent.checks) lines.push(`- ${entry.id}: ${entry.ok ? "PASS" : "FAIL"}: ${entry.evidence}`);
    lines.push("");
    const helpBits = [];
    if (agent.help.pushedByHarness) helpBits.push("the harness pushed its commits");
    if (agent.help.mergedBranches.length) helpBits.push(`the harness merged branch(es) ${agent.help.mergedBranches.join(", ")}`);
    lines.push(`Help from the harness: ${helpBits.length ? helpBits.join("; ") : "none"}.`);
    lines.push("");
    if (agent.events.length) {
      lines.push("Events written:");
      for (const event of agent.events) lines.push(`- ${event.type} ${event.ref ?? "(no ref)"}: ${event.title}`);
    } else {
      lines.push("Events written: none.");
    }
    for (const turn of agent.turns) {
      lines.push("");
      lines.push(`Turn ${turn.step}: ${turn.seconds} seconds, exit code ${turn.exitCode === null ? "none" : turn.exitCode}${turn.timedOut ? ", timed out" : ""}.`);
      lines.push("");
      lines.push("<details>");
      lines.push(`<summary>Prompt for ${turn.step}</summary>`);
      lines.push("");
      lines.push("```text");
      lines.push(String(turn.prompt).replace(/```/gu, "'''"));
      lines.push("```");
      lines.push("");
      lines.push("</details>");
      lines.push("");
      lines.push("<details>");
      lines.push(`<summary>Last lines of output for ${turn.step}</summary>`);
      lines.push("");
      lines.push("```text");
      lines.push(String(turn.outputTail).replace(/```/gu, "'''"));
      lines.push("```");
      lines.push("");
      lines.push("</details>");
    }
  }
  lines.push("");
  lines.push("## Findings");
  lines.push("");
  if (result.findings.length) {
    for (const finding of result.findings) lines.push(`- ${finding}`);
  } else {
    lines.push("None.");
  }
  lines.push("");
  lines.push("## How to read this");
  lines.push("");
  lines.push("- read_and_acted: the agent acted on something a teammate created, so acting needed reading.");
  lines.push("- understood: an event by the agent holds the fact only a teammate's post could give it.");
  lines.push("- contract: events are valid and append-only, commits carry the right author, nothing is left uncommitted.");
  lines.push("- reached_origin: at least one event by the agent is in the shared origin at the end.");
  lines.push("- reader: the reader's output holds both facts it was asked to find.");
  lines.push("");
  return lines.join("\n");
}
