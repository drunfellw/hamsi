# 0012. Lean briefs, a core kit for projects with docs, and images on a task

- **Date:** 2026-12-03
- **Status:** Accepted. Changes the kit of [0008](0008-hamsi-kit-and-runner.md) and the playbooks of
  [0007](0007-task-types-designs-and-lab-tests.md).

## Context

Hamsi runs tasks in dozens of different projects, most of them with docs, skills and an AGENTS.md of
their own. Three things got in the way:

- A task given to a skill still carried Hamsi's generic playbook for its type. The two could disagree
  (the UI playbook said "check it in a browser" in a mobile app), and every brief paid for both.
- The kit copied starter pages, agent profiles and task types into every docs folder, next to the
  team's own pages that already said the same things. Deleted copies came back as "missing".
- A sample design or a screenshot had no place in a task. People pasted links to files elsewhere.

## Decision

- **A skill replaces Hamsi's playbook.** When a task has a skill, the brief leaves out Hamsi's page for
  its type. A type page the project changed (`task-types/<id>.md` whose body differs from Hamsi's) still
  goes in. The "Your job now: the design", "No design step" and "The approved design" sections stay: they
  say which step the agent is in. The UI change and New design playbooks no longer assume a step or a
  platform.
- **The skill nests under its heading.** As with an agent page, the skill's own title goes and its
  headings move one level down, so its "Done when" is not read as the task's. A skill named under "Other
  skills" keeps its description up to its last whole sentence, never cut mid-word.
- **The kit's core is three files.** `HAMSI.md`, `hamsi.py` and `hamsi.json` go into every project. The
  starter pages (README, overview, testing, conventions, governance, agents/, task-types/…) go only into a
  docs folder with no Markdown pages of its own, and never come back once deleted. Hamsi's built-in types
  work without copies. `HAMSI.md` names no page a project may lack, and says the project's own rules come
  first.
- **Images on a task live in the docs folder.** A person adds PNG, JPEG, GIF or WebP images (5 MB each,
  20 per task) in the task's Attachments section: picked, dropped or pasted. Hamsi checks the first bytes
  and writes them to `attachments/<KEY>/<safe-name>` in the project's docs folder, next to the code. The
  brief lists them as the agent opens them (`docs/attachments/<KEY>/…`), in every stage. Removing one, or
  deleting the task, moves them to Hamsi's trash. The history records who added or removed what.
- **A help page on the docs layout.** `web/help/docs-layout.<en|tr>.md`, opened from the Docs page (the
  **?** button) and the About page, says how a project's docs should look: AGENTS.md as the entry,
  skills as single pages, small linked pages in English, what goes into git.

## Consequences

- Briefs are shorter and say one thing about how the work is done: the project's skill.
- A project with docs gets three Hamsi files and nothing else; its own pages stay the only source.
- Attachments go into git with the docs unless the team ignores `attachments/`.
- An older kit copy of a type page that differs from today's counts as the project's own and still goes
  into the brief. Delete the copy to use Hamsi's.
