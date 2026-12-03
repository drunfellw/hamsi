# 0002. One process, built-in SQLite, no dependencies

- **Date:** 2026-10-27
- **Status:** Accepted. Its storage part is replaced by [0004](0004-postgresql.md): PostgreSQL instead of SQLite.

## Context

Hamsi is for a small team and is run by whoever has a spare server, not by an operations team. It needs
accounts, sessions, task history, reports and email, which a folder of Markdown files cannot do safely
with several people editing at once.

## Decision

- One Node.js process serves the app and the API on one port.
- Data lives in SQLite through Node's built-in `node:sqlite` (Node 22.13+), in WAL mode, with migrations tracked in `PRAGMA user_version`.
- Project documentation stays as plain Markdown files on disk, so it can be read, copied and backed up without Hamsi.
- No npm dependencies at all: the SMTP client, the Markdown renderer and the table formatter are small modules in `src/` and `web/js/`. Preact and htm are vendored for the app, with no build step.

## Consequences

- Installing is copying files. Upgrading is replacing them. There is nothing to audit in `node_modules`.
- One server, one data folder: `hamsi backup` takes a consistent snapshot with `VACUUM INTO` while Hamsi runs.
- It is not meant for hundreds of concurrent users or for running several instances on one database. That is fine for a team.
- We maintain a little more code ourselves (SMTP, Markdown), covered by tests.
