# 0010. Tasks follow the docs: a docs folder, profiles as agents, and a summary in every memory note

- **Date:** 2026-12-02
- **Status:** Accepted.

## Context

The first pilot put every document of the project into one `docs/` tree: module folders
(`dq-check/`, `data-governance/`…), notes per code folder (`components/`), role profiles (`profiles/`)
and HTML mock-ups (`ai/design/`). The team assigns work by that tree. A task's **Area** was a free list
from the settings (Backend, Frontend…) that said nothing an agent could use, the agent picker saw only
`agents/`, and Docs hid the HTML pages.

## Decision

- **Area became the task's docs folder.** The field is named **Docs folder** (Turkish: *Doküman*). Its
  choices are the folders of the project's docs that hold pages, three levels deep, without Hamsi's own
  (`agents/`, `profiles/`, `task-types/`, `template-design/`, `memory/`, `archive/`) and folders set
  aside (`_archive/`). Hamsi keeps it in the old `area` column, as the folder spells it; a folder that is
  not there is refused. An older free-text area stays until someone changes it. `tasks.areas` is gone.
- **The brief follows the folder.** It says `Docs folder: docs/<folder>/`, lists the folder's first
  pages (README, index, summary, overview, details, SKILL; or its only one or two pages) after the
  task's own documents, and tells the agent to look there first.
- **Profiles are agents.** Pages in `profiles/` are offered after `agents/`, and work everywhere an
  agent page does (work, review, test, a type's default). Without front matter, the first heading
  (minus "Profile:") is the title and a `**Scope:**` line the description. A README is never an agent.
- **HTML pages show in Docs**, in the same sandbox as a task's design: `Content-Security-Policy:
  sandbox allow-scripts allow-popups; default-src 'none' …`, for a signed-in person only. Images stay
  the only other files Hamsi serves from a docs folder.
- **Every memory note opens with a summary.** The brief asks the agent to start its report with
  `## Summary` (two or three sentences). The note and the archive record put it first and leave it out
  of the Report section; a report without one gives its first paragraph, a design its note.

## Consequences

- Assigning a task by the docs takes two picks: the docs folder and the agent or profile.
- The next agent reads a note's summary first and opens the rest only when it needs to.
- A docs folder that is not on Hamsi's computer has no folders to pick, so its tasks keep none.
