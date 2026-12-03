# Hamsi

Hamsi is this team's task tracker. A task has a key (like {{example}}). Its brief
says what to do, which skill to follow and what to read.

## Do a task

1. Get it: `python {{docs}}/hamsi.py start <KEY>` (use `python3` if `python` is missing).
   It prints the brief. Follow its skill step by step.
2. Do the work in this folder. Work only on that task.
3. Send the result: `python {{docs}}/hamsi.py done <KEY>` with your report, as the
   end of the brief shows. Start the report with `## Summary`: two or three plain
   sentences on what you did. It prints what happens next. Then stop.

Asked to go on later? Run `start` again: the task may have moved on
(a design was approved, or a check sent it back with feedback).

## Rules

- The project's own rules (AGENTS.md, CLAUDE.md) come first.
- Ask before large refactors, new dependencies, deleting files or touching data.
- Never commit secrets. Never push or deploy: people do that.
- Don't commit unless the task says so: a person reviews the change first.
- Hamsi writes `{{docs}}/memory/<KEY>.md` after every step: don't edit it.
