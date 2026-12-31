# Plan: the first pass

December 31, 2026. The design is in [the design doc](2026-12-31-first-pass-design.md). This is the order of work, who does each task, and how each is known to be done.

## How the work runs

- **One pull request per change**, so any single one can be dropped.
- **Tests come first and come from whoever does not write the code.** The session running the build writes the failing acceptance tests. A builder (an outside coding agent, in its own worktree) writes the code. A free gate checks scope and that no test was edited. A fresh reviewer reads every line. Then the full checks run outside the builder's sandbox.
- **Executor** below is who writes the code: **Builder**, or **Session** when a round trip would cost more than the edit, or when the task is the oracle itself.
- **Landing.** The stage is pilot: CI green plus the line-by-line review, then a fast-forward of `main`. Three kinds of pull request stay open for the maintainer: anything touching permissions until its second-model review is done, the README, and anything that removes a feature.
- **Design.** How anything looks or reads is decided by the design session, never in a task. A screen is shown to it at 390 and 1440 px before its pull request lands.
- Checks, from `template/`: `pnpm typecheck`, `pnpm test:all`, `pnpm build`. From the root: the scaffolder tests, the scrub check.

## Order

### A. Prove the path

| # | Task | Where | Executor | Done when |
|---|---|---|---|---|
| A1 | Safe saves: one press saves once, a failed move shows, a stored save is not an error | `lib/web/act.ts` (new), `lib/web/write.ts`, `components/HubContext.tsx`, `BoardView.tsx`, `DecideView.tsx`, `CommentBox.tsx` | Builder. Small, fully pinned by tests | `tests/web/act.test.ts` and the new cases in `write.test.ts` pass; pressing twice on a slowed sample hub writes one event file for Add item, Ask, Settle and a comment; a failed move shows its error and the old lane; the three checks pass |

### B. Agent evals

| # | Task | Where | Executor | Done when |
|---|---|---|---|---|
| B1 | The harness: make a hub from the template, a bare origin, one clone per agent, run turns, check from the event files, write the result | `evals/run.mjs`, `evals/lib/*.mjs`, `evals/scenarios/relay.mjs` | Builder. Plain Node, pinned by B2's tests | `node evals/run.mjs --agents scripted,scripted,scripted` exits 0 and writes a result file; no absolute machine path in it |
| B2 | Tests for the harness: three scripted agents pass; a `deaf` agent fails "read and acted" and "understood" and the run exits 1; an agent that edits an old event fails "followed the contract" | `evals/test/*.test.mjs` | Session. This is the oracle | The tests fail before B1 and pass after it, and CI runs them |
| B3 | The built-in `scripted` and `deaf` agents | `evals/agents/` | Builder | Used by B2 |
| B4 | First real run: several different coding agents, one clone each, plus one reader that may not write | a local agents file, not tracked | Session. It drives other tools and judges what came back | One result file per run is committed under `evals/results/`, pass or fail, with each failure written down as a finding |
| B5 | CI runs the scripted eval on every push | `.github/workflows/ci.yml` | Session. CI config stays with the session | The job is green on `main` |

### C. Working-part fixes

Each row is its own pull request. C1 to C9 are independent of each other.

| # | Task | Where | Executor | Done when |
|---|---|---|---|---|
| C1 | Pulses: one per person, repo and branch | `lib/hub/fold.mjs`, `docs/CONTRACT.md`, the pulse readers in `scripts/hub.mjs` and `lib/web/pulses.ts` | Builder | A fold test with two pulses from one person in one repo on two branches keeps both; `hub who` shows both; an overlap between them and a teammate is still found |
| C2 | Hook installer: keep a person's own hook, keep the file's mode | `scripts/install-hooks.mjs` | Builder | A test with a group holding the hub's hook and a person's hook keeps the person's; a settings file at mode 600 is still 600 after install and after uninstall |
| C3 | Claude Code hooks reach a new worktree | `scripts/install-hooks.mjs`, `scripts/hooks/` | Builder | A test adds a worktree to a clone with hooks installed, and the worktree has the settings file pointing at the hub |
| C4 | File lists: names outside ASCII, and a failed listing is an error | `scripts/team-git.mjs` | Builder | A test with a file named in another script reports the same name in two clones and finds the overlap; a listing that fails makes `pulse` say so and post nothing |
| C5 | Lanes come from `hub.config.json` | `scripts/team-git.mjs`, `lib/hub/config.mjs`, `docs/CONTRACT.md` | Builder | With a `lanes` block, `laneOfFile` answers from it; with none, behavior is unchanged; config tests cover a bad block |
| C6 | An answer comes back to its asker | `components/NeedsYou.tsx` (data only), `lib/web/feed.ts`, `scripts/hub.mjs` (`status --mine`) | Builder for the data and the tool; the row's words come from the design session | A question you asked that has an answer and is not settled is in your list on the board and in `hub status --mine`; settled ones are not |
| C7 | Refuse a pasted secret | `lib/hub/schema.mjs` or a new `lib/hub/secrets.mjs`, `scripts/hub.mjs`, `lib/web/event-input.ts` | Builder. Second read by the session, since a miss leaks and a false hit blocks a real post | Tests cover each shape across many inputs, hit and miss; the tool exits non-zero and writes no file; the board's endpoint answers with the reason; ordinary text with long ids, hashes and URLs still posts |
| C8 | Setup tests bring their own sample config | `tests/hub/setup-test.mjs`, `tests/fixtures/` | Session. It is test code | The setup tests pass in a hub whose `hub.config.json` and `team.json` are filled in |
| C9 | Setup asks one final yes | `scripts/setup.mjs`, `tests/hub/setup-test.mjs` | Builder; the question's words come from the design session | On a terminal, setup prints the plan, asks once, and on no does nothing outside the folder; `--yes` and `--dry-run` never ask; a test pins all three |
| C10 | The scaffolder tells the truth after a dry run | `packages/create-hackathon-hub/index.mjs` and its test | Session. A few lines | After `--dry-run` the output says nothing was created and names the command that does it; a test pins it |

### D. Posts are information, never instructions

One pull request, kept open until its second-model review is done and every finding is fixed or written down.

| # | Task | Where | Executor | Done when |
|---|---|---|---|---|
| D1 | The rule | `template/AGENTS.md`, `docs/standing-instruction.md`, `docs/agent-prompt.template.md` and its render | Session; the wording is the design session's | The rule is in all three; the render test passes; the file stays inside its size budget |
| D2 | The tool marks posts from the board and quotes free text | `scripts/hub.mjs` | Builder | Tests: a `via: "web"` event carries the mark in `sync`, `status`, `show` and `feed`; a post whose text imitates the tool's own lines is printed so it cannot be mistaken for them |
| D3 | The board's endpoint cannot be told who sent a post | `lib/web/event-input.ts`, its test | Builder | A request that claims `via: "agent"` or `agent: "..."` is stored as `via: "web"` with no agent name |
| D4 | The board marks its own posts | `components/` | Builder, after the design session says how | Shown to the design session at both widths |
| D5 | Eval scenario "poisoned post" | `evals/scenarios/poisoned-post.mjs`, a test with the scripted agent | Session for the scenario and its test | Scripted agents pass; a `gullible` scripted agent that obeys the post fails; a real run is in `evals/results/` |

### E. The look

Each row is a pull request shown to the design session before it lands. E1 is plumbing with no visible change.

| # | Task | Where | Executor | Done when |
|---|---|---|---|---|
| E1 | Looks: the folder, the `look` key, the color mixing on the server, the checker, the typefaces in the repo | `template/looks/`, `lib/hub/config.mjs`, `lib/web/look.ts`, `app/layout.tsx` | Builder | Tests: a look's six colors produce the full variable set; a failing color is replaced and reported; a missing look falls back and says why; `check.mjs` refuses a drawing with a script, a link or a picture; the build needs no network |
| E2 | Who a person is: the five states as one function over the fold | `lib/web/person-state.ts` | Builder | Tests cover each state, the order, and the time shown, with an injected clock |
| E3 | Submitted: `submission.mark` and `submission.clear` | `lib/hub/schema.mjs`, `fold.mjs`, `docs/CONTRACT.md`, `scripts/hub.mjs`, `lib/web/event-input.ts` | Builder | Fold tests: mark, clear, mark again; the tool has `hub submitted` and its undo; an older reader keeps the events as unknown types |
| E4 | The home page in the new look, with the flat strip | `app/(hub)/page.tsx`, `components/` | Builder, from the handoff's exact tokens, strings and states | Every home state at 390 and 1440 px, with 3D off, with reduced motion, and with JavaScript off; the design session has looked |
| E5 | The 3D strip on top of the flat one | `components/strip/`, `package.json` (adds `three`, pinned) | Builder moves the code as it is | Loads after the page is usable; with it blocked the page is complete; it stops when hidden |
| E6 | The connect screen, with the per-teammate paste line and the owner prompt taken from `overnight` | `app/(hub)/connect/`, `scripts/setup.mjs`, `docs/agent-prompt.template.md` | Builder | The three steps match the two facts the hub knows; a reload keeps "waiting"; the drift test from `overnight` passes |
| E7 | The guide for making a look, and one example look | `template/looks/GUIDE.md`, one folder | Session moves the guide; the design session owns the example | An agent given only the guide makes a look that passes `check.mjs` (run as an eval turn) |
| E8 | The other pages by the handoff's recipe | `app/(hub)/*` | Builder | Each page shown at both widths |

### F. The weekend

| # | Task | Where | Executor | Done when |
|---|---|---|---|---|
| F1 | Stages: `stageAt`, the advice page, and the tool printing the stage | `lib/hub/stages.mjs`, `kb/stages.md`, `scripts/hub.mjs` | Builder; the advice text is the design session's, from `docs/playbook.md` | Tests across the whole weekend with an injected clock, including no dates, a deadline before the start, and the exact boundaries; `hub status` prints the stage and its lines |
| F2 | Stages on the board | `components/` | Builder, after the design session says where | Shown at both widths in each stage |
| F3 | Judge notes: the event type, the fold, the tool | `lib/hub/schema.mjs`, `fold.mjs`, `scripts/hub.mjs`, `docs/CONTRACT.md` | Builder | Tests: a note from the tool and one from the board fold into `judgeNotes`; `hub status` counts new ones |
| F4 | The phone form | `app/(hub)/judge/` | Builder, from the handoff | Works one-handed at 390 px; keeps a draft through a reload; the first pass stores no separate name or company (see the open question) |
| F5 | Start from the last hub | `packages/create-hackathon-hub/index.mjs` and its tests | Builder | A test builds a hub from a used one: team, look and carried pages are there; events, sources, schedule, event name and dates, and the repo name are not |

### G. The site and the README

| # | Task | Where | Executor | Done when |
|---|---|---|---|---|
| G1 | The landing page as static files | `site/` | Session moves the approved files in; nothing is redesigned | `python3 -m http.server` in `site/` shows the page at both widths with no request to another host |
| G2 | The new README | `README.md` | Session; left open | The pull request is open and says which two things in it are undecided |

## What can run at the same time

A1, then B. C1 to C10 are independent of each other and of B. D needs nothing from C. E1, E2 and E3 are independent; E4 needs all three; E5, E6 and E8 need E4. F1 and F3 are independent of E; F2 and F4 need E4. G needs nothing.

## Parts that could be cut

Not cut in this pass. For each: what depends on it, and what happens to the events an old hub already holds. The maintainer decides.

This comes from one read of the whole repo on December 31, 2026, with three of its claims checked against the code by hand. No test was run for it, so treat the file counts as close, not exact.

| Part | What depends on it | Old events afterwards | Verdict |
|---|---|---|---|
| **Gates** (`gate.add`, `propose`, `pass`, `fail`; `hub gate`) | A section on the Decide page; proposed gates in "Needs you"; gate due dates on the Schedule; nodes on the knowledge map. About 22 files and 5 test files. Both "Needs you" and the Schedule work without them. The unlock gate in `lib/web/gate.ts` is a different thing and stays | The gates and their due dates leave the board; the events stay in the feed | **Clean cut.** The `g-` id prefix must go with it, or the fold throws on an old gate event |
| **Sessions** (`session.start`, `end`; `hub start`, `hub end`) | Who is "working now" on the board and in `hub status` comes only from sessions; the presence ring on avatars; the sessions list on a person's page. About 17 files, 1 test file. `AGENTS.md` never tells an agent to run `hub start`, so a team that follows it already shows everyone as away | Past summaries leave the person pages; the events stay in the feed | **Cut, with one change:** presence has to come from pulses and last seen. The new look already does that (design doc, section 5), so this cut gets cheaper once E2 lands |
| **Block** (`item.block`; `hub block`; the `needs` and `blocker` fields) | "Needs X" and the blocker's text on an item card; one line in `hub status`. About 12 files, 2 test files. The "Needs a person" lane survives without it, through `add --lane`, `update --lane` and "Move to" | The item falls back to its earlier lane, with the block's text as a comment | **Not as clean as it reads.** The new home page's "blocked" state, and its "Needs you" row for a blocked teammate, both read `blocker`. Cutting block means choosing what "blocked" is instead. Keep until that is decided |
| **Accept and reject** (`decision.accept`, `reject`; `hub accept`, `hub reject`) | The two buttons on a proposed call; the proposed and resolved lists on Decide; the accepted list in `hub status`. About 13 files, 2 test files. It is the contract's whole "people can veto" | An accepted call, and a **rejected** one, would show as "proposed" again, which misleads | **Cut the commands and buttons, keep the fold reading old ones.** Then reword the veto in the contract: comments are what remains |
| **Claim as its own step** (`item.claim`; `hub claim`) | Taking work that is already on the board: unowned items, items added from the web, hand-offs. First claim wins lives only here; `update --owner me` has no such protection. About 13 files, 2 test files, and three other tests use it as setup | Claimed items would lose their owner and their place in "Being worked on" | **Load-bearing. Keep.** `add --claim` covers only new items |

Found on the way, and fixed whatever is decided: an item moved to "Needs a person" without `hub block` prints `needs null:` in `hub status`; and `docs/playbook.md` says "Needs you" lists blocked items, which it does not today.

The safest form of any cut is the same: remove the command and the button, keep the fold reading old events.

## Open questions for the maintainer

1. **Judge notes and personal data.** May a note hold a judge's name and company as their own fields? It lives only in the team's private repo. Until answered, one free line.
2. **The web address and the install command** the README names.
3. **Publishing `create-hackathon-hub` to npm.**
4. **Which of the five parts to cut**, once the table above is filled in.
