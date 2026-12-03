# 0008. A few words start a task anywhere: HAMSI.md, hamsi.py and the runner

- **Date:** 2026-12-01
- **Status:** Accepted. Changes how prompts reach Claude Code; [0001](0001-hamsi-generates-commands-it-never-runs-ai.md) still holds for the server.

## Context

Copying a long prompt is slow, and it has to work in the Claude Code desktop app, a terminal and an
IDE alike. The team also wants the agent steps (the work, the agent's review and test) to run on their
own computers without anyone pasting anything, and to start them from Hamsi.

## Decision

- **The kit.** Hamsi installs a small docs kit into a project's docs folder (admin, one click; it adds
  what is missing and never overwrites the team's files): `HAMSI.md`, `hamsi.py`, `hamsi.json`
  (Hamsi's address and the project, no secrets), agent profiles, task types, `governance.md` and short
  templates for the project's own docs. In the code folder it adds a three-line `CLAUDE.md` and
  `AGENTS.md` when there are none, so any session finds the docs.
- **A few words.** For a project with the kit, Hamsi offers `Do Hamsi task ACM-0012. Start with
  docs/HAMSI.md.` Claude reads HAMSI.md and runs `python docs/hamsi.py start ACM-0012`, which prints the
  brief: the task, the agent profile, the type's playbook, the documents to read (named, not copied:
  they are in the code folder) and how to finish. `python docs/hamsi.py done ACM-0012` sends the report
  (and the design or the lab test) and prints what happens next.
- **The script is thin.** Python's standard library only, one request per command, one file. The
  server builds every brief, so dozens of projects change by updating Hamsi; `hamsi.py update`
  fetches a newer script. Tokens live in `~/.hamsi/config.json`, never in the repository.
- **The runner.** `hamsi.py run KEY` takes each agent step in turn: it fetches the brief itself, gives
  it to `claude -p` on stdin (`--permission-mode dontAsk`, only the tools Hamsi allows), and sends
  Claude's last message to Hamsi as the report, with the design or lab test from disk. Claude never
  needs permission to run a command to report. When Hamsi refuses the report (no lab test, no
  verdict), Claude gets one more go in the same session (`--resume`). It stops where a person decides.
  `hamsi.py watch` takes the tasks a person queued with **Run on my computer** in Hamsi. A runner
  only ever runs its own person's tasks.

## Consequences

- The server still never calls a model; the person's own Claude Code does, on their computer.
- The kit needs the docs folder inside the code folder. Without it, Hamsi offers the whole prompt as before.
- Claude Code must be signed in on the computer (`claude`, then `/login`) before the runner can use it.
