# Task types

Each page here is a type of task in Hamsi, and how an agent does that kind of
work. Hamsi shows the types when you open a task: Feature, Bug fix, New design,
UI change, Backend and Maintenance. A task can also have no type. Picking one
fills in its defaults; Hamsi puts the page into the brief.

New design and UI change start with a design: the agent makes a sample HTML
page, a person approves it in Hamsi, and only then does the agent build it.

The front matter sets the defaults. Every line is optional:

    label: Bug fix               the name Hamsi shows
    skill: bug-fix               the skill that does the work (skills/bug-fix.md or skills/bug-fix/SKILL.md)
    reviewer: same               who reviews: same (the same agent), none, skill:<name> or agents/x.md
    tester: skill:qa             who tests: same, none, skill:<name> or agents/x.md
    design: yes                  a person approves an HTML design before the build
    labtest: yes                 the fix leaves its lab test in memory/bugfix-lab-test-<KEY>.md
    skills: name-a, name-b       other skills the agent may use
    agent: agents/developer.md   an agent profile (older projects; a skill is the usual way now)

When a task has a skill, the skill says how the work is done: Hamsi then leaves
its own page out of the brief. A page you changed here still goes in, so keep it
to what the skill does not say.

To add a type, add a page. Keep each playbook under 40 lines: steps, not essays.
