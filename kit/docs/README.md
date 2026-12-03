# {{project}} docs

Docs for people and for AI agents. Read only what the task needs.

| File | Read it when |
|---|---|
| [HAMSI.md](HAMSI.md) | You are given a Hamsi task (a key like {{example}}). |
| [overview.md](overview.md) | You need to know what the app is and how its parts fit. |
| [testing.md](testing.md) | You run, test or build the app. |
| [conventions.md](conventions.md) | You write or review code. |
| [governance.md](governance.md) | You want the rules for AI agents here. |
| [agents/](agents/) | Agent profiles: who does the work and who checks it. |
| `profiles/` (optional) | Role profiles. A task can pick one as its agent, like a page in agents/. |
| [task-types/](task-types/) | How each type of task is done (bug fix, new design…). |
| [skills/](skills/) | Skills agents can use: SKILL.md folders, or pages of their own. |
| [decisions/](decisions/) | Why things are the way they are (one page per decision). |
| [template-design/](template-design/) | HTML designs, one per design task. |
| [memory/](memory/) | What happened on each task. Hamsi writes it. |

## Writing these docs

- Keep each file under 200 lines. Link instead of repeating.
- Write what the code does not tell: exact commands, decisions, traps.
- Make rules checkable ("run `npm test`", not "test your changes").
- Point to a real file to copy instead of describing edge cases.
