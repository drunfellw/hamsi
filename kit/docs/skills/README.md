# Skills

A skill is a folder with a SKILL.md: a procedure an agent follows, in the Agent
Skills format that Claude Code and Codex read.

    skills/
      fix-flaky-test/
        SKILL.md       front matter, then the steps (under 500 lines)
        scripts/       optional: scripts the skill runs

A SKILL.md starts like this:

    ---
    name: fix-flaky-test
    description: What it does and when to use it, in one or two sentences.
    ---

A skill can also be one page on its own, the way Claude Code keeps its
commands: skills/fix-flaky-test.md, with the same front matter. Its name is the
page's name without ".md". A folder wins over a page of the same name, and this
README is not a skill.

In Hamsi you give a task to a skill: pick it under Skill when you open the task.
The agent then works through that skill, step by step: Hamsi puts the skill's
steps into the brief, with the task. A review or a test can follow a skill of its
own (Review or Test → the skill).

Hamsi finds skills in these folders, in this order, and lists each name once:

    skills/            in the code folder
    docs/skills/       here, in the docs folder
    .claude/skills/    where Claude Code looks
    .agents/skills/    where Codex looks

Downloaded skills go here too. Read a skill before you add it, like any code.
