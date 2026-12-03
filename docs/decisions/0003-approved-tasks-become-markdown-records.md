# 0003. Approved tasks become Markdown records in the project's Docs

- **Date:** 2026-10-27
- **Status:** Accepted

## Context

A task list that keeps every finished task grows until nobody reads it. The team still wants a record of
what was done, by whom, with which model, what Claude reported and what the reviewer said.

## Decision

When a person approves a task, Hamsi writes `docs/archive/<YYYY-MM>/<TASK-KEY>-<title>.md` in the
project's Docs and takes the task off the active list. The record holds a field table, the task, the
"done when" checklist as ticked by the reviewer, Claude's report, the review note and the full history.
Times use the server's time zone, and the record says which.

Old records can be cleared: by hand from the project's Archive tab, or automatically after a number of
days (Settings → Archive). By default cleared tasks still count on the dashboard.

## Consequences

- The task list only shows work that is open or in review.
- The archive is plain Markdown, readable without Hamsi. It is left out of the document picker, so old records do not crowd the context of new tasks.
- Reopening a task removes its record; approving it again writes a new one.
