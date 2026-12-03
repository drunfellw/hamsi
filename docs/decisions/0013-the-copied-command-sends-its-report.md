# 0013. The copied command sends its report back with a task key

- **Date:** 2026-12-03
- **Status:** Accepted. Changes how the copied command of [0001](0001-hamsi-generates-commands-it-never-runs-ai.md)
  ends. The kit and runner of [0008](0008-hamsi-kit-and-runner.md) and `/hamsi` stay as they are.

## Context

Without the kit, a task runs from a command a person copies. Its prompt ended with "tell me to type /copy
and paste it into Hamsi". People missed that line or forgot the paste: work that was done stayed In
Progress, and its checks never started. The other ways (the kit, the runner, `/hamsi`) send the report
themselves, but each needs a personal token set up on the computer first.

## Decision

- **The copied command carries a task key.** `htk_<task>_<person>_<step>_<expires>_<signature>`: one
  step (design, work, review or test) of one task, for the person who copied it. A key derived from the
  data folder's secret signs it (HMAC-SHA256), so Hamsi stores nothing for it. It stays the same all day,
  so the command does too, and it works for 14 to 15 days.
- **The prompt ends with a Finish step.** A `curl` line (a bash heredoc, with a PowerShell variant) sends
  the report with the key to `/api/agent/tasks/<KEY>/report`. Hamsi answers with what comes next, as it
  does for `/hamsi`. When the report cannot be sent, the agent shows it and the person pastes it.
- **The key opens almost nothing.** Only that task's `state` and `report`, as that person, under the
  rules their own agent has: a task reassigned since, or a check that is not theirs, still refuses it. A
  key for one step cannot send another step's report, so a work session that sends twice, or adds a
  verdict, does not pass the review. A person made inactive takes their keys along. A changed or expired
  key gets a 401 that says to copy the command again.
- **Only when the agent's report moves the task.** An agent that only advises the person who tests gets
  no key and no Finish step. The kit and the runner keep sending with `hamsi.py`.
- **The address is checked.** The URL (the site address, else the host the request came to) and the key
  go into the prompt only when they can do nothing more than name Hamsi on a command line. Otherwise the
  prompt asks for the paste, as before.

## Consequences

- A copied command finishes the step it started: the task moves on without anyone pasting.
- Claude Code asks before it runs `curl`, and the person allows it. Codex's sandbox may block the
  request; the paste stays as the fallback.
- A leaked command lets someone send that one report as its person, until the key expires or the step is
  over. There is no list to revoke a single key.
- Prompts copied before this change still ask for the paste. The tasks they ran need it once.
