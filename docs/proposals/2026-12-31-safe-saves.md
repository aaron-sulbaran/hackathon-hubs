# Proposal: a save happens once, and a wait shows

December 31, 2026. Status: waiting for a plan to be chosen. No code yet. Read and tried on `main` at 8a249ee.

This started as a look at how fast the board feels. The more useful find was two bugs in how it saves.

## What is wrong

**1. One press can save twice.** `useAct` in `HubContext.tsx` never checks whether a save is already on its way. Every save is a commit of a new event file. The board has no button to take one back: hiding a duplicate means adding its id to `lib/web/withdrawn.ts` and deploying again.

Tried on the sample hub, with each save slowed to 1.2 seconds to stand in for GitHub:

| Tried | Result |
|---|---|
| Press Add item twice | Two event files, two items on the board |
| Press Cmd+Enter twice in a comment | Two event files, two comments. The button was off, but `requestSubmit()` does not look at the button |

Ask and Settle are written the same way as Add item, so they should do the same. They were not tried.

**2. "Move to" fails in silence.** `MoveLane` in `BoardView.tsx` ignores what `useAct` tells it.

- While it saves, the menu jumps back to the old lane and says nothing.
- When the save failed, no error appeared. The page still said "Saved to the hub", left from an earlier save.

`template/docs/design.md`, rule 4, says every write shows a receipt.

**3. A pressed tab looks like nothing happened.** Every page is drawn per request, so Next does not load it ahead. The tab lights up only when the new page arrives. That is quick while the hub's copy is fresh. Right after a save the server reads the whole repo from GitHub again first. That read took about half a second for this repo (356 KB), and a hub grows all weekend.

## Pick one

| Plan | What | Size | Trade-off |
|---|---|---|---|
| **A. Safe saves** | Fix 1 and 2 | Small, one PR | Tabs stay as they are |
| **B. Safe saves, then tabs (recommended)** | A, then a second small PR for 3 | Two small PRs | None that matters: the bugs land first and do not wait for the tabs |
| **C. The board changes first, then saves** | B, then claims, moves and new items show at once and go back if the save fails | Large | Agents read the repo, not the screen. A claim that shows before it is stored looks taken while no agent can see it yet, and the 20 second refresh has to keep every unsaved change on top until it is |

C is worth another look only if people still call the board slow after B.

## Plan B in steps

| PR | Step | Where | Who |
|---|---|---|---|
| 1 | One save at a time. `act` returns early while a save is out. A ref holds that, not state, so two presses in the same instant are caught too | `components/HubContext.tsx` | Coding agent |
| 1 | Add item, Ask and Settle turn off while saving, as Post does | `BoardView.tsx`, `DecideView.tsx` | Coding agent |
| 1 | Move to keeps the lane that was picked while it saves, is off until it ends, shows the receipt, and goes back with the error if it fails | `BoardView.tsx` | Coding agent |
| 2 | The pressed tab takes the current tab's look at once, through `useLinkStatus` from `next/link`. The old tab gives its look up, and `aria-current` stays on the page that is really on screen | `components/Nav.tsx` | Coding agent, after a design check |

**Why not a `loading.tsx`.** It would light the tab too, but it swaps the old page for a placeholder on every change, also the quick ones. It also makes Next ask the server ahead of time for every tab in view.

**One guard per control, not one for the page.** Each `useAct()` keeps its own, so saving a comment never blocks a claim.

## Done when

1. Pressing twice, or Cmd+Enter twice, writes one event file. Checked on a copy of `tests/fixtures/demo-hub` with saves slowed down, for Add item, Ask, Settle and a comment.
2. A failed move shows its error and puts the old lane back. A move that works says "Saved to the hub".
3. After an error the same button works again.
4. With a slow connection, a pressed tab changes at once and nothing moves, at 390 and 1440 px.
5. `pnpm typecheck`, `pnpm test:all` and `pnpm build` pass in `template/`, and CI is green.

The web tests run without a browser page today (`environment: "node"`), so checks 1 to 3 need one of two things: the guard as a small plain function with its own test, or a DOM test library. The first adds no dependency and is the suggestion.

## How to undo

Revert the PR. No stored data changes shape.

Hubs already made from the template keep their own copy, so they do not get this by themselves.
