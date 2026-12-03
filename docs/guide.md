# Using Hamsi

> For everyone on the team. You do not need to know anything about AI to use it.

Hamsi is where the team keeps its tasks for AI coding. Each task becomes a ready-made command for
**Claude Code**, the AI assistant that works in your terminal. You run it, the work is reviewed and tested
(by a person or by the agent), and a person finishes it. Hamsi never runs anything by itself, and nothing
is done until a person says so.

## Before your first task

1. **Sign in to Hamsi.** Your admin registered you with your email. Open the link from the invitation (or the one your admin sent you), choose a password, and you are in. Later, sign in with your username (like `ayse`) or exactly the email you were registered with.
2. **Install Claude Code** on your computer and sign in to it once. See the [official guide](https://docs.anthropic.com/en/docs/claude-code). To check that it works, open a terminal and type `claude --version`. If your team also uses **Codex**, install it with `npm install -g @openai/codex`, run `codex` once to sign in, and check it with `codex --version`.
3. **Have the project's code on your computer.** Each project shows its code folder (or the git address to copy it from). Claude works on the code in the folder where you start it.

## English or Turkish

Hamsi speaks English and Turkish (Türkçe). An admin picks the language for everyone in **Admin panel →
Settings → Site → Language**, and Hamsi's emails use it too. You can pick your own in **Profile → Language**
(*Profil → Dil*): *Same as the site*, *English* or *Türkçe*. Press **Save** and the screens change at once.
Your emails follow your choice.

The sign-in page has an **English · Türkçe** switch at the top, and this browser remembers it. On a new
Hamsi, the language picked on the first-run screen becomes the site's language.

Commands, prompts and the headings of Claude's report (*What changed*, *How to check it*, *Follow-ups*) stay
in English, so they work the same for everyone. Archived task records are written in English too.

## Doing a task with the Hamsi kit (the short way)

When the project's docs folder has the **Hamsi kit** (an admin installs it in **Admin panel → Projects →
Edit → Hamsi kit**), a task starts with a few words:

1. Open the task. At the top you see one line, like `Do Hamsi task ACM-0012. Start with docs/HAMSI.md.` Press **Copy**.
2. Paste it into Claude Code, opened in the project's code folder: the desktop app, a terminal or your IDE.
3. Claude reads `docs/HAMSI.md` and runs `python docs/hamsi.py start ACM-0012`. That prints the task, the skill to follow, how this type of task is done and what to read. Claude works through the skill and sends its report with `python docs/hamsi.py done ACM-0012`. The task moves on by itself.

The first time, Claude Code asks whether it may run `python docs/hamsi.py`. Allow it (and choose to
allow it always for this project). The script needs your token once: run
`python docs/hamsi.py login` in a terminal and paste a token from **Profile → Claude Code connection → Create token**.

The kit is three files: `HAMSI.md`, `hamsi.py` and `hamsi.json`. An empty docs folder also gets starter
pages (README, overview, task types, agent profiles). A docs folder with pages of its own keeps them as they are.

Two more ways, when you want the agent to work on its own:

- **In a terminal:** `python docs/hamsi.py run ACM-0012` runs Claude Code or Codex (as the task says) on each agent step in turn (the design, the work, then the agent's review and test) and stops where a person decides.
- **From Hamsi:** keep `python docs/hamsi.py watch` open in the project folder. Then **Run on my computer** on a task sends it to your computer. When a person approves the design or a check, the next step goes back to your computer by itself, until the task is done or you cancel.

The runner uses Claude Code or Codex unattended, so sign in once in a terminal (`claude`, then `/login`;
or `codex`). Claude Code may only use the tools your admin allows (**Admin panel → AI**). Codex writes only
inside the code folder (`workspace-write`).

Without the kit, a task works as below.

## Doing a task

1. Open **My tasks**. The card at the top is your next task. Press **Open task**.
2. The command is at the top of the task. Below it you see what to build, **Done when**, and the documents that come with it.
3. Press **Copy & start**. The command is copied and the task moves to *In Progress*.
4. Open the project's code folder in File Explorer. Click the address bar, type `powershell` and press Enter. A terminal opens in that folder.
5. Paste the command (right-click or Ctrl+V) and press Enter. If Windows asks about pasting several lines, choose **Paste anyway**. Claude Code opens with the task, and with the model and effort the task's priority picks.
6. Work with Claude. Answer its questions and look at what it changes. You stay in charge: say no to anything you do not want.
7. When it is done, Claude writes a short report (*What changed*, *How I checked it*, *Follow-ups*) and sends it to Hamsi with the `curl` command at the end of its prompt. Claude Code asks before it runs it: allow it. The task moves to *Review* by itself, and Claude says what comes next.
8. If the report cannot be sent, Claude shows it to you. Type `/copy` in Claude Code (if it asks, choose the full response), open **Paste the report yourself** in the task, paste it and press **Submit for review**. What you paste is kept even if you close the task before submitting.

The copied command carries a key for that one step of that task. The key sends only that report, as you,
and opens nothing else in Hamsi: not another task, not the next step, not the app. It works for two
weeks. After that, or for the next step, copy the command again.

Windows users get a PowerShell command. macOS, Linux and Git Bash users get a bash/zsh command. Hamsi picks
the right one; **Show the command and other ways** shows it and lets you switch (or set it in **Profile**).
If Claude Code is already open, press **Copy the prompt only** and paste the text into it.

Some tasks run in **Codex** instead of Claude Code: the task's **Runs with** field says which. The panel
then says **Run in Codex**, and the steps are the same. Codex's sandbox may keep `curl` from reaching
Hamsi: then paste the report as in step 8.

### Keeping Claude Code and Codex up to date

Open **Profile** and press **Check for updates** in *Claude Code and Codex versions*. Hamsi shows the
latest release of each, and how to update yours. To see your own version, type `claude --version` or
`codex --version` in a terminal. To update: `claude update` for Claude Code, and
`npm install -g @openai/codex@latest` for Codex.

## Review, Test and Deploy

After the work, a task goes through checks: **To Do → (Design) → In Progress → Review → Test → Deploy → Done**.
Review always happens. Design, Test and Deploy happen only when the task has them.

The top of every task shows this as its **pipeline**: Design, Development, Review, Test, Deploy, Done.
Each step says who does it, a step the task skips shows switched off, and the step the task is in is lit
with what it waits for (*Waiting for design approval*, *Agent's turn*, *Queued on a computer*…). You set
the steps right there:

| Step       | Choices                                                                                                                               |
| ---------- | ------------------------------------------------------------------------------------------------------------------------------------- |
| **Design** | On: the agent makes a sample HTML page first and a person approves it. Off: the work starts right away                                 |
| **Review** | A person, **Same agent**, a skill, one of the team's agents, or nobody named (then the approval rule decides, e.g. assignee or admin) |
| **Test**   | A person, **Same agent**, a skill, one of the team's agents, or **No test** (the task skips Test)                                      |
| **Deploy** | On: a person deploys at the end. Off: **No deploy** (the task skips Deploy)                                                            |

*Same agent* is the agent that did the work, following the task's skill. A skill as the reviewer means the
agent reviews by that skill's steps (a `verify` or `ui-review` skill, say).

A new task starts with its project's choices. Everything waiting for you shows up under **Waiting for you**
at the top of **My tasks**.

### When a person checks

1. Read the report (and, in Test or Deploy, what the review and the test said). Check the result yourself.
2. Tick each **Check before you approve** item you verified.
3. Press **Approve**. The task moves to the next stage. The text next to the button says which one.

If something is wrong, write what needs to change and press **Send back**. The task goes back to *In
Progress*, the assignee gets an email, and the next Claude session starts with your note.

If you are the named reviewer or tester, **Check it with Claude Code** gives you a command that asks
Claude to review or test the work for you. Claude only advises: you decide in Hamsi.

### When the agent checks

The agent is Claude Code (or Codex) with a review or test prompt. The assignee runs it:

1. In the task, press **Copy the command** under **This agent checks this stage** and run it in the code folder.
2. Claude reviews or tests the work without changing code. Its report ends with **VERDICT: PASS** or **VERDICT: CHANGES**.
3. Claude sends the report to Hamsi itself, with the `curl` command at the end of its prompt (or with `/hamsi`). If it cannot, type `/copy`, open **Paste the report yourself** and press **Send the report**.

*PASS* moves the task to the next stage. *CHANGES* sends it back to *In Progress* with the agent's report
as the feedback for the next attempt.

### A person finishes every task

The last step is always a person's. In **Deploy**, a person deploys the change and presses **Mark as
deployed**. Without Deploy, a person approves the last check, also after the agent passed it. Then the task
leaves the list and is saved in the project's Docs under `archive/`, with the report, the review, the test
and the deploy note.

A finished task can be reopened by the people who may approve it. Hamsi asks first, and the archive record
moves to the trash folder instead of being deleted.

## Writing good tasks

Press **New task** (or the **N** key). The task is yours unless you pick someone else. Small, clear tasks
give the best results.

- **One change per task.** "Add the password reset email" rather than "Build user accounts".
- **Say what done means.** One line per criterion under **Done when**. Reviewers tick these off later.
- **Give it to a skill.** The **Skill** field lists the project's skills: `skills/` in the code, `docs/skills/`, `.claude/skills/` and `.agents/skills/`. The brief carries the skill's steps and the agent works through them, doing what you wrote. A type may pick its skill for you.
- **Pick Claude or Codex, and the priority.** You do not pick a model: the priority does. P0 runs on Opus 5.5 at max effort, P1 on Opus 5.5 at medium, P2 on Sonnet 5.5 at max, P3 on Sonnet 5.5 at medium, and Codex the same way with its own models. The chip next to the switch shows what the task will run on. Your admin may have changed the table (**Settings → Models**).
- **Set the pipeline.** The project's choices are filled in: a design first or not, who reviews, who tests, deploy or not. A docs-only change may need no test and no deploy.
- **Show it.** A sample design or a screenshot says more than a paragraph. Add images in the task's **Attachments** section: pick files, drop them there or paste one (PNG, JPEG, GIF or WebP, up to 5 MB each, 20 per task). Hamsi keeps them in the project's docs folder at `attachments/<KEY>/`, next to the code, and the brief lists them for the agent. Deleting the task moves them to the trash.
- **Pick only the documents that matter.** Under **More: done when, documents**. Claude reads every document you tick. Fewer, relevant documents give better work. The meter shows how big the prompt is.

## Skills

A skill is a folder with a `SKILL.md`, in the Agent Skills format Claude Code and Codex read: a name, a
one-line description, then the steps.

```markdown
---
name: ui-build
description: Builds a screen with our components and checks it on a phone.
---

# Building UI

1. Read the approved design and the design system first…
```

A skill can also be a page of its own, `docs/skills/ui-build.md`, with the same front matter: the way
Claude Code keeps its commands. Its name is the file's name without `.md`. A folder wins over a page of the
same name beside it, and `README.md` is not a skill.

Hamsi finds a project's skills in its code folder and docs, in this order: `skills/`, `docs/skills/`,
`.claude/skills/`, `.agents/skills/`. A skill found twice (a copy or a link) shows once, where it was found
first. A task is given to one skill; the brief tells the agent to work through it step by step and gives
its path, so the agent can open the files it links. A review or a test can follow a skill of its own.

## Agents

An agent is a Markdown page in the project's docs, in the `agents` folder: who the agent is and how it
works on this project. Skills took over the work itself; an agent page can still review or test a task,
and a task that already had an agent keeps it.

Role profiles in a `profiles` folder are offered too, after the agents. They need no front matter: the
title ("# Profile: Reconciliation Agent" shows as "Reconciliation Agent") and a `**Scope:**` line near the
top are enough.

Create one from **Docs → New page → Agent**, or pick **New agent…** in a task's Review or Test list. The
page uses the format Claude Code uses for its own agents, so the same file works there too:

```markdown
---
name: backend-developer
description: Builds and changes the API.
model: sonnet
---

# Backend Developer

You build the API of this project…
```

`name` and `description` show in the pickers. `model` is optional: the agent's checks run on that model
instead of the one the priority picks. Rename or move the page and the tasks that use it follow.

### Memory notes

After every step of a task (a report, a review, a test, a decision) Hamsi rewrites
`memory/<TASK-KEY>.md` in the project's docs: a short summary first, then the task, who works on and
checks it, the latest report and notes, and the history. The summary is the `## Summary` section the
brief asks the agent to start its report with; a report without one gives its first paragraph. The note stays when the task is done. When the docs are in the code folder, the
work prompt tells Claude where the notes are, so it can read what earlier tasks did. To give a task a
particular note, search for it in the document picker.

The notes are meant to grow and to go into git with the code. Delete old ones in **Docs** when you no
longer need them.

## Task types

Every task can have a **Type**: Feature, Bug fix, New design, UI change, Backend or Maintenance. Or none:
**No type** is fine. Picking one when you create a task fills in its defaults, and the brief tells Claude
how that kind of task is done here. Hamsi has a page for each built-in type; a project changes one with a
page of the same name in its docs (`task-types/bug.md` and so on), or adds a page to add a type. Their front matter
sets the defaults: `skill` (one of the project's skills), `reviewer` and `tester` (`same`, `none`,
`skill:<name>` or an agent page), `design: yes`, `labtest: yes` and `skills`. When a task has a skill, the
skill says how the work is done: Hamsi then leaves its own page for the type out of the brief. A page the
project changed still goes in.

### A new design or a UI change

A **New design** and a **UI change** start with a sample design (the pipeline's Design step is on):

1. The agent makes one self-contained HTML page, `template-design/<KEY>.html`, and sends it. The task waits in **Design**; the pipeline says *Waiting for design approval*.
2. The page shows on the task in Hamsi. Look at it, there or in a new tab.
3. **Approve the design**, or **Send back** with a note. Only a person approves; the agent never does.
4. Approved, the agent builds it. With **Run on my computer**, the runner starts the build by itself; otherwise run the task again. Its brief names the design and your note.

Any other task can have a design step too: switch on Design in its pipeline before the work starts. Switch
it off on a new design or a UI change, and its brief says so: no sample design, the agent builds the change
directly. Once the work has started the switch is locked; move the task back to **To Do** to change it.

### A bug fix and its lab test

A Bug fix starts with a test that shows the bug. Before Claude reports, it writes
`memory/bugfix-lab-test-<KEY>.md`: the bug, the test, the output before and after the fix, and the cause.
Hamsi does not take Claude's report without it. The reviewer and tester see it, and the task's memory
note links to it.

## AI governance

Hamsi holds every agent to the same rules, whatever computer it runs on:

- A person approves every design, finishes every task and deploys. An agent's token can fetch its person's tasks and report, nothing more.
- Every agent run is recorded: the task, the step, the agent and model, who ran it, on which computer, how it ended, its time and cost. Admins see them in **Admin panel → AI**; each task's memory note lists its own.
- When agent checks send a task back too often (3 times by default), it waits until a person lets the agent go on.
- **Admin panel → AI** has a switch that pauses all agents at once, the limits, and the tools the runner may give Claude Code.
- The team's own rules for agents go in `docs/governance.md`.

## The task list

The task list works like a spreadsheet. To open a task, click its ID or the **→** at the end of its title.

| Key             | What it does                                        |
| --------------- | --------------------------------------------------- |
| Arrow keys, Tab | Move between cells                                  |
| Enter or F2     | Edit the cell (or open the task from the ID column) |
| Type a letter   | Start editing the title                             |
| Esc             | Cancel the edit                                     |
| Delete          | Clear the assignee or due date                      |
| Ctrl+C          | Copy the cell                                       |
| Double-click    | Edit a cell                                         |

Filters sit under each column header. Click a header to sort. The pipeline above the list (To Do → In
Progress → Review → Test → Deploy → Done) shows counts and who is on what; click a stage to filter by it.
Test and Deploy show only in projects that use them. In the list you can move a task between To Do, In
Progress and Review; the checks after that happen in the task itself.

## Docs

Each project has its own **Docs**: specs, decisions, guides, meeting notes. They are plain Markdown files.
When the project's code folder has a docs folder (`docs`, `Docs` or `DOCS`), Hamsi shows and edits that
folder, so the docs stay with the code. Otherwise Hamsi keeps them in its own data folder. The folder is
shown above the list of pages.

- **New page** offers templates: spec, decision record, guide, agent, meeting notes, or blank.
- **Edit** has a toolbar for headings, lists, links, tables and more. **Split** shows the preview next to it. Ctrl+S saves.
- When you go to another page with unsaved changes, Hamsi saves them for you.
- Tables are lined up automatically when you save, so the files stay readable as plain text.
- If someone else changes a page while you edit it, Hamsi tells you. Save then asks before it replaces their version.
- **HTML pages** (designs, mock-ups) open inside Hamsi in a sandbox: they cannot reach Hamsi or your session. **Open in a new tab** shows one full size.
- The list shows the folders first; folders set aside (`_archive/`) and Hamsi's records come last.
- **Archive** holds one record per finished task: the task, Claude's report, the review, test and deploy notes, and the history.
- **agents** and **memory** are the team's agents and Hamsi's notes on each task (see [Agents](#agents)). **attachments** holds the images added to tasks.
- **How should the docs look?** The **?** button above the list opens **Docs layout**: the folders, AGENTS.md, skills and the rules that keep agents reading little (also on the **About** page; the page is [web/help/docs-layout.en.md](../web/help/docs-layout.en.md)).

## For admins: the admin panel

Admins use Hamsi like everyone else. **Admin panel** (top right) switches to the admin screens, shown with
an orange bar, and **Exit admin panel** takes you back.

- **Projects:** create a project and write its code folder, for example `C:\code\shop`. Hamsi fills in the docs folder it finds there. Leave the docs folder empty to let Hamsi keep the docs. **Runs with** picks Claude or Codex for new tasks, and **New tasks: skill and checks** sets the skill, the reviewer, the tester and deploy they start with. Deleting a project never deletes a docs folder in the code. Old archive entries can be cleared here too.
- **Users:** register people with their email, and choose how they sign in: an email invite, a link you send yourself, or a password.
- **Settings:** the site name, language and public URL, models and the **model by priority** table, the prompt budget, approvals, email (SMTP), notifications, reports and the automatic archive cleanup.

## Optional: `/hamsi` inside Claude Code

With a one-time setup you can type `/hamsi TASK-0007` inside Claude Code. Claude fetches the task from
Hamsi, and when it is done it sends the report back, so you only review and approve.

1. Go to **Profile → Claude Code connection** and press **Create token**. Copy the token (it is shown once).
2. Run the snippet shown for your shell. It sets `HAMSI_URL` and `HAMSI_TOKEN`. Open a new terminal afterwards.
3. Save the command file as `.claude/commands/hamsi.md` in the project's code (or in `~/.claude/commands/` for all projects).

`/hamsi TASK-0007` gives Claude the prompt for the stage the task is in: the work, or the agent's review or
test. `curl -H "Authorization: Bearer $HAMSI_TOKEN" "$HAMSI_URL/api/agent/tasks"` lists what waits for you.

The token only lets Claude Code read your own tasks, submit reports and send the agent's verdict on a
review or test. It can never finish a task. You can revoke it in your profile at any time.

## Dashboard

The **Dashboard** shows who completed what: per day (last 14 days) or per week (last 8 weeks), per person,
plus what is in review, test or deploy, in progress and to do. A task counts as completed when a person
finishes it, once, even if it was reopened. **CSV** downloads the list for a spreadsheet. Admins can email the report or
schedule it in **Admin panel → Settings → Reports**.

## Shortcuts

| Key         | Where      | What it does                     |
| ----------- | ---------- | -------------------------------- |
| Ctrl+K (⌘K) | everywhere | Search tasks, projects and pages |
| N           | everywhere | New task                         |
| /           | task lists | Jump to the search box           |
| Esc         | task panel | Close it                         |
| Ctrl+S (⌘S) | doc editor | Save                             |

## Questions

**I cannot sign in.** Type your username (like `ayse`), or exactly the email you were registered with. An
admin can send you a new link from the admin panel. Whoever runs the server can also set a new password with
`node bin/hamsi.js admin reset-password <username>`, and the command prints what to type on the sign-in page.

**Nothing happens when I paste the command.** Claude Code may not be installed or not on your PATH. Run
`claude --version` in the same terminal. On Windows, use the PowerShell command in a PowerShell window.

**Claude Code opens but says "Please run /login".** It is not signed in on this computer, or its sign-in
expired. Type `/login` and sign in, then `/exit`, and paste the command again. Running `claude auth login`
in a terminal does the same.

**PowerShell says "running scripts is disabled on this system".** Claude Code installed with npm starts
through a small PowerShell script. Run `Set-ExecutionPolicy -Scope CurrentUser RemoteSigned` once, then open
a new PowerShell window.

**Claude started on other things.** Every prompt tells Claude to work only on its task and to list other
ideas under *Follow-ups*. Remind it, or make the task smaller.

**The prompt is too big, or a document was cut short.** The meter under the command shows the size. Untick
documents the task does not need. Admins can change the limits in Admin panel → Settings → Prompt budget.

**Can I approve my own task?** Yes, with the default rule (assignee or admin), unless someone else is named
as its reviewer or tester. Admins can switch the rule to "Admins only"; then only admins choose who checks.

**The agent's report was refused.** Its last line must say `VERDICT: PASS` or `VERDICT: CHANGES`. Ask
Claude to add it, then send the report again.
