# 0006. The team's agents live in the docs, and every task keeps a memory note

- **Date:** 2026-12-01
- **Status:** Accepted. Builds on [0005](0005-review-test-deploy.md).

## Context

Teams want to describe their agents once (a backend developer, a strict reviewer, a tester) and pick
one per task, instead of repeating the same instructions in every task. They also want what happened on
a task to stay readable after it, for people and for the next agent.

## Decision

- An agent is a Markdown page under `agents/` in the project's docs folder, in Claude Code's own agent format (`name`, `description`, optional `model` in the front matter, then the instructions). Hamsi lists them; it does not keep them in the database.
- A task names the agent that does its work. Its review and test use the same agent or another one (`agent:agents/….md`). A project names the ones its new tasks start with.
- The agent's instructions go into the prompt, under `## Agent: <title>`, above the task. A missing file is said in the prompt and shown in the app, never an error at run time.
- After every step (a report, an agent's verdict, a person's decision, a reopen) Hamsi rewrites `memory/<TASK-KEY>.md` in the docs folder: the task, who works on and checks it, the latest report and notes, the history. Writing it is best effort and never fails the step. It is not written when the docs folder is not on the server.
- When the docs are in the code folder, the work prompt points Claude at the memory folder, as it sees it there.

## Consequences

- Agents and notes are plain files that travel with the code, through git, like the rest of the docs.
- Renaming an agent page updates the open tasks and the project defaults; deleting one leaves the tasks pointing at a missing agent until someone picks another.
- `memory/` grows by one file per task that ran. The docs count and the document picker leave it out; a note can still be picked by searching for it.
