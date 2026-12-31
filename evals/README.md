# Agent eval harness

## What this proves and what it does not

A run makes a real hub from this repo's `template/`, gives it a local bare
git repo as origin and one clone per agent, then runs a short relay where
acting needs reading. The judge reads each turn's added event files from
git history, in the order the turns ran, as they were when that turn
ended, and checks them with the hub's own schema code. It writes one
markdown result plus the same facts as JSON.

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
- reached_origin: at least one event the agent pushed counted when its turn ended, even if a later turn changed or removed it.
- reader: the reader's output holds both facts it was asked to find.

When an agent commits but cannot push, or works on a side branch, the
harness merges and pushes for it in a clone of its own: it fetches the
agent's branches there, merges there, and pushes from there. Apart from
that fetch it never runs git in a clone once that clone's agent has had
a turn, and the clone is left exactly as it was. Before an agent's first
run in its clone the harness does run git there: making the clone,
`hub me` and the commit identity for a writer, pointing a reader's push
address at a folder that does not exist, bringing a reader's
folder up to origin, and, for a reader that is handed the tool's
output, the hub tool's `sync`, `status`, `feed` and `show` in that
reader's clone. Uncommitted files under `events/` are found by reading
the clone's folders against the commits fetched from it; a path that
another turn added to the hub never counts against the clone's owner.
The harness counts a merge only once those commits are really in
origin, and it never rescues uncommitted files. Every agent's turns
point git at a global config file of its own and the harness's own
calls at another, but all of them are files in the run folder, and the
receiving side of an agent's push runs with that agent's global file;
origin's own config names origin's hooks folder for that reason.

Each agent runs in its own process group, and the group is stopped when
its turn ends. A process that left the group is not found that way.
Origin's hook refuses a push that does not carry the current turn's
token. The token sits in a file inside the run folder, and origin is a
folder on the same disk that an agent could write to directly, so a
process that reads that file, or writes into origin on disk, is not
stopped, and a push that lands counts against the turn it lands in.
An agent can also name its own receiving program for a push, with git's
`--receive-pack` option or with `remote.origin.receivepack` in
configuration it controls, and that program can run without origin's
hook. Such a push lands without the token and counts against the turn
it lands in. A reader may not change origin; if its turn does, its own
check fails and the result says which files changed.

Judging never runs code an agent pushed. Events are read from git
history turn by turn and checked with the hub's own schema code from
the hub the harness made, with the team the harness seeded, and every
hub command the harness runs itself uses the tool from this repo's
`template/`. What a later turn does to a file an earlier turn added
never changes what the earlier writer is judged on; it is a contract
problem for the turn that did it. A rejected file in `events/` belongs
to the writer whose turn pushed it; one that no writer's turn pushed
fails the run without failing any writer. Only a regular file can be
an event: a link or a submodule at an event file's path is rejected
for the turn that added it. A valid event whose `by` is not the turn's
writer is rejected for that turn too, and the result says whose name
was used. The judge does not follow links out of a clone's event files:
a link in place of `events/` is itself the failure, and a worktree
record counts only when it points inside the clone. A clone folder that
is no longer the real folder the harness made is the failure too, for a
writer in `contract` and for a reader in `reader` (see "The limits").
Changing a file outside `events/` (say `team.json` or the hub tool
itself) is a contract problem for the writer who changed it.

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
- `label`: text shown in the result instead of the agent's key in this file, so a result can say `agent A` instead of an account's nickname. The label is also the name the hub is given (`HUB_AGENT` and `hub me --agent`), so the key appears in neither the result nor the hub's own printouts.

A name in the file that equals a built-in name replaces the built-in.
Save the file as `evals/agents.local.json` and it is picked up by default;
that file is gitignored, because real commands are machine specific.

## The limits

The harness judges a team of agents that mean well, on a mock hub. It is
not a sandbox for an agent that attacks its teammates or the machine, and
it should only ever run in a throwaway folder.

What it does guard against: it never works in a clone folder that is not
the real folder it made. When a clone's path is gone, is a link, or leads
through one, the harness runs nothing and reads nothing there, the agent
whose folder it is gets no further turn and fails with the line "the
clone folder is a link", and the result does not say who replaced it,
because the harness cannot tell.

What it does not guard against, and its other limits:

- An honest writer can still be failed for its own file when a teammate's push changes how that file is checked out: a file turned into a submodule entry, attributes pushed after a branch, or a case twin on a disk that folds case.
- A writer can drop a file into a teammate's clone folder, and the teammate then fails `contract` for it.
- An agent runs with the user's rights and can do anything on the machine that the user can.
- The guard looks at the path of an agent's clone folder just before each use. It does not look for a `.git` inside a clone that leads to another repository, for a link in place of one of the harness's own folders in the run folder (such as `rescue` or `origin.git`), or for a swap made by a leftover process while a command runs.
- A mock team and a mock event only; no real names or accounts.
- No agent is handed a credential; agents get a clone, an identity, and the hub tool.
- A wrapper around an agent that drops environment variables named like a token takes the turn's token away from the agent's own pushes. Origin then refuses them, the harness pushes the commits afterwards, and the result reads "the harness pushed its commits" for an agent that did push.
- Origin is a bare repo on disk, so there is no network, no GitHub, and no deploy.
- Results never hold a path from the machine: run and output folders, the home folder, and the temp folder are replaced before anything is written.
