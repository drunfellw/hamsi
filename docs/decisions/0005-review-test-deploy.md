# 0005. Review, Test and Deploy, checked by a person or the agent

- **Date:** 2026-12-01
- **Status:** Accepted. Extends [0003](0003-approved-tasks-become-markdown-records.md): a task is archived when a person finishes it.

## Context

Hamsi is replacing Jira across the company. Teams want the stages they know (review, test, deploy) and
want the AI to do more than the work: the same agent should be able to review and test it. Deploying
changes what users see, so a person must stay in charge of that step.

## Decision

- A task moves **To Do → In Progress → Review → Test → Deploy → Done**. Review always happens. Test happens when a tester is named, Deploy when the task is to be deployed.
- Each task names its **reviewer** and **tester**: a person, the agent, or nobody. With nobody named, the approval rule (Settings) decides who checks, as before. A project sets what its new tasks start with.
- **The agent** is Claude Code or Codex, run by the assignee with a review or test prompt that Hamsi writes. It changes no code. Its report ends with `VERDICT: PASS` (on to the next stage) or `VERDICT: CHANGES` (back to In Progress, the report becomes the feedback). It arrives through `/hamsi` with the person's token, or pasted in the task.
- **A person finishes every task.** Deploy belongs to a person. Without Deploy, a person approves the last check, also after the agent passed it. Tokens never finish a task.
- A named person decides their check. Admins can decide any check and change who checks at any time; others cannot change who checks the stage a task is in. Where only admins approve, only admins name reviewers and testers, since naming someone hands them an approval.
- Every check keeps its note (review, test, deploy), and the archive record shows them with who checked.

## Consequences

- Teams that only want Review see no change: Test and Deploy appear only on tasks that have them.
- The agent can move a task through Review and Test without a person, so a careless agent can pass weak work as far as the last step. The person who finishes the task is the safeguard, and the history says which steps the agent took.
- Hamsi still never runs an AI itself ([0001](0001-hamsi-generates-commands-it-never-runs-ai.md)). A runner on each person's computer can later start the agent's checks by itself.
