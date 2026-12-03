# 0007. Tasks have a type; a design is approved before it is built; a bug fix leaves its lab test

- **Date:** 2026-12-01
- **Status:** Accepted. Builds on [0006](0006-agents-and-memory-notes.md).

## Context

A bug fix, a new screen and a backend change are done differently. The team wanted to say what kind
of work a task is and have the right agent and the right way of working follow. Two kinds need more
than a playbook: a new design should be seen and approved by a person before any code is written, and
a bug fix should prove itself with a test that failed before the fix.

## Decision

- A task has a type. Hamsi has eight (feature, bug, design, ui, backend, python, docs, chore), each a
  page in `kit/docs/task-types/`. A project changes one, or adds its own, with a page in its docs
  folder (`task-types/<id>.md`): front matter for the defaults (agent, reviewer, tester, `design`,
  `labtest`, skills), then a short playbook that goes into the brief.
- Picking a type when a task is created fills in its agent and checks; people can still change them.
- A task with `design` starts in a new stage, **Design**: the agent makes one self-contained HTML page
  (`template-design/<KEY>.html`) and sends it. Hamsi keeps a copy and shows it on the task, served with
  `Content-Security-Policy: sandbox` so it runs apart from Hamsi. Only a signed-in person approves it;
  then the agent builds it, with the approval note in its brief. Sent back, the agent designs again.
- A type with `labtest` (the bug fix) does not take an agent's report without
  `memory/bugfix-lab-test-<KEY>.md`: the bug, the test, its output before and after, the cause.
  Hamsi keeps it, shows it to the reviewer and tester, and links it from the task's memory note.

## Consequences

- Types are files, like agents: a team tunes them in Docs, and they travel with the code.
- The Design stage is one more status. Reports, the board and the table know it.
- Approved designs stay in `template-design/`; reopening a task asks for a new approval.
- The design and the lab test travel with the report through `hamsi.py`, so the docs folder may be on
  another computer than Hamsi. Without the kit, Hamsi reads them from its own copy of the docs folder.
