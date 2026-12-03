# 0001. Hamsi generates commands; it never runs or calls AI

- **Date:** 2026-10-27
- **Status:** Accepted

## Context

The first version of Hamsi was an orchestrator: it started coding agents itself, in parallel, in git
worktrees, and merged their work. The team wants something simpler and safer. People should stay at the
keyboard, use their own Claude Code with their own account, and decide what happens. Hamsi should also
run on a shared server, where it must not hold AI keys or run code.

## Decision

Hamsi never calls a model and never runs commands. For each task it generates:

- a copy-paste command for PowerShell or bash/zsh that starts `claude --model <model>` on the task,
- the plain prompt, for a Claude Code session that is already open,
- optionally, `/hamsi <TASK-KEY>`: a Claude Code command that fetches the prompt with a personal token and sends the report back.

A person copies the command, works with Claude in their own terminal, and submits the report. Only a
signed-in person can approve, and approval is the only way a task becomes Done. Merging and branches stay
with the team's normal git workflow.

## Consequences

- No AI keys, costs or agent processes on the server. The server can be small and locked down.
- People need Claude Code on their own computers, which they would have anyway.
- Hamsi cannot work on tasks overnight by itself. That is intended: a human is in the loop for every task.
- Tokens for `/hamsi` are deliberately narrow: they read the owner's own tasks and submit reports, nothing else.
