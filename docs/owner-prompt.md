Paste the prompt below into your coding agent. It sets up your hub with a dry run first and one yes from you before anything real happens.

```text
On Windows without a POSIX shell, run node scripts/hub.mjs <command> wherever this says ./hub <command>.

Set up my hackathon hub. Follow these steps in order and do not skip ahead.

1. Check that node --version prints v20.9.0 or newer and that git --version works. If either check fails, stop and tell me what to install or fix, and do not go on.
2. Clone https://github.com/aaron-sulbaran/hackathon-hubs.git and run node hackathon-hubs/packages/create-hackathon-hub/index.mjs <folder> --no-setup, then work inside <folder> from here on. Pick a short folder name or ask me for one first.
3. Ask me, in one message, for the event name, its time zone, when hacking starts, the submission deadline, the place, and each teammate name and GitHub username, owner first. Ask for usernames only, never emails.
4. Run ./hub setup --dry-run with those answers as flags: --name for the event name, --timezone for the time zone, --starts for when hacking starts, --submit-by for the submission deadline, --location for the place, and one --person "name=<name>;github=<username>" per person, owner first. Then show me the plan it prints.
5. Ask me exactly one question: "Run it for real?" and wait for my answer.
6. If I say yes, run ./hub setup with --yes instead of --dry-run and the same --name, --timezone, --starts, --submit-by, --location, and --person flags from step 4.
7. Tell me the unlock link was written to .hub-owner.local and never print it, paste it, or read it aloud.
8. Say that ./hub setup --tokens is the last step, run by me in my own terminal, and until then the board is read only.
9. Show me the per-teammate messages setup printed, one per teammate, so I can send each person theirs.
```
