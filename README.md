# Hamsi

**Assign. Prompt. Check. Ship.** A self-hosted task pipeline for teams that build software with Claude Code or Codex.

You write a task, give it to one of the project's skills and pick Claude or Codex; the task's priority
picks the model. With the Hamsi kit in the project, a few words start it in any Claude Code or Codex (the
desktop app, a terminal, an IDE): the agent fetches the task, works through the skill, and sends its report
back. Or the runner does every agent step on your computer by itself, and goes on after a person approves a
design. The work is reviewed and tested, by a person or by the agent, and a person approves designs, deploys
and finishes tasks. Every agent run is on record, and every task keeps a Markdown note of what happened.

- **No AI key on the server.** Hamsi never talks to a model. Your own Claude Code or Codex does the work, on your computer: by hand, or with the runner (`python docs/hamsi.py run`).
- **A task goes to a skill.** Pick one of the project's skills (a folder with a `SKILL.md` or a page of its own, in `skills/`, `docs/skills/`, `.claude/skills/` or `.agents/skills/`) when you write the task. The brief carries the skill's steps and the agent works through them. A skill can review or test the work too.
- **The priority picks the model.** You pick only Claude or Codex. P0 runs on Opus 5.5 at max effort, P1 on Opus 5.5 at medium, P2 on Sonnet 5.5 at max, P3 on Sonnet 5.5 at medium; Codex the same way. An admin changes the table in Settings → Models.
- **Types and playbooks.** Six task types (feature, bug fix, new design, UI change, backend, maintenance), or none. Each is a short page that says how that kind of work is done; a task with a skill follows the skill instead.
- **Images on a task.** Add a sample design or a screenshot to a task. Hamsi keeps it in the project's docs at `attachments/<KEY>/` and the brief lists it for the agent.
- **Designs first, bugs proven.** A new design or a UI change starts with a sample HTML page a person approves in Hamsi. Then the build goes on. A bug fix brings its lab test, or Hamsi does not take the report.
- **A pipeline per task.** Design, development, review, test, deploy and done, as one row: who does each step (a skill, an agent, a person), which steps the task skips (no test, no deploy), and where it waits now.
- **One kit for every project.** One click adds `HAMSI.md` and `hamsi.py` to a project's docs; an empty docs folder also gets starter pages. The team's own files are never touched.
- **AI governance.** People approve, finish and deploy; tokens only fetch and report. Every agent run is recorded with who, where, which agent and model. Limits, an allow list for unattended runs, and a switch that pauses all agents.
- **People finish tasks.** Claude can do the work, and the agent can review and test it. Only a signed-in person deploys or finishes a task.
- **Your agents, your memory.** Agent profiles in the project's `docs/agents` folder (Claude Code's own format) can still review or test a task. After every step Hamsi writes the task's note to `docs/memory/`, so the next person or agent knows what happened.
- **Docs are the context.** Each project has its own documentation folder, usually the `docs` folder in its code (`docs`, `Docs` or `DOCS`). A task includes only the documents you pick, trimmed to a size budget, so Claude stays focused.
- **Built for a small team.** Admins register people with their email. Hamsi emails them when a task is assigned or sent back, and sends daily or weekly reports. An admin uses Hamsi like everyone else and switches to the **Admin panel** for projects, users and settings.
- **English or Turkish.** The screens and emails come in both. An admin picks the site's language, and everyone can pick their own in **Profile**. Commands and prompts stay English.
- **Easy to run.** One Node.js process and a PostgreSQL database. One small dependency (`pg`), no build step.

---

## How it works

```
 To Do  →  (Design)  →  In Progress  →  Review  →  Test  →  Deploy  →  Done (archived)
   │          │              │             │         │         │            │
 assign    the agent's   Claude Code    a person or the agent   a person     docs/archive/2026-10/
 a type    HTML design,  does the work  checks, passes it on    deploys      TASK-0007-checkout-api.md
 + docs    a person      (hamsi.py)     or sends it back
           approves it
```

1. **Assign.** Create a task in a project: what to build, the skill that does it, Claude or Codex, and who checks it. The priority picks the model. The assignee gets an email.
2. **Prompt.** Hamsi builds one focused prompt: the task, the acceptance criteria and the chosen documents, within a size budget.
3. **Run.** The assignee clicks **Copy & start** and pastes the command into a terminal opened in the project's code folder. Claude Code or Codex opens on the task, with the model and effort its priority picks. A new design or a UI change first makes a sample HTML page and waits for a person to approve it.
4. **Review.** The agent ends with a short report (what changed, how to check it, follow-ups) and sends it to Hamsi itself: the copied command carries a key for that one step of the task, and the prompt ends with the `curl` line that uses it. The task moves on to Review by itself. A report that cannot be sent is pasted into the task.
5. **Check.** Review, then Test when the task has one. Each check belongs to a named person, to the agent (Claude Code with a review or test prompt, ending in `VERDICT: PASS` or `VERDICT: CHANGES`), or to whoever the approval rule allows. A check passes the task on or sends it back with feedback for the next session.
6. **Ship.** A person deploys it and marks it deployed, or, without Deploy, approves the last check. Finished tasks leave the list and become Markdown records under `archive/` in the project's docs folder.

## What is in it

| Area            | What you get                                                                                                                                                    |
| --------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Pipeline**    | Design → Development → Review → Test → Deploy → Done on every task: who does each step and where it waits. Design, Test and Deploy only where a task has them. |
| **Task list**   | A table that works like a spreadsheet: filters on every column, search, sorting, inline editing, arrow keys, Enter to edit.                                     |
| **Run**         | Claude Code or Codex per task, the model and effort by priority, a copy-paste command for PowerShell or bash/zsh, the plain prompt, or `/hamsi TASK-0007`.     |
| **Updates**     | A **Check for updates** button (Profile) and `hamsi agents`: the latest Claude Code and Codex releases. Neither has to be installed on the server.              |
| **Docs**        | A Docs section per project, on the docs folder in its code or one Hamsi keeps: Markdown pages with a toolbar, split preview, templates, tables aligned on save. |
| **Checks**      | A reviewer and a tester per task (a person or the agent) and deploy, with project defaults. The checklist, approve or send back with a note.                    |
| **Skills**      | The project's skills from `skills/`, `docs/skills/`, `.claude/skills/` and `.agents/skills/`. A task is given to one; a skill or an agent profile from `docs/agents` reviews and tests it. A memory note per task in `docs/memory`, rewritten after every step. |
| **Types**       | Six task types from `docs/task-types` with their playbooks and defaults; a Design step with a sandboxed preview for new designs and UI changes; lab tests for bug fixes. |
| **Kit**         | `HAMSI.md` + `hamsi.py` in the project's docs: a few words start a task anywhere; `run` and `watch` take the agent steps on your computer.                     |
| **Attachments** | PNG, JPEG, GIF or WebP images on a task (5 MB each, 20 per task), kept in `attachments/<KEY>/` in the project's docs and listed in the brief.               |
| **AI**          | Admin panel → AI: the rules, a pause switch, limits, the runner's allow list, and every agent run (who, where, agent, model, result, time, cost).           |
| **Archive**     | Approved tasks archived to `archive/<YYYY-MM>/` in the project's docs, one file per task, with an option to clear old entries.                                  |
| **Admin panel** | Projects (code and docs folders), users with email, invite links, password resets, roles, SMTP, models, approvals, reports. Apart from everyday screens.        |
| **Dashboard**   | Who completed what, daily (14 days) or weekly (8 weeks), per person, CSV export, emailed reports on a schedule.                                                 |
| **About**       | What Hamsi is and how the loop works, inside the app.                                                                                                           |

## Try it on your computer

You need **Node.js 22.13 or newer** and an empty **PostgreSQL** database (12 or newer).

```sql
CREATE USER hamsi WITH PASSWORD 'choose-one';
CREATE DATABASE hamsi OWNER hamsi;
```

```bash
npm install
```

```bash
node bin/hamsi.js serve
```

Open <http://localhost:4747>. Enter the 8-character **setup code** printed in the terminal and the database:
server, port, name, user and password. Hamsi creates its tables, saves the connection in `.env` and asks for
the admin account. Then open the **Admin panel** (top right), create a project and write its code folder:
Hamsi finds the docs folder in it. `node bin/hamsi.js demo` adds a sample project with docs, four teammates
and two weeks of history. Keep the terminal open: closing it stops Hamsi.

**Coming from an older Hamsi?** It kept everything in `hamsi-data/hamsi.db` (SQLite). On the first start with
an empty PostgreSQL database, Hamsi brings it all over (people, passwords, tokens, projects, tasks, history,
settings) and renames the old file to `hamsi.db.imported`.

## Run it on a server

Hamsi is a single process that serves the app and the API on one port. On a Linux server, run it with
systemd behind nginx (HTTPS), or in Docker. The step-by-step guide is in [docs/deploy.md](docs/deploy.md).

```bash
docker build -t hamsi .
```

```bash
docker run -d --name hamsi -p 4747:4747 -v hamsi-data:/data -e DATABASE_URL=postgres://hamsi:secret@db.example.com:5432/hamsi -e HAMSI_BASE_URL=https://hamsi.example.com -e TZ=Europe/Istanbul hamsi
```

Ready-made files: [deploy/hamsi.service](deploy/hamsi.service) (systemd),
[deploy/hamsi.env.example](deploy/hamsi.env.example), [deploy/nginx.conf](deploy/nginx.conf), [Dockerfile](Dockerfile).

## Using it with Claude Code or Codex

With the **Hamsi kit** in a project (Admin panel → Projects → Edit → Hamsi kit), every task offers one line:
`Do Hamsi task TASK-0007. Start with docs/HAMSI.md.` Paste it into Claude Code, wherever you use it.
Claude runs `python docs/hamsi.py start TASK-0007` for the brief and `python docs/hamsi.py done TASK-0007`
for the report. `python docs/hamsi.py run TASK-0007` lets Claude Code or Codex (as the task says) take every
agent step on its own, and `python docs/hamsi.py watch` runs the tasks you start with **Run on my computer**.
After a person approves a design or a check, the next step goes back on the same runner's queue by itself.
The script uses only Python's standard library; `python docs/hamsi.py login` saves your token in `~/.hamsi/`.
See [the guide](docs/guide.md), [decision 0008](docs/decisions/0008-hamsi-kit-and-runner.md) and
[decision 0011](docs/decisions/0011-skills-priority-models-and-the-pipeline.md).

Each task runs with Claude Code or Codex: the project's default, or the one picked on the task. Its priority
picks the model and how hard it thinks (effort), from the table in **Admin panel → Settings → Models**:

| Priority  | Claude Code             | Codex                     |
| --------- | ----------------------- | ------------------------- |
| P0 Urgent | Opus 5.5 · max          | GPT-6 Astra · extra high  |
| P1 High   | Opus 5.5 · medium       | GPT-6 Astra · medium      |
| P2 Normal | Sonnet 5.5 · max        | GPT-6.1 Sol · extra high  |
| P3 Low    | Sonnet 5.5 · medium     | GPT-6.1 Sol · medium      |

A model picked by hand on a task wins until someone resets it. Every task has a **Run** panel:

- **Command** (simplest). One copy-paste for the terminal. It saves the prompt to a temporary file and starts `claude --model <model> --effort <effort>` or `codex --model <model> -c model_reasoning_effort=<effort>` on it. There is a PowerShell version for Windows and a bash/zsh version for macOS, Linux, WSL and Git Bash.
- **Prompt.** The plain text, to paste into a Claude Code or Codex session that is already open.
- **`/hamsi TASK-0007`** (Claude Code only, optional, one-time setup in **Profile**). A personal token plus a small command file let Claude fetch the task from Hamsi and send its report back when it is done. The token can only read your own tasks and submit reports. It can never approve.

To keep the tools current, **Profile → Check for updates** shows the latest releases from npm next to the
versions on the Hamsi computer, with the update command for each (`claude update`,
`npm install -g @openai/codex@latest`). `hamsi agents` prints the same in a terminal. Neither tool has to be
installed on a server: people run them on their own computers.

Prompts follow the same shape every time: the task, "done when", the chosen documents inside
`<document path="…">` tags, and a short "how to work" section that keeps Claude on this one task.
Admin panel → Settings → Prompt budget sets the limits (24,000 characters in total, 8,000 per document
by default), and admins can add team rules that go into every prompt. When the docs folder is in the code
folder, each document is named as Claude finds it there (`docs/specs/login.md`).

More in the [user guide](docs/guide.md).

## Configuration

Server settings come from `.env` next to Hamsi (the setup screen writes the database line there), from
environment variables or from flags of `hamsi serve`. Everything else, including SMTP, models, the approval
rule, reports and the archive cleanup, lives in the app under **Admin panel → Settings**.

| Variable                                               | Default        | What it does                                                                          |
| ------------------------------------------------------ | -------------- | ------------------------------------------------------------------------------------- |
| `DATABASE_URL`                                         | (empty)        | PostgreSQL: `postgres://user:password@host:5432/hamsi`. Empty shows the setup screen. In a database other apps use too, add `?schema=hamsi`: Hamsi then creates and uses only that schema. |
| `HAMSI_DB_POOL`                                        | `10`           | How many connections Hamsi keeps open to PostgreSQL.                                  |
| `HAMSI_DATA_DIR`                                       | `./hamsi-data` | Project docs, keys, trash. Back this folder up with the database.                     |
| `HAMSI_PORT`                                           | `4747`         | Port to listen on (`PORT` works too).                                                 |
| `HAMSI_HOST`                                           | `0.0.0.0`      | Interface. Use `127.0.0.1` behind nginx.                                              |
| `HAMSI_BASE_URL`                                       | (empty)        | The public address, e.g. `https://hamsi.example.com`. Needed for links in emails.     |
| `HAMSI_TRUST_PROXY`                                    | `0`            | Set `1` behind nginx, so Hamsi sees HTTPS and the real client IP.                     |
| `HAMSI_SECURE_COOKIES`                                 | auto           | Force `Secure` cookies on (`1`) or off (`0`). Auto means on over HTTPS.               |
| `HAMSI_ADMIN_USERNAME`, `_PASSWORD`, `_EMAIL`, `_NAME` | (empty)        | Create the first admin at start instead of using the setup code.                      |
| `TZ`                                                   | system         | Time zone for days, weeks, report times and archive dates.                            |

## Commands

```
hamsi serve [--port 4747] [--host 0.0.0.0] [--data ./hamsi-data] [--base-url https://…] [--trust-proxy]
hamsi admin create <username> --email <email> [--name "Full Name"] [--password …]
hamsi admin reset-password <username> [--password …]
hamsi backup [folder]      the database (as JSON), docs and key, read at one moment (safe while running)
hamsi restore <folder>     load a backup into an empty database
hamsi agents               are Claude Code and Codex up to date? (neither has to be installed)
hamsi demo                 add a sample project with tasks and history
```

Run them as `node bin/hamsi.js …`, or install the `hamsi` command once with `npm install -g .`.

## Data

PostgreSQL holds the users, sessions, projects, tasks, history, settings and the mail log. The data folder
holds the rest, except the docs of projects that use the docs folder in their code:

| Path                    | What it is                                                                           |
| ----------------------- | ------------------------------------------------------------------------------------ |
| `hamsi.db.imported`     | An older Hamsi's SQLite data, after it was brought over. Keep it until you are sure. |
| `projects/<slug>/docs/` | Docs Hamsi keeps for a project without a docs folder of its own. Plain Markdown.     |
| `secret.key`            | Encrypts the SMTP password in the database. Keep it with the backups.                |
| `trash/`                | Deleted docs and projects, recoverable by hand.                                      |
| `setup-code.txt`        | The first-run setup code, removed once an admin exists.                              |

## Security

- Passwords are hashed with scrypt. Sessions are HttpOnly cookies, `Secure` over HTTPS, and expire after 30 days.
- Writes need a custom header and a same-origin `Origin`, which blocks cross-site requests. Sign-in is rate limited.
- The page loads no third-party code. A strict Content Security Policy is set on every response.
- Claude Code tokens are stored hashed, are limited to the owner's own tasks, and can never approve or change anything else.
- The SMTP password is encrypted at rest. Email links use only the configured public URL, never the request's `Host` header.
- Run it behind HTTPS on a server (see [docs/deploy.md](docs/deploy.md)).

## Development

```bash
npm test
```

Run `npm install` once. One runtime dependency (`pg`) and no build step. The server is `src/` (Node.js,
`pg`, `node:http`) and the app is `web/` (Preact and htm, vendored in `web/vendor/`, with system fonts). The
tests use `node:test` and PGlite, PostgreSQL in WebAssembly, so they need no database server.
They cover the services, the HTTP API, and the generated commands, run for real in bash and PowerShell
when those shells are installed. Conventions are in [docs/conventions.md](docs/conventions.md).
