// Markdown templates for project docs.

import { slugify } from './lib/text.js';

export function today() {
  const d = new Date();
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

export function projectReadme({ name, description }) {
  return `# ${name}

> ${description || 'What this project is, who it is for, and what "done" looks like.'}

## Start here

- **Goal:** …
- **Repository:** …
- **How to run it locally:** …

## Documents

Keep specs, decisions and guides in this folder. When you create a task in Hamsi, tick the
documents that matter for it, and Hamsi includes them in the prompt it generates for Claude Code.

Approved tasks are archived in [archive/](archive/), one Markdown file each.
`;
}

export function adrTemplate({ title = 'Decision' } = {}) {
  return `# ${title}

- **Date:** ${today()}
- **Status:** Accepted

## Context

What forces are at play? What problem are we solving?

## Decision

What we decided, in one or two paragraphs.

## Consequences

What becomes easier or harder because of this decision.
`;
}

export const DOC_TEMPLATES = {
  blank: { label: 'Blank page', body: (title) => `# ${title}\n\n` },
  spec: {
    label: 'Spec / PRD',
    body: (title, owner) => `# ${title}

> **Status:** Draft · **Owner:** @${owner || 'you'} · **Updated:** ${today()}

## Problem

What is broken or missing, and for whom?

## Goals

- …

## Non-goals

- …

## Solution

How it works, from the user's point of view first, then the technical shape.

### Backend

- …

### Frontend

- …

## Open questions

- …
`,
  },
  adr: { label: 'Decision record', body: (title) => adrTemplate({ title }) },
  guide: {
    label: 'Guide / how-to',
    body: (title) => `# ${title}

> Who this is for and what they will be able to do afterwards.

## Before you start

- …

## Steps

1. …
2. …

## Troubleshooting

| Symptom | Fix |
| ------- | --- |
| …       | …   |
`,
  },
  // An agent for agents/: Claude Code's own format, so the same file works there too.
  agent: {
    label: 'Agent',
    body: (title) => `---
name: ${slugify(title, 60) || 'agent'}
description: What this agent does, in one line.
---

# ${title}

You work on this project as its ${title}.

## How you work

- Read the task, its "Done when" lines and the documents first.
- Follow the project's conventions. Keep each change small and covered by tests.
- Ask before you guess.

## Never

- …
`,
  },
  meeting: {
    label: 'Meeting notes',
    body: (title) => `# ${title}

- **Date:** ${today()}
- **Attendees:** @…

## Agenda

1. …

## Notes

- …

## Decisions

- …

## Action items

- [ ] … (@owner)
`,
  },
};
