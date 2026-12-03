# Hamsi documentation

> Hamsi's own docs. Each project you create in Hamsi has its own Docs folder on the server; this one
> is about Hamsi itself.

| Document                         | For                | What it covers                                               |
| -------------------------------- | ------------------ | ------------------------------------------------------------ |
| [hamsi-rehberi.md](hamsi-rehberi.md) | Everyone (Türkçe) | Hamsi'yi baştan sona, sade Türkçe ile: kurulum, görev, tasarım, runner |
| [guide.md](guide.md)             | Everyone           | Doing, checking and writing tasks, Docs, `/hamsi`, shortcuts |
| [deploy.md](deploy.md)           | Whoever runs Hamsi | systemd, nginx, settings, SMTP, backups, upgrades, Docker    |
| [conventions.md](conventions.md) | People changing it | Code layout, style, tests, what "done" means here            |
| [decisions/](decisions/)         | People changing it | Why Hamsi works the way it does                              |

## The loop in one picture

```
 To Do  →  (Design)  →  In Progress  →  Review  →  Test  →  Deploy  →  Done (archived)
   │          │              │             │         │         │            │
 assign    HTML design,  Claude Code    a person or the agent   a person     docs/archive/<YYYY-MM>/
 a type    a person      does the work  checks, passes it on    deploys      <TASK-KEY>-<title>.md
 + docs    approves it   (hamsi.py)     or sends it back
```

A task that needs a design waits in *Design* until a person approves the agent's HTML design. A task
moves to *In Progress* when someone copies its command (or Claude fetches it with `hamsi.py start` or `/hamsi`), to
*Review* when Claude's report comes back, through *Test* and *Deploy* when it has them, and to *Done*
only when a person finishes it.
