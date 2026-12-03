# 0004. PostgreSQL instead of SQLite

- **Date:** 2026-11-30
- **Status:** Accepted. Replaces the storage part of [0002](0002-one-process-built-in-sqlite-no-dependencies.md).

## Context

Hamsi is moving from one team to the whole company, as the place where work is assigned and approved.
The data then needs what a company database gives: backups the IT team already runs, access for
reporting tools, and room for many people working at the same moment.

## Decision

- All data lives in PostgreSQL, reached through `DATABASE_URL`. SQLite is gone.
- On a new computer the setup screen asks for the connection, with the setup code from the terminal, and saves it in `.env`. On a server it goes in the service's environment file.
- The one runtime dependency is `pg`. The tests run against PGlite (PostgreSQL in WebAssembly), so they need no server.
- Every task step locks the task's row, so two people acting on one task take turns.
- The first start on an empty database brings over an older Hamsi's `hamsi.db` once, then renames it.
- Other programs, Python scripts included, use Hamsi's API with a personal token, never the database directly: the rules (who may approve, what a token may do) live in Hamsi.

## Consequences

- Installing needs `npm ci` and an empty PostgreSQL database.
- `hamsi backup` writes the database as JSON next to the docs and the key; `hamsi restore` loads it into an empty database. `pg_dump` works as for any database.
- Database calls are asynchronous now, so every service method is `async`.
