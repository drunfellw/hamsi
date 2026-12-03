# 0009. AI governance: people decide, every agent run is on record, and limits are Hamsi's

- **Date:** 2026-12-01
- **Status:** Accepted.

## Context

With agents doing most steps on their own, the company needs rules that do not depend on anyone
remembering them: who may decide what, what an agent may run unattended, how to stop them all, and a
record that shows afterwards what happened.

## Decision

- **People decide.** Approving a design, finishing a task and deploying are a signed-in person's.
  A token (Claude Code, the runner) can fetch its person's tasks and report, nothing more.
- **Every run on record.** A `runs` row per agent step: the task, the step, the agent profile, the
  model, the person whose token ran it, the computer, how it ended (sent, passed, sent back,
  stopped, failed), its time and, from the runner, its turns and cost. Admins see them under
  **Admin → AI**; each task's memory note lists its own.
- **Limits.** `agents.maxRounds` (3): after that many send-backs by agent checks, the agent waits
  until a person lets it go on. `agents.maxTurns` (80) caps a runner's Claude Code session.
  `agents.allow` is the only tool list the runner gives Claude Code (`dontAsk` refuses the rest).
- **A switch.** `agents.paused` stops all new agent work at once; reports already under way still land.
- **The team's own rules** go in `docs/governance.md`, which the kit adds and HAMSI.md points to.
- **No commands through data.** A model ID holds letters, digits and `. _ : - [ ]` only, and a runner
  rule no quotes, `&`, `|`, `<`, `>`, `^`, `%` or `!`: both reach a command line on someone's computer.
  `hamsi.py` refuses them too, and reads only files inside its docs folder.
- **Decisions see what the person saw.** Approving or sending back carries the stage the page showed;
  when the task moved on meanwhile, Hamsi refuses and asks to look again. Taking a design step away is
  deciding the design, so only someone who may approve it does; a design step is added only before the work.

## Consequences

- Nothing an agent does is silent: the history, the memory note and the runs table say who and where.
- Interactive sessions still ask their person for permission as Claude Code always does; the allow
  list applies to unattended runs.
