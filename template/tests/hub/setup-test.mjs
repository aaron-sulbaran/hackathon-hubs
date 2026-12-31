import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import { createServer } from "node:http";
import { chmodSync, cpSync, existsSync, lstatSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, relative } from "node:path";
import { after, test } from "node:test";
import { fileURLToPath } from "node:url";

import {
  accountActions,
  buildPeople,
  buildPlan,
  collectAliases,
  commitEmailFor,
  envNamesFrom,
  isSampleEvent,
  mergePeople,
  parseDeployOutput,
  parseJsonOutput,
  parseVercelWhoami,
  vercelFailure,
  generateHubKey,
  parseLocalTime,
  parsePersonSpec,
  personIdFor,
  pickBoardUrl,
  repoFromRemote,
  shouldPrintLink,
  slugify,
  teamMessageLines,
  tokenExpiryDays,
  tokenPageUrl,
  unlockLink,
  withIgnoreLines,
} from "../../scripts/setup/pure.mjs";
// The whole module too: a name it does not export yet fails its own test, not the loading of this file.
import * as setupPure from "../../scripts/setup/pure.mjs";
import { verifyBoard } from "../../scripts/setup/verify.mjs";
import { writeIfChanged } from "../../scripts/setup/io.mjs";
import { renderAgentPrompt } from "../../lib/hub/agent-prompt.mjs";
import { defaultConfig } from "../../lib/hub/config.mjs";

const templateRoot = join(dirname(fileURLToPath(import.meta.url)), "..", "..");

// The hub as it ships. Every sandbox starts from this, not from this hub's own
// hub.config.json and team.json, so the tests also pass in a hub a team has set up.
const SAMPLE_CONFIG = { ...defaultConfig(), hub: { ...defaultConfig().hub, owner: "ada" } };
const SAMPLE_TEAM = {
  people: [
    ["ada", "Ada Example", "Product and frontend"],
    ["grace", "Grace Example", "Backend and data"],
    ["linus", "Linus Example", "Hardware and infrastructure"],
  ].map(([id, name, focus]) => ({ id, name, focus, github: "", githubId: null, commitEmail: "", emails: [] })),
};
const asFile = (value) => `${JSON.stringify(value, null, 2)}\n`;

// ---------- pure parts ----------

test("slugs come from the event name", () => {
  assert.equal(slugify("Sample Hackathon"), "sample-hackathon");
  assert.equal(slugify("  Hack Día 2027!! "), "hack-dia-2027");
  assert.equal(slugify("***"), "hackathon");
  assert.ok(slugify("a".repeat(80)).length <= 40);
});

test("person ids come from first names and stay unique", () => {
  assert.equal(personIdFor("Ada Example"), "ada");
  assert.equal(personIdFor("Ada Example", ["ada"]), "adae");
  assert.equal(personIdFor("Ada", ["ada"]), "ada2");
  assert.equal(personIdFor("Zoë Q", []), "zoe");
  assert.equal(personIdFor("42", []), "person");
});

test("wall-clock times get the zone's offset for that date", () => {
  assert.deepEqual(parseLocalTime("2027-01-17 09:00", "America/New_York"), { data: "2027-01-17T09:00:00-05:00", error: null });
  assert.equal(parseLocalTime("2027-07-17 09:00", "America/New_York").data, "2027-07-17T09:00:00-04:00");
  assert.equal(parseLocalTime("2027-01-17 9:30 pm", "Europe/Berlin").data, "2027-01-17T21:30:00+01:00");
  assert.equal(parseLocalTime("2027-01-17T12:00 am", "Asia/Kolkata").data, "2027-01-17T00:00:00+05:30");
  assert.equal(parseLocalTime("2027-01-17 09:00", "UTC").data, "2027-01-17T09:00:00+00:00");
  assert.equal(parseLocalTime("2027-03-14 03:30", "America/New_York").data, "2027-03-14T03:30:00-04:00");
  assert.equal(parseLocalTime("2027-01-17T09:00:00-08:00", "America/New_York").data, "2027-01-17T09:00:00-08:00");
  assert.deepEqual(parseLocalTime("", "UTC"), { data: "", error: null });
  assert.match(parseLocalTime("2027-02-30 09:00", "UTC").error, /not a real date/);
  assert.match(parseLocalTime("tomorrow", "UTC").error, /not a time/);
  assert.match(parseLocalTime("2027-01-17 25:00", "UTC").error, /time of day/);
});

test("commit emails are GitHub no-reply addresses", () => {
  // Ids from 9,000,000,001 up are far past any real GitHub account, here and in the fake gh below.
  assert.equal(commitEmailFor(9000000001, "ada-gh"), "9000000001+ada-gh@users.noreply.github.com");
});

test("--person reads key=value pairs or a bare name", () => {
  assert.deepEqual(parsePersonSpec("name=Ada Example;github=ada-gh;focus=Frontend, design;id=ada").data, {
    name: "Ada Example",
    github: "ada-gh",
    focus: "Frontend, design",
    id: "ada",
  });
  assert.deepEqual(parsePersonSpec("Grace Example").data, { name: "Grace Example" });
  assert.match(parsePersonSpec("github=x").error, /needs name/);
  assert.match(parsePersonSpec("name=A;email=a@b").error, /unknown key/);
});

test("building people fills ids and keeps GitHub facts for the same account", () => {
  const previous = [{ id: "ada", name: "Ada", focus: "UI", github: "ada-gh", githubId: 9000000001, commitEmail: "9000000001+ada-gh@users.noreply.github.com", emails: [] }];
  const { data } = buildPeople([{ name: "Ada Example", github: "@ada-gh" }, { name: "Ada Other" }], previous);
  assert.equal(data[0].id, "ada");
  assert.equal(data[0].githubId, 9000000001);
  assert.equal(data[0].focus, "UI");
  assert.equal(data[1].id, "adao");
  assert.equal(data[1].githubId, null);
  const changed = buildPeople([{ name: "Ada", github: "someone-else" }], previous).data[0];
  assert.equal(changed.githubId, null);
  assert.equal(changed.commitEmail, "");
  assert.match(buildPeople([{ name: "A", id: "Bad Id" }]).error, /not a usable id/);
  assert.match(buildPeople([]).error, /at least one/);
  assert.match(buildPeople([{ name: "A", github: "-bad" }]).error, /not a GitHub username/);
});

test("small helpers", () => {
  assert.match(generateHubKey(), /^[A-Za-z0-9_-]{43}$/);
  assert.notEqual(generateHubKey(), generateHubKey());
  assert.equal(unlockLink("https://x.vercel.app/", "", "k-1"), "https://x.vercel.app/unlock?key=k-1");
  assert.equal(unlockLink("https://x.vercel.app", "/hub", "k"), "https://x.vercel.app/hub/unlock?key=k");
  assert.equal(repoFromRemote("https://github.com/someone/sample-hackathon-hub.git"), "someone/sample-hackathon-hub");
  assert.equal(repoFromRemote("git@github.com:someone/x-hub.git"), "someone/x-hub");
  assert.equal(repoFromRemote("/tmp/bare.git"), "");
  assert.equal(pickBoardUrl(["proj-abc123-team.vercel.app", "proj.vercel.app"], "https://proj-abc123-team.vercel.app"), "https://proj.vercel.app");
  assert.equal(pickBoardUrl(["proj.vercel.app", "board.example.org"], ""), "https://board.example.org");
  assert.equal(pickBoardUrl([], "https://proj-abc.vercel.app/"), "https://proj-abc.vercel.app");
  assert.deepEqual(collectAliases({ a: { aliases: ["x.vercel.app", { alias: "y.vercel.app" }] }, alias: "z.app" }), ["x.vercel.app", "y.vercel.app", "z.app"]);
  assert.deepEqual(envNamesFrom({ envs: [{ key: "HUB_KEY" }, { key: "HUB_REPO", value: "a/b" }] }).sort(), ["HUB_KEY", "HUB_REPO"]);
  const url = new URL(tokenPageUrl({ name: "x read", description: "d", owner: "someone", contents: "read", expiresInDays: 5 }));
  assert.equal(url.pathname, "/settings/personal-access-tokens/new");
  assert.equal(url.searchParams.get("contents"), "read");
  assert.equal(url.searchParams.get("target_name"), "someone");
  assert.equal(url.searchParams.get("expires_in"), "5");
  assert.equal(tokenExpiryDays("2027-01-17T09:00:00-05:00", Date.parse("2027-01-10T09:00:00-05:00")), 10);
  assert.equal(tokenExpiryDays(""), 7);
});

test("the unlock link is printed only on a terminal without --yes, or with --print-link", () => {
  assert.equal(shouldPrintLink({ stdoutIsTTY: true, yes: false, printLink: false }), true);
  assert.equal(shouldPrintLink({ stdoutIsTTY: true, yes: true, printLink: false }), false);
  assert.equal(shouldPrintLink({ stdoutIsTTY: false, yes: false, printLink: false }), false);
  assert.equal(shouldPrintLink({ stdoutIsTTY: undefined, yes: undefined, printLink: undefined }), false);
  assert.equal(shouldPrintLink({ stdoutIsTTY: false, yes: true, printLink: true }), true);
  assert.match(buildPlan(planFacts({ printLink: true })).find((step) => step.key === "board").detail, /print the unlock link/);
  assert.match(buildPlan(planFacts()).find((step) => step.key === "board").detail, /save the unlock link in \.hub-owner\.local/);
});

test("ignore lines are added once", () => {
  const first = withIgnoreLines("node_modules/\n", [".hub-owner.local", ".vercel"]);
  assert.deepEqual(first.added, [".hub-owner.local", ".vercel"]);
  const second = withIgnoreLines(first.text, [".hub-owner.local", ".vercel"]);
  assert.deepEqual(second.added, []);
  assert.equal(second.text, first.text);
  assert.deepEqual(withIgnoreLines("/.vercel\n", [".vercel"]).added, []);
});

function planFacts(overrides = {}) {
  return {
    nodeVersion: "22.0.0",
    nodeOk: true,
    gitOk: true,
    gitName: "Ada Example",
    gitEmail: "9000000001+ada-gh@users.noreply.github.com",
    gh: { installed: true, loggedIn: true, login: "ada-gh" },
    vercel: { installed: true, loggedIn: true },
    eventConfirmed: false,
    eventChanges: false,
    eventName: "Sample Hackathon",
    teamConfirmed: false,
    teamChanges: false,
    teamIds: ["ada", "grace"],
    githubLookups: [],
    promptCurrent: false,
    hubCliPresent: true,
    onboardingMissing: ["ada", "grace"],
    gitRepo: false,
    uncommitted: true,
    originExists: false,
    unpushed: false,
    plannedRepo: "ada-gh/sample-hackathon-hub",
    repo: "",
    skipGithub: false,
    invitesToSend: ["grace-gh"],
    skipVercel: false,
    vercelLinked: false,
    hubKeySet: false,
    hubRepoSet: false,
    newKey: false,
    deployed: false,
    boardUrl: "",
    tokensSet: false,
    wantTokens: false,
    ...overrides,
  };
}

test("a fresh hub plans every step", () => {
  const plan = buildPlan(planFacts());
  assert.deepEqual(plan.map((step) => step.key), ["preflight", "event", "team", "prompt", "seed", "github", "board", "tokens", "message"]);
  const status = Object.fromEntries(plan.map((step) => [step.key, step.status]));
  assert.deepEqual(status, { preflight: "done", event: "todo", team: "todo", prompt: "todo", seed: "todo", github: "todo", board: "todo", tokens: "skip", message: "todo" });
  assert.match(plan.find((step) => step.key === "github").detail, /create private repo ada-gh\/sample-hackathon-hub/);
});

test("the team message mentions the GitHub invite only when one is outstanding", () => {
  const base = { repo: "ada-gh/x-hub", branch: "main" };
  const withInvite = teamMessageLines({ ...base, inviteOutstanding: true });
  assert.match(withInvite[1], /^1\. Accept the GitHub invite to ada-gh\/x-hub/);
  assert.match(withInvite[2], /^2\. Open your coding agent/);
  assert.match(withInvite[3], /^3\. Open the board/);
  const without = teamMessageLines({ ...base, inviteOutstanding: false });
  assert.ok(!without.join("\n").includes("invite"), "no invite step");
  assert.match(without[1], /^1\. Open your coding agent/);
  assert.match(without[2], /^2\. Open the board/);
});

test("a finished hub plans nothing but the message", () => {
  const plan = buildPlan(planFacts({
    eventConfirmed: true, teamConfirmed: true, promptCurrent: true, onboardingMissing: [], gitRepo: true, uncommitted: false,
    originExists: true, repo: "ada-gh/sample-hackathon-hub", invitesToSend: [], vercelLinked: true, hubKeySet: true, hubRepoSet: true,
    deployed: true, boardUrl: "https://sample-hackathon-hub.vercel.app", tokensSet: true,
  }));
  assert.deepEqual(plan.filter((step) => step.status !== "done").map((step) => step.key), ["message"]);
});

// What setup is about to do in the owner's accounts, as the lines of the list it shows before it asks.
test("the list of what setup does in your accounts holds only what will really happen", () => {
  const tools = { vercel: { installed: true, loggedIn: true, username: "tester", scope: "tester-team" }, vercelProject: "sample-hackathon-hub" };
  const finished = {
    ...tools, eventConfirmed: true, teamConfirmed: true, promptCurrent: true, onboardingMissing: [], gitRepo: true, uncommitted: false,
    originExists: true, repo: "ada-gh/sample-hackathon-hub", invitesToSend: [], vercelLinked: true, hubKeySet: true, hubRepoSet: true,
    deployed: true, boardUrl: "https://sample-hackathon-hub.vercel.app", tokensSet: true,
  };
  // A first run: the repo, the invites, the board.
  assert.deepEqual(accountActions(planFacts({ ...tools, invitesToSend: ["grace-gh", "linus-gh"] })), [
    "GitHub   creates the private repo ada-gh/sample-hackathon-hub and pushes this folder to it",
    "         invites grace-gh, linus-gh (GitHub emails them)",
    "Vercel   creates the project sample-hackathon-hub in tester-team, sets its key and deploys",
  ]);
  // Nobody to invite: no invite line.
  assert.deepEqual(accountActions(planFacts({ ...tools, invitesToSend: [] })), [
    "GitHub   creates the private repo ada-gh/sample-hackathon-hub and pushes this folder to it",
    "Vercel   creates the project sample-hackathon-hub in tester-team, sets its key and deploys",
  ]);
  // A rerun that changes nothing: nothing to list, so nothing to ask.
  assert.deepEqual(accountActions(planFacts(finished)), []);
  // A rerun that only redeploys.
  assert.deepEqual(accountActions(planFacts({ ...finished, forceDeploy: true })), ["Vercel   deploys sample-hackathon-hub again"]);
  // A new key on a board that exists: the line says what it costs.
  assert.deepEqual(accountActions(planFacts({ ...finished, newKey: true })), [
    "Vercel   sets a new key on sample-hackathon-hub and deploys again",
    "         everyone has to open the new unlock link",
  ]);
  // A board whose key is no longer on Vercel gets a new one: the list says a new key, not only a deploy.
  assert.deepEqual(accountActions(planFacts({ ...finished, hubKeySet: false })), [
    "Vercel   sets a new key on sample-hackathon-hub and deploys again",
    "         everyone has to open the new unlock link",
  ]);
  // Whether the board step writes the key is decided by the board step's own rule, and a key that waits in the
  // owner file counts. A key that is on Vercel already and only goes live with this deploy is no new write: the
  // list names the deploy, and what it means for the team.
  assert.deepEqual(accountActions(planFacts({ ...finished, setsKey: true })), [
    "Vercel   sets a new key on sample-hackathon-hub and deploys again",
    "         everyone has to open the new unlock link",
  ]);
  assert.deepEqual(accountActions(planFacts({ ...finished, pendingNewKey: true })), [
    "Vercel   deploys sample-hackathon-hub again with its new key",
    "         everyone has to open the new unlock link",
  ]);
  // A first run that stopped at the key, or at the deploy: there is no board yet, so nothing is new and nothing
  // happens again. The same when the key that is written is one that waited in the owner file.
  assert.deepEqual(accountActions(planFacts({ ...finished, deployed: false, hubKeySet: false })), ["Vercel   sets the key on sample-hackathon-hub and deploys"]);
  assert.deepEqual(accountActions(planFacts({ ...finished, deployed: false, setsKey: true })), ["Vercel   sets the key on sample-hackathon-hub and deploys"]);
  assert.deepEqual(accountActions(planFacts({ ...finished, deployed: false })), ["Vercel   deploys sample-hackathon-hub"]);
  // A project that was there before, named on purpose with --vercel-project.
  assert.deepEqual(accountActions(planFacts({ ...tools, invitesToSend: [], vercelProjectReused: true })), [
    "GitHub   creates the private repo ada-gh/sample-hackathon-hub and pushes this folder to it",
    "Vercel   deploys to your existing project sample-hackathon-hub in tester-team and sets a new key",
    "         this replaces what that project shows now",
  ]);
  // With --yes and a token in the environment, setup saves it without a question, so the list says so. The
  // board is deployed once more with the token, and the list names every deploy the run makes.
  assert.deepEqual(accountActions(planFacts({ ...tools, invitesToSend: [], tokenFromEnv: true })), [
    "GitHub   creates the private repo ada-gh/sample-hackathon-hub and pushes this folder to it",
    "Vercel   creates the project sample-hackathon-hub in tester-team, sets its key and deploys",
    "Vercel   saves the GitHub token from HUB_TOKEN on sample-hackathon-hub and deploys again",
    "         the board can then read and write ada-gh/sample-hackathon-hub",
  ]);
  // A run that deploys anyway and then saves a token deploys twice, and says so.
  assert.deepEqual(accountActions(planFacts({ ...finished, tokensSet: false, tokenFromEnv: true, forceDeploy: true })), [
    "Vercel   deploys sample-hackathon-hub again",
    "Vercel   saves the GitHub token from HUB_TOKEN on sample-hackathon-hub and deploys again",
    "         the board can then read and write ada-gh/sample-hackathon-hub",
  ]);
  assert.deepEqual(accountActions(planFacts({ ...finished, tokenFromEnv: true })), [], "a token that is already set is not saved again");
  // A token for a board that is otherwise done: setup deploys again once it is saved, so the list says that too.
  assert.deepEqual(accountActions(planFacts({ ...finished, tokensSet: false, tokenFromEnv: true })), [
    "Vercel   saves the GitHub token from HUB_TOKEN on sample-hackathon-hub and deploys again",
    "         the board can then read and write ada-gh/sample-hackathon-hub",
  ]);
  // The token is saved for a repo. With none on record and none made in this run (skipped, or left by hand), it is not saved.
  assert.deepEqual(accountActions(planFacts({ ...tools, invitesToSend: [], skipGithub: true, tokenFromEnv: true })), [
    "Vercel   creates the project sample-hackathon-hub in tester-team, sets its key and deploys",
  ]);
  assert.deepEqual(accountActions(planFacts({ ...tools, gh: { installed: false, loggedIn: false, login: "" }, tokenFromEnv: true })), [
    "Vercel   creates the project sample-hackathon-hub in tester-team, sets its key and deploys",
  ]);
  // New commits for a repo that exists; a late teammate.
  assert.deepEqual(accountActions(planFacts({ ...finished, unpushed: true })), ["GitHub   pushes this folder to ada-gh/sample-hackathon-hub"]);
  assert.deepEqual(accountActions(planFacts({ ...finished, invitesToSend: ["alan-gh"] })), ["GitHub   invites alan-gh (GitHub emails them)"]);
  // The push line names where git really pushes. An origin that is no GitHub repo is named by its address, also
  // when the hub has a repo on record; an address that cannot be shown whole is named as the remote.
  const elsewhere = { ...finished, unpushed: true, originRemote: true, originRepo: "", originAddress: "/srv/git/hub.git" };
  assert.deepEqual(accountActions(planFacts(elsewhere)), ["Git      pushes this folder to /srv/git/hub.git"]);
  assert.deepEqual(accountActions(planFacts({ ...elsewhere, originAddress: "" })), [
    "Git      pushes this folder to origin",
    "         its address may contain a password, so it is not shown",
  ]);
  assert.deepEqual(accountActions(planFacts({ ...finished, unpushed: true, originRemote: true, originRepo: "ada-gh/other-hub" })), ["GitHub   pushes this folder to ada-gh/other-hub"]);
  // After a line that starts "Git", the invite line names its own account.
  assert.deepEqual(accountActions(planFacts({ ...elsewhere, invitesToSend: ["alan-gh"] })), [
    "Git      pushes this folder to /srv/git/hub.git",
    "GitHub   invites alan-gh (GitHub emails them)",
  ]);
  // The invite line carries the logins it names, so each invite can be held against the list.
  assert.deepEqual(setupPure.accountActionEntries(planFacts({ ...finished, invitesToSend: ["alan-gh"] })), [
    { account: "github", line: "GitHub   invites alan-gh (GitHub emails them)", invites: ["alan-gh"] },
  ]);
  // The board went live before the hub had a repo (no gh on the first run). The run that creates the repo
  // also sets HUB_REPO on that board and deploys it again, so the same list says so.
  assert.deepEqual(accountActions(planFacts({ ...finished, originExists: false, repo: "", hubRepoSet: false, invitesToSend: ["grace-gh", "linus-gh"] })), [
    "GitHub   creates the private repo ada-gh/sample-hackathon-hub and pushes this folder to it",
    "         invites grace-gh, linus-gh (GitHub emails them)",
    "Vercel   deploys sample-hackathon-hub again",
  ]);
  // Skipped, or left by hand: setup does nothing there itself, so it lists nothing.
  assert.deepEqual(accountActions(planFacts({ ...tools, skipGithub: true, skipVercel: true })), []);
  assert.deepEqual(accountActions(planFacts({ gh: { installed: false, loggedIn: false, login: "" }, vercel: { installed: true, loggedIn: false } })), []);
});

// The backstop behind the list: each place that changes an account names its account first, and a
// run that did not show that account's lines and get a yes for them stops there instead of acting.
test("requireApproved stops an account action that was not on the list", () => {
  const { requireApproved } = setupPure;
  assert.equal(typeof requireApproved, "function", "scripts/setup/pure.mjs exports requireApproved(approved, account, action)");
  const notOnTheList = (action) => (error) => error instanceof Error && error.message.includes(action) && error.message.includes("was not on the list");

  // Approved: nothing comes back and nothing is thrown.
  const both = { github: true, vercel: true };
  assert.equal(requireApproved(both, "github", "create the repo ada-gh/sample-hackathon-hub"), undefined);
  assert.equal(requireApproved(both, "github", "invite grace-gh"), undefined);
  assert.equal(requireApproved(both, "vercel", "deploy sample-hackathon-hub"), undefined);

  // A yes for one account says nothing about the other.
  const githubOnly = { github: true, vercel: false };
  assert.equal(requireApproved(githubOnly, "github", "push to ada-gh/sample-hackathon-hub"), undefined);
  assert.throws(() => requireApproved(githubOnly, "vercel", "deploy sample-hackathon-hub"), notOnTheList("deploy sample-hackathon-hub"));
  // An invite is approved by login, not by account: one the list did not name stops, whatever else was approved.
  const withInvites = { github: true, vercel: true, invites: ["Grace-GH"] };
  assert.equal(requireApproved(withInvites, "github", "invite grace-gh", { invite: "grace-gh" }), undefined);
  assert.throws(() => requireApproved(withInvites, "github", "invite alan-gh", { invite: "alan-gh" }), notOnTheList("invite alan-gh"));
  assert.throws(() => requireApproved(both, "github", "invite alan-gh", { invite: "alan-gh" }), notOnTheList("invite alan-gh"));
  const vercelOnly = { github: false, vercel: true };
  assert.equal(requireApproved(vercelOnly, "vercel", "set HUB_KEY on sample-hackathon-hub"), undefined);
  assert.throws(() => requireApproved(vercelOnly, "github", "invite grace-gh"), notOnTheList("invite grace-gh"));

  // A run whose list was empty approved nothing, and a missing key is a no.
  for (const approved of [{ github: false, vercel: false }, {}]) {
    assert.throws(() => requireApproved(approved, "github", "push to ada-gh/sample-hackathon-hub"), notOnTheList("push to ada-gh/sample-hackathon-hub"));
    assert.throws(() => requireApproved(approved, "vercel", "create the project sample-hackathon-hub"), notOnTheList("create the project sample-hackathon-hub"));
  }
  assert.throws(() => requireApproved({ vercel: true }, "github", "create the repo ada-gh/sample-hackathon-hub"), notOnTheList("create the repo ada-gh/sample-hackathon-hub"));
  assert.throws(() => requireApproved({ github: true }, "vercel", "set HUB_REPO on sample-hackathon-hub"), notOnTheList("set HUB_REPO on sample-hackathon-hub"));
});

test("missing tools turn their steps into manual ones", () => {
  const plan = buildPlan(planFacts({ gh: { installed: false, loggedIn: false, login: "" }, vercel: { installed: true, loggedIn: false }, hubCliPresent: false, wantTokens: true, repo: "ada-gh/x-hub", gitEmail: "" }));
  const status = Object.fromEntries(plan.map((step) => [step.key, step.status]));
  assert.equal(status.github, "manual");
  assert.equal(status.board, "manual");
  assert.equal(status.tokens, "manual");
  assert.equal(status.seed, "skip");
  assert.equal(status.preflight, "manual");
  assert.match(plan[0].detail, /user\.name or user\.email is not set/);
});

test("CLI output parsers read the shapes the real tools print", () => {
  // `vercel deploy --json`, and the same object wrapped when a coding agent runs the CLI.
  const plain = { id: "dpl_1", url: "https://x-abc-team.vercel.app", productionUrl: "https://x.vercel.app", readyState: "READY" };
  assert.deepEqual(parseDeployOutput(JSON.stringify(plain, null, 2)), { url: "https://x-abc-team.vercel.app", productionUrl: "https://x.vercel.app" });
  const agent = { status: "ok", deployment: { ...plain, deploymentApiUrl: "https://api.vercel.com/v13/deployments/dpl_1" }, message: "Deployment ready. Production URL: https://x.vercel.app", next: [] };
  assert.deepEqual(parseDeployOutput(JSON.stringify(agent)), { url: "https://x-abc-team.vercel.app", productionUrl: "https://x.vercel.app" });
  assert.deepEqual(parseDeployOutput(JSON.stringify({ ...plain, productionUrl: null })), { url: "https://x-abc-team.vercel.app", productionUrl: "" });
  assert.deepEqual(parseDeployOutput("not json"), { url: "", productionUrl: "" });

  assert.deepEqual(parseVercelWhoami({ ok: true, out: JSON.stringify({ username: "ada", team: { id: "t", slug: "ada-team" } }) }), { loggedIn: true, username: "ada", teamSlug: "ada-team" });
  assert.deepEqual(parseVercelWhoami({ ok: true, out: JSON.stringify({ username: "ada", team: null }) }), { loggedIn: true, username: "ada", teamSlug: "" });
  assert.equal(parseVercelWhoami({ ok: false, out: JSON.stringify({ loggedIn: false }) }).loggedIn, false);

  assert.equal(vercelFailure({ out: JSON.stringify({ status: "error", message: "Multiple teams found.", next: [{ command: "vercel link --team <slug>" }] }), err: "Vercel CLI 65.2.0" }), "Multiple teams found. (try: vercel link --team <slug>)");
  assert.equal(vercelFailure({ out: "", err: "Error: build failed\nVercel CLI 65.2.0" }), "Error: build failed");
  assert.deepEqual(parseJsonOutput('Vercel CLI 1.0\n{"a":1}\n'), { a: 1 });
});

test("--person adds to a real team and replaces only the sample people", () => {
  const team = [
    { id: "ada", name: "Ada Lovelace", focus: "UI", github: "ada-l" },
    { id: "grace", name: "Grace Hopper", focus: "", github: "" },
  ];
  const merged = mergePeople(team, [{ name: "Linus T", github: "linus-t" }, { name: "Grace Hopper", github: "grace-h" }]);
  assert.deepEqual(merged.map((person) => [person.id, person.github]), [["ada", "ada-l"], ["grace", "grace-h"], ["linus", "linus-t"]]);
  assert.equal(mergePeople(team, [{ id: "ada", focus: "Backend", name: "" }])[0].focus, "Backend");
  assert.equal(isSampleEvent({ name: "Sample Hackathon", slug: "sample-hackathon" }), true);
  assert.equal(isSampleEvent({ name: "Winter Build", slug: "winter-build" }), false);
});

test("the sample every sandbox starts from is the hub as it ships", (t) => {
  // Decided by where this runs, never by what the files say: in the source repo
  // the shipped files must be the sample, and a team's own hub has its own.
  const inSourceRepo = existsSync(join(templateRoot, "..", "packages", "create-hackathon-hub", "index.mjs"));
  if (!inSourceRepo) {
    t.skip("this is a team's hub; the comparison runs in the source repo, where the sample ships");
    return;
  }
  const shipped = (path) => readFileSync(join(templateRoot, path), "utf8");
  assert.equal(asFile(SAMPLE_CONFIG), shipped("hub.config.json"));
  assert.equal(asFile(SAMPLE_TEAM), shipped("team.json"));
  assert.equal(isSampleEvent(SAMPLE_CONFIG.event), true);
});

// ---------- end to end, with fake gh and vercel ----------

// CommonJS on purpose: an extensionless file is not read as a module on Node 20.
// It models the real CLIs' shapes: vercel whoami --json, deploy --json (plain, or
// wrapped as under a coding agent with FAKE_DEPLOY_MODE=agent), and errors as JSON on stdout.
const FAKE_TOOL = String.raw`#!/usr/bin/env node
const { appendFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } = require("node:fs");
const { basename, join } = require("node:path");
const { execFileSync } = require("node:child_process");

const tool = basename(process.argv[1]);
const args = process.argv.slice(2);
let stdin = "";
try { stdin = readFileSync(0, "utf8"); } catch {}
appendFileSync(process.env.FAKE_LOG, JSON.stringify({ tool, args, stdin }) + "\n");
const statePath = process.env.FAKE_STATE;
const state = existsSync(statePath) ? JSON.parse(readFileSync(statePath, "utf8")) : {};
state.invited ??= []; state.projects ??= []; state.env ??= {};
const save = () => writeFileSync(statePath, JSON.stringify(state));
// GitHub user ids are sequential and far below 9,000,000,000, so these can never be a real account.
const ids = { "ada-gh": 9000000001, "grace-gh": 9000000002, "linus-gh": 9000000003, "alan-gh": 9000000004 };
const out = (text) => process.stdout.write(text + "\n");
const fail = (message) => { out(JSON.stringify({ status: "error", reason: "fake", message })); process.stderr.write("\nVercel CLI 65.2.0\n"); process.exit(1); };
const scopeAt = args.indexOf("--scope");
const plain = scopeAt >= 0 ? args.slice(0, scopeAt) : args;
const line = plain.join(" ");

if (args[0] === "--version") { out(tool + " 1.0.0"); process.exit(0); }
if (tool === "gh") {
  if (line === "api user --jq .login") { out("ada-gh"); process.exit(0); }
  let match = /^api users\/([^ ]+) --jq \.id$/.exec(line);
  if (match) { if (ids[match[1]]) { out(String(ids[match[1]])); process.exit(0); } process.exit(1); }
  if (args[0] === "repo" && args[1] === "create") {
    execFileSync("git", ["remote", "add", "origin", process.env.FAKE_BARE]);
    execFileSync("git", ["push", "-q", "-u", "origin", "HEAD:refs/heads/main"]);
    process.exit(0);
  }
  match = /^api repos\/[^ ]+\/invitations --jq/.exec(line);
  if (match) {
    // FAKE_INVITATIONS_ANSWERS: how many times this lookup answers before it starts to fail.
    if (process.env.FAKE_INVITATIONS_ANSWERS !== undefined) {
      state.invitationLookups = (state.invitationLookups ?? 0) + 1;
      save();
      if (state.invitationLookups > Number(process.env.FAKE_INVITATIONS_ANSWERS)) process.exit(1);
    }
    out(state.invited.join("\n"));
    process.exit(0);
  }
  match = /^api -X PUT repos\/[^ ]+\/collaborators\/([^ ]+) -f permission=push --silent$/.exec(line);
  if (match) { state.invited.push(match[1]); save(); process.exit(0); }
  if (/^api repos\/[^ ]+\/collaborators\/[^ ]+ --silent$/.test(line)) process.exit(1);
  process.exit(9);
}
if (tool === "vercel") {
  if (plain[0] === "whoami") { out(JSON.stringify({ username: "tester", team: { id: "team_x", slug: "tester-team", name: "Tester" } })); process.exit(0); }
  if (plain[0] === "project" && plain[1] === "inspect") { if (state.projects.includes(plain[2])) process.exit(0); fail("Project not found"); }
  if (plain[0] === "project" && plain[1] === "create") { state.projects.push(plain[2]); save(); process.exit(0); }
  if (plain[0] === "link") {
    if (!plain.includes("--team")) fail("Multiple teams found. Re-run this command with --team <slug>");
    mkdirSync(".vercel", { recursive: true }); writeFileSync(join(".vercel", "project.json"), "{}"); process.exit(0);
  }
  if (plain[0] === "env" && plain[1] === "list") { out(JSON.stringify({ envs: Object.keys(state.env).map((key) => ({ key })) })); process.exit(0); }
  if (plain[0] === "env" && plain[1] === "add") { state.env[plain[2]] = stdin; save(); process.exit(0); }
  if (plain[0] === "deploy") {
    if (process.env.FAKE_DEPLOY_MODE === "fail") fail("Build failed: the fake was told to fail");
    const deployment = { id: "dpl_1", url: "https://sample-hackathon-hub-abc123-tester.vercel.app", productionUrl: process.env.FAKE_PRODUCTION_URL || null, readyState: "READY", target: "production" };
    out(JSON.stringify(process.env.FAKE_DEPLOY_MODE === "agent" ? { status: "ok", deployment, message: "Deployment ready. Production URL: " + deployment.productionUrl + '",', next: [] } : deployment, null, 2));
    process.exit(0);
  }
  if (plain[0] === "inspect") { out(JSON.stringify({ aliases: ["sample-hackathon-hub-tester.vercel.app", "sample-hackathon-hub.vercel.app"] })); process.exit(0); }
  process.exit(9);
}
process.exit(9);
`;

const FAKE_HUB_CLI = String.raw`import { appendFileSync, mkdirSync, writeFileSync } from "node:fs";
const args = process.argv.slice(2);
appendFileSync(process.env.FAKE_LOG, JSON.stringify({ tool: "hub", args, me: process.env.HUB_ME }) + "\n");
if (args[0] !== "add" || !args.includes("--no-commit")) process.exit(9);
const flag = (name) => args[args.indexOf("--" + name) + 1];
const id = Date.now() + "-" + process.env.HUB_ME + "-" + Math.random().toString(36).slice(2, 6);
mkdirSync("events/2027-01-16", { recursive: true });
writeFileSync("events/2027-01-16/" + id + ".json", JSON.stringify({ v: 1, id, by: process.env.HUB_ME, type: "item.add", ref: "t-" + id.slice(-4), title: args[1], data: { why: flag("why"), owner: flag("owner"), area: flag("area") } }, null, 2) + "\n");
`;

function which(name) {
  const found = spawnSync("sh", ["-c", `command -v ${name}`], { encoding: "utf8" });
  return found.stdout.trim();
}

// Every folder the suite makes under the temp folder. They are removed when the suite ends, whether its
// cases passed or failed, so no run leaves scratch hubs behind.
const scratchFolders = [];
function scratchFolder(prefix) {
  const folder = mkdtempSync(join(tmpdir(), prefix));
  scratchFolders.push(folder);
  return folder;
}
after(() => {
  for (const folder of scratchFolders) rmSync(folder, { recursive: true, force: true });
});

function makeSandbox({ withHubCli = true, fakes = true } = {}) {
  const root = scratchFolder("hub-setup-");
  const hubDir = join(root, "hub");
  mkdirSync(join(hubDir, "docs"), { recursive: true });
  for (const path of ["lib", "scripts/setup.mjs", "scripts/setup", "docs/agent-prompt.template.md", "hub"]) {
    cpSync(join(templateRoot, path), join(hubDir, path), { recursive: true });
  }
  writeFileSync(join(hubDir, "hub.config.json"), asFile(SAMPLE_CONFIG));
  writeFileSync(join(hubDir, "team.json"), asFile(SAMPLE_TEAM));
  const prompt = renderAgentPrompt(SAMPLE_CONFIG, SAMPLE_TEAM);
  assert.equal(prompt.error, null, "docs/agent-prompt.template.md does not render");
  writeFileSync(join(hubDir, "docs", "agent-prompt.md"), prompt.data);
  if (withHubCli) writeFileSync(join(hubDir, "scripts", "hub.mjs"), FAKE_HUB_CLI);
  writeFileSync(join(hubDir, ".gitignore"), "node_modules/\n");

  // A bin folder holding only what setup may use, so the real gh and vercel stay out of reach.
  const bin = join(root, "bin");
  mkdirSync(bin);
  symlinkSync(process.execPath, join(bin, "node"));
  symlinkSync(which("git"), join(bin, "git"));
  if (fakes) {
    for (const tool of ["gh", "vercel"]) {
      writeFileSync(join(bin, tool), FAKE_TOOL);
      chmodSync(join(bin, tool), 0o755);
    }
  }
  const bare = join(root, "origin.git");
  spawnSync("git", ["init", "-q", "--bare", "-b", "main", bare]);
  const home = join(root, "home");
  mkdirSync(home);
  writeFileSync(join(home, ".gitconfig"), "");
  // gh and vercel only exist as fakes here; /usr/bin may hold a real gh on CI, so PATH starts with bin.
  const env = {
    PATH: `${bin}:/usr/bin:/bin`,
    HOME: home,
    GIT_CONFIG_GLOBAL: join(home, ".gitconfig"),
    GIT_CONFIG_NOSYSTEM: "1",
    FAKE_LOG: join(root, "calls.jsonl"),
    FAKE_STATE: join(root, "fake-state.json"),
    FAKE_BARE: bare,
    LANG: "C",
  };
  return { root, hubDir, env, bare };
}

// Async, so the stand-in board below can answer while setup runs.
function runSetup(box, args, extraEnv = {}, input = "") {
  return new Promise((done) => {
    const child = spawn(process.execPath, [join(box.hubDir, "scripts", "setup.mjs"), ...args], { cwd: box.hubDir, env: { ...box.env, ...extraEnv } });
    let stdout = "";
    let stderr = "";
    child.stdout.on("data", (chunk) => (stdout += chunk));
    child.stderr.on("data", (chunk) => (stderr += chunk));
    // What a person types, or nothing: the input then ends at once, as it does for an agent.
    child.stdin.end(input);
    child.on("close", (code) => done({ code, stdout, stderr }));
  });
}

// A stand-in for the deployed board: the unlock link sets hub_session when the
// key matches the HUB_KEY the fake vercel stored, and home needs that cookie.
async function startBoard(box) {
  const server = createServer((request, response) => {
    const url = new URL(request.url, "http://localhost");
    const state = existsSync(box.env.FAKE_STATE) ? JSON.parse(readFileSync(box.env.FAKE_STATE, "utf8")) : { env: {} };
    if (url.pathname === "/unlock" && state.env?.HUB_KEY && url.searchParams.get("key") === state.env.HUB_KEY) {
      response.writeHead(307, { location: "/", "set-cookie": "hub_session=signed; Path=/; HttpOnly" });
      return response.end();
    }
    if (url.pathname === "/" && /hub_session=signed/.test(request.headers.cookie ?? "")) {
      response.writeHead(200, { "content-type": "text/html" });
      return response.end("<h1>Board</h1>");
    }
    response.writeHead(404);
    response.end("Not found");
  });
  await new Promise((done) => server.listen(0, "127.0.0.1", done));
  const url = `http://127.0.0.1:${server.address().port}`;
  // The fake deploy reports this as the production URL, so no test reaches the network.
  box.env.FAKE_PRODUCTION_URL = url;
  return { url, close: () => new Promise((done) => server.close(done)) };
}

function calls(box) {
  if (!existsSync(box.env.FAKE_LOG)) return [];
  return readFileSync(box.env.FAKE_LOG, "utf8").trim().split("\n").filter(Boolean).map((line) => JSON.parse(line));
}

function snapshot(dir) {
  const files = {};
  const walk = (current) => {
    for (const entry of readdirSync(current, { withFileTypes: true })) {
      const path = join(current, entry.name);
      if (entry.isDirectory()) {
        if (entry.name !== ".git") walk(path);
      } else files[relative(dir, path)] = readFileSync(path, "utf8");
    }
  };
  walk(dir);
  return files;
}

const MUTATING = [/^repo create/, /^api -X PUT/, /^env add/, /^deploy/, /^link/, /^project create/];
function mutatingCalls(list) {
  return list.filter((call) => call.tool === "hub" || MUTATING.some((pattern) => pattern.test(call.args.join(" "))));
}

function envAdds(list, name) {
  return list.filter((call) => call.tool === "vercel" && call.args[0] === "env" && call.args[1] === "add" && call.args[2] === name);
}

// Calls that change something in an account. The hub tool's own calls write files in the folder only.
function accountCalls(list) {
  return mutatingCalls(list).filter((call) => call.tool !== "hub");
}

const ACCOUNT_LIST = [
  "  Next, setup does this in your accounts:",
  "    GitHub   creates the private repo ada-gh/sample-hackathon-hub and pushes this folder to it",
  "             invites grace-gh, linus-gh (GitHub emails them)",
  "    Vercel   creates the project sample-hackathon-hub in tester-team, sets its key and deploys",
].join("\n");
const QUESTION = "Do it now? (y/N)";
const DECLINED = [
  "  Nothing was created and nobody was invited. Your answers are saved in this folder.",
  "  When you are ready: ./hub setup",
].join("\n");
const NEEDS_YES = "Setup needs a yes before it creates anything. Show your person the list above, then run it again with --yes.";
const LIST_HEADING = ACCOUNT_LIST.split("\n")[0];
// A no that leaves out one thing: the token's own list, and the question of --deploy.
const TOKEN_SKIPPED = "  Skipped. Any time later: ./hub setup --tokens";
const NOT_DEPLOYED = "  Nothing was deployed. When you are ready: ./hub setup --deploy";
// The token step on a hub that has no board made from this folder.
const NEEDS_THE_BOARD = "  Needs the board first. Run ./hub setup: it makes the board, then asks for the token.";
// An origin setup cannot place on GitHub: the push line names git and the address, two lines stand under the
// list (or in its place), the board and token steps wait, and the last step says what the team still needs.
const GIT_PUSHES = "    Git      pushes this folder to ";
const NO_REPO_KNOWN = [
  "  No invites and no board yet: setup can't tell which GitHub repo this is.",
  "  If it is on GitHub, run ./hub setup again with --repo {owner}/{repo}.",
];
const NEEDS_THE_REPO = "  Skipped: it needs the GitHub repo first.";
const NOT_YET = "  Not yet. Your team needs the GitHub repo first: ./hub setup --repo {owner}/{repo}";

// The list as setup prints it: the heading, then each line four spaces in.
function accountList(...lines) {
  return [LIST_HEADING, ...lines.map((line) => `    ${line}`)].join("\n");
}

// The list a run printed, heading included, or "" when it printed none.
function accountListOf(output) {
  const lines = output.split("\n");
  const start = lines.indexOf(LIST_HEADING);
  if (start < 0) return "";
  let end = start + 1;
  while (end < lines.length && lines[end].startsWith("    ")) end += 1;
  return lines.slice(start, end).join("\n");
}

// A run with something to do in an account and nobody to say yes: it shows exactly this list, asks for --yes, and exits 5.
function assertNeedsYes(run, list) {
  const said = `${run.stdout}\n${run.stderr}`;
  assert.equal(run.code, 5, `exit code ${run.code}, not 5: setup did not stop for a yes.\n${said}`);
  assert.equal(accountListOf(said), list);
  assert.ok(said.includes(NEEDS_YES), said);
}

// The commit on the remote's main, or "" when nothing was ever pushed there.
function pushedMain(box, remote = box.bare) {
  return gitOut(box, ["--git-dir", remote, "rev-parse", "-q", "--verify", "refs/heads/main"]);
}

// The first lines a run printed under its list, blank ones left out.
function underTheList(output, count) {
  const lines = output.split("\n");
  let at = lines.indexOf(LIST_HEADING) + 1;
  while (at < lines.length && lines[at].startsWith("    ")) at += 1;
  return lines.slice(at).filter((line) => line.trim() !== "").slice(0, count);
}

// The lines a run printed under one step's heading, blank ones left out.
function stepLines(output, number) {
  const lines = output.split("\n");
  const start = lines.findIndex((line) => line.startsWith(`[${number}/9] `));
  if (start < 0) return [];
  const rest = lines.slice(start + 1);
  const end = rest.findIndex((line) => /^\[\d\/9\] /.test(line));
  return (end < 0 ? rest : rest.slice(0, end)).filter((line) => line.trim() !== "");
}

// A local bare repo whose path ends like a GitHub URL, so setup reads owner/name from an origin that points
// at it exactly as it would from https://github.com/<owner>/<name>.git, and every push stays on this machine.
function githubLikeRemote(box, owner, name) {
  const remote = join(box.root, "github.com", owner, `${name}.git`);
  mkdirSync(dirname(remote), { recursive: true });
  spawnSync("git", ["init", "-q", "--bare", "-b", "main", remote]);
  return remote;
}

// What the by-hand steps tell a person to do once their repo exists.
function pushByHand(box, remote) {
  spawnSync("git", ["remote", "add", "origin", remote], { cwd: box.hubDir, env: box.env });
  assert.equal(spawnSync("git", ["push", "-q", "-u", "origin", "main"], { cwd: box.hubDir, env: box.env }).status, 0);
}

const PEOPLE = [
  "--person", "name=Ada Example;id=ada;github=ada-gh;focus=Product and frontend",
  "--person", "name=Grace Example;id=grace;github=grace-gh;focus=Backend and data",
  "--person", "name=Linus Example;id=linus;github=linus-gh;focus=Hardware and infrastructure",
];

const FULL_ARGS = [
  "--yes",
  "--name", "Sample Hackathon",
  "--timezone", "America/New_York",
  "--starts", "2027-01-16 10:00",
  "--submit-by", "2027-01-17 09:00",
  ...PEOPLE,
  "--save-link",
];

function gitOut(box, args, cwd = box.hubDir) {
  return spawnSync("git", args, { cwd, env: box.env, encoding: "utf8" }).stdout.trim();
}

test("--yes --dry-run prints the plan, the accounts, and where the real run would stop, and changes nothing", async () => {
  const box = makeSandbox();
  const before = snapshot(box.hubDir);
  const result = await runSetup(box, ["--yes", "--dry-run", "--timezone", "America/New_York"]);
  assert.equal(result.code, 0, result.stderr);
  assert.match(result.stdout, /Dry run/);
  assert.match(result.stdout, /gh logged in as ada-gh, vercel logged in as tester, scope tester-team/);
  assert.match(result.stdout, /Event details\s+stop\s+hub\.config\.json still names the sample event/);
  assert.match(result.stdout, /Team\s+stop\s+team\.json still holds the sample people/);
  assert.match(result.stdout, /Git and GitHub\s+todo\s+git init, commit, create private repo ada-gh\/sample-hackathon-hub/);
  assert.match(result.stdout, /create or link Vercel project sample-hackathon-hub in scope tester-team/);
  assert.match(result.stdout, /The real run would stop/);
  assert.match(result.stdout, /user\.name or user\.email is not set/);
  // The dry run shows the same list the real run would ask about, and asks nothing.
  assert.ok(result.stdout.includes([
    "  Next, setup does this in your accounts:",
    "    GitHub   creates the private repo ada-gh/sample-hackathon-hub and pushes this folder to it",
    "    Vercel   creates the project sample-hackathon-hub in tester-team, sets its key and deploys",
  ].join("\n")), result.stdout);
  assert.ok(!result.stdout.includes(QUESTION), "a dry run asked the question");
  const token = "github_pat_ONE_example_value_0001";
  const withToken = await runSetup(box, [...FULL_ARGS, "--dry-run"], { HUB_TOKEN: token });
  assert.equal(withToken.code, 0, withToken.stderr);
  assert.ok(withToken.stdout.includes(`${ACCOUNT_LIST}\n    Vercel   saves the GitHub token from HUB_TOKEN on sample-hackathon-hub and deploys again\n             the board can then read and write ada-gh/sample-hackathon-hub\n`), withToken.stdout);
  assert.ok(!`${withToken.stdout}${withToken.stderr}`.includes(token), "the token reached the output");
  // With --skip-github on a hub that has no repo yet, the token step has no repo to save a token for: no token line.
  const noRepo = await runSetup(box, [...FULL_ARGS, "--skip-github", "--dry-run"], { HUB_TOKEN: token });
  assert.equal(noRepo.code, 0, noRepo.stderr);
  assert.equal(accountListOf(noRepo.stdout), accountList("Vercel   creates the project sample-hackathon-hub in tester-team, sets its key and deploys"));
  // --skip-tokens leaves the token step out of this run, whatever the environment holds: no token line.
  const skipped = await runSetup(box, [...FULL_ARGS, "--skip-tokens", "--dry-run"], { HUB_TOKEN: token });
  assert.equal(skipped.code, 0, skipped.stderr);
  assert.equal(accountListOf(skipped.stdout), ACCOUNT_LIST, "--skip-tokens was given, and the list still saves a token");
  // A Vercel project of that name that setup did not make stops the real run before the list. The plan says
  // so where it says the run would stop, not on the Event or Team row, and the list does not claim that project.
  writeFileSync(box.env.FAKE_STATE, JSON.stringify({ projects: ["sample-hackathon-hub"] }));
  const taken = await runSetup(box, [...FULL_ARGS, "--dry-run"]);
  assert.equal(taken.code, 0, taken.stderr);
  assert.match(taken.stdout, /Event details\s+todo\s+write hub\.config\.json for Sample Hackathon/);
  assert.match(taken.stdout, /Team\s+todo\s+ada, grace, linus/);
  assert.ok((taken.stdout.split("The real run would stop:")[1] ?? "").includes("A Vercel project named sample-hackathon-hub already exists in scope tester-team."), taken.stdout);
  assert.ok(!taken.stdout.includes("Vercel   creates the project"), `the list claims a project the real run would stop on:\n${taken.stdout}`);
  assert.deepEqual(snapshot(box.hubDir), before);
  assert.ok(!existsSync(join(box.hubDir, ".git")));
  assert.deepEqual(mutatingCalls(calls(box)), []);
});

test("--yes stops on the sample event or the sample team before anything is written or created", async () => {
  for (const [args, message] of [
    [["--yes", "--timezone", "UTC", ...PEOPLE], /still names the sample event/],
    [["--yes", "--timezone", "UTC", "--name", "Winter Build"], /still holds the sample people/],
  ]) {
    const box = makeSandbox();
    const before = snapshot(box.hubDir);
    const result = await runSetup(box, args);
    assert.equal(result.code, 1, result.stdout);
    assert.match(result.stderr, message);
    assert.deepEqual(snapshot(box.hubDir), before);
    assert.deepEqual(mutatingCalls(calls(box)), []);
  }
});

test("a full run sets up the hub, checks the board, and a second run changes nothing", async (t) => {
  const box = makeSandbox();
  const board = await startBoard(box);
  t.after(board.close);
  const report = join(box.root, "setup-report.json");
  const first = await runSetup(box, FULL_ARGS, { HUB_SETUP_REPORT: report });
  assert.equal(first.code, 0, `${first.stdout}\n${first.stderr}`);
  // --yes asks nothing, but still says what it is about to do in the owner's accounts.
  assert.ok(first.stdout.includes(ACCOUNT_LIST), first.stdout);
  assert.ok(!first.stdout.includes(QUESTION));
  assert.ok(first.stdout.indexOf(ACCOUNT_LIST) < first.stdout.indexOf("[6/9]"), "the list comes before the GitHub step");
  // Whoever started setup (the scaffolder) can read how it ended: nothing was left by hand.
  assert.deepEqual(JSON.parse(readFileSync(report, "utf8")), { byHand: [] });
  assert.match(first.stdout, /git identity: not set/);
  assert.match(first.stdout, /git config --global user\.email/);
  assert.match(first.stdout, /GitHub account ada-gh/);
  assert.match(first.stdout, /Vercel account tester, scope tester-team/);

  const config = JSON.parse(readFileSync(join(box.hubDir, "hub.config.json"), "utf8"));
  assert.equal(config.event.startsAt, "2027-01-16T10:00:00-05:00");
  assert.equal(config.event.submitBy, "2027-01-17T09:00:00-05:00");
  assert.equal(config.hub.repo, "ada-gh/sample-hackathon-hub");
  assert.equal(config.hub.owner, "ada");

  const team = JSON.parse(readFileSync(join(box.hubDir, "team.json"), "utf8"));
  assert.deepEqual(team.people.map((person) => [person.id, person.githubId, person.commitEmail]), [
    ["ada", 9000000001, "9000000001+ada-gh@users.noreply.github.com"],
    ["grace", 9000000002, "9000000002+grace-gh@users.noreply.github.com"],
    ["linus", 9000000003, "9000000003+linus-gh@users.noreply.github.com"],
  ]);

  const prompt = readFileSync(join(box.hubDir, "docs", "agent-prompt.md"), "utf8");
  assert.match(prompt, /git clone https:\/\/github\.com\/ada-gh\/sample-hackathon-hub\.git ~\/sample-hackathon\/hub/);
  assert.ok(!prompt.includes("{{"));

  const events = readdirSync(join(box.hubDir, "events", "2027-01-16")).map((file) => JSON.parse(readFileSync(join(box.hubDir, "events", "2027-01-16", file), "utf8")));
  assert.deepEqual(events.map((event) => event.data.owner).sort(), ["ada", "grace", "linus"]);
  assert.ok(events.every((event) => event.data.area === "onboarding" && event.by === "ada"));

  const list = calls(box);
  const order = mutatingCalls(list).map((call) => `${call.tool} ${call.args.slice(0, 3).join(" ")}`);
  assert.deepEqual(order, [
    "hub add Connect your coding agent to the hub --why",
    "hub add Connect your coding agent to the hub --why",
    "hub add Connect your coding agent to the hub --why",
    "gh repo create ada-gh/sample-hackathon-hub",
    "gh api -X PUT",
    "gh api -X PUT",
    "vercel project create sample-hackathon-hub",
    "vercel link --yes --project",
    "vercel env add HUB_KEY",
    "vercel env add HUB_REPO",
    "vercel deploy --prod --yes",
  ]);
  const invites = list.filter((call) => call.args.includes("PUT")).map((call) => call.args[3]);
  assert.deepEqual(invites, ["repos/ada-gh/sample-hackathon-hub/collaborators/grace-gh", "repos/ada-gh/sample-hackathon-hub/collaborators/linus-gh"]);

  // One scope for every Vercel call; link names it with --team, because without a TTY the CLI never picks one.
  const vercelCalls = list.filter((call) => call.tool === "vercel" && !["--version", "whoami"].includes(call.args[0]));
  for (const call of vercelCalls) {
    if (call.args[0] === "link") assert.deepEqual(call.args.slice(-2), ["--team", "tester-team"]);
    else assert.deepEqual(call.args.slice(-2), ["--scope", "tester-team"], call.args.join(" "));
  }
  assert.ok(list.find((call) => call.args[0] === "deploy").args.includes("--json"));

  // The key reaches Vercel on stdin. --yes keeps it and the link out of the output.
  const key = envAdds(list, "HUB_KEY")[0].stdin;
  assert.match(key, /^[A-Za-z0-9_-]{43}$/);
  assert.ok(list.every((call) => !call.args.join(" ").includes(key)), "the key reached argv");
  assert.ok(!first.stdout.includes(key) && !first.stderr.includes(key), "the key reached the output");
  assert.ok(!first.stdout.includes("/unlock?key="), "the link reached the output");
  assert.match(first.stdout, /Unlock link saved in \.hub-owner\.local/);
  assert.match(first.stdout, /Board check passed/);
  assert.match(first.stdout, /Pushing to the repo never deploys the board/);
  assert.match(first.stdout, /need a token from you,[\s\S]*settings\/personal-access-tokens\/new\?name=sample-hackathon-hub\+cloud\+agent/);

  // The saved link is private, never tracked, and the Vercel CLI is told to skip machine-local files.
  const linkFile = join(box.hubDir, ".hub-owner.local");
  assert.equal(readFileSync(linkFile, "utf8"), `${board.url}/unlock?key=${key}\n`);
  assert.equal(statSync(linkFile).mode & 0o777, 0o600);
  const vercelignore = readFileSync(join(box.hubDir, ".vercelignore"), "utf8").split("\n");
  for (const name of [".hub-owner.local", ".hub-setup.local.json", ".hub-me", ".claude/settings.local.json", ".env*"]) assert.ok(vercelignore.includes(name), name);
  const tracked = gitOut(box, ["ls-files", "-s"]).split("\n");
  assert.ok(tracked.some((line) => line.startsWith("100755") && line.endsWith("\thub")), "hub is committed executable");
  const paths = tracked.map((line) => line.split("\t")[1]);
  for (const local of [".hub-owner.local", ".hub-setup.local.json", ".vercel/project.json"]) assert.ok(!paths.includes(local), `${local} is tracked`);
  for (const file of paths) assert.ok(!readFileSync(join(box.hubDir, file), "utf8").includes(key), `${file} holds the key`);
  assert.equal(gitOut(box, ["status", "--porcelain"]), "");
  assert.equal(gitOut(box, ["--git-dir", box.bare, "rev-parse", "main"]), gitOut(box, ["rev-parse", "HEAD"]));

  // Second run: same files, same commit, nothing sent anywhere.
  const before = snapshot(box.hubDir);
  const head = gitOut(box, ["rev-parse", "HEAD"]);
  const callsBefore = list.length;
  const second = await runSetup(box, FULL_ARGS);
  assert.equal(second.code, 0, second.stderr);
  assert.deepEqual(snapshot(box.hubDir), before);
  assert.equal(gitOut(box, ["rev-parse", "HEAD"]), head);
  assert.deepEqual(mutatingCalls(calls(box).slice(callsBefore)), []);
  assert.match(second.stdout, /unlock link is in \.hub-owner\.local/);
  // Nothing new would happen outside this computer, so there is nothing to list.
  assert.ok(!second.stdout.includes("Next, setup does this in your accounts"), second.stdout);

  // --deploy does one thing in an account, so without --yes it asks first. With no answer it stops.
  const unasked = await runSetup(box, ["--deploy"]);
  assert.equal(unasked.code, 5, `${unasked.stdout}\n${unasked.stderr}`);
  assert.ok(`${unasked.stdout}\n${unasked.stderr}`.includes(NEEDS_YES));
  assert.deepEqual(mutatingCalls(calls(box).slice(callsBefore)), []);

  // With a yes it redeploys and checks again with the saved link, without printing it.
  const third = await runSetup(box, ["--deploy"], {}, "y\n");
  assert.ok(third.stdout.includes(`  Next, setup does this in your accounts:\n    Vercel   deploys sample-hackathon-hub again\n\n  ${QUESTION}`), third.stdout);
  assert.equal(third.code, 0, third.stderr);
  assert.deepEqual(mutatingCalls(calls(box).slice(callsBefore)).map((call) => call.args[0]), ["deploy"]);
  assert.match(third.stdout, /Board check passed/);
  assert.ok(!third.stdout.includes(key));
});

test("without --yes, setup lists what it will do in your accounts and asks once, before any of it", async (t) => {
  const box = makeSandbox();
  const board = await startBoard(box);
  t.after(board.close);
  const run = await runSetup(box, TERMINAL_ARGS, {}, "y\n");
  assert.equal(run.code, 0, `${run.stdout}\n${run.stderr}`);
  assert.ok(run.stdout.includes(`${ACCOUNT_LIST}\n\n  ${QUESTION}`), run.stdout);
  assert.equal(run.stdout.split(QUESTION).length - 1, 1, "the question was asked more than once");
  // After the steps that only write files in this folder, before the first one that leaves it.
  assert.ok(run.stdout.indexOf("[5/9]") < run.stdout.indexOf(QUESTION) && run.stdout.indexOf(QUESTION) < run.stdout.indexOf("[6/9]"), run.stdout);
  assert.ok(accountCalls(calls(box)).some((call) => call.args.join(" ").startsWith("repo create")));
});

test("a no creates nothing, says so, and exits 4; the answers are kept for the next run", async (t) => {
  const box = makeSandbox();
  const board = await startBoard(box);
  t.after(board.close);
  // A typed no, and Enter alone: this is the one question where Enter does nothing.
  for (const typed of ["n\n", "\n"]) {
    const run = await runSetup(box, TERMINAL_ARGS, {}, typed);
    assert.equal(run.code, 4, `${JSON.stringify(typed)}: ${run.stdout}\n${run.stderr}`);
    assert.ok(run.stdout.trimEnd().endsWith(DECLINED), run.stdout);
    assert.deepEqual(accountCalls(calls(box)), []);
    assert.ok(!existsSync(join(box.hubDir, ".git")), "a no still started a git repo");
    assert.ok(!existsSync(join(box.hubDir, ".hub-owner.local")));
    assert.equal(JSON.parse(readFileSync(join(box.hubDir, "hub.config.json"), "utf8")).event.startsAt, "2027-01-16T10:00:00-05:00");
  }
  const yes = await runSetup(box, TERMINAL_ARGS, {}, "y\n");
  assert.equal(yes.code, 0, `${yes.stdout}\n${yes.stderr}`);
  assert.match(yes.stdout, /Board check passed/);

  // A no to --deploy on the hub that is now finished. Nothing was asked in that run, so no answers were saved,
  // and the command to come back with is the one that was run: the no gets a line of its own, and exit 4 too.
  const callsBefore = calls(box).length;
  const undeployed = await runSetup(box, ["--deploy"], {}, "n\n");
  assert.equal(accountListOf(undeployed.stdout), accountList("Vercel   deploys sample-hackathon-hub again"));
  const [asked, answered] = undeployed.stdout.split("\n").filter((line) => line.trim() !== "").slice(-2);
  assert.ok(asked.startsWith(`  ${QUESTION}`) && answered === NOT_DEPLOYED, undeployed.stdout);
  assert.ok(!undeployed.stdout.includes("Nothing was created") && !undeployed.stdout.includes("Your answers are saved"), undeployed.stdout);
  assert.equal(undeployed.code, 4, undeployed.stderr);
  assert.deepEqual(accountCalls(calls(box).slice(callsBefore)), []);
});

test("with no terminal and no --yes, setup shows the list, stops before it creates anything, and asks for --yes", async () => {
  const box = makeSandbox();
  const run = await runSetup(box, TERMINAL_ARGS);
  assert.equal(run.code, 5, `${run.stdout}\n${run.stderr}`);
  const said = `${run.stdout}\n${run.stderr}`;
  assert.ok(said.includes(ACCOUNT_LIST), said);
  assert.ok(said.includes(NEEDS_YES), said);
  assert.ok(!said.includes("Nothing was created and nobody was invited"), "nobody said no; the stop must not read as a no");
  assert.deepEqual(accountCalls(calls(box)), []);
  assert.ok(!existsSync(join(box.hubDir, ".git")));
});

test("when nothing will happen in an account, there is nothing to ask", async () => {
  const box = makeSandbox();
  const report = join(box.root, "setup-report.json");
  const run = await runSetup(box, [...TERMINAL_ARGS, "--skip-github", "--skip-vercel"], { HUB_SETUP_REPORT: report });
  assert.equal(run.code, 0, `${run.stdout}\n${run.stderr}`);
  assert.ok(!run.stdout.includes("Next, setup does this in your accounts") && !run.stdout.includes(QUESTION), run.stdout);
  assert.deepEqual(accountCalls(calls(box)), []);
  // The GitHub step was printed under "By hand" and no message for the team could be printed yet, so whoever
  // started setup (the scaffolder) hears that a step is still the person's, and does not say to send a message.
  assert.ok(run.stdout.includes("By hand (gh is not logged in, or --skip-github):"), run.stdout);
  assert.ok(run.stdout.includes("Not yet. Your team needs the GitHub repo first"), run.stdout);
  assert.deepEqual(JSON.parse(readFileSync(report, "utf8")), { byHand: ["github"] });
});

test("on a terminal, Enter at the question means no", async (t) => {
  const box = makeSandbox();
  const run = await runSetupInTerminal(box, TERMINAL_ARGS, "");
  if (!run) return t.skip("no python3 to drive a pseudo-terminal here");
  assert.equal(run.code, 4, run.stdout);
  assert.ok(run.stdout.includes(QUESTION), run.stdout);
  assert.ok(run.stdout.includes("Nothing was created and nobody was invited."), run.stdout);
  assert.deepEqual(accountCalls(calls(box)), []);
});

test("with --repo, the list says setup pushes to that repo, and nothing is pushed without a yes", async () => {
  // gh is logged in, and still nothing is created: setup adds the origin and pushes to the repo that was named.
  const box = makeSandbox();
  // Point the GitHub URL at the local bare repo, so the push stays on this machine.
  writeFileSync(box.env.GIT_CONFIG_GLOBAL, `[url "${box.bare}"]\n\tinsteadOf = https://github.com/ada-gh/other-hub.git\n`);
  const args = [...FULL_ARGS, "--repo", "ada-gh/other-hub", "--skip-vercel"];
  const list = accountList("GitHub   pushes this folder to ada-gh/other-hub", "         invites grace-gh, linus-gh (GitHub emails them)");
  const dry = await runSetup(box, [...args, "--dry-run"]);
  assert.equal(dry.code, 0, dry.stderr);
  assert.equal(accountListOf(dry.stdout), list);
  const run = await runSetup(box, args);
  assert.equal(run.code, 0, `${run.stdout}\n${run.stderr}`);
  assert.equal(accountListOf(run.stdout), list);
  assert.ok(run.stdout.indexOf(LIST_HEADING) < run.stdout.indexOf("[6/9]"), "the list comes before the GitHub step");
  assert.deepEqual(accountCalls(calls(box)).map((call) => call.args.slice(0, 4).join(" ")), [
    "api -X PUT repos/ada-gh/other-hub/collaborators/grace-gh",
    "api -X PUT repos/ada-gh/other-hub/collaborators/linus-gh",
  ]);
  assert.equal(pushedMain(box), gitOut(box, ["rev-parse", "HEAD"]));

  // No gh at all: setup still adds the origin and pushes, so it still shows the list and needs the yes.
  const byHand = makeSandbox({ fakes: false, withHubCli: false });
  writeFileSync(byHand.env.GIT_CONFIG_GLOBAL, `[url "${byHand.bare}"]\n\tinsteadOf = https://github.com/ada-gh/winter-build-hub.git\n`);
  const unasked = await runSetup(byHand, [...TERMINAL_ARGS, "--repo", "ada-gh/winter-build-hub"]);
  assertNeedsYes(unasked, accountList("GitHub   pushes this folder to ada-gh/winter-build-hub"));
  assert.equal(pushedMain(byHand), "", "the folder was pushed without a yes");
  assert.ok(!existsSync(join(byHand.hubDir, ".git")), "a run that stopped for a yes still started a git repo");
});

test("--skip-github still pushes when the hub has an origin, so the push is listed and waits for a yes", async () => {
  const box = makeSandbox();
  // The origin stands in for a repo on GitHub, so its address reads like one.
  box.bare = githubLikeRemote(box, "ada-gh", "sample-hackathon-hub");
  box.env.FAKE_BARE = box.bare;
  assert.equal((await runSetup(box, [...FULL_ARGS, "--skip-vercel"])).code, 0);
  const before = pushedMain(box);
  assert.equal(before, gitOut(box, ["rev-parse", "HEAD"]));
  const callsBefore = calls(box).length;
  // Every event flag is given, so neither run has a question to ask before the list. Only the location is new.
  const change = [...TERMINAL_ARGS.map((arg) => (arg === "Online" ? "Room 12" : arg)), "--skip-github", "--skip-vercel"];
  const list = accountList("GitHub   pushes this folder to ada-gh/sample-hackathon-hub");

  const unasked = await runSetup(box, change);
  assertNeedsYes(unasked, list);
  assert.equal(pushedMain(box), before, "the origin's main moved without a yes");
  assert.deepEqual(accountCalls(calls(box).slice(callsBefore)), []);

  // With the yes, the same run says what it pushes and pushes it.
  const run = await runSetup(box, [...change, "--yes"]);
  assert.equal(run.code, 0, `${run.stdout}\n${run.stderr}`);
  assert.equal(accountListOf(run.stdout), list);
  assert.ok(!run.stdout.includes(QUESTION));
  assert.ok(run.stdout.indexOf(LIST_HEADING) < run.stdout.indexOf("[6/9]"), "the list comes before the GitHub step");
  assert.notEqual(pushedMain(box), before);
  assert.equal(pushedMain(box), gitOut(box, ["rev-parse", "HEAD"]));
  assert.equal(JSON.parse(gitOut(box, ["--git-dir", box.bare, "show", "main:hub.config.json"])).event.location, "Room 12");
});

test("after the repo was made by hand, the rerun lists its push and waits for a yes", async () => {
  const box = makeSandbox({ fakes: false, withHubCli: false });
  // The person's new repo: a local bare repo whose path ends like a GitHub URL, so setup reads
  // owner/name from origin exactly as it would from https://github.com/ada-gh/winter-build-hub.git.
  const remote = join(box.root, "github.com", "ada-gh", "winter-build-hub.git");
  mkdirSync(dirname(remote), { recursive: true });
  spawnSync("git", ["init", "-q", "--bare", "-b", "main", remote]);
  const list = accountList("GitHub   pushes this folder to ada-gh/winter-build-hub");
  const first = await runSetup(box, ["--yes", "--timezone", "UTC", "--name", "Winter Build", ...PEOPLE]);
  assert.equal(first.code, 0, first.stderr);
  assert.match(first.stdout, /Create a PRIVATE repo named winter-build-hub/);
  // What those by-hand steps tell the person to do.
  spawnSync("git", ["remote", "add", "origin", remote], { cwd: box.hubDir, env: box.env });
  assert.equal(spawnSync("git", ["push", "-q", "-u", "origin", "main"], { cwd: box.hubDir, env: box.env }).status, 0);
  const byHand = pushedMain(box, remote);
  assert.equal(byHand, gitOut(box, ["rev-parse", "HEAD"]));

  // The rerun records hub.repo, commits that and pushes it. Nobody is there to say yes, so it stops first.
  const unasked = await runSetup(box, []);
  assertNeedsYes(unasked, list);
  assert.equal(pushedMain(box, remote), byHand, "the origin's main moved without a yes");

  const recorded = await runSetup(box, ["--yes"]);
  assert.equal(recorded.code, 0, `${recorded.stdout}\n${recorded.stderr}`);
  assert.equal(accountListOf(recorded.stdout), list);
  assert.equal(JSON.parse(readFileSync(join(box.hubDir, "hub.config.json"), "utf8")).hub.repo, "ada-gh/winter-build-hub");
  assert.notEqual(pushedMain(box, remote), byHand);
  assert.equal(pushedMain(box, remote), gitOut(box, ["rev-parse", "HEAD"]));

  // The same when the only thing the GitHub step would commit is a .gitignore line it adds itself.
  const gitignore = join(box.hubDir, ".gitignore");
  writeFileSync(gitignore, readFileSync(gitignore, "utf8").split("\n").filter((line) => line !== ".env*.local").join("\n"));
  spawnSync("git", ["-c", "user.name=Ada Example", "-c", "user.email=1+ada@users.noreply.github.com", "commit", "-q", "-am", "Tidy .gitignore"], { cwd: box.hubDir, env: box.env });
  assert.equal(spawnSync("git", ["push", "-q"], { cwd: box.hubDir, env: box.env }).status, 0);
  const tidied = pushedMain(box, remote);
  assert.equal(tidied, gitOut(box, ["rev-parse", "HEAD"]));
  const unaskedAgain = await runSetup(box, []);
  assertNeedsYes(unaskedAgain, list);
  assert.equal(pushedMain(box, remote), tidied, "the origin's main moved without a yes");
});

test("an origin that is not on GitHub is named by its address, without the credentials in it", async () => {
  const box = makeSandbox({ fakes: false, withHubCli: false });
  const first = await runSetup(box, ["--yes", "--timezone", "UTC", "--name", "Winter Build", ...PEOPLE]);
  assert.equal(first.code, 0, first.stderr);
  // The person keeps the hub on a git host of their own (a plain path here), so hub.repo stays empty.
  spawnSync("git", ["remote", "add", "origin", box.bare], { cwd: box.hubDir, env: box.env });
  assert.equal(spawnSync("git", ["push", "-q", "-u", "origin", "main"], { cwd: box.hubDir, env: box.env }).status, 0);
  const before = pushedMain(box);
  const pushLine = (output) => accountListOf(output).split("\n").find((line) => line.includes("pushes this folder to")) ?? "";

  // The line says where the push goes; it never stops after "to".
  const run = await runSetup(box, ["--yes", "--location", "Room 9"]);
  assert.equal(run.code, 0, `${run.stdout}\n${run.stderr}`);
  assert.ok(pushLine(run.stdout).endsWith(`pushes this folder to ${box.bare}`), `the push line was ${JSON.stringify(pushLine(run.stdout))}`);
  assert.notEqual(pushedMain(box), before);
  assert.equal(pushedMain(box), gitOut(box, ["rev-parse", "HEAD"]));

  // A repo on record does not change where git pushes: the line still names the origin's address.
  const recorded = await runSetup(box, ["--yes", "--location", "Room 9", "--repo", "ada-gh/winter-build-hub", "--dry-run"]);
  assert.equal(recorded.code, 0, recorded.stderr);
  assert.equal(pushLine(recorded.stdout), `${GIT_PUSHES}${box.bare}`);

  // A remote can push somewhere else than it fetches from. The line names where the push goes.
  const pushElsewhere = join(box.root, "push-elsewhere.git");
  spawnSync("git", ["remote", "set-url", "--push", "origin", pushElsewhere], { cwd: box.hubDir, env: box.env });
  const pushing = await runSetup(box, ["--yes", "--location", "Room 9", "--repo", "ada-gh/winter-build-hub", "--dry-run"]);
  assert.equal(pushing.code, 0, pushing.stderr);
  assert.equal(pushLine(pushing.stdout), `${GIT_PUSHES}${pushElsewhere}`);
  spawnSync("git", ["config", "--unset", "remote.origin.pushurl"], { cwd: box.hubDir, env: box.env });

  // An address that carries a name and a password: the line shows the address without them. A dry run, so git
  // never contacts that address.
  spawnSync("git", ["remote", "set-url", "origin", "http://deploy-bot:not-a-real-password-0001@127.0.0.1:9/team/hub.git"], { cwd: box.hubDir, env: box.env });
  const dry = await runSetup(box, ["--yes", "--location", "Room 10", "--dry-run"]);
  assert.equal(dry.code, 0, dry.stderr);
  assert.ok(pushLine(dry.stdout).endsWith("pushes this folder to http://127.0.0.1:9/team/hub.git"), `the push line was ${JSON.stringify(pushLine(dry.stdout))}`);
  for (const secret of ["not-a-real-password-0001", "deploy-bot"]) {
    assert.ok(!`${dry.stdout}${dry.stderr}`.includes(secret), `${secret} reached the output`);
  }

  // A query string can carry a token as well, so it is left out with the name and the password. And setup
  // cannot tell which GitHub repo any of these three is, if one at all, so the line starts "Git", not "GitHub".
  spawnSync("git", ["remote", "set-url", "origin", "https://deploy-bot:not-a-real-password-0001@example.com/ada/hub.git?token=not-a-real-token-0002"], { cwd: box.hubDir, env: box.env });
  const queried = await runSetup(box, ["--yes", "--location", "Room 10", "--dry-run"]);
  assert.equal(queried.code, 0, queried.stderr);
  assert.deepEqual(
    [pushLine(run.stdout), pushLine(dry.stdout), pushLine(queried.stdout)],
    [`${GIT_PUSHES}${box.bare}`, `${GIT_PUSHES}http://127.0.0.1:9/team/hub.git`, `${GIT_PUSHES}https://example.com/ada/hub.git`],
  );
  for (const secret of ["not-a-real-token-0002", "not-a-real-password-0001", "deploy-bot"]) {
    assert.ok(!`${queried.stdout}${queried.stderr}`.includes(secret), `${secret} reached the output`);
  }

  // Three more places a secret can sit in an address: one that does not read as a URL at all (its port is no
  // number), the short form with a name and a password in front of the host, and a fragment. In each the
  // secret stays out of the output, and the line still says which host and which path. Dry runs again.
  const shown = [];
  for (const [what, address] of [
    ["a port that is no number", "https://deploy-bot:not-a-real-password-0001@example.com:badport/team/hub.git"],
    ["a fragment", "https://example.com/team/hub.git#not-a-real-token-0002"],
  ]) {
    spawnSync("git", ["remote", "set-url", "origin", address], { cwd: box.hubDir, env: box.env });
    const listed = await runSetup(box, ["--yes", "--location", "Room 10", "--dry-run"]);
    assert.equal(listed.code, 0, `${what}: ${listed.stderr}`);
    const line = pushLine(listed.stdout);
    shown.push({
      what,
      reachedTheOutput: ["not-a-real-token-0002", "not-a-real-password-0001", "not-a-real/pass", "word-0003", "deploy-bot"].filter((secret) => `${listed.stdout}${listed.stderr}`.includes(secret)),
      namesTheHost: line.startsWith(GIT_PUSHES) && line.includes("example.com"),
      endsWithThePath: line.endsWith("team/hub.git"),
    });
  }
  assert.deepEqual(shown, ["a port that is no number", "a fragment"].map((what) => ({ what, reachedTheOutput: [], namesTheHost: true, endsWithThePath: true })));

  // An address that cannot be shown whole without the risk of a secret is not shown in part: the line names the
  // remote instead. A password typed as it is, with a slash and a question mark in it, is such a case, and so is
  // an "@" in a path, where nothing tells a secret from a folder.
  for (const address of [
    "https://deploy-bot:not-a-real/pass?word-0003@example.com/team/hub.git",
    "deploy-bot:not-a-real/pass?word-0003@example.com:team/hub.git",
    "https://example.com/team/hub@v2.git",
    // The short form has no place for a password: git reads "deploy-bot" as the host here. Not shown in part.
    "deploy-bot:not-a-real-password-0001@example.com:team/hub.git",
    "git@example.com:hub@v2.git",
  ]) {
    spawnSync("git", ["remote", "set-url", "origin", address], { cwd: box.hubDir, env: box.env });
    const listed = await runSetup(box, ["--yes", "--location", "Room 10", "--dry-run"]);
    assert.equal(listed.code, 0, `${address}: ${listed.stderr}`);
    assert.equal(pushLine(listed.stdout), `${GIT_PUSHES}origin`, address);
    assert.ok(listed.stdout.includes(`${GIT_PUSHES}origin\n             its address may contain a password, so it is not shown\n`), listed.stdout);
    for (const secret of ["not-a-real/pass", "word-0003", "not-a-real-password-0001", "deploy-bot"]) assert.ok(!`${listed.stdout}${listed.stderr}`.includes(secret), `${secret} reached the output`);
  }

  // On the helper itself: nothing that stands before the last "@" reaches the result, whatever follows it. A
  // password can hold any character, so no shape of what comes after it is trusted.
  const secretParts = ["deploy-bot", "not-a-real-password-0001", "not-a-real-token-0002"];
  const oddForms = [
    "https://deploy-bot:not-a-real-password-0001@bad host/team/hub.git",
    "https://deploy-bot:not-a-real-password-0001@/team/hub.git",
    "https://deploy-bot:not-a-real-password-0001@:443/team/hub.git",
    "https://deploy-bot:not-a-real-password-0001@?x=1",
    "deploy-bot:not-a-real-password-0001@example.com?x=1",
    "//deploy-bot:not-a-real-password-0001@example.com/team/hub.git",
    // Read as a URL, this one has the host "deploy-bot" and the port 8080, and the password is in its path.
    "https://deploy-bot:8080/not-a-real-password-0001@example.com/team/hub.git",
    // A name that starts with a dot or a tilde is no folder: git reads these as the short form.
    ".deploy-bot:not-a-real-password-0001@example.com:team/hub.git",
    "~deploy-bot:not-a-real-password-0001@example.com:team/hub.git",
    // An "@" inside a query string or a fragment, on text that is no URL.
    "https://example.com:badport/team/hub.git?email=deploy-bot@corp.example&token=not-a-real-token-0002",
    "git@example.com:team/hub.git#a@not-a-real-token-0002",
  ];
  assert.deepEqual(
    oddForms.map((form) => ({ form, shown: setupPure.addressWithoutCredentials(form) })).filter(({ shown }) => secretParts.some((part) => shown.includes(part))),
    [],
  );
  // And the ordinary ones come out as before.
  assert.deepEqual(
    ["git@github.com:ada/hub.git", "https://github.com/ada/hub.git", "ssh://git@example.com:22/team/hub.git", "https://deploy-bot:not-a-real-password-0001@example.com/team/hub.git?x=1#y"].map((address) => setupPure.addressWithoutCredentials(address)),
    ["github.com:ada/hub.git", "https://github.com/ada/hub.git", "ssh://example.com:22/team/hub.git", "https://example.com/team/hub.git"],
  );

  // No half addresses: where what stands before an "@" could be a secret or could be part of the path, the
  // helper shows nothing, and the list names the remote.
  assert.deepEqual(
    [
      "https://example.com/team/hub@v2.git",
      "example.com:team/with@sign/hub.git",
      "https://deploy-bot:8080/not-a-real-password-0001@example.com/team/hub.git",
      "https://deploy-bot:not-a-real/pass?word-0003@example.com/team/hub.git",
      "git@example.com:hub@v2.git",
      "deploy-bot:not-a-real-password-0001@example.com:team/hub.git",
    ].map((address) => setupPure.addressWithoutCredentials(address)),
    ["", "", "", "", "", ""],
  );

  // A folder on this machine holds no credentials, whatever stands in its name: the path is shown whole.
  const pathWithAnAt = join(box.root, "team@work", "hub.git");
  spawnSync("git", ["remote", "set-url", "origin", pathWithAnAt], { cwd: box.hubDir, env: box.env });
  const local = await runSetup(box, ["--yes", "--location", "Room 10", "--dry-run"]);
  assert.equal(local.code, 0, local.stderr);
  assert.ok(pushLine(local.stdout).endsWith(`pushes this folder to ${pathWithAnAt}`), `the push line was ${JSON.stringify(pushLine(local.stdout))}`);
});

// Stands in for ssh, so an origin under an SSH host name stays on this machine: whatever host git names, it
// runs the git command it was handed (upload-pack or receive-pack) on the folders under FAKE_SSH_ROOT.
const FAKE_SSH = ["#!/bin/sh", "for last; do :; done", 'cd "$FAKE_SSH_ROOT" && eval "exec git ${last#git-}"', ""].join("\n");

test("when setup cannot tell which GitHub repo origin is, it pushes there and does nothing else, and says how to name the repo", async () => {
  const box = makeSandbox();
  // The hub is on GitHub under an SSH host name of the person's own, so origin does not read github.com/owner/name.
  const address = "git@github.com-work:ada/hub.git";
  const served = join(box.root, "ssh", "ada", "hub.git");
  mkdirSync(dirname(served), { recursive: true });
  spawnSync("git", ["init", "-q", "--bare", "-b", "main", served]);
  writeFileSync(join(box.root, "bin", "ssh"), FAKE_SSH);
  chmodSync(join(box.root, "bin", "ssh"), 0o755);
  box.env.FAKE_SSH_ROOT = join(box.root, "ssh");
  // This hub gets no board here. Should a run deploy one anyway, the stand-in deploy fails, so nothing goes looking for it.
  box.env.FAKE_DEPLOY_MODE = "fail";
  const first = await runSetup(box, ["--yes", "--timezone", "UTC", "--name", "Winter Build", ...PEOPLE, "--skip-github", "--skip-vercel"]);
  assert.equal(first.code, 0, first.stderr);
  pushByHand(box, address);
  assert.equal(pushedMain(box, served), gitOut(box, ["rev-parse", "HEAD"]));
  // gh and vercel are logged in, and two teammates have GitHub names. Something to push: a commit made by hand.
  const commitByHand = () => spawnSync("git", ["-c", "user.name=Ada Example", "-c", "user.email=1+ada@users.noreply.github.com", "commit", "-q", "--allow-empty", "-m", "A note"], { cwd: box.hubDir, env: box.env });
  commitByHand();
  const callsBefore = calls(box).length;

  // The list has one line, for the push, and under it the two lines that say why there is nothing else and
  // what to do about it. The address keeps its host and path; a user name in front of them is not needed.
  const assertOnlyThePush = (output) => {
    const listed = accountListOf(output).split("\n").slice(1);
    assert.equal(listed.length, 1, `the list was:\n${listed.join("\n")}`);
    assert.ok(listed[0].startsWith(GIT_PUSHES) && listed[0].endsWith("github.com-work:ada/hub.git"), `the push line was ${JSON.stringify(listed[0])}`);
    assert.deepEqual(underTheList(output, 2), NO_REPO_KNOWN);
  };
  // After the push the run goes on to its end: the board and the token wait for the repo, the token step asks
  // nothing, and the last step says what the team still needs, with no address of a repo or a board that is not there.
  const assertTheRestWaits = (run) => {
    assert.equal(run.code, 0, `${run.stdout}\n${run.stderr}`);
    assert.ok(!run.stderr.includes("was not on the list"), run.stderr);
    assert.deepEqual([7, 8, 9].map((step) => stepLines(run.stdout, step)), [[NEEDS_THE_REPO], [NEEDS_THE_REPO], [NOT_YET]]);
    assert.deepEqual(accountCalls(calls(box).slice(callsBefore)), []);
  };

  // The plan says the same: the push, the two lines, and a board step that waits for the repo.
  const dry = await runSetup(box, ["--yes", "--dry-run"]);
  assert.equal(dry.code, 0, dry.stderr);
  assertOnlyThePush(dry.stdout);
  const boardStep = dry.stdout.split("\n").find((line) => line.includes("Board on Vercel")) ?? "";
  assert.ok(boardStep.includes("needs the GitHub repo first"), `the plan's board step was ${JSON.stringify(boardStep)}`);

  // A typed yes: the two lines come before the question, and the yes is a yes to the push, so the push happens.
  let pushedBefore = pushedMain(box, served);
  const typed = await runSetup(box, [], {}, "y\n");
  assertOnlyThePush(typed.stdout);
  assert.ok((underTheList(typed.stdout, 3)[2] ?? "").startsWith(`  ${QUESTION}`), typed.stdout);
  assert.equal(typed.stdout.split(QUESTION).length - 1, 1, "the question was asked more than once");
  assertTheRestWaits(typed);
  assert.notEqual(pushedMain(box, served), pushedBefore);
  assert.equal(pushedMain(box, served), gitOut(box, ["rev-parse", "HEAD"]));

  // The same with --yes.
  commitByHand();
  pushedBefore = pushedMain(box, served);
  const run = await runSetup(box, ["--yes"]);
  assertOnlyThePush(run.stdout);
  assertTheRestWaits(run);
  assert.notEqual(pushedMain(box, served), pushedBefore);
  assert.equal(pushedMain(box, served), gitOut(box, ["rev-parse", "HEAD"]));

  // With nothing to push there is no list and no question. The two lines stand where the list would, before
  // the first step that leaves this folder, and the run goes on as above. The plan shows them as well.
  const quiet = await runSetup(box, []);
  assert.ok(!quiet.stdout.includes(LIST_HEADING) && !quiet.stdout.includes(QUESTION), quiet.stdout);
  const twoLines = quiet.stdout.indexOf(NO_REPO_KNOWN.join("\n"));
  assert.ok(quiet.stdout.indexOf("[5/9]") < twoLines && twoLines < quiet.stdout.indexOf("[6/9]"), quiet.stdout);
  assertTheRestWaits(quiet);
  const quietDry = await runSetup(box, ["--yes", "--dry-run"]);
  assert.equal(quietDry.code, 0, quietDry.stderr);
  assert.ok(!quietDry.stdout.includes(LIST_HEADING) && quietDry.stdout.includes(NO_REPO_KNOWN.join("\n")), quietDry.stdout);

  // Told which repo it is, setup treats the hub like any other on GitHub, and leaves origin as it is. The push
  // line still names where git pushes, which is the origin's address; the invites go to the repo that was named.
  const named = await runSetup(box, ["--yes", "--repo", "ada/hub", "--skip-vercel"]);
  assert.equal(named.code, 0, `${named.stdout}\n${named.stderr}`);
  assert.equal(accountListOf(named.stdout), accountList("Git      pushes this folder to github.com-work:ada/hub.git", "GitHub   invites grace-gh, linus-gh (GitHub emails them)"));
  assert.ok(!named.stdout.includes(NO_REPO_KNOWN[0]), named.stdout);
  assert.deepEqual(accountCalls(calls(box).slice(callsBefore)).map((call) => call.args.slice(0, 4).join(" ")), [
    "api -X PUT repos/ada/hub/collaborators/grace-gh",
    "api -X PUT repos/ada/hub/collaborators/linus-gh",
  ]);
  assert.equal(gitOut(box, ["remote", "get-url", "origin"]), address);
  assert.equal(pushedMain(box, served), gitOut(box, ["rev-parse", "HEAD"]));
});

test("a folder that still names an old repo: the list names everyone the new repo will invite", async () => {
  const box = makeSandbox();
  // hub.config.json came along from an earlier event and there is no .git, so this run creates a new repo.
  const configPath = join(box.hubDir, "hub.config.json");
  const config = JSON.parse(readFileSync(configPath, "utf8"));
  config.hub.repo = "ada-gh/old-hub";
  writeFileSync(configPath, asFile(config));
  // On the old repo both teammates still have a pending invite; every other gh call goes to the usual fake.
  const wrapBin = join(box.root, "wrap-bin");
  mkdirSync(wrapBin);
  writeFileSync(join(wrapBin, "gh"), `#!/bin/sh\nif [ "$1" = api ] && [ "$2" = repos/ada-gh/old-hub/invitations ]; then cat >/dev/null; printf 'grace-gh\\nlinus-gh\\n'; exit 0; fi\nexec "${join(box.root, "bin", "gh")}" "$@"\n`);
  chmodSync(join(wrapBin, "gh"), 0o755);
  const run = await runSetup(box, [...FULL_ARGS, "--skip-vercel"], { PATH: `${wrapBin}:${box.env.PATH}` });
  assert.equal(run.code, 0, `${run.stdout}\n${run.stderr}`);
  const invited = calls(box).filter((call) => call.args.includes("PUT")).map((call) => call.args[3]);
  assert.deepEqual(invited, ["repos/ada-gh/sample-hackathon-hub/collaborators/grace-gh", "repos/ada-gh/sample-hackathon-hub/collaborators/linus-gh"]);
  // Everyone who was invited was on the list first.
  assert.equal(accountListOf(run.stdout), accountList(
    "GitHub   creates the private repo ada-gh/sample-hackathon-hub and pushes this folder to it",
    "         invites grace-gh, linus-gh (GitHub emails them)",
  ));
});

test("someone the list did not name is not invited, also when a lookup fails between the list and the run", async () => {
  const box = makeSandbox();
  box.bare = githubLikeRemote(box, "ada-gh", "sample-hackathon-hub");
  box.env.FAKE_BARE = box.bare;
  assert.equal((await runSetup(box, [...FULL_ARGS, "--skip-vercel"])).code, 0);
  const from = calls(box).length;
  // While the list is made GitHub still says who is invited, so nobody is left to invite. Then the lookup fails,
  // and everyone looks uninvited. The list named nobody, so nobody is invited, and the run goes on.
  const run = await runSetup(box, ["--yes", "--name", "Sample Hackathon", "--location", "Room 12", "--skip-vercel"], { FAKE_INVITATIONS_ANSWERS: "1" });
  assert.equal(run.code, 0, `${run.stdout}\n${run.stderr}`);
  assert.equal(accountListOf(run.stdout), accountList("GitHub   pushes this folder to ada-gh/sample-hackathon-hub"));
  assert.deepEqual(accountCalls(calls(box).slice(from)).map((call) => call.args.slice(0, 3).join(" ")).filter((call) => call.startsWith("api -X PUT")), []);
  for (const login of ["grace-gh", "linus-gh"]) assert.ok(run.stdout.includes(`  ${login}: setup could not tell if they are invited, so it sent nothing. Run ./hub setup again.`), run.stdout);
  // They may be invited already, or the next run invites them: the team's message keeps the step that says to accept.
  assert.match(run.stdout, /Accept the GitHub invite to ada-gh\/sample-hackathon-hub/, run.stdout);
});

test("for the same flags on the same folder, the dry run lists what the real run lists", async () => {
  const box = makeSandbox();
  // The origin stands in for a repo on GitHub, so its address reads like one.
  box.bare = githubLikeRemote(box, "ada-gh", "sample-hackathon-hub");
  box.env.FAKE_BARE = box.bare;
  const compared = [];
  for (const [what, flags] of [
    ["a first run", [...FULL_ARGS, "--skip-vercel"]],
    ["a late teammate", ["--yes", "--person", "name=Alan Example;github=alan-gh", "--skip-vercel"]],
    // --name again, because with --yes an event still called by the sample's name has to be named on purpose.
    ["a changed event detail", ["--yes", "--name", "Sample Hackathon", "--location", "Room 12", "--skip-vercel"]],
  ]) {
    // The dry run first: it changes nothing, so the real run starts from the same folder.
    const dry = await runSetup(box, [...flags, "--dry-run"]);
    assert.equal(dry.code, 0, `${what}: ${dry.stderr}`);
    const real = await runSetup(box, flags);
    assert.equal(real.code, 0, `${what}: ${real.stdout}\n${real.stderr}`);
    compared.push({ what, dryRun: accountListOf(dry.stdout), realRun: accountListOf(real.stdout) });
  }
  assert.deepEqual(compared.map(({ what, realRun }) => [what, realRun]), [
    ["a first run", accountList("GitHub   creates the private repo ada-gh/sample-hackathon-hub and pushes this folder to it", "         invites grace-gh, linus-gh (GitHub emails them)")],
    ["a late teammate", accountList("GitHub   pushes this folder to ada-gh/sample-hackathon-hub", "         invites alan-gh (GitHub emails them)")],
    ["a changed event detail", accountList("GitHub   pushes this folder to ada-gh/sample-hackathon-hub")],
  ]);
  assert.deepEqual(compared.map(({ what, dryRun }) => [what, dryRun]), compared.map(({ what, realRun }) => [what, realRun]));
});

// Which of the stand-in tools are on PATH for the next run.
function setTools(box, present) {
  for (const tool of ["gh", "vercel"]) {
    const path = join(box.root, "bin", tool);
    rmSync(path, { force: true });
    if (!present.includes(tool)) continue;
    writeFileSync(path, FAKE_TOOL);
    chmodSync(path, 0o755);
  }
}

// The rule under the cases above, walked over a table of hubs: what a --yes run does in the accounts and what
// its list says are the same things, and its dry run shows that same list. What the run did is read from the
// stand-in gh and vercel, which record every call that changes something, and from origin's main, which moves
// when the folder is pushed.
test("whatever a run does in an account is on its list and in its dry run, and nothing listed is left undone", async () => {
  const exported = { HUB_TOKEN: "github_pat_ONE_example_value_0001" };
  const tokenLine = "Vercel   saves the GitHub token from HUB_TOKEN on sample-hackathon-hub and deploys again\n             the board can then read and write ada-gh/sample-hackathon-hub";
  const both = ["gh", "vercel"];
  // earlier: a run made first, with these tools on PATH (FULL_ARGS plus its flags). byHand: the person then
  // makes the repo by hand. tools and flags: the run that is judged (FULL_ARGS unless flags are given).
  // token: HUB_TOKEN is exported for "both" runs or only "now", for the judged one. list: the whole list, where
  // a case above does not already pin it.
  // What a run that broke off, or a hand, can leave in the folder. prepare: changes made after the earlier run.
  const editState = (box, change) => {
    const file = join(box.hubDir, ".hub-setup.local.json");
    const state = JSON.parse(readFileSync(file, "utf8"));
    change(state);
    writeFileSync(file, JSON.stringify(state));
  };
  // The key the earlier run put on Vercel, written where a key waits until its link has been shown.
  const keyWaits = (box) => writeFileSync(join(box.hubDir, ".hub-owner.local"), `HUB_KEY=${envAdds(calls(box), "HUB_KEY").at(-1).stdin}\n`);
  const rows = [
    { what: "a first run", tools: both },
    { what: "a first run, the token exported", tools: both, token: "now" },
    { what: "a first run without vercel, the token exported", tools: ["gh"], token: "now" },
    { what: "a first run without gh, the token exported", tools: ["vercel"], token: "now" },
    { what: "a first run with neither tool", tools: [], list: "" },
    { what: "a rerun that changes nothing", earlier: { tools: both }, tools: both, list: "" },
    { what: "that rerun, the token exported since", earlier: { tools: both }, tools: both, token: "now", list: accountList(tokenLine) },
    { what: "that rerun, the token exported both times", earlier: { tools: both }, tools: both, token: "both", list: "" },
    { what: "that rerun with --skip-tokens, the token exported since", earlier: { tools: both }, tools: both, flags: [...FULL_ARGS, "--skip-tokens"], token: "now", list: "" },
    { what: "by hand first, the repo made by hand, then both tools", earlier: { tools: [] }, byHand: true, tools: both, token: "now" },
    { what: "the board first, the repo made by hand, then gh", earlier: { tools: ["vercel"] }, byHand: true, tools: both },
    { what: "the board first, then gh", earlier: { tools: ["vercel"] }, tools: both, token: "now" },
    { what: "the repo first, then vercel", earlier: { tools: ["gh"] }, tools: both },
    { what: "--tokens with no board yet", earlier: { tools: both, flags: ["--skip-vercel"] }, tools: both, flags: ["--tokens", "--yes"], token: "now", list: "" },
    {
      what: "--tokens with no board yet and an existing Vercel project, named on purpose",
      earlier: { tools: both, flags: ["--skip-vercel"] }, existingProject: "last-years-hub",
      tools: both, flags: ["--tokens", "--yes", "--vercel-project", "last-years-hub"], token: "now", list: "",
    },
    { what: "--tokens --deploy on a finished hub", earlier: { tools: both }, tools: both, flags: ["--tokens", "--deploy", "--yes"], token: "now" },
    { what: "--tokens, the repo made by hand and not recorded yet", earlier: { tools: ["vercel"] }, byHand: true, tools: both, flags: ["--tokens", "--yes"], token: "now", list: "" },
    {
      what: "a key that waits in the owner file, the old one still on Vercel, no board address on record",
      earlier: { tools: both }, tools: both,
      prepare: (box) => { keyWaits(box); editState(box, (state) => { delete state.pendingKeySet; delete state.boardUrl; }); },
    },
    {
      what: "a key that is on Vercel already and waits for its deploy",
      earlier: { tools: both }, tools: both,
      prepare: (box) => { keyWaits(box); editState(box, (state) => { state.pendingKeySet = true; }); },
      list: accountList("Vercel   deploys sample-hackathon-hub again with its new key", "         everyone has to open the new unlock link"),
    },
    {
      what: "a folder linked by hand, with another project name on record",
      earlier: { tools: both }, tools: both, flags: ["--deploy", "--yes"],
      prepare: (box) => {
        editState(box, (state) => { state.vercelProject = "a-name-on-record"; });
        writeFileSync(join(box.hubDir, ".vercel", "project.json"), JSON.stringify({ projectName: "sample-hackathon-hub" }));
      },
      list: accountList("Vercel   deploys sample-hackathon-hub again"),
    },
    {
      what: "a folder linked by hand, with no project name on record anywhere",
      earlier: { tools: both }, tools: both, flags: ["--deploy", "--yes", "--vercel-project", "a-name-from-the-flag"],
      prepare: (box) => {
        editState(box, (state) => { delete state.vercelProject; });
        writeFileSync(join(box.hubDir, ".vercel", "project.json"), JSON.stringify({ projectId: "prj_linked_by_hand" }));
      },
      list: accountList("Vercel   deploys this folder's project again"),
    },
    {
      what: "a finished hub whose folder lost its link to the project",
      earlier: { tools: both }, tools: both,
      prepare: (box) => rmSync(join(box.hubDir, ".vercel"), { recursive: true }),
      list: accountList(
        "Vercel   deploys to your existing project sample-hackathon-hub in tester-team and sets a new key",
        "         this replaces what that project shows now",
        "         everyone has to open the new unlock link",
      ),
    },
  ];

  const judge = async (row) => {
    const box = makeSandbox();
    const board = await startBoard(box);
    try {
      const remote = githubLikeRemote(box, "ada-gh", "sample-hackathon-hub");
      box.env.FAKE_BARE = remote;
      if (row.existingProject) writeFileSync(box.env.FAKE_STATE, JSON.stringify({ projects: [row.existingProject] }));
      if (row.earlier) {
        setTools(box, row.earlier.tools);
        const earlier = await runSetup(box, [...FULL_ARGS, ...(row.earlier.flags ?? [])], row.token === "both" ? exported : {});
        if (earlier.code !== 0) return [{ row: row.what, differences: [`the earlier run ended with exit code ${earlier.code}`], said: earlier.stderr }];
        if (row.byHand) pushByHand(box, remote);
        if (row.prepare) row.prepare(box);
      }
      setTools(box, row.tools);
      const flags = row.flags ?? FULL_ARGS;
      const env = row.token ? exported : {};
      // The dry run first: it changes nothing, so the run after it starts from the same hub.
      const dry = await runSetup(box, [...flags, "--dry-run"], env);
      const callsBefore = calls(box).length;
      const mainBefore = pushedMain(box, remote);
      const run = await runSetup(box, flags, env);
      const did = accountCalls(calls(box).slice(callsBefore)).map((call) => `${call.tool} ${call.args.slice(0, 4).join(" ")}`);
      const list = accountListOf(run.stdout).split("\n").slice(1).map((line) => line.slice(4));
      const says = (pattern) => list.some((line) => pattern.test(line));
      const done = (pattern) => did.some((call) => pattern.test(call));
      const invitesListed = (list.map((line) => /invites (.+) \(GitHub emails them\)$/.exec(line)?.[1]).find(Boolean) ?? "").split(", ").filter(Boolean).sort();
      const invitesSent = did.map((call) => /^gh api -X PUT repos\/\S+\/collaborators\/(\S+)/.exec(call)?.[1]).filter(Boolean).sort();
      // HUB_REPO has no words of its own on the list: the deploy that follows it stands for both.
      const pairs = [
        ["creates the repo", says(/creates the private repo /), done(/^gh repo create /)],
        ["pushes this folder", says(/pushes this folder to /), pushedMain(box, remote) !== mainBefore],
        ["creates the Vercel project", says(/^Vercel   creates the project /), done(/^vercel project create /)],
        ["takes over an existing Vercel project", says(/your existing project /), done(/^vercel link /) && !done(/^vercel project create /)],
        ["sets the key", says(/\bsets (?:the|its|a new) key\b/), done(/^vercel env add HUB_KEY /)],
        ["deploys", says(/^Vercel .*\bdeploys\b/), done(/^vercel deploy /)],
        ["saves the token", says(/saves the GitHub tokens? from /), done(/^vercel env add HUB_(READ|WRITE)_TOKEN /)],
      ];
      const differences = [];
      // Every deploy the run makes is on the list, and every one on the list is made.
      const deploysListed = list.filter((line) => /^Vercel .*\bdeploys\b/.test(line)).length;
      const deploysMade = did.filter((call) => /^vercel deploy /.test(call)).length;
      if (deploysListed !== deploysMade) differences.push(`the list names ${deploysListed} deploys and the run made ${deploysMade}`);
      if (run.code !== 0) differences.push(`ended with exit code ${run.code}: ${run.stderr.trim().split("\n")[0]}`);
      for (const [what, listed, happened] of pairs) {
        if (happened && !listed) differences.push(`${what}: done, and not on the list`);
        if (listed && !happened) differences.push(`${what}: on the list, and not done`);
      }
      if (invitesListed.join() !== invitesSent.join()) differences.push(`invites: the list names [${invitesListed.join(", ")}], the run invited [${invitesSent.join(", ")}]`);
      if (row.list !== undefined && accountListOf(run.stdout) !== row.list) differences.push("the list is not the one this row names");
      const dryList = accountListOf(dry.stdout).split("\n").slice(1).map((line) => line.slice(4));
      if (dryList.join("\n") !== list.join("\n")) differences.push(`the dry run lists something else: ${JSON.stringify(dryList)}`);
      return differences.length ? [{ row: row.what, differences, list, did }] : [];
    } finally {
      await board.close();
      rmSync(box.root, { recursive: true, force: true });
    }
  };

  // Four hubs at a time. Each has its own folder, its own stand-in tools and its own board.
  const found = [];
  let next = 0;
  await Promise.all(Array.from({ length: 4 }, async () => {
    while (next < rows.length) {
      const at = next;
      next += 1;
      found[at] = await judge(rows[at]);
    }
  }));
  assert.deepEqual(found.flat(), []);
});

test("when gh is logged in after the board went live, one yes covers the repo, HUB_REPO and the redeploy", async (t) => {
  const box = makeSandbox();
  const board = await startBoard(box);
  t.after(board.close);
  // The first run has vercel and no gh: the board goes live and the repo is left by hand.
  const gh = join(box.root, "bin", "gh");
  const fakeGh = readFileSync(gh, "utf8");
  rmSync(gh);
  const first = await runSetup(box, FULL_ARGS);
  assert.equal(first.code, 0, `${first.stdout}\n${first.stderr}`);
  assert.match(first.stdout, /Create a PRIVATE repo named sample-hackathon-hub/);
  assert.match(first.stdout, /Board check passed/);

  // Then gh is installed and logged in, and setup is run again, as its own output advises. The run that creates
  // the repo also puts HUB_REPO on the board and deploys again, so the list has that line too.
  writeFileSync(gh, fakeGh);
  chmodSync(gh, 0o755);
  const list = accountList(
    "GitHub   creates the private repo ada-gh/sample-hackathon-hub and pushes this folder to it",
    "         invites grace-gh, linus-gh (GitHub emails them)",
    "Vercel   deploys sample-hackathon-hub again",
  );
  const callsBefore = calls(box).length;
  const unasked = await runSetup(box, ["--skip-tokens"]);
  assertNeedsYes(unasked, list);
  assert.deepEqual(accountCalls(calls(box).slice(callsBefore)), []);

  // One yes, one run: nothing is refused halfway and nothing is left for a third run.
  const run = await runSetup(box, ["--skip-tokens"], {}, "y\n");
  assert.equal(run.code, 0, `${run.stdout}\n${run.stderr}`);
  assert.ok(run.stdout.includes(`${list}\n\n  ${QUESTION}`), run.stdout);
  assert.equal(run.stdout.split(QUESTION).length - 1, 1, "the question was asked more than once");
  assert.ok(!run.stderr.includes("was not on the list"), run.stderr);
  assert.deepEqual(accountCalls(calls(box).slice(callsBefore)).map((call) => call.args.slice(0, 3).join(" ")), [
    "repo create ada-gh/sample-hackathon-hub",
    "api -X PUT",
    "api -X PUT",
    "env add HUB_REPO",
    "deploy --prod --yes",
  ]);
  assert.equal(envAdds(calls(box), "HUB_REPO").at(-1).stdin, "ada-gh/sample-hackathon-hub");
  assert.match(run.stdout, /Board check passed/);

  // The same in a folder carried over to a new event: the config and the board still name the old repo, there
  // is no .git, and this run creates a new repo. HUB_REPO changes with it, so the redeploy is on the list.
  rmSync(join(box.hubDir, ".git"), { recursive: true });
  const nextRemote = join(box.root, "next.git");
  spawnSync("git", ["init", "-q", "--bare", "-b", "main", nextRemote]);
  const carriedOver = await runSetup(box, [...FULL_ARGS, "--repo-name", "next-hub"], { FAKE_BARE: nextRemote });
  assert.equal(carriedOver.code, 0, `${carriedOver.stdout}\n${carriedOver.stderr}`);
  assert.equal(accountListOf(carriedOver.stdout), accountList(
    "GitHub   creates the private repo ada-gh/next-hub and pushes this folder to it",
    "         invites grace-gh, linus-gh (GitHub emails them)",
    "Vercel   deploys sample-hackathon-hub again",
  ));
  assert.equal(envAdds(calls(box), "HUB_REPO").at(-1).stdin, "ada-gh/next-hub");
  assert.equal(pushedMain(box, nextRemote), gitOut(box, ["rev-parse", "HEAD"]));
});

test("a rerun with nothing to push goes on when origin cannot be reached", async () => {
  const box = makeSandbox();
  const args = [...FULL_ARGS, "--skip-vercel"];
  assert.equal((await runSetup(box, args)).code, 0);
  const callsBefore = calls(box).length;
  // The remote is gone. To git fetch, a laptop that is offline looks the same.
  rmSync(box.bare, { recursive: true });
  const rerun = await runSetup(box, args);
  const said = `${rerun.stdout}\n${rerun.stderr}`;
  assert.ok(!said.includes("fault in setup"), `an origin that cannot be reached was reported as a fault in setup:\n${said}`);
  assert.equal(rerun.code, 0, said);
  // Nothing changed, so nothing was listed and nothing is pushed. Setup says the push did not get through, in
  // the words it already has for that, and does the steps that are left.
  assert.equal(accountListOf(said), "");
  assert.match(rerun.stdout, /Push failed: .+ Run: git pull --rebase && git push, then setup again\./);
  assert.ok(rerun.stdout.includes("[9/9]"), "the steps after the GitHub step did not run");
  assert.deepEqual(accountCalls(calls(box).slice(callsBefore)), []);
});

test("--deploy on a hub not set up yet runs every step instead of putting the sample hub on Vercel", async (t) => {
  const box = makeSandbox();
  const board = await startBoard(box);
  t.after(board.close);
  // A sample event with --deploy still stops, as without it.
  const sample = await runSetup(box, ["--yes", "--deploy", "--timezone", "UTC", ...PEOPLE]);
  assert.equal(sample.code, 1, sample.stdout);
  assert.match(sample.stderr, /still names the sample event/);
  assert.deepEqual(mutatingCalls(calls(box)), []);

  const plan = await runSetup(box, [...FULL_ARGS, "--deploy", "--dry-run"]);
  assert.match(plan.stdout, /Git and GitHub\s+todo\s+git init, commit, create private repo/);

  const first = await runSetup(box, [...FULL_ARGS, "--deploy"]);
  assert.equal(first.code, 0, `${first.stdout}\n${first.stderr}`);
  const order = mutatingCalls(calls(box)).map((call) => `${call.tool} ${call.args.slice(0, 2).join(" ")}`);
  assert.ok(order.includes("gh repo create"), order.join("\n"));
  assert.equal(order.filter((line) => line.startsWith("vercel deploy")).length, 1);
  assert.equal(JSON.parse(readFileSync(join(box.hubDir, "hub.config.json"), "utf8")).hub.repo, "ada-gh/sample-hackathon-hub");
  assert.match(first.stdout, /Board check passed/);

  // Once the hub is set up, --deploy alone redeploys, and the dry run says the other steps are skipped.
  const dry = await runSetup(box, ["--deploy", "--dry-run"]);
  assert.match(dry.stdout, /Git and GitHub\s+skip\s+--deploy on a finished hub only redeploys the board/);
  assert.match(dry.stdout, /Board on Vercel\s+todo\s+deploy, save the unlock link in \.hub-owner\.local, and check it from outside/);

  // With the setup flags again, every step runs (and changes nothing), and the board is redeployed once.
  const callsBefore = calls(box).length;
  const again = await runSetup(box, [...FULL_ARGS, "--deploy"]);
  assert.equal(again.code, 0, again.stderr);
  assert.match(again.stdout, /team\.json already says this/);
  assert.match(again.stdout, /main is pushed; origin has every commit/);
  assert.deepEqual(mutatingCalls(calls(box).slice(callsBefore)).map((call) => call.args[0]), ["deploy"]);
});

test("a failed deploy after the key is made keeps the key, and the rerun shows its link", async (t) => {
  const box = makeSandbox();
  const board = await startBoard(box);
  t.after(board.close);
  const printing = [...FULL_ARGS.filter((arg) => arg !== "--save-link"), "--print-link"];
  const failed = await runSetup(box, printing, { FAKE_DEPLOY_MODE: "fail" });
  assert.equal(failed.code, 1);
  assert.match(failed.stderr, /vercel deploy failed: Build failed: the fake was told to fail/);
  assert.match(failed.stderr, /new unlock key is kept in \.hub-owner\.local/);
  const key = envAdds(calls(box), "HUB_KEY")[0].stdin;
  assert.ok(!failed.stdout.includes(key) && !failed.stderr.includes(key));
  assert.match(readFileSync(join(box.hubDir, ".hub-owner.local"), "utf8"), new RegExp(`^HUB_KEY=${key}$`, "m"));

  const callsBefore = calls(box).length;
  const rerun = await runSetup(box, printing);
  assert.equal(rerun.code, 0, rerun.stderr);
  assert.ok(rerun.stdout.includes(`${board.url}/unlock?key=${key}`), "the rerun shows the kept key's link");
  assert.match(rerun.stdout, /Board check passed/);
  assert.deepEqual(envAdds(calls(box).slice(callsBefore), "HUB_KEY"), [], "the key is not replaced");
  assert.ok(!existsSync(join(box.hubDir, ".hub-owner.local")), "without --save-link nothing is left on disk");
  assert.doesNotMatch(rerun.stdout, /earlier run/);
});

test("a failed key write is retried with the same key on the next run", async (t) => {
  const box = makeSandbox();
  const board = await startBoard(box);
  t.after(board.close);
  writeFileSync(box.env.FAKE_STATE, JSON.stringify({}));
  // A vercel that refuses env add: the run stops right after the key is made.
  const brokenBin = join(box.root, "broken-bin");
  mkdirSync(brokenBin);
  writeFileSync(join(brokenBin, "vercel"), `#!/bin/sh\nif [ "$1" = env ] && [ "$2" = add ]; then cat >/dev/null; echo '{"status":"error","message":"env add refused"}'; exit 1; fi\nexec "${join(box.root, "bin", "vercel")}" "$@"\n`);
  chmodSync(join(brokenBin, "vercel"), 0o755);
  const failed = await runSetup(box, FULL_ARGS, { PATH: `${brokenBin}:${box.env.PATH}` });
  assert.equal(failed.code, 1);
  assert.match(failed.stderr, /vercel env add HUB_KEY failed: env add refused/);
  const kept = /^HUB_KEY=(\S+)$/m.exec(readFileSync(join(box.hubDir, ".hub-owner.local"), "utf8"))[1];
  const rerun = await runSetup(box, FULL_ARGS);
  assert.equal(rerun.code, 0, rerun.stderr);
  assert.equal(envAdds(calls(box), "HUB_KEY").at(-1).stdin, kept);
  assert.ok(!rerun.stdout.includes(kept));
  assert.ok(readFileSync(join(box.hubDir, ".hub-owner.local"), "utf8").includes(`/unlock?key=${kept}`));

  // The same failure on --new-key, now that the board is live: the new key is kept for the next run.
  const refused = await runSetup(box, ["--deploy", "--new-key"], { PATH: `${brokenBin}:${box.env.PATH}` }, "y\n");
  assert.equal(refused.code, 1, `${refused.stdout}\n${refused.stderr}`);
  assert.match(refused.stderr, /vercel env add HUB_KEY failed: env add refused/);
  const pending = /^HUB_KEY=(\S+)$/m.exec(readFileSync(join(box.hubDir, ".hub-owner.local"), "utf8"))[1];
  assert.notEqual(pending, kept);
  // Setting that key on the next run locks everyone out of the old link, so the run lists it and waits for a yes.
  const newKeyList = accountList("Vercel   sets a new key on sample-hackathon-hub and deploys again", "         everyone has to open the new unlock link");
  const callsBefore = calls(box).length;
  const unasked = await runSetup(box, ["--skip-tokens"]);
  assertNeedsYes(unasked, newKeyList);
  assert.deepEqual(accountCalls(calls(box).slice(callsBefore)), [], "the kept key reached Vercel without a yes");
  const finished = await runSetup(box, ["--skip-tokens"], {}, "y\n");
  assert.equal(finished.code, 0, `${finished.stdout}\n${finished.stderr}`);
  assert.ok(finished.stdout.includes(`${newKeyList}\n\n  ${QUESTION}`), finished.stdout);
  assert.deepEqual(accountCalls(calls(box).slice(callsBefore)).map((call) => call.args.slice(0, 3).join(" ")), ["env add HUB_KEY", "deploy --prod --yes"]);
  assert.equal(envAdds(calls(box), "HUB_KEY").at(-1).stdin, pending);
  assert.match(finished.stdout, /Board check passed/);

  // The same refusal once more, so another new key waits. A --tokens run now must not put the board out again
  // under the key that is to be replaced: the token waits for the new key, or the kept key is set first.
  const refusedAgain = await runSetup(box, ["--deploy", "--new-key"], { PATH: `${brokenBin}:${box.env.PATH}` }, "y\n");
  assert.equal(refusedAgain.code, 1, `${refusedAgain.stdout}\n${refusedAgain.stderr}`);
  const waiting = /^HUB_KEY=(\S+)$/m.exec(readFileSync(join(box.hubDir, ".hub-owner.local"), "utf8"))[1];
  assert.notEqual(waiting, pending);
  const tokensFrom = calls(box).length;
  const tokens = await runSetup(box, ["--tokens", "--yes"], { HUB_TOKEN: "github_pat_ONE_example_value_0001" });
  const duringTokens = accountCalls(calls(box).slice(tokensFrom)).map((call) => call.args.slice(0, 3).join(" "));
  const keyAt = duringTokens.indexOf("env add HUB_KEY");
  const deployAt = duringTokens.indexOf("deploy --prod --yes");
  assert.ok(deployAt < 0 || (keyAt >= 0 && keyAt < deployAt), `a --tokens run deployed the board while its new key was still waiting: ${JSON.stringify(duringTokens)}\n${tokens.stdout}\n${tokens.stderr}`);
  if (keyAt >= 0) assert.equal(envAdds(calls(box).slice(tokensFrom), "HUB_KEY")[0].stdin, waiting);
  // The run stops with one sentence, word for word, and nothing under it; its dry run says the same and lists nothing.
  const KEY_NOT_ON_VERCEL = "The new unlock key is not on Vercel yet. Run ./hub setup first, then ./hub setup --tokens.";
  assert.equal(tokens.code, 1, `${tokens.stdout}\n${tokens.stderr}`);
  assert.ok(tokens.stderr.includes(`Setup stopped: ${KEY_NOT_ON_VERCEL}\n`), tokens.stderr);
  // And it stops before anything happens in an account, not after the token is saved.
  assert.deepEqual(duringTokens, []);
  assert.ok(!`${tokens.stdout}\n${tokens.stderr}`.includes("Fix that and run"), tokens.stderr);
  const dryTokens = await runSetup(box, ["--tokens", "--yes", "--dry-run"], { HUB_TOKEN: "github_pat_ONE_example_value_0001" });
  assert.equal(dryTokens.code, 0, dryTokens.stderr);
  assert.ok(dryTokens.stdout.includes(`The real run would stop:\n  ${KEY_NOT_ON_VERCEL}`), dryTokens.stdout);
  assert.equal(accountListOf(dryTokens.stdout), "");
});

test("an existing Vercel project is reused only when named, and then gets a new key", async (t) => {
  const box = makeSandbox();
  const board = await startBoard(box);
  t.after(board.close);
  writeFileSync(box.env.FAKE_STATE, JSON.stringify({ projects: ["sample-hackathon-hub"], env: { HUB_KEY: "old-key-from-last-year" } }));
  const refused = await runSetup(box, FULL_ARGS);
  assert.equal(refused.code, 1);
  assert.match(refused.stderr, /A Vercel project named sample-hackathon-hub already exists in scope tester-team/);
  assert.match(refused.stderr, /--vercel-project sample-hackathon-hub/);
  // The stop comes before the list, so nothing was created on GitHub either.
  assert.deepEqual(accountCalls(calls(box)), []);
  assert.ok(!refused.stdout.includes("Next, setup does this in your accounts"), refused.stdout);

  const reused = await runSetup(box, [...FULL_ARGS, "--vercel-project", "sample-hackathon-hub"]);
  assert.equal(reused.code, 0, reused.stderr);
  assert.ok(reused.stdout.includes([
    "    Vercel   deploys to your existing project sample-hackathon-hub in tester-team and sets a new key",
    "             this replaces what that project shows now",
  ].join("\n")), reused.stdout);
  assert.match(reused.stdout, /Reusing the existing Vercel project sample-hackathon-hub/);
  const newKey = envAdds(calls(box), "HUB_KEY")[0].stdin;
  assert.notEqual(newKey, "old-key-from-last-year");
  assert.ok(!reused.stdout.includes(newKey));
  assert.ok(readFileSync(join(box.hubDir, ".hub-owner.local"), "utf8").includes(`/unlock?key=${newKey}`));

  // That new key is owed from the moment setup says the project gets one, whatever stops the run before the
  // key reaches Vercel. Two such runs, each on a hub of its own: vercel link fails; and the link succeeds, then
  // the owner file is refused. The run after it sets a new key before it deploys, and its list says so.
  const lastYear = ["--vercel-project", "last-years-hub"];
  const stillOwed = [];
  for (const route of ["vercel link fails, then the same command again", "the folder is linked and the owner file refused, then ./hub setup --yes"]) {
    const hub = makeSandbox();
    const itsBoard = await startBoard(hub);
    t.after(itsBoard.close);
    writeFileSync(hub.env.FAKE_STATE, JSON.stringify({ projects: ["last-years-hub"], env: { HUB_KEY: "old-key-from-last-year" } }));
    const linkFails = route.startsWith("vercel link fails");
    let stopped;
    if (linkFails) {
      const brokenBin = join(hub.root, "broken-bin");
      mkdirSync(brokenBin);
      writeFileSync(join(brokenBin, "vercel"), `#!/bin/sh\nif [ "$1" = link ]; then echo '{"status":"error","message":"link refused"}'; exit 1; fi\nexec "${join(hub.root, "bin", "vercel")}" "$@"\n`);
      chmodSync(join(brokenBin, "vercel"), 0o755);
      stopped = await runSetup(hub, [...FULL_ARGS, ...lastYear], { PATH: `${brokenBin}:${hub.env.PATH}` });
      assert.match(stopped.stderr, /vercel link failed: link refused/);
    } else {
      // A later "!" rule means git would commit the owner file, so setup refuses to put the key in it.
      const gitignore = join(hub.hubDir, ".gitignore");
      writeFileSync(gitignore, "node_modules/\n.hub-owner.local\n!.hub-owner.local\n");
      stopped = await runSetup(hub, [...FULL_ARGS, ...lastYear]);
      assert.match(stopped.stderr, /Refusing to write the unlock key or link to \.hub-owner\.local/);
      assert.ok(existsSync(join(hub.hubDir, ".vercel", "project.json")), "the folder was not linked before the stop");
      // The person takes that rule out, as the message asks.
      writeFileSync(gitignore, readFileSync(gitignore, "utf8").split("\n").filter((line) => line !== "!.hub-owner.local").join("\n"));
    }
    assert.equal(stopped.code, 1, `${route}:\n${stopped.stdout}\n${stopped.stderr}`);
    assert.match(stopped.stdout, /it gets a new unlock key/);
    assert.deepEqual(accountCalls(calls(hub)).map((call) => call.args.slice(0, 3).join(" ")).filter((call) => call === "env add HUB_KEY" || call.startsWith("deploy")), [], route);

    const from = calls(hub).length;
    const again = await runSetup(hub, linkFails ? [...FULL_ARGS, ...lastYear] : ["--yes"]);
    const during = calls(hub).slice(from);
    const did = accountCalls(during).map((call) => call.args.slice(0, 3).join(" "));
    const key = envAdds(during, "HUB_KEY")[0]?.stdin ?? "";
    const list = accountListOf(again.stdout).split("\n").slice(1).map((line) => line.slice(4));
    const keyAt = did.indexOf("env add HUB_KEY");
    const deployAt = did.indexOf("deploy --prod --yes");
    const differences = [];
    if (again.code !== 0) differences.push(`ended with exit code ${again.code}: ${again.stderr.trim().split("\n")[0]}`);
    if (!/^[A-Za-z0-9_-]{43}$/.test(key)) differences.push("no new key reached Vercel");
    if (deployAt >= 0 && (keyAt < 0 || keyAt > deployAt)) differences.push("deployed while last year's key was still the project's key");
    if (JSON.parse(readFileSync(hub.env.FAKE_STATE, "utf8")).env.HUB_KEY === "old-key-from-last-year") differences.push("last year's unlock link still opens the board");
    if (key && (during.some((call) => call.args.join(" ").includes(key)) || `${again.stdout}${again.stderr}`.includes(key))) differences.push("the new key reached argv or the output");
    if (!list.some((line) => /\bkey\b/.test(line))) differences.push("the list does not name the key");
    if (differences.length) stillOwed.push({ route, differences, list, did });
  }
  assert.deepEqual(stillOwed, []);
});

test("a coding agent's wrapped deploy output still gives a clean board address", async (t) => {
  const box = makeSandbox();
  const board = await startBoard(box);
  t.after(board.close);
  const result = await runSetup(box, [...FULL_ARGS, "--print-link"], { FAKE_DEPLOY_MODE: "agent" });
  assert.equal(result.code, 0, result.stderr);
  assert.match(result.stdout, new RegExp(`Live at ${board.url}\\n`));
  assert.match(result.stdout, new RegExp(`  ${board.url}/unlock\\?key=[A-Za-z0-9_-]{43}\\n`));
  assert.match(result.stdout, /Board check passed/);
});

test("--new-key without --save-link removes the old saved link", async (t) => {
  const box = makeSandbox();
  const board = await startBoard(box);
  t.after(board.close);
  assert.equal((await runSetup(box, FULL_ARGS)).code, 0);
  assert.ok(existsSync(join(box.hubDir, ".hub-owner.local")));
  const rotated = await runSetup(box, ["--deploy", "--new-key", "--print-link"], {}, "y\n");
  assert.equal(rotated.code, 0, rotated.stderr);
  assert.ok(rotated.stdout.includes([
    "  Next, setup does this in your accounts:",
    "    Vercel   sets a new key on sample-hackathon-hub and deploys again",
    "             everyone has to open the new unlock link",
    "",
    `  ${QUESTION}`,
  ].join("\n")), rotated.stdout);
  assert.ok(!existsSync(join(box.hubDir, ".hub-owner.local")));
  const later = await runSetup(box, ["--deploy", "--save-link"], {}, "y\n");
  assert.equal(later.code, 0, later.stderr);
  assert.match(later.stdout, /--save-link: nothing to save/);
  assert.match(later.stdout, /shown when its key was made/);
});

// The flags of FULL_ARGS without --yes, with every question answered, so a run on a terminal asks nothing.
const TERMINAL_ARGS = [...FULL_ARGS.filter((arg) => arg !== "--yes" && arg !== "--save-link"), "--slug", "sample-hackathon", "--location", "Online", "--skip-tokens"];

test("output that is not a terminal never gets the unlock link; it goes to the owner file", async (t) => {
  const box = makeSandbox();
  const board = await startBoard(box);
  t.after(board.close);
  // First with --yes, then without it (still not a terminal): the rerun neither prints nor rotates the key.
  // Both runs give the same answers, so the rerun has nothing to do in an account and nothing to ask.
  for (const [index, args] of [[...TERMINAL_ARGS.filter((arg) => arg !== "--skip-tokens"), "--yes"], TERMINAL_ARGS].entries()) {
    const run = await runSetup(box, args);
    assert.equal(run.code, 0, `${run.stdout}\n${run.stderr}`);
    const key = envAdds(calls(box), "HUB_KEY")[0].stdin;
    for (const text of [run.stdout, run.stderr]) {
      assert.ok(!text.includes(key), "the key reached the output");
      assert.ok(!text.includes("/unlock?key="), "the link reached the output");
    }
    if (index === 0) {
      assert.match(run.stdout, /Unlock link saved in \.hub-owner\.local[\s\S]*kept out of this\s+output on purpose/);
      assert.match(run.stdout, /Board check passed/);
    } else {
      assert.match(run.stdout, /The unlock link is in \.hub-owner\.local/);
    }
    assert.match(run.stdout, /Where it says <UNLOCK_LINK>, paste the link from \.hub-owner\.local/);
    const linkFile = join(box.hubDir, ".hub-owner.local");
    assert.equal(readFileSync(linkFile, "utf8"), `${board.url}/unlock?key=${key}\n`);
    assert.equal(statSync(linkFile).mode & 0o777, 0o600);
    assert.equal(gitOut(box, ["check-ignore", ".hub-owner.local"]), ".hub-owner.local");
  }
  assert.equal(envAdds(calls(box), "HUB_KEY").length, 1);

  // --new-key follows the same rule: a new key, in the file, not in the output.
  const oldKey = envAdds(calls(box), "HUB_KEY")[0].stdin;
  const rotated = await runSetup(box, ["--deploy", "--new-key"], {}, "y\n");
  assert.equal(rotated.code, 0, rotated.stderr);
  const newKey = envAdds(calls(box), "HUB_KEY").at(-1).stdin;
  assert.notEqual(newKey, oldKey);
  assert.ok(!rotated.stdout.includes(newKey) && !rotated.stdout.includes("/unlock?key="));
  assert.equal(readFileSync(join(box.hubDir, ".hub-owner.local"), "utf8"), `${board.url}/unlock?key=${newKey}\n`);
});

test("--print-link prints the unlock link into a pipe", async (t) => {
  const box = makeSandbox();
  const board = await startBoard(box);
  t.after(board.close);
  const run = await runSetup(box, [...FULL_ARGS.filter((arg) => arg !== "--save-link"), "--print-link"]);
  assert.equal(run.code, 0, run.stderr);
  const key = envAdds(calls(box), "HUB_KEY")[0].stdin;
  assert.ok(run.stdout.includes(`${board.url}/unlock?key=${key}`));
  assert.equal(run.stdout.split(key).length - 1, 1);
  assert.match(run.stdout, /Put the unlock link where it says <UNLOCK_LINK>/);
  assert.ok(!existsSync(join(box.hubDir, ".hub-owner.local")), "without --save-link nothing is left on disk");
});

// A real pseudo-terminal for setup's input and output. script(1) cannot type an answer at the right
// moment, so a few lines of Python hold the terminal: they pass the output on and, when the final
// question shows, type `answer` and Enter.
const PTY_DRIVER = String.raw`
import os, pty, sys
answer = sys.argv[1].encode()
pid, fd = pty.fork()
if pid == 0:
    os.execvp(sys.argv[2], sys.argv[2:])
seen = b""
sent = False
while True:
    try:
        data = os.read(fd, 4096)
    except OSError:
        break
    if not data:
        break
    sys.stdout.buffer.write(data)
    sys.stdout.buffer.flush()
    seen += data
    if not sent and b"Do it now?" in seen:
        os.write(fd, answer + b"\r")
        sent = True
_, status = os.waitpid(pid, 0)
sys.exit(os.WEXITSTATUS(status) if os.WIFEXITED(status) else 1)
`;

// Runs setup on a pseudo-terminal and answers the final question. Null when this machine has no python3.
function runSetupInTerminal(box, args, answer = "y") {
  const python = which("python3");
  if (!python) return Promise.resolve(null);
  const driver = join(box.root, "pty-driver.py");
  writeFileSync(driver, PTY_DRIVER);
  const setup = join(box.hubDir, "scripts", "setup.mjs");
  return new Promise((done) => {
    const child = spawn(python, [driver, answer, process.execPath, setup, ...args], { cwd: box.hubDir, env: box.env, stdio: ["ignore", "pipe", "pipe"] });
    let stdout = "";
    child.stdout.on("data", (chunk) => (stdout += chunk));
    child.stderr.on("data", (chunk) => (stdout += chunk));
    const timer = setTimeout(() => child.kill("SIGKILL"), 60_000);
    child.on("error", () => done(null));
    child.on("close", (code) => {
      clearTimeout(timer);
      // A terminal ends its lines with a carriage return and a line feed.
      done({ code, stdout: stdout.replace(/\r\n/g, "\n") });
    });
  });
}

test("on a terminal, setup prints the unlock link once, and --save-link also keeps it", async (t) => {
  const box = makeSandbox();
  const board = await startBoard(box);
  t.after(board.close);
  const run = await runSetupInTerminal(box, TERMINAL_ARGS);
  if (!run) return t.skip("no python3 to drive a pseudo-terminal here");
  assert.equal(run.code, 0, run.stdout);
  const key = envAdds(calls(box), "HUB_KEY")[0].stdin;
  assert.ok(run.stdout.includes(`${board.url}/unlock?key=${key}`), run.stdout);
  assert.equal(run.stdout.split(key).length - 1, 1);
  assert.ok(!existsSync(join(box.hubDir, ".hub-owner.local")), "without --save-link nothing is left on disk");

  const saved = await runSetupInTerminal(box, ["--deploy", "--new-key", "--save-link"]);
  assert.equal(saved.code, 0, saved.stdout);
  const newKey = envAdds(calls(box), "HUB_KEY").at(-1).stdin;
  assert.ok(saved.stdout.includes(`/unlock?key=${newKey}`));
  assert.equal(readFileSync(join(box.hubDir, ".hub-owner.local"), "utf8"), `${board.url}/unlock?key=${newKey}\n`);
});

test("a private write is 0600 under umask 000, narrows an older wide copy, and leaves no temp file", () => {
  const dir = scratchFolder("hub-private-");
  const file = join(dir, ".hub-owner.local");
  const previous = process.umask(0);
  try {
    assert.equal(writeIfChanged(file, "one\n", { mode: 0o600 }), true);
    assert.equal(statSync(file).mode & 0o777, 0o600);
    chmodSync(file, 0o644);
    assert.equal(writeIfChanged(file, "one\n", { mode: 0o600 }), false, "same bytes are not rewritten");
    assert.equal(statSync(file).mode & 0o777, 0o600, "but the mode is narrowed");
    chmodSync(file, 0o666);
    assert.equal(writeIfChanged(file, "two\n", { mode: 0o600 }), true);
    assert.equal(statSync(file).mode & 0o777, 0o600);
    assert.equal(readFileSync(file, "utf8"), "two\n");
    // A link planted at the target is replaced, not followed.
    const elsewhere = join(dir, "elsewhere.txt");
    writeFileSync(elsewhere, "two\n");
    rmSync(file);
    symlinkSync(elsewhere, file);
    assert.equal(writeIfChanged(file, "two\n", { mode: 0o600 }), true);
    assert.ok(!lstatSync(file).isSymbolicLink());
    assert.equal(statSync(elsewhere).mode & 0o777, 0o666, "the link's target is untouched");
    assert.deepEqual(readdirSync(dir).sort(), [".hub-owner.local", "elsewhere.txt"]);
  } finally {
    process.umask(previous);
    rmSync(dir, { recursive: true, force: true });
  }
});

test("under umask 000, setup still writes the owner file as 0600", async (t) => {
  const box = makeSandbox();
  const board = await startBoard(box);
  t.after(board.close);
  const previous = process.umask(0);
  let run;
  try {
    run = await runSetup(box, FULL_ARGS);
  } finally {
    process.umask(previous);
  }
  assert.equal(run.code, 0, `${run.stdout}\n${run.stderr}`);
  assert.equal(statSync(join(box.hubDir, ".hub-owner.local")).mode & 0o777, 0o600);
});

// A refusal must name the problem and leave the key nowhere: not in the output, not on Vercel.
function assertRefusedWithoutKey(box, run, reason) {
  assert.equal(run.code, 1, `${run.stdout}\n${run.stderr}`);
  assert.match(run.stderr, /Refusing to write the unlock key or link to \.hub-owner\.local/);
  assert.match(run.stderr, reason);
  for (const text of [run.stdout, run.stderr]) {
    assert.ok(!text.includes("HUB_KEY="), "the key reached the output");
    assert.ok(!text.includes("/unlock?key="), "the link reached the output");
    assert.doesNotMatch(text, /(?<![A-Za-z0-9_-])[A-Za-z0-9_-]{43}(?![A-Za-z0-9_-])/, "something key-shaped reached the output");
  }
  assert.deepEqual(envAdds(calls(box), "HUB_KEY"), [], "the key reached Vercel");
}

test("a tracked .hub-owner.local is refused, and the key goes nowhere", async (t) => {
  const box = makeSandbox();
  const board = await startBoard(box);
  t.after(board.close);
  const ident = ["-c", "user.name=Ada Example", "-c", "user.email=1+ada@users.noreply.github.com"];
  spawnSync("git", ["init", "-q", "-b", "main"], { cwd: box.hubDir, env: box.env });
  writeFileSync(join(box.hubDir, ".hub-owner.local"), "placeholder\n");
  spawnSync("git", ["add", "-A"], { cwd: box.hubDir, env: box.env });
  spawnSync("git", ["add", "-f", ".hub-owner.local"], { cwd: box.hubDir, env: box.env });
  spawnSync("git", [...ident, "commit", "-q", "-m", "Start"], { cwd: box.hubDir, env: box.env });
  assert.equal(gitOut(box, ["ls-files", ".hub-owner.local"]), ".hub-owner.local");
  const run = await runSetup(box, FULL_ARGS);
  assertRefusedWithoutKey(box, run, /is tracked by git[\s\S]*git rm --cached \.hub-owner\.local/);
  assert.equal(readFileSync(join(box.hubDir, ".hub-owner.local"), "utf8"), "placeholder\n");
});

test("a .gitignore negation of .hub-owner.local is refused, and the key goes nowhere", async (t) => {
  const box = makeSandbox();
  const board = await startBoard(box);
  t.after(board.close);
  writeFileSync(join(box.hubDir, ".gitignore"), "node_modules/\n.hub-owner.local\n!.hub-owner.local\n");
  const run = await runSetup(box, FULL_ARGS);
  assertRefusedWithoutKey(box, run, /git does not ignore \.hub-owner\.local/);
  assert.ok(!existsSync(join(box.hubDir, ".hub-owner.local")));
});

test("the template's .gitignore covers the owner file", () => {
  const lines = readFileSync(join(templateRoot, ".gitignore"), "utf8").split("\n").map((line) => line.trim());
  assert.ok(lines.includes(".hub-owner.local"));
});

test("--tokens sets one token as both board variables, through stdin only", async (t) => {
  const box = makeSandbox();
  const board = await startBoard(box);
  t.after(board.close);
  assert.equal((await runSetup(box, FULL_ARGS)).code, 0);
  const callsBefore = calls(box).length;
  const token = "github_pat_ONE_example_value_0001";
  const tokenList = accountList(
    "Vercel   saves the GitHub token from HUB_TOKEN on sample-hackathon-hub and deploys again",
    "         the board can then read and write ada-gh/sample-hackathon-hub",
  );
  // The folder is linked to the project setup made. Another name given with --vercel-project does not move it,
  // so the list names the project the token really goes to.
  const named = await runSetup(box, ["--tokens", "--yes", "--dry-run", "--vercel-project", "another-project"], { HUB_TOKEN: token });
  assert.equal(named.code, 0, named.stderr);
  assert.equal(accountListOf(named.stdout), tokenList, named.stdout);
  // The dry run shows the list the real run shows, with --yes and without it, and changes nothing.
  const dryLists = [];
  for (const flags of [["--tokens", "--yes", "--dry-run"], ["--tokens", "--dry-run"]]) {
    const dry = await runSetup(box, flags, { HUB_TOKEN: token });
    assert.equal(dry.code, 0, dry.stderr);
    assert.ok(!dry.stdout.includes(QUESTION) && !`${dry.stdout}${dry.stderr}`.includes(token));
    dryLists.push([flags.join(" "), accountListOf(dry.stdout)]);
  }
  assert.deepEqual(dryLists, [["--tokens --yes --dry-run", tokenList], ["--tokens --dry-run", tokenList]]);
  assert.deepEqual(accountCalls(calls(box).slice(callsBefore)), []);
  // A token in the environment is saved without a paste. Without --yes and with nobody to answer, the run stops first.
  const unasked = await runSetup(box, ["--tokens"], { HUB_TOKEN: token });
  assertNeedsYes(unasked, tokenList);
  assert.deepEqual(accountCalls(calls(box).slice(callsBefore)), [], "the token was saved without a yes");
  assert.ok(!unasked.stdout.includes(token) && !unasked.stderr.includes(token));
  // A typed no leaves the token off the board. The run says that in the words it has for a token step left out,
  // not that nothing was created or invited, and ends as every run does that a no ends.
  const refused = await runSetup(box, ["--tokens"], { HUB_TOKEN: token }, "n\n");
  assert.equal(accountListOf(refused.stdout), tokenList);
  assert.equal(stepLines(refused.stdout, 8).at(-1), TOKEN_SKIPPED, refused.stdout);
  assert.ok(!refused.stdout.includes("Nothing was created and nobody was invited"), refused.stdout);
  assert.equal(refused.code, 4, refused.stderr);
  assert.deepEqual(accountCalls(calls(box).slice(callsBefore)), []);
  const result = await runSetup(box, ["--tokens", "--yes"], { HUB_TOKEN: token });
  assert.equal(result.code, 0, result.stderr);
  // --yes asks nothing, but says what it is about to do before the first variable is set.
  assert.equal(accountListOf(result.stdout), tokenList);
  assert.ok(!result.stdout.includes(QUESTION));
  assert.ok(result.stdout.indexOf(LIST_HEADING) < result.stdout.indexOf("Set HUB_READ_TOKEN"), "the list comes before the first variable is set");
  const list = calls(box).slice(callsBefore);
  const added = list.filter((call) => call.args[0] === "env" && call.args[1] === "add");
  assert.deepEqual(added.map((call) => [call.args[2], call.stdin]), [["HUB_READ_TOKEN", token], ["HUB_WRITE_TOKEN", token]]);
  assert.ok(added.every((call) => call.args.includes("--sensitive")));
  assert.ok(list.some((call) => call.tool === "vercel" && call.args[0] === "deploy"));
  assert.ok(list.every((call) => !call.args.join(" ").includes(token)));
  assert.ok(!result.stdout.includes(token) && !result.stderr.includes(token));
  assert.match(result.stdout, /Board check passed/);

  // --deploy next to --tokens takes nothing away: the token is saved and the board deployed again, and the list
  // says both, with --yes, with a typed yes, and in the dry run.
  for (const [flags, typed] of [[["--tokens", "--deploy", "--yes"], ""], [["--tokens", "--deploy"], "y\n"]]) {
    const from = calls(box).length;
    const both = await runSetup(box, flags, { HUB_TOKEN: token }, typed);
    assert.equal(both.code, 0, `${flags.join(" ")}:\n${both.stdout}\n${both.stderr}`);
    assert.equal(accountListOf(both.stdout), tokenList, flags.join(" "));
    assert.deepEqual(accountCalls(calls(box).slice(from)).map((call) => call.args.slice(0, 3).join(" ")), ["env add HUB_READ_TOKEN", "env add HUB_WRITE_TOKEN", "deploy --prod --yes"]);
    assert.ok(!`${both.stdout}${both.stderr}`.includes(token));
  }
  const dryBoth = await runSetup(box, ["--tokens", "--deploy", "--yes", "--dry-run"], { HUB_TOKEN: token });
  assert.equal(dryBoth.code, 0, dryBoth.stderr);
  assert.equal(accountListOf(dryBoth.stdout), tokenList);
  // The numbered plan above that list says the same thing: the token step is not one this run skips.
  const tokenStep = dryBoth.stdout.split("\n").find((line) => line.includes("Live mode token")) ?? "";
  assert.ok(tokenStep !== "" && !/\sskip\s/.test(tokenStep), `the plan's token step was ${JSON.stringify(tokenStep)}, above a list that saves the token`);
});

test("--tokens --yes without the token in the environment stops and names the variable", async (t) => {
  const box = makeSandbox();
  const board = await startBoard(box);
  t.after(board.close);
  assert.equal((await runSetup(box, FULL_ARGS)).code, 0);
  for (const [args, variable] of [[["--tokens", "--yes"], "HUB_TOKEN"], [["--tokens", "--yes", "--separate-tokens"], "HUB_WRITE_TOKEN"]]) {
    const callsBefore = calls(box).length;
    const started = Date.now();
    const result = await runSetup(box, args, args.includes("--separate-tokens") ? { HUB_READ_TOKEN: "github_pat_x" } : {});
    assert.equal(result.code, 1);
    assert.match(result.stderr, new RegExp(`${variable} is not set`));
    assert.ok(Date.now() - started < 10000, "no paste loop");
    assert.deepEqual(mutatingCalls(calls(box).slice(callsBefore)), []);
  }
  // Without --yes and with input already closed, the paste prompt stops instead of looping.
  const closed = await runSetup(box, ["--tokens"]);
  assert.equal(closed.code, 1);
  assert.match(closed.stderr, /Input ended before the board token was pasted/);

  // --new-key asks for a new unlock key, and a --tokens run never makes one. So the two together stop as any
  // flags that do not fit do, before anything changes on Vercel, and what the run says names both.
  const from = calls(box).length;
  const mixed = await runSetup(box, ["--tokens", "--new-key", "--yes"], { HUB_TOKEN: "github_pat_ONE_example_value_0001" });
  const said = `${mixed.stdout}\n${mixed.stderr}`;
  assert.deepEqual(accountCalls(calls(box).slice(from)).map((call) => call.args.slice(0, 3).join(" ")), [], `--tokens --new-key went ahead, and made no new key:\n${said}`);
  assert.equal(mixed.code, 1, said);
  assert.ok(said.includes("--tokens") && said.includes("--new-key"), said);
  // The sentence, word for word, and nothing under it: there is nothing to fix, only two runs to make.
  assert.ok(mixed.stderr.includes("Setup stopped: --tokens and --new-key cannot run together. Run ./hub setup --new-key first, then ./hub setup --tokens.\n"), said);
  assert.ok(!said.includes("Fix that and run"), said);
});

test("--separate-tokens reads a read token and a write token", async (t) => {
  const box = makeSandbox();
  const board = await startBoard(box);
  t.after(board.close);
  assert.equal((await runSetup(box, FULL_ARGS)).code, 0);
  const callsBefore = calls(box).length;
  const read = "github_pat_READ_example_value_0001";
  const write = "github_pat_WRITE_example_value_0002";
  const result = await runSetup(box, ["--tokens", "--separate-tokens", "--yes"], { HUB_READ_TOKEN: read, HUB_WRITE_TOKEN: write });
  assert.equal(result.code, 0, result.stderr);
  assert.equal(accountListOf(result.stdout), accountList(
    "Vercel   saves the GitHub tokens from HUB_READ_TOKEN and HUB_WRITE_TOKEN on sample-hackathon-hub and deploys again",
    "         the board can then read and write ada-gh/sample-hackathon-hub",
  ));
  const list = calls(box).slice(callsBefore);
  assert.equal(envAdds(list, "HUB_READ_TOKEN")[0].stdin, read);
  assert.equal(envAdds(list, "HUB_WRITE_TOKEN")[0].stdin, write);
  for (const secret of [read, write]) {
    assert.ok(list.every((call) => !call.args.join(" ").includes(secret)));
    assert.ok(!result.stdout.includes(secret) && !result.stderr.includes(secret));
  }
});

test("--tokens never puts a token on a project whose old key would still open the board", async (t) => {
  const box = makeSandbox();
  const board = await startBoard(box);
  t.after(board.close);
  assert.equal((await runSetup(box, [...FULL_ARGS, "--skip-vercel"])).code, 0);
  const state = () => JSON.parse(readFileSync(box.env.FAKE_STATE, "utf8"));
  // Last year's project is still on Vercel, with last year's key. This folder has made no board yet.
  writeFileSync(box.env.FAKE_STATE, JSON.stringify({ ...state(), projects: ["sample-hackathon-hub"], env: { HUB_KEY: "old-key-from-last-year" } }));
  const named = ["--vercel-project", "sample-hackathon-hub"];
  const callsBefore = calls(box).length;
  // The token step stops: it is the board step that gives a project a new key, and that has not run here.
  const tokens = await runSetup(box, ["--tokens", "--yes", ...named], { HUB_TOKEN: "github_pat_ONE_example_value_0001" });
  assert.deepEqual(stepLines(tokens.stdout, 8), [NEEDS_THE_BOARD], `${tokens.stdout}\n${tokens.stderr}`);
  assert.equal(tokens.code, 0, tokens.stderr);
  assert.ok(!tokens.stdout.includes(LIST_HEADING) && !tokens.stdout.includes(QUESTION), tokens.stdout);
  assert.deepEqual(accountCalls(calls(box).slice(callsBefore)), [], "the token step linked, wrote or deployed on a project that still has its old key");
  assert.deepEqual(state().env, { HUB_KEY: "old-key-from-last-year" });
  const full = await runSetup(box, [...FULL_ARGS, ...named]);
  assert.equal(full.code, 0, full.stderr);
  // Whatever order the owner ran them in: once the hub's board is up, last year's link is dead.
  assert.notEqual(state().env.HUB_KEY, "old-key-from-last-year");
});

test("--tokens on a hub with no board from this folder stops there and does nothing on Vercel, in the dry run too", async () => {
  const box = makeSandbox();
  // No board is made here. Should a run deploy one anyway, the stand-in deploy fails, so nothing goes looking for it.
  box.env.FAKE_DEPLOY_MODE = "fail";
  // The first run left the board for later, so the hub has its repo and no Vercel project.
  assert.equal((await runSetup(box, [...FULL_ARGS, "--skip-vercel"])).code, 0);
  const callsBefore = calls(box).length;
  const token = "github_pat_ONE_example_value_0001";
  // A token goes on a board that setup made and gave its own key. Without one the token step stops, as it does
  // without a repo: one line, no list and no question, with --yes and without, and nothing done on Vercel.
  for (const flags of [["--tokens", "--yes"], ["--tokens"]]) {
    const run = await runSetup(box, flags, { HUB_TOKEN: token });
    assert.deepEqual(stepLines(run.stdout, 8), [NEEDS_THE_BOARD], `${flags.join(" ")}:\n${run.stdout}\n${run.stderr}`);
    assert.equal(run.code, 0, `${flags.join(" ")}: ${run.stderr}`);
    assert.ok(!run.stdout.includes(LIST_HEADING) && !run.stdout.includes(QUESTION), run.stdout);
    assert.ok(!`${run.stdout}${run.stderr}`.includes(token));
  }
  // The plan says the same, in its own words, and lists nothing.
  const dry = await runSetup(box, ["--tokens", "--yes", "--dry-run"], { HUB_TOKEN: token });
  assert.equal(dry.code, 0, dry.stderr);
  assert.equal(accountListOf(dry.stdout), "");
  const tokenStep = dry.stdout.split("\n").find((line) => line.includes("Live mode token")) ?? "";
  assert.ok(tokenStep.includes("needs the board first"), `the plan's token step was ${JSON.stringify(tokenStep)}`);
  assert.ok(!`${dry.stdout}${dry.stderr}`.includes(token));
  assert.deepEqual(accountCalls(calls(box).slice(callsBefore)), []);

  // Last year's project of that name is still on Vercel, and no flag names it. The token step stops before it
  // looks at any project, so the run ends as above, and its dry run names no project the real run would stop on.
  writeFileSync(box.env.FAKE_STATE, JSON.stringify({ ...JSON.parse(readFileSync(box.env.FAKE_STATE, "utf8")), projects: ["sample-hackathon-hub"], env: { HUB_KEY: "old-key-from-last-year" } }));
  const beside = await runSetup(box, ["--tokens", "--yes"], { HUB_TOKEN: token });
  assert.deepEqual(stepLines(beside.stdout, 8), [NEEDS_THE_BOARD], `${beside.stdout}\n${beside.stderr}`);
  assert.equal(beside.code, 0, beside.stderr);
  const dryBeside = await runSetup(box, ["--tokens", "--yes", "--dry-run"], { HUB_TOKEN: token });
  assert.equal(dryBeside.code, 0, dryBeside.stderr);
  assert.equal(accountListOf(dryBeside.stdout), "");
  assert.ok(!dryBeside.stdout.includes("The real run would stop"), `the run ended with exit code 0, and its dry run says it would stop:\n${dryBeside.stdout}`);
  assert.deepEqual(accountCalls(calls(box).slice(callsBefore)), []);
});

test("--tokens before setup has recorded a repo made by hand: the dry run says what the run says, and lists nothing", async () => {
  const box = makeSandbox();
  // The first run left the repo and the board for later. The person then made the repo by hand and has not
  // run setup again, so origin is on GitHub and hub.repo is still empty.
  assert.equal((await runSetup(box, [...FULL_ARGS, "--skip-github", "--skip-vercel"])).code, 0);
  pushByHand(box, githubLikeRemote(box, "ada-gh", "sample-hackathon-hub"));
  assert.equal(JSON.parse(readFileSync(join(box.hubDir, "hub.config.json"), "utf8")).hub.repo, "");
  const callsBefore = calls(box).length;
  const token = "github_pat_ONE_example_value_0001";
  // The token step works on the repo setup has recorded, so the run says what is missing and does nothing.
  const run = await runSetup(box, ["--tokens", "--yes"], { HUB_TOKEN: token });
  assert.equal(run.code, 0, `${run.stdout}\n${run.stderr}`);
  assert.match(run.stdout, /Needs the GitHub repo first\. Finish step 6, then \.\/hub setup --tokens/);
  assert.equal(accountListOf(run.stdout), "");
  // Its dry run says the same, in the plan's words for it, and lists nothing either.
  const dry = await runSetup(box, ["--tokens", "--yes", "--dry-run"], { HUB_TOKEN: token });
  assert.equal(dry.code, 0, dry.stderr);
  assert.equal(accountListOf(dry.stdout), "", "the dry run lists what the run does not do");
  const tokenStep = dry.stdout.split("\n").find((line) => line.includes("Live mode token")) ?? "";
  assert.ok(tokenStep.includes("needs the GitHub repo first"), `the plan's token step was ${JSON.stringify(tokenStep)}`);
  assert.deepEqual(accountCalls(calls(box).slice(callsBefore)), []);
});

test("a token from the environment in a run without --yes gets a list of its own before it is saved", async (t) => {
  const box = makeSandbox();
  const board = await startBoard(box);
  t.after(board.close);
  const token = "github_pat_ONE_example_value_0001";
  const args = TERMINAL_ARGS.filter((arg) => arg !== "--skip-tokens");
  const tokenList = accountList(
    "Vercel   saves the GitHub token from HUB_TOKEN on sample-hackathon-hub and deploys again",
    "         the board can then read and write ada-gh/sample-hackathon-hub",
  );
  const tokenAdds = () => calls(box).filter((call) => call.args[0] === "env" && call.args[1] === "add" && /^HUB_(READ|WRITE)_TOKEN$/.test(call.args[2]));
  const deploys = () => calls(box).filter((call) => call.tool === "vercel" && call.args[0] === "deploy").length;

  // Two answers are piped: a yes to the list, and a yes to "Set it up now?". The list had no token line (without
  // --yes nobody had asked for the token yet), and the second answer is not a yes to a list. So the token gets
  // a list of its own, and with nobody left to answer that one, the run stops with the token unsaved.
  const first = await runSetup(box, args, { HUB_TOKEN: token }, "y\ny\n");
  const said = `${first.stdout}\n${first.stderr}`;
  assert.equal(accountListOf(first.stdout), ACCOUNT_LIST);
  assert.deepEqual(tokenAdds().map((call) => call.args[2]), [], "the token was saved with no line for it on any list");
  assert.equal(first.code, 5, said);
  assert.ok(said.includes(`${tokenList}\n\n  ${QUESTION}`), said);
  assert.ok(said.includes(NEEDS_YES), said);
  assert.equal(deploys(), 1);
  assert.ok(!said.includes(token));

  // A run with nothing else left to do, and a no to the token's list: the token stays off the board, and the
  // run says so in the words it has for a token step left out.
  const declined = await runSetup(box, args, { HUB_TOKEN: token }, "y\nn\n");
  assert.equal(stepLines(declined.stdout, 8).at(-1), TOKEN_SKIPPED, declined.stdout);
  assert.ok(!declined.stdout.includes("Nothing was created and nobody was invited"), declined.stdout);
  assert.deepEqual(tokenAdds().map((call) => call.args[2]), []);
  assert.equal(deploys(), 1);

  // The next run has nothing else left to do, so its two answers go to "Set it up now?" and to the token's list.
  const second = await runSetup(box, args, { HUB_TOKEN: token }, "y\ny\n");
  assert.equal(second.code, 0, `${second.stdout}\n${second.stderr}`);
  assert.equal(accountListOf(second.stdout), tokenList);
  assert.equal(second.stdout.split(QUESTION).length - 1, 1);
  assert.ok(second.stdout.indexOf(LIST_HEADING) < second.stdout.indexOf("Set HUB_READ_TOKEN"), "the list comes before the first variable is set");
  assert.deepEqual(tokenAdds().map((call) => [call.args[2], call.stdin]), [["HUB_READ_TOKEN", token], ["HUB_WRITE_TOKEN", token]]);
  assert.equal(deploys(), 2);
  assert.match(second.stdout, /Board check passed/);
  assert.ok(!second.stdout.includes(token) && !second.stderr.includes(token));
});

test("a no to the token's list, after the repo and the board are made, leaves out the token and nothing else", async (t) => {
  const box = makeSandbox();
  const board = await startBoard(box);
  t.after(board.close);
  const token = "github_pat_ONE_example_value_0001";
  const report = join(box.root, "setup-report.json");
  const tokenList = accountList(
    "Vercel   saves the GitHub token from HUB_TOKEN on sample-hackathon-hub and deploys again",
    "         the board can then read and write ada-gh/sample-hackathon-hub",
  );
  // Three answers: a yes to the list, a yes to "Set it up now?", and a no to the token's own list.
  const run = await runSetup(box, TERMINAL_ARGS.filter((arg) => arg !== "--skip-tokens"), { HUB_TOKEN: token, HUB_SETUP_REPORT: report }, "y\ny\nn\n");
  const said = `${run.stdout}\n${run.stderr}`;
  assert.ok(said.includes(`${tokenList}\n\n  ${QUESTION}`), said);
  // By the time of that no, this run has made the repo, invited two people and put the board live. The no
  // keeps the token off the board: nothing is saved, and there is no second deploy.
  assert.deepEqual(accountCalls(calls(box)).map((call) => call.args.slice(0, 3).join(" ")), [
    "repo create ada-gh/sample-hackathon-hub",
    "api -X PUT",
    "api -X PUT",
    "project create sample-hackathon-hub",
    "link --yes --project",
    "env add HUB_KEY",
    "env add HUB_REPO",
    "deploy --prod --yes",
  ]);
  // So "nothing was created" would be false. The no is to the token alone: the run says the token step is
  // left out, right after the question, and goes on to the message for the team and the report.
  assert.ok(!said.includes("Nothing was created and nobody was invited"), said);
  assert.ok((stepLines(run.stdout, 8).at(-2) ?? "").startsWith(`  ${QUESTION}`), run.stdout);
  assert.equal(stepLines(run.stdout, 8).at(-1), TOKEN_SKIPPED);
  assert.equal(run.code, 0, said);
  assert.ok(stepLines(run.stdout, 9).length > 0, "step 9 did not run after the no");
  assert.ok(existsSync(report), "the report for whoever started setup was not written");
  assert.deepEqual(JSON.parse(readFileSync(report, "utf8")), { byHand: [] });
  assert.ok(!said.includes(token));
});

test("adding a late teammate keeps the team and the owner, and the push takes teammates' commits first", async (t) => {
  const box = makeSandbox();
  const board = await startBoard(box);
  t.after(board.close);
  assert.equal((await runSetup(box, FULL_ARGS)).code, 0);
  // A teammate pushes an event meanwhile.
  const other = join(box.root, "teammate");
  spawnSync("git", ["clone", "-q", box.bare, other], { env: box.env });
  mkdirSync(join(other, "events", "2027-01-16"), { recursive: true });
  writeFileSync(join(other, "events", "2027-01-16", "from-grace.json"), "{}\n");
  spawnSync("git", ["add", "-A"], { cwd: other, env: box.env });
  spawnSync("git", ["-c", "user.name=Grace", "-c", "user.email=grace@example.com", "commit", "-q", "-m", "event"], { cwd: other, env: box.env });
  spawnSync("git", ["push", "-q"], { cwd: other, env: box.env });

  const result = await runSetup(box, ["--yes", "--person", "name=Alan Example;github=alan-gh"]);
  assert.equal(result.code, 0, `${result.stdout}\n${result.stderr}`);
  const team = JSON.parse(readFileSync(join(box.hubDir, "team.json"), "utf8"));
  assert.deepEqual(team.people.map((person) => person.id), ["ada", "grace", "linus", "alan"]);
  assert.equal(JSON.parse(readFileSync(join(box.hubDir, "hub.config.json"), "utf8")).hub.owner, "ada");
  assert.match(result.stdout, /Pushed main/);
  assert.ok(existsSync(join(box.hubDir, "events", "2027-01-16", "from-grace.json")));
  assert.equal(gitOut(box, ["--git-dir", box.bare, "rev-parse", "main"]), gitOut(box, ["rev-parse", "HEAD"]));
  assert.ok(calls(box).some((call) => call.args.join(" ").endsWith("collaborators/alan-gh -f permission=push --silent")));
});

test("without gh and vercel, the GitHub and board steps print what to do by hand", async () => {
  const box = makeSandbox({ fakes: false, withHubCli: false });
  const report = join(box.root, "setup-report.json");
  const result = await runSetup(box, ["--yes", "--timezone", "UTC", "--name", "Winter Build", ...PEOPLE], { HUB_SETUP_REPORT: report });
  assert.equal(result.code, 0, result.stderr);
  // Setup does nothing in an account here, so it lists nothing, and it tells whoever started it what is left.
  assert.ok(!result.stdout.includes("Next, setup does this in your accounts"), result.stdout);
  assert.deepEqual(JSON.parse(readFileSync(report, "utf8")), { byHand: ["github", "board"] });
  assert.match(result.stdout, /These steps will be by hand/);
  assert.match(result.stdout, /Skipped: scripts\/hub\.mjs is not in this folder/);
  assert.match(result.stdout, /Create a PRIVATE repo named winter-build-hub/);
  assert.match(result.stdout, /npm i -g vercel && vercel login/);
  assert.equal(gitOut(box, ["status", "--porcelain"]), "");
  assert.ok(gitOut(box, ["log", "--oneline"]).includes("Set up the hub for Winter Build"));
});

test("by hand, the invite list leaves out the owner", async () => {
  const box = makeSandbox({ fakes: false, withHubCli: false });
  // Point the GitHub URL at the local bare repo, so the push stays on this machine.
  writeFileSync(box.env.GIT_CONFIG_GLOBAL, `[url "${box.bare}"]\n\tinsteadOf = https://github.com/ada-gh/winter-build-hub.git\n`);
  const result = await runSetup(box, ["--yes", "--timezone", "UTC", "--name", "Winter Build", ...PEOPLE, "--repo", "ada-gh/winter-build-hub"]);
  assert.equal(result.code, 0, result.stderr);
  // Setup itself adds the origin and pushes here, gh or no gh, so with --yes it says so before the GitHub step.
  assert.equal(accountListOf(result.stdout), accountList("GitHub   pushes this folder to ada-gh/winter-build-hub"));
  assert.ok(result.stdout.indexOf(LIST_HEADING) < result.stdout.indexOf("[6/9]"), "the list comes before the GitHub step");
  assert.match(result.stdout, /Invite by hand at https:\/\/github\.com\/ada-gh\/winter-build-hub\/settings\/access with write access: grace-gh, linus-gh\n/);
});

test("the first person is the owner, even when a later one has the sample owner's id", async () => {
  const box = makeSandbox({ fakes: false, withHubCli: false });
  writeFileSync(box.env.GIT_CONFIG_GLOBAL, `[url "${box.bare}"]\n\tinsteadOf = https://github.com/bo-gh/winter-build-hub.git\n`);
  const people = ["--person", "name=Bo Stone;github=bo-gh", "--person", "name=Ada Wong;github=ada-gh"];
  const result = await runSetup(box, ["--yes", "--timezone", "UTC", "--name", "Winter Build", ...people, "--repo", "bo-gh/winter-build-hub"]);
  assert.equal(result.code, 0, result.stderr);
  assert.equal(JSON.parse(readFileSync(join(box.hubDir, "hub.config.json"), "utf8")).hub.owner, "bo");
  // The owner invites the others, so Ada is on the list and Bo is not.
  assert.match(result.stdout, /with write access: ada-gh\n/);

  // A real team's owner is kept wherever they stand in the list.
  const reordered = await runSetup(box, ["--yes", "--replace-team", "--person", "name=Ada Wong;github=ada-gh", "--person", "name=Bo Stone;github=bo-gh"]);
  assert.equal(reordered.code, 0, reordered.stderr);
  assert.deepEqual(JSON.parse(readFileSync(join(box.hubDir, "team.json"), "utf8")).people.map((person) => person.id), ["ada", "bo"]);
  assert.equal(JSON.parse(readFileSync(join(box.hubDir, "hub.config.json"), "utf8")).hub.owner, "bo");
});

test("an owner somebody chose is kept: with --owner on a rerun, and one written into the config by hand", async () => {
  const ownerOf = (box) => JSON.parse(readFileSync(join(box.hubDir, "hub.config.json"), "utf8")).hub.owner;
  // People who look like the sample (placeholder names, no usernames), with the second one as owner.
  const tried = makeSandbox({ fakes: false, withHubCli: false });
  const first = await runSetup(tried, ["--yes", "--timezone", "UTC", "--name", "Winter Build", "--person", "name=Bo Example", "--person", "name=Cy Example", "--owner", "cy"]);
  assert.equal(first.code, 0, first.stderr);
  assert.equal(ownerOf(tried), "cy");
  const again = await runSetup(tried, []);
  assert.equal(again.code, 0, `${again.stdout}\n${again.stderr}`);
  assert.equal(ownerOf(tried), "cy");
  // Naming the same people again, without --owner, does not undo the choice: a team a run has confirmed is
  // not the sample, whatever its names look like.
  const named = await runSetup(tried, ["--yes", "--person", "name=Bo Example", "--person", "name=Cy Example"]);
  assert.equal(named.code, 0, `${named.stdout}\n${named.stderr}`);
  assert.equal(ownerOf(tried), "cy");

  // The checklist's by-hand path: the owner put their id in the config before setup replaced the sample people.
  const byHand = makeSandbox({ fakes: false, withHubCli: false });
  const configPath = join(byHand.hubDir, "hub.config.json");
  const config = JSON.parse(readFileSync(configPath, "utf8"));
  config.hub.owner = "bo";
  writeFileSync(configPath, `${JSON.stringify(config, null, 2)}\n`);
  const run = await runSetup(byHand, ["--yes", "--timezone", "UTC", "--name", "Winter Build", "--person", "name=Al Reed;github=al-gh", "--person", "name=Bo Stone;github=bo-gh"]);
  assert.equal(run.code, 0, run.stderr);
  assert.equal(ownerOf(byHand), "bo");

  // The same by hand, with an id that one of the sample people also has. Only the sample's own owner, the first
  // sample person, is a leftover; any other id in the config is somebody's choice.
  const sameId = makeSandbox({ fakes: false, withHubCli: false });
  const sameIdConfigPath = join(sameId.hubDir, "hub.config.json");
  const sameIdConfig = JSON.parse(readFileSync(sameIdConfigPath, "utf8"));
  assert.equal(sameIdConfig.hub.owner, "ada", "the shipped config names the first sample person");
  sameIdConfig.hub.owner = "grace";
  writeFileSync(sameIdConfigPath, `${JSON.stringify(sameIdConfig, null, 2)}\n`);
  const chosen = await runSetup(sameId, ["--yes", "--timezone", "UTC", "--name", "Winter Build", "--person", "name=Al Reed;github=al-gh", "--person", "name=Grace Hopper;github=grace-gh"]);
  assert.equal(chosen.code, 0, chosen.stderr);
  assert.equal(ownerOf(sameId), "grace");
});

test("a bad flag stops setup before anything is written", async () => {
  for (const [args, message] of [
    [["--yes", "--timezone", "Mars/Olympus", "--name", "X", ...PEOPLE], /not a time zone/],
    [["--yes", "--timezone", "UTC", "--name", "X", ...PEOPLE, "--repo", "acme/hub;x"], /--repo "acme\/hub;x" must be owner\/name/],
  ]) {
    const box = makeSandbox();
    const before = snapshot(box.hubDir);
    const result = await runSetup(box, args);
    assert.equal(result.code, 1);
    assert.match(result.stderr, message);
    assert.deepEqual(snapshot(box.hubDir), before);
    assert.ok(!existsSync(join(box.hubDir, ".git")));
  }
});

// ---------- the board check on its own ----------

function fakeResponse(status, headers = {}) {
  return new Response(null, { status, headers });
}

test("the board check follows the unlock link and loads home with the cookie", async () => {
  const seen = [];
  const result = await verifyBoard("https://board.example.org/", "/hub", "k", {
    attempts: 1,
    fetchImpl: async (url, options) => {
      seen.push([url, options.headers?.cookie ?? ""]);
      return url.includes("/unlock") ? fakeResponse(307, { location: "/hub", "set-cookie": "hub_session=abc; Path=/hub" }) : fakeResponse(200);
    },
  });
  assert.equal(result.ok, true);
  assert.deepEqual(seen, [["https://board.example.org/hub/unlock?key=k", ""], ["https://board.example.org/hub", "hub_session=abc"]]);
});

test("the board check names what failed without repeating the key", async () => {
  const cases = [
    [async () => fakeResponse(404), "unlock link", /does not know this key/],
    [async () => fakeResponse(302, { location: "https://vercel.com/sso-api?x" }), "unlock link", /Deployment Protection/],
    [async () => fakeResponse(307, { location: "/" }), "unlock link", /no hub_session cookie/],
    [async (url) => (url.includes("/unlock") ? fakeResponse(307, { "set-cookie": "hub_session=a" }) : fakeResponse(500)), "home page", /HTTP 500/],
    [async () => { throw new TypeError("fetch failed"); }, "unlock link", /could not connect/],
  ];
  for (const [fetchImpl, step, detail] of cases) {
    const result = await verifyBoard("https://board.example.org", "", "secret-key-value", { fetchImpl, attempts: 2, waitMs: 0 });
    assert.equal(result.ok, false);
    assert.equal(result.step, step);
    assert.match(result.detail, detail);
    assert.ok(!result.detail.includes("secret-key-value"));
  }
});
