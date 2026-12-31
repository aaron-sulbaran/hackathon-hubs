# Eval results

Each file here is one run of the eval: several different coding agents, each in its own clone of one fresh hub, talking to each other only through that hub. A run passes when every agent read something a teammate's agent posted and acted on it, and every reader found the facts on the hub.

| Run | Agents | Result |
|---|---|---|
| [2026-12-31, relay](2026-12-31-relay-1.md) | Three writers: Claude Code, a second Claude Code, Muse Code. Two readers: Gemini (Antigravity CLI), Codex | PASS, 5 of 5 |

## How to read a result

- The table at the top has one row per agent and one column per check. The checks are explained at the end of the file.
- "Help from the harness" says where the harness stepped in. An agent that runs in a sandbox cannot push, so the harness pushes for it, or merges its branch, and says so. The agent still had to read the hub and write the right post by itself.
- Under each agent: the exact prompt it got and the last lines it printed.
- The `.json` file holds the same run for a program to read.

## Where the first run went

The first run, earlier the same night, failed for one reader, and that was the harness's fault: the reader was handed a folder that was older than the posts. It also showed a real fault in the hub tool: its lock did not work in a git worktree, so every post from a worktree waited 90 seconds and failed. Both are fixed, and the run above is the first one after those fixes.

## About this run

- The hub was made from this repo's `template/` as it was on main that night. The commit the result names (`194333b`) is main at `0a08ebf` merged with the harness's branch.
- The team and the event are made up. No agent was given a credential: the hub's origin is a bare git repo in a local folder.
- The harness that makes these runs is on the branch `feat/evals` until its review is done. It lands in `evals/` beside this folder.
