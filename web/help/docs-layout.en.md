# Docs layout

How a project's docs should look when Hamsi runs its tasks. The goal: the agent reads little and does
the right thing. Every project is different; this is the frame that fits them all.

## The idea

- In every task the agent first reads the brief: the task, the skill's steps and the docs you picked.
- It opens the rest when it needs it. So keep pages small, and link them to each other.
- Every line costs tokens. Don't write what the code already shows.
- Write the docs in English. Agents follow English best, and the same facts take fewer tokens than in most other languages.

## Folders

```text
<code folder>/
  AGENTS.md            the short entry every agent reads first
  CLAUDE.md            first line @AGENTS.md, then only Claude Code's own notes
  docs/
    README.md          the map: which page to read when
    skills/            how the work is done: ui.md, backend.md, verify.md…
    <topic>.md         lasting facts: architecture, development, design system
    decisions/         optional: one page per decision
    HAMSI.md           Hamsi's kit: how to take a task and report it
    hamsi.py           Hamsi's kit: gets the brief, sends the report
    hamsi.json         Hamsi's kit: Hamsi's address and the project
    memory/            Hamsi writes it: a note per task
    archive/           Hamsi writes it: a record per finished task
    template-design/   HTML designs waiting for approval
    attachments/       Hamsi writes it: images added to tasks
```

Don't edit the folders Hamsi writes: it rewrites them after every step.

## AGENTS.md: the front door

Codex, Claude Code and other agents read this file on their own. Keep it short: 30–80 lines.

- The app in one paragraph.
- A map of the repository: what is in which folder.
- The rules that never change: production, secrets, commits, the test command.
- A "which job, which skill" table.
- No details here: link to the page that has them.

Make `@AGENTS.md` the first line of `CLAUDE.md`. Claude Code loads AGENTS.md with it, so both agents
read the same rules. Below it, only what is for Claude Code alone.

## Skills: how the work is done

A skill is a job, step by step. In Hamsi you give a task to a skill, and the brief carries its steps.
Hamsi's general page for the task type then stays out of the brief: the project's own way wins.

- One file per skill: `docs/skills/<name>.md`. A folder works too: `docs/skills/<name>/SKILL.md`.
- Front matter at the top: `name` and `description`.
- The `description` says when to use it. Agents pick the skill by it.
- The body is numbered steps, 40–150 lines. Each step can be checked.
- A table of the docs the skill reads. The skill keeps them up to date too.

```markdown
---
name: ui
description: Use for any change to the app's screens alone: a screen, a component, a text.
---
# UI work

## Docs this skill reads
| Doc | When |
|---|---|
| [design-system.md](../design-system.md) | Every task |

## 1. Find the screen and its components
...
```

Three or four skills fit most projects: `ui`, `backend`, `verify`. Add one for any job you do often.

## Task types

Hamsi has six types built in: feature, bug fix, new design, UI change, backend and maintenance.
You don't need copies of them in the project.

To change a type's defaults, add `docs/task-types/<type>.md`. For example:

```markdown
---
skill: ui
reviewer: skill:verify
---
# UI change
```

`skill: ui` picks the type's skill. Keep the body short or leave it empty: the skill already tells the job.

## Writing a task

- **One change per task.** Split big work into small tasks.
- **Say what done means.** One acceptance line per criterion.
- **Pick only the docs that matter.** The brief carries every doc you pick; more costs tokens.
- **Add an image.** A sample design or a screenshot beats a long paragraph. Hamsi keeps it in `attachments/<KEY>/`.

## What makes a good page

- **Short.** Under 200 lines a page. Split one that grows.
- **One fact, one place.** Link to it elsewhere. Copies drift apart.
- **What the code does not say.** Commands, decisions and traps. The code is there to read.
- **Rules you can check.** "Run `npm test`", not "run the tests".
- **Examples.** The path of a real file to copy beats a long explanation.
- **Important things first.** Agents pay most attention to the top of a page.
- **Ask for proof.** The agent's report names the commands it ran and their result.
- **A page that contradicts the code is a bug.** Fix the page in the same change as the code.
- **No secrets.** No passwords, keys or customer data in the docs.

## What goes into git

- AGENTS.md, CLAUDE.md, the `docs/` pages and the skills: the team and the agents read the same facts.
- Hamsi's kit (`HAMSI.md`, `hamsi.py`, `hamsi.json`): it holds no secrets.
- `memory/` and `archive/` are small text files. Commit them if the team reads them; otherwise add them to `.gitignore`.
- `attachments/` and `template-design/` can make the repository big. Add them to `.gitignore` if you don't want them there.

## A new project, step by step

1. Make a `docs/` folder inside the code folder.
2. Add the project in Hamsi and install the kit. An empty folder also gets starter pages.
3. Write AGENTS.md, or shorten the one you have. Make `@AGENTS.md` the first line of CLAUDE.md.
4. Write skills for the two or three jobs you do most.
5. Write a map in `docs/README.md`.
6. Give the first task and read its brief. Anything missing or not needed? Fix the docs.
