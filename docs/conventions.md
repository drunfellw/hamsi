# Conventions

> For people (and agents) changing Hamsi. Keep it short, specific and current.

## Stack

- Node.js 22.13+ with ES modules. One runtime dependency, `pg`, for PostgreSQL. The tests use `@electric-sql/pglite` (PostgreSQL in WebAssembly), so they need no server.
- Server in `src/`, app in `web/` (Preact and htm, vendored in `web/vendor/`, no build step), tests in `test/`.
- The page loads nothing from other sites: it uses the system font (SF Pro on a Mac, Segoe UI on Windows), and the Content Security Policy forbids inline scripts.
- The look is plain, like an Apple app: light and dark themes follow the computer, one blue accent, no upper-case or mono labels. Mono is only for task IDs, commands and code. Keep screens short: a title, the controls, no explanatory paragraphs.

## Layout

| Path                | What it is                                                                 |
| ------------------- | -------------------------------------------------------------------------- |
| `src/app.js`        | Wires the services together. The CLI, the server and the tests start here. |
| `src/server.js`     | HTTP routes, access levels, sessions, CSRF checks, live updates (SSE).     |
| `src/db.js`         | PostgreSQL: the schema (migrations), queries, transactions.                |
| `src/setup.js`      | First run: the setup code, the database connection, `.env`.                |
| `src/transfer.js`   | Backup, restore, and the one-time import of an older Hamsi's SQLite data.  |
| `src/tasks.js`      | Tasks and their stages. Only a person finishes a task (see decision 0005). |
| `src/prompts.js`    | The work, review and test prompts, and the copy-paste commands.            |
| `src/agentfiles.js` | The team's agents (docs/agents/*.md), skills, and the memory/ folder.      |
| `src/tasktypes.js`  | Task types (task-types/*.md): playbooks, defaults, design and lab test.    |
| `src/runs.js`       | The record of agent runs (AI governance).                                  |
| `src/kit.js`        | Installs the kit (`kit/docs`): the core always, starter pages into empty docs. |
| `kit/docs/`         | The kit: HAMSI.md, hamsi.py (Python, stdlib only), agents, task types.     |
| `src/attachments.js`| A task's images in its docs folder: `attachments/<KEY>/`.                   |
| `web/help/`         | Help pages the app shows: the docs layout, in English and Turkish.         |
| `src/archive.js`    | Archive records of finished tasks, and memory notes after every step.      |
| `src/docs.js`       | A project's docs folder: read, write, create, rename, trash.               |
| `src/reports.js`    | Dashboard numbers, CSV, emailed reports, the scheduler.                    |
| `src/mail.js`       | A small SMTP client (STARTTLS, TLS, AUTH) and the email layout.            |
| `web/js/store.js`   | App state, routing and API calls. Components live in `web/js/components/`. |

## Code

- Match the surrounding style: 2 spaces, single quotes, semicolons, small functions, comments that say why.
- Every timestamp comes from `now()` in `src/db.js`. Times shown to people use the server's local zone (`src/lib/time.js`).
- SQL goes through `src/db.js`: `?` placeholders, `await db.get/all/run`, and `db.tx()` for steps that must happen together. A task step locks the task's row first (`tasks.locked`), so two people acting at once take turns.
- File writes go through `writeText` (atomic) and stay inside the data folder or the project's docs folder (`resolveInside`). A docs folder in a code folder belongs to the team: Hamsi never deletes it, and only pages are renamed or deleted.
- Admin-only screens live in the admin panel (`web/js/components/admin.js`). Everyday screens look the same for admins and members.
- Anything that ends up in a shell command or a link is validated, not just escaped: see `safeModel`, the task prefix and the public URL.
- Hamsi never calls an AI model and never runs commands for people. Keep it that way (see [decisions/0001](decisions/0001-hamsi-generates-commands-it-never-runs-ai.md)). The one exception is the update check in `src/agents.js`: it runs the fixed `claude --version` and `codex --version` and asks npm for the latest releases.
- A task's model decides its agent (`agentOf` in `src/agents.js`, mirrored in `web/js/components/agents.js`): Claude Code or Codex. Commands for both come from `buildCommands` and are tested in real shells.
- Store selectors must not throw when the session or meta is gone (use `?.`), because they run during sign-out.
- Words people read come in English and Turkish: `t('key')` or `tm('key')` from `web/js/i18n.js` on screen, `httpError(status, 'key')` and `t(lang, 'key')` from `src/i18n.js` on the server. Add both languages for every new key. Prompts, commands and what Claude Code reads from `/api/agent` stay English. Upper-case display text with `toLocaleUpperCase` in the reader's language, so Turkish gets İ.

## Tests

- `npm test` must pass. It runs in under a minute and needs no network and no database server.
- New routes get a case in `test/api.test.js`. Prompt and command changes get one in `test/commands.test.js`, which runs the commands in real shells.
- Anything that writes Markdown needs a round-trip check.

## Definition of done

- The behaviour is covered by a test, and `npm test` passes on Windows and on Linux or macOS.
- The UI change was checked in a browser, at desktop width and at phone width (375 px).
- The README, [guide.md](guide.md) or [deploy.md](deploy.md) is updated when behaviour changes.
