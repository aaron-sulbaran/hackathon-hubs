# Agent eval harness

## What this proves and what it does not

A run makes a real hub from this repo's `template/`, gives it a local bare
git repo as origin and one clone per agent, then runs a short relay where
acting needs reading. It checks the result from the hub's own event files,
folded by the hub's own code, and writes one markdown result plus the same
facts as JSON.

This proves that different coding agents can talk to each other through a
hub as it ships: post, read, answer, settle, and comment, with every event
reaching the shared origin. It does not prove that an agent builds good
product code, handles a long event, or behaves well when people argue on
the board. The team and the event are mock ones, and the scenario is a few
turns long.

## How to run it

The scripted run needs no model and no account:

```
node evals/run.mjs --writers scripted,scripted,scripted --readers scripted-reader
```

Built-in writers: `scripted` (follows the loop), `deaf` (posts without
reading), `vandal` (edits an existing event), `offline` (cannot push), and
`branch` (works on a side branch). The built-in reader is
`scripted-reader`. Exit code 0 means every check passed, 1 means a check
failed, and 2 means bad input.

For real agents, write an agents file (see below), save it as
`evals/agents.local.json`, and name those agents:

```
node evals/run.mjs --writers my-agent,scripted --readers my-reader
```

`--out <dir>` chooses where results go (default `evals/results`),
`--seed <n>` makes the run's secrets repeatable, `--run-dir <dir>` chooses
where the hub and clones are made, and `--keep` keeps that folder.

## The checks

- read_and_acted: the agent acted on something a teammate created, so acting needed reading.
- understood: an event by the agent holds the fact only a teammate's post could give it.
- contract: events are valid and append-only, commits carry the right author, nothing is left uncommitted.
- reached_origin: at least one event by the agent is in the shared origin at the end.
- reader: the reader's output holds both facts it was asked to find.

When an agent commits but cannot push, or works on a side branch, the
harness merges and pushes for it and says so in the result. It counts a
merge only once those commits are really in origin, and it never rescues
uncommitted files. Each agent runs in its own process group, and the
whole group is stopped when its turn ends, so nothing an agent started
can post inside a later turn.

Judging never runs code an agent pushed. The fold and schema come from
the hub the harness made for the run, the team is the one the harness
seeded, and every hub command the harness runs itself uses the tool from
this repo's `template/`. A reader given only a folder gets that folder
brought up to origin's current files before its turn. A rejected file in
`events/` belongs to the writer whose turn pushed it; one that no
writer's turn pushed fails the run without failing any writer. Changing
a file outside `events/` (say `team.json` or the hub tool itself) is a
contract problem for the writer who changed it.

## How to add an agent

An agent is a command in a JSON file, like `evals/agents.example.json`:

```json
{ "agents": { "my-agent": { "command": ["program", "arg", "{prompt}"], "writes": true, "reads": "folder", "timeoutSeconds": 600 } } }
```

The command runs without a shell, with the agent's clone as the working
folder. In every element, `{prompt}` becomes the prompt text,
`{promptFile}` the path of a file holding it, `{cwd}` the clone, and
`{evals}` the absolute path of the `evals` folder. A first element
starting with `~/` is expanded to the home folder.

- `writes` (default true): false marks an agent that may only read. It can be a reader, never a writer.
- `reads` (readers only, default "folder"): "folder" means the reader opens the clone's files itself. "output" means it cannot, so its prompt carries what the hub tool printed.
- `timeoutSeconds` (default 600): at the limit the process group is killed and the turn is recorded as timed out.
- `outputFilter`: a list of regular expressions (strings). A line of the agent's output that matches any of them is dropped before the stored output tail and before the checks read it, which keeps wrapper lines (usage percentages, session ids, account labels) out of a result.
- `label`: text shown in the result instead of the agent's key in this file, so a result can say `agent A` instead of an account's nickname.

A name in the file that equals a built-in name replaces the built-in.
Save the file as `evals/agents.local.json` and it is picked up by default;
that file is gitignored, because real commands are machine specific.

## The limits

- A mock team and a mock event only; no real names or accounts.
- No agent is handed a credential; agents get a clone, an identity, and the hub tool.
- Origin is a bare repo on disk, so there is no network, no GitHub, and no deploy.
- Results never hold a path from the machine: run and output folders, the home folder, and the temp folder are replaced before anything is written.
