# 0011. A task goes to a skill, its priority picks the model, and it shows as a pipeline

- **Date:** 2026-12-03
- **Status:** Accepted. Replaces the docs folder picker of [0010](0010-docs-folders-profiles-and-summaries.md)
  and the per-task agent and model of [0006](0006-agents-and-memory-notes.md) for new tasks.

## Context

Writing a task took too many picks: a type, a docs folder, an agent, a model, a reviewer, a tester. The
team already keeps its procedures as skills (`SKILL.md` folders that Claude Code and Codex both read, or
pages of their own the way Claude Code keeps its commands), in the code's `skills/`, in `docs/skills/` or
where the tools look (`.claude/skills/`, `.agents/skills/`). People picked models by habit, so urgent work
ran on a small model and chores on the biggest one. A UI change went straight to code with no design to
look at first. And after a person approved a design, the work stopped until someone ran the task again.

## Decision

- **A task is given to a skill.** The Skill field lists the project's skills from `skills/` (code),
  `docs/skills/`, `.claude/skills/` and `.agents/skills/`, in that order. A skill is a folder with a
  `SKILL.md` or a page of its own (`docs/skills/ui.md`, named after the file); a folder wins over a page of
  the same name, and `README.md` is not a skill. A skill found twice (a copy, a link) is listed once, where
  it was found first; a link out of the code and docs folders is not followed. The brief carries the
  skill's steps under `## Skill: <title>` and tells the agent to work through it, step by step, with its
  path so the agent can open what it links. A review or a test can follow a skill of its own
  (`skill:<name>` as the reviewer or tester). A type page can name its skill (`skill:`) and its checking
  skills. The Agent field is gone from new tasks; agent pages still review and test, and older tasks keep
  their agent. The Docs folder field is gone from the forms; a task that had one keeps it.
- **The priority picks the model.** A person picks only Claude Code or Codex (per task, with a project
  default). The table in Settings → Models maps each priority to a model and an effort:

  | Priority | Claude Code         | Codex                   |
  | -------- | ------------------- | ----------------------- |
  | P0       | Opus 5.5 · max      | GPT-6 Astra · xhigh     |
  | P1       | Opus 5.5 · medium   | GPT-6 Astra · medium    |
  | P2       | Sonnet 5.5 · max    | GPT-6.1 Sol · xhigh     |
  | P3       | Sonnet 5.5 · medium | GPT-6.1 Sol · medium    |

  The effort goes on the command line in each tool's own words: `claude --effort <low…max>`,
  `codex -c model_reasoning_effort=<minimal…xhigh>`. Only those fixed words pass; anything else is left
  off. A model picked by hand on a task wins until someone resets it, with no effort flag. An agent page's
  own `model:` still decides that agent's checks.
- **Six types.** Feature, Bug fix, New design, UI change, Backend, Maintenance, or none. The Python and
  Docs types are gone from Hamsi's own list and the kit; a project page still adds any type. A UI change
  starts with a design, like a new design: the agent makes a sample HTML page, a person approves it, then
  the build starts. A project's older `ui.md` without a `design:` line keeps that design step.
- **The task is a pipeline.** Design → Development → Review → Test → Deploy → Done, on the task page and
  in the New Task sheet: who does each step (a skill, an agent, a person), the steps the task skips
  (switched off: no design, no test, no deploy), and the step it is in with what it waits for (a design
  approval, a person, the agent, a computer's queue). The extra fields moved under "More". A new design or
  a UI change whose design step a person switched off says so in its brief, since its playbook tells of
  two steps: no sample design, build the change directly.
- **The work goes on after a person decides.** "Run on my computer" remembers who asked
  (`run_auto_by`). When a person approves a design, passes a check, sends the work back or lets the agent
  go on, Hamsi puts the next agent step back on that person's runner queue. The runner
  (`hamsi.py watch`/`run`) runs Codex too: `codex exec --json -o <file> -c sandbox_mode=workspace-write`,
  the brief on stdin, Codex's last message as the report, its session resumed when Hamsi refuses a
  report. The kit's script version is 2.
- **Migration 5** adds `tasks.skill`, `review_skill`, `test_skill`, `cli`, `run_auto_by` and
  `runs.skill`, `effort`. It only adds columns.

## Consequences

- A task is written in three picks: what to do, the skill, Claude or Codex. The pipeline shows the rest.
- Cost follows urgency. An admin changes one table instead of every task.
- Every run records its skill and effort; the memory note and the archive record show them.
- Auto-continue needs the runner open on the person's computer and the kit's script at version 2. A
  project with an older kit gets the new `hamsi.py` with **Complete the kit** (Admin panel → Projects →
  Edit).
- The Codex runner is tested against a stand-in for Codex's `exec --json` output. A change in Codex's
  event names would show only as missing progress lines, not as a lost report: the report comes from
  the `-o` file.
