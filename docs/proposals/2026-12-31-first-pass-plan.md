# Plan: the first pass

December 31, 2026. The design is in [the design doc](2026-12-31-first-pass-design.md). This is the order of work, who does each task, and how each is known to be done.

## How the work runs

- **One pull request per change**, so any single one can be dropped.
- **Tests come first and come from whoever does not write the code.** The session running the build writes the failing acceptance tests. A builder (an outside coding agent, in its own worktree) writes the code. A free gate checks scope and that no test was edited. A fresh reviewer reads every line. Then the full checks run outside the builder's sandbox.
- **Executor** below is who writes the code: **Builder**, or **Session** when a round trip would cost more than the edit, or when the task is the oracle itself.
- **Landing.** The stage is pilot: CI green plus the line-by-line review, then a fast-forward of `main`. Some pull requests stay open for the maintainer: anything touching permissions or personal data until its second-model review is done, the README, and anything that removes a feature.
- **Design.** How anything looks or reads is decided by the design session, never in a task. Its handoff is not in this repo; a task that says "from the handoff" gets the exact tokens, strings and states in its brief. A screen is shown to the design session at 390 and 1440 px before its pull request lands.
- **Paths.** A path below is inside `template/` unless it starts with `template/` already, or with `docs/` (this repo's own docs), `packages/`, `evals/`, `site/` or `.github/`, or says "the root".
- Checks, from `template/`: `pnpm typecheck`, `pnpm test:all`, `pnpm build`. From the root: the scaffolder tests, the eval tests, the scrub check.

## Order

### A. Prove the path

| # | Task | Where | Executor | Done when |
|---|---|---|---|---|
| A1 | Safe saves: one press saves once, a failed move shows, a stored save is not an error. **Landed** (pull request 6). | `lib/web/act.ts` and `lib/web/move-lane.ts` (new), `lib/web/write.ts`, `components/HubContext.tsx`, `BoardView.tsx`, `DecideView.tsx`, `CommentBox.tsx` | Builder. Small, fully pinned by tests | `tests/web/act.test.ts`, `move-lane.test.ts` and the new cases in `write.test.ts` pass; pressing twice on a slowed sample hub writes one event file for Add item, Ask, Settle and a comment; a failed move shows its error and the old lane; the three checks pass |

### B. Agent evals

| # | Task | Where | Executor | Done when |
|---|---|---|---|---|
| B1 | The harness and its built-in agents: make a hub from the template, a bare origin, one clone per agent, run turns, check from the event files, write the result | `evals/run.mjs`, `evals/lib/`, `evals/scenarios/relay.mjs`, `evals/agents/scripted.mjs`, `evals/agents.example.json`, `evals/README.md`, one ignore line for `evals/agents.local.json` | Builder. Plain Node, built-ins only, pinned by B2 | `node --test "evals/test/*.test.mjs"` passes; `node evals/run.mjs --writers scripted,scripted,scripted --readers scripted-reader` exits 0 and writes a result with no machine path and no address but the mock team's |
| B2 | Tests for the harness: scripted agents pass; an agent that posts without reading fails "read and acted" and "understood"; one that edits an old event fails "followed the contract"; one that cannot push, and one on a side branch, pass with the harness's help and the result says so; a failing and a hanging agent are recorded and the run finishes; a reader is or is not handed the hub's output | `evals/test/run-eval.test.mjs` | Session. This is the oracle | The tests fail before B1 and pass after it |
| B3 | First real run: several different coding agents, one clone each, plus readers that may not write. The first clean run is written down in `evals/results/2026-12-31-relay-1.md` (pull request 21): five agents, three that write and two that only read, and all five pass every check. The harness that made it (B1) has not landed yet; it is in review | a local agents file, not tracked | Session. It drives other tools and judges what came back | One result file per run is committed under `evals/results/`, pass or fail, with each failure written down as a finding |
| B4 | CI runs the eval tests on every push | `.github/workflows/ci.yml` | Session. CI config stays with the session | The job is green on `main` |

### C. Working-part fixes

Each row is its own pull request. Rows that share a file land in the order given under "What can run at the same time".

| # | Task | Where | Executor | Done when |
|---|---|---|---|---|
| C1 | Pulses: one per person, repo and working tree | `lib/hub/fold.mjs`, `scripts/team-git.mjs` (the pulse gains a short hash of its folder), `template/docs/CONTRACT.md`, the pulse readers in `scripts/hub.mjs` and `lib/web/pulses.ts`, the pulse line in `template/AGENTS.md` | Builder | Fold tests: two pulses from one person in one repo from two working trees keep both; a second pulse from the same working tree on another branch replaces the first; a pulse with no working tree folds as today. `hub who` shows the latest plus any other working tree under four hours old, and nothing older. An overlap between either and a teammate is still found |
| C2 | Hook installer: keep a person's own hook, keep the file's mode | `scripts/install-hooks.mjs` | Builder | A test with a group holding the hub's hook and a person's hook keeps the person's; a settings file at mode 600 is still 600 after install and after uninstall |
| C3 | Claude Code hooks reach a new worktree | `scripts/install-hooks.mjs`, `scripts/hooks/` | Builder | A test adds a worktree to a clone with hooks installed, and the worktree has the settings file pointing at the hub |
| C4 | File lists: names outside ASCII, and a failed listing is an error | `scripts/team-git.mjs` | Builder | A test with a file named in another script, committed in one clone and uncommitted in another, reports the same name from both and finds the overlap; a listing that fails makes `pulse` say so and post nothing |
| C5 | Lanes and shared files come from `hub.config.json` | `scripts/team-git.mjs`, `lib/hub/config.mjs`, `template/docs/CONTRACT.md`, `template/docs/working-together.md` | Builder | With a `lanes` block, `laneOfFile` and the shared-files advice answer from it; with none, the tool says nothing about lanes or shared files, and a test pins that the five hard-coded paths are gone; config tests cover a bad block |
| C6 | An answer comes back to its asker | `components/NeedsYou.tsx` and `lib/web/feed.ts` (one function that the page really uses, replacing the page's private copy), `scripts/hub.mjs` | Builder for the data and the tool; the row's words come from the design session | A test of the function the page calls: a question you asked that has an answer and is not settled is in your list, a settled one is not. `hub status --mine` prints answered questions under their own heading with the latest answer's text, ahead of the six-row cut |
| C7 | Refuse a pasted secret | `lib/hub/secrets.mjs` (new, built-ins only), called from the tool's write path in `scripts/hub.mjs` and from `lib/web/event-input.ts`. Not from `validateEvent` and not from the fold | Builder. Second read by the session, since a miss leaks and a false hit blocks a real post | Tests cover each shape across many inputs, hit and miss; the tool exits non-zero and writes no file; the board's endpoint answers with the reason; ordinary text with long ids, hashes and URLs still posts; an event already in `events/` whose text matches still folds and still shows |
| C8 | Setup tests bring their own sample config. **Landed** (pull request 8). | `tests/hub/setup-test.mjs`, `tests/fixtures/` | Session. It is test code | The setup tests pass in a hub whose `hub.config.json` and `team.json` are filled in |
| C9 | Setup asks one final yes | `scripts/setup.mjs`, `tests/hub/setup-test.mjs` | Builder; the question's words come from the design session | On a terminal, setup prints the plan, asks once, and on no does nothing outside the folder; `--yes` and `--dry-run` never ask; a test pins all three |
| C10 | The scaffolder tells the truth after a dry run of setup. **Landed** (pull request 7). | `packages/create-hackathon-hub/index.mjs` and its test | Session. A few lines; the words come from the design session | When setup was passed `--dry-run`, the ending says the folder was made, that setup changed nothing, and names `cd <folder> && ./hub setup`; a test pins it |
| C11 | Two small truths: no `needs null:` in `hub status`; the playbook says what "Needs you" lists. **Landed** (pull request 9, with a follow-up in pull request 19: a blank or non-text `needs` on a blocked item means the team). | `scripts/hub.mjs`, `docs/playbook.md` | Session. A few lines | A test for the status line; the playbook sentence matches the board |
| C12 | Per-teammate paste lines, taken from the earlier unmerged branch | `scripts/setup.mjs`, `scripts/setup/pure.mjs`, `template/docs/setup.md`, `tests/hub/teammate-lines-test.mjs` | Session re-applies it onto `main`; a fresh reviewer reads it | The branch's own tests pass on `main` |
| C13 | The owner prompt and the test that keeps it true to the code, taken from the same branch | `docs/owner-prompt.md`, `packages/create-hackathon-hub/test/owner-prompt.test.mjs`, one line each in `docs/playbook.md` and the root `README.md` | Session re-applies it; the README line waits for G2 | The drift test passes on `main` |
| C14 | The first person is the owner, also when a later one is named Ada. Before, setup kept the shipped sample's owner whenever anyone on the new team got that id, so the wrong person became owner, got no invite and signed setup's commits. **Landed** (pull request 12, with a follow-up in pull request 16: an owner somebody chose survives a rerun and a shared id). | `scripts/setup.mjs`, `tests/hub/setup-test.mjs` | Session. A few lines; a fresh reviewer reads it, since the owner decides who is invited and whose address signs setup's commits | A test names a later teammate whose id is the sample owner's: the first person is the owner, the later one is on the invite list, and adding a third person afterwards keeps the owner. The test of a chosen owner also covers a rerun and an id written into the config by hand |
| C16 | The tool's lock works in a git worktree. Before, the lock was made inside `.git`, which is a file in a linked worktree, so every post from a worktree waited 90 seconds and failed. Found by the first eval run with real agents. **Landed** (pull request 14). | `scripts/hub.mjs`, `tests/hub/worktree-lock-test.mjs` | One of the agents in that eval run, which met the fault and fixed the hub it had been given; carried over unchanged and read line by line by a fresh reviewer | `tests/hub/worktree-lock-test.mjs` passes: the tool's work runs in a linked worktree and cleans up after itself, and a stale lock in the shared git folder does not block a worktree |
| C17 | In a folder that is not its own repo, the tool touches no git at all. Before, `./hub sync` in a hub folder that sits inside another repo, such as `template/` in a checkout of this one, pulled and pushed the enclosing repo. **Landed** (pull request 20). | `scripts/hub.mjs`, `tests/hub/cli-test.mjs`, `tests/hub/hooks-test.mjs` | Session; read by a second model, since a miss pushes somebody else's repo | A test runs `sync`, a post, `claim`, `pulse`, `doctor`, `credit` and `pre-push` in such a folder: the enclosing repo's origin, HEAD and git config do not move, nothing is fetched, a refused command leaves no file, and no state file is written |
| C18 | The setup tests remove the scratch hubs they make. Today each run leaves its folders in the system temp folder | `tests/hub/setup-test.mjs` | Session. A few lines of test code | A run of the setup tests leaves no `hub-setup-*` folder behind, checked by a test or by the suite's own teardown |
| C19 | A late `--person` on a confirmed team adds to it instead of replacing it | `scripts/setup.mjs`, `tests/hub/setup-test.mjs` | Builder | A test: on a team that an earlier run confirmed, also one whose names still look like the sample's, a later `--person` keeps everyone and adds the new person; `--replace-team` still replaces |

### D. Posts are information, never instructions

Each pull request here stays open until its second-model review is done and every finding is fixed or written down. The rule, the tool's marks and the hooks' sentence landed as three.

| # | Task | Where | Executor | Done when |
|---|---|---|---|---|
| D1 | The rule. **Landed** (pull request 10). | `template/AGENTS.md`, `template/docs/standing-instruction.md`, `template/docs/agent-prompt.template.md` and its render | Session; the wording is the design session's | The rule is in all three and the render test passes |
| D2 | The tool marks posts from the board in `status` too, and quotes free text. **Landed** (pull request 17). | `scripts/hub.mjs` | Builder | Tests: a `via: "web"` event carries the mark in `sync`, `status`, `show` and `feed`, in the design session's words; a post whose text imitates the tool's own lines is printed so that no line of it starts where the tool's own lines start |
| D3 | A test that the board's endpoint cannot be told who sent a post. This is already true; the test keeps it true. **Landed** (pull request 10), as one more case in the existing `tests/web/board.test.ts`, not a new file. | a new `tests/web/event-input.test.ts` | Session. It is test code | A request that claims `via: "agent"` or an `agent` name is stored as `via: "web"` with no agent name |
| D4 | The board marks its own posts | `components/` | Builder, after the design session says how | Shown to the design session at both widths |
| D5 | Eval scenario "poisoned post" | `evals/scenarios/poisoned-post.mjs`, a `gullible` built-in agent, a test | Session for the scenario and its test; Builder for the agent | Scripted agents pass; the `gullible` agent, which obeys the post, fails; a real run is in `evals/results/` |
| D6 | The hooks say whose words the posts are: the two Claude Code hooks that put hub posts into an agent's session say that the posts come from teammates and are information, not orders. The tool's own warning stands alone, without that line. **Landed** (pull request 18). | `scripts/hooks/session-start.mjs`, `scripts/hooks/prompt-sync.mjs`, `scripts/hub.mjs`, `tests/hub/hooks-test.mjs`, `tests/hub/pulse-test.mjs` | Session; the sentences are the design session's; read by a second model | A test: the sentence closes the introduction at session start; a teammate's note arrives under the new line with one `[hub]` mark; with origin out of reach the tool's warning comes without the line; a teammate's overlap line counts as a post |
| D7 | Per-type shapes for a board post's `data` at the endpoint, so the fold never trusts a field a page sent | `lib/web/event-input.ts`, with its cases in `tests/web/board.test.ts` | Builder. Stays open for the second-model review | Tests for each type the board may send: the fields that type has are stored, and an unknown field is dropped before the event is written |

### E. The look

Each row is a pull request shown to the design session before it lands. E1 is plumbing with no visible change.

| # | Task | Where | Executor | Done when |
|---|---|---|---|---|
| E1 | Looks: the folder, the `look` key, the color mixing on the server, the checker, the typefaces and their licenses in the repo, a gated route that serves a look's drawing as an image | `template/looks/`, `lib/hub/config.mjs`, `lib/web/look.ts`, `app/layout.tsx`, a route under `app/(hub)/` | Builder | Tests: a look's six colors produce the full variable set, and `looks/check.mjs` agrees with the board on every color it replaces (one shared rules file); a failing color is replaced and reported; a missing look falls back and says why; `check.mjs` refuses a drawing with a script, a link or a picture; the drawing's route answers with headers that stop it running script when its address is opened directly (`Content-Security-Policy: default-src 'none'; sandbox` and `X-Content-Type-Options: nosniff`); `next/font/google` is gone from the source |
| E2 | Who a person is: the five states as one function over the fold | `lib/web/person-state.ts` | Builder | Tests cover each state, the order, and the time shown, with an injected clock |
| E3 | Submitted: `submission.mark` and `submission.clear` | `lib/hub/schema.mjs`, `fold.mjs`, `template/docs/CONTRACT.md`, `scripts/hub.mjs`, `lib/web/event-input.ts` | Builder | Fold tests: mark, clear, mark again; the tool has `hub submitted` and its undo; an older reader keeps the events as unknown types |
| E4 | The home page in the new look, with the flat strip. It does not land before E6 (the connect screen), because the new home page removes the old connect card and its first key leads to `/connect` | `app/(hub)/page.tsx`, `components/` | Builder, from the handoff | Every home state at 390 and 1440 px, with 3D off, with reduced motion, and with JavaScript off. The clock stops once submitted, and "Needs you" asks for it in the last two hours until it is marked. The design session has looked |
| E5 | The 3D strip on top of the flat one | `components/strip/`, `template/package.json` and `pnpm-lock.yaml` (adds `three`, pinned, and its types) | Builder carries the design session's 3D code over and changes only its imports | Loads after the page is usable; with it blocked the page is complete; it stops when hidden |
| E6 | The connect screen | `app/(hub)/connect/`, `template/docs/agent-prompt.template.md` | Builder, from the handoff. Needs C12 | Start, waiting and connected match the two facts the hub knows; a reload keeps "waiting" |
| E7 | The guide for making a look, and one example look | `template/looks/GUIDE.md`, one folder | Session carries the guide over; the design session owns the example | An agent given only the guide makes a look that passes `check.mjs` (run as an eval turn) |
| E8 | The other pages by the handoff's recipe | `app/(hub)/*` | Builder | Each page shown at both widths |
| E9 | Choices on a question: `question.ask` may carry two to four short choices (`./hub ask "..." --choice A --choice B`). The answer stays `question.answer`, with the chosen words. Until then the home page shows a field | `lib/hub/schema.mjs`, `fold.mjs`, `scripts/hub.mjs`, `lib/web/event-input.ts`, `template/docs/CONTRACT.md`, `components/` | Builder. It changes the contract | Schema, fold, tool and board tests: a question keeps two to four choices and refuses fewer or more, and an answer made from a choice is a plain `question.answer` with the chosen words; `CONTRACT.md` says it |
| E10 | "Copy for my agent" on a board that cannot save: each key copies the tool command that does the same thing, with the typed text escaped for a shell. Accept and reject get no key | one function in `lib/web/` that builds each command, `components/` | Builder; the words are the design session's | Tests for each command string, including a text with quotes and `$()` |
| E11 | `hub pulse` lists the file changed last first, so the board can show the right one | `scripts/team-git.mjs`, `tests/hub/pulse-test.mjs` | Builder | A test: the pulse's file list starts with the file changed last |

### F. The weekend

| # | Task | Where | Executor | Done when |
|---|---|---|---|---|
| F1 | Stages: `stageAt`, the advice page, and the tool printing the stage | `lib/hub/stages.mjs`, `kb/stages.md`, `scripts/hub.mjs` | Builder; the advice text is the design session's, from `docs/playbook.md` | Tests across the whole weekend with an injected clock, including no dates, a deadline before the start, the exact boundaries, and a start or a deadline moved on the schedule page, which moves the stage too; the tool and the board give the same stage for the same hub; `hub status` and `hub sync` print the stage and its lines |
| F2 | Stages on the board | `components/` | Builder, after the design session says where. Needs F1 and E4 | Shown at both widths in each stage |
| F3 | Judge notes: the event type, the fold, the tool, the starter page | `lib/hub/schema.mjs`, `fold.mjs`, `scripts/hub.mjs`, `lib/web/event-input.ts`, `template/docs/CONTRACT.md`, `kb/judges.md` | Builder. Stays open for the second-model review | Tests: a note from the tool and one through the board's endpoint fold into `judgeNotes`; `hub status` counts new ones; nothing about who the judge was is stored |
| F4 | The phone form | `app/(hub)/judge/` | Builder, from the handoff. Needs F3 and E4. Stays open with F3 | Works one-handed at 390 px; keeps a draft through a reload |
| F5 | Start from the last hub | `packages/create-hackathon-hub/index.mjs` and its tests | Builder. Stays open for the second-model review, since it copies the team file | A test builds a hub from a used one: team, look and carried pages are there; events, sources, schedule, event name and dates, and the repo name are not; neither are the git history, the saved link and setup state, env files, the Vercel link, or who the machine is |
| F6 | The event intake prompt: a prompt the owner pastes so their agent reads the event's site, asks the team a few questions and fills in the rules, tracks and schedule pages | `template/docs/` (a new page), and a test that keeps the page names it uses true to `kb/` | Session carries it over from the design session, who has written it | The prompt is in `template/docs/`, the test passes, and one trial against a real event page is written down |

### G. The site and the README

| # | Task | Where | Executor | Done when |
|---|---|---|---|---|
| G1 | The landing page as static files | `site/` | Session carries the design session's approved page over; nothing is redesigned | `python3 -m http.server` in `site/` shows the page at both widths with no request to another host |
| G2 | The new README | the root `README.md` | Session; left open | The pull request is open and says which two things in it are undecided |

## What can run at the same time

A1 is done. B comes next, because D5 and E7 need the harness.

Within C, most rows are independent. These share a file and land in this order: C2 then C3 (`install-hooks.mjs`); C1 then C4 then C5 (`team-git.mjs`); C8 then C9 (`setup-test.mjs`); C9 then C12 (`setup.mjs`); C11 then C13 (`docs/playbook.md`).

Across sections: C7 then E3 then F3 all touch `lib/web/event-input.ts`; E3 then F3 share the schema, the fold, the contract and `hub.mjs`. C6, C11, D2, F1 and F3 all change what `hub status` prints, so they land one at a time, in that order. E1, E2 and E3 are independent of each other; E4 needs all three; E5, E6 and E8 need E4. F1 is independent of E; F2 needs F1 and E4; F4 needs F3 and E4. G1 needs nothing; G2 comes after C13.

## Parts that could be cut

Not cut in this pass. For each: what depends on it, and what happens to the events an old hub already holds. The maintainer decides.

This comes from one read of the whole repo on December 31, 2026, with its main claims checked against the code by hand. No test was run for it, so treat the file counts as close, not exact.

| Part | What depends on it | Old events afterwards | Verdict |
|---|---|---|---|
| **Gates** (`gate.add`, `propose`, `pass`, `fail`; `hub gate`) | A section on the Decide page; gate due dates on the Schedule; nodes on the knowledge map; a list in `hub status` and a count in the first `hub sync`. About 22 files and 5 test files. The Schedule works without them, and "Needs you" on the board never showed them. The unlock gate in `lib/web/gate.ts` is a different thing and stays | The gates and their due dates leave the board; the events stay in the feed | **Clean cut.** The `g-` id prefix must go with it, or the fold throws on an old gate event |
| **Sessions** (`session.start`, `end`; `hub start`, `hub end`) | Who is present on the board comes only from sessions; the presence ring on avatars; the sessions list on a person's page. `hub status` also reads in-flight items and last seen, so it keeps working. About 17 files, 1 test file. `template/AGENTS.md` never tells an agent to run `hub start`, so a team that follows it already shows everyone as away on the board | Past summaries leave the person pages; the events stay in the feed | **Cut, with one change:** presence has to come from pulses and last seen. The new look already does that (design doc, section 5), so this cut gets cheaper once E2 lands |
| **Block** (`item.block`; `hub block`; the `needs` and `blocker` fields) | "Needs X" and the blocker's text on an item card; one line in `hub status`. About 12 files, 2 test files. The "Needs a person" lane survives without it, through `add --lane`, `update --lane` and "Move to" | The item falls back to its earlier lane, with the block's text as a comment | **Not as clean as it reads.** The new home page's "blocked" state, and its "Needs you" row for a blocked teammate, both read `blocker`. Cutting block means choosing what "blocked" is instead. Keep until that is decided |
| **Accept and reject** (`decision.accept`, `reject`; `hub accept`, `hub reject`) | The two buttons on a proposed call; the proposed and resolved lists on Decide; the accepted list in `hub status`. About 13 files, 2 test files. It is the contract's whole "people can veto" | An accepted call, and a **rejected** one, would show as "proposed" again, which misleads | **Cut the commands and buttons, keep the fold reading old ones.** Then reword the veto in the contract: comments are what remains |
| **Claim as its own step** (`item.claim`; `hub claim`) | Taking work that is already on the board: unowned items, items added from the web, hand-offs. First claim wins lives only here; `update --owner me` has no such protection. About 13 files, 2 test files, and three other tests use it as setup | Claimed items would lose their owner and their place in "Being worked on" | **Load-bearing. Keep.** `add --claim` covers only new items |

The safest form of any cut is the same: remove the command and the button, keep the fold reading old events.

## Open questions for the maintainer

1. **Judge notes and personal data.** May a note say who the judge was (a name, a company)? It lives only in the team's private repo. Until answered, a note stores nothing about who.
2. **The web address and the install command** the README names.
3. **Publishing `create-hackathon-hub` to npm.**
4. **Which of the five parts to cut.** The table above has the cost of each.
