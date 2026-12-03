// `hamsi demo`: a sample project with docs, a four-person team and two weeks
// of history, so the pipeline, archive and dashboard have something to show.
// Demo users have no password, so nobody can sign in as them.

import path from 'node:path';
import { writeText } from './lib/fsutil.js';
import { setClock } from './db.js';
import { today } from './templates.js';

const TEAM = [
  { username: 'ayse', name: 'Ayşe Yılmaz', email: 'ayse@example.com' },
  { username: 'mert', name: 'Mert Kaya', email: 'mert@example.com' },
  { username: 'zeynep', name: 'Zeynep Demir', email: 'zeynep@example.com' },
  { username: 'can', name: 'Can Öztürk', email: 'can@example.com' },
];

const DOCS = {
  'README.md': `# Acme Shop

> The Acme storefront: catalog, cart and checkout. Current milestone: **Checkout v2**.

## Start here

- **Goal:** cut checkout drop-off from 38% to under 20%.
- **Repository:** \`git@github.com:acme/shop.git\`
- **Run it locally:** see [guides/local-setup.md](guides/local-setup.md).

## Documents

| Document                                   | What it covers                       |
| ------------------------------------------ | ------------------------------------ |
| [specs/checkout-v2.md](specs/checkout-v2.md) | The three-step checkout              |
| [specs/auth.md](specs/auth.md)             | Sign-in, sessions and password reset |
| [conventions.md](conventions.md)           | How we write and test code           |
| [decisions/](decisions/)                   | Architecture decisions               |
`,
  'conventions.md': `# Conventions

- Backend in \`apps/api\` (TypeScript, Fastify). Frontend in \`apps/web\` (React, Vite).
- Money is always an integer number of cents.
- Every change ships with tests: Vitest for the API, Testing Library and Playwright for the web app.
- Commit messages start with the task ID: \`TASK-0012: Add login endpoint\`.
`,
  'specs/checkout-v2.md': `# Checkout v2

> **Status:** In progress · **Owner:** @ayse · **Updated:** ${today()}

## Problem

Checkout v1 drops 38% of carts at the payment step. It is one long form, prices are recomputed
on the client, and a failed payment loses the cart.

## Solution

### Backend

- \`POST /api/checkout\` creates an order and a Stripe PaymentIntent in one transaction.
- Inventory is reserved for 15 minutes and released by a background job.
- Webhooks finalize orders. Every event is processed exactly once.

### Frontend

- Three steps: address, shipping, payment, with a persistent order summary.
- Inline validation, Apple Pay and Google Pay buttons.
`,
  'specs/auth.md': `# Sign-in and sessions

- Email + password, sessions in an HttpOnly cookie, 30 days.
- Password reset by email link, valid for 2 hours.
- Lock an account for 15 minutes after 10 failed attempts.
`,
  'decisions/0001-postgres-for-orders.md': `# Use PostgreSQL for orders and Redis for carts

- **Date:** ${today()}
- **Status:** Accepted

## Decision

Orders, payments and inventory live in PostgreSQL. Carts live in Redis with a 7-day TTL and are
copied into an order inside the checkout transaction.
`,
  'guides/local-setup.md': `# Local setup

1. \`docker compose up -d\` starts PostgreSQL and Redis.
2. \`npm install\` then \`npm run dev\`.
3. Open http://localhost:5173.
`,
};

// [title, type, assignee, priority, status, docs, daysAgoApproved?, extra?]
// Every task is reviewed (the review agent for one of them), tested by Can and deployed.
// Its docs folder is the folder of its first document in one (specs/, decisions/).
// The priority picks the model (Settings → Models); one task runs with Codex.
// New designs and UI changes start with a sample design a person approves.
const TASKS = [
  ['Product catalog API: list, detail and search', 'backend', 'mert', 'P1', 'approved', ['conventions.md'], 12],
  ['Design tokens and base components', 'ui', 'zeynep', 'P1', 'approved', ['conventions.md'], 11],
  ['CI pipeline with preview deploys', 'chore', 'can', 'P3', 'approved', [], 9],
  ['Cart service with Redis sessions', 'backend', 'mert', 'P0', 'approved', ['decisions/0001-postgres-for-orders.md', 'conventions.md'], 6],
  ['Product listing page with filters', 'ui', 'zeynep', 'P1', 'approved', ['conventions.md'], 4],
  ['Sign-in form and session handling', 'feature', 'ayse', 'P1', 'approved', ['specs/auth.md'], 2],
  ['Password reset by email', 'backend', 'ayse', 'P2', 'deploy', ['specs/auth.md']],
  ['Stripe webhook handler with idempotency', 'backend', 'mert', 'P1', 'test', ['specs/checkout-v2.md']],
  ['Checkout API: orders and payment intents', 'backend', 'mert', 'P0', 'review', ['specs/checkout-v2.md', 'decisions/0001-postgres-for-orders.md']],
  ['Checkout flow UI: address, shipping, payment', 'ui', 'zeynep', 'P0', 'in_progress', ['specs/checkout-v2.md', 'conventions.md']],
  ['Order confirmation screen', 'design', 'zeynep', 'P2', 'design', ['specs/checkout-v2.md']],
  ['End-to-end tests for the purchase path', 'feature', 'can', 'P1', 'todo', ['specs/checkout-v2.md']],
  ['Load test cart and checkout APIs', 'chore', 'can', 'P2', 'todo', [], 0, { cli: 'codex' }],
];
// How far each status got: work, review passed, test passed, deployed.
const PAST = { review: 1, test: 2, deploy: 3, approved: 4 };

const REPORT = `**What changed**
- Implemented the feature in small commits, with tests.

**How to check it**
- \`npm test\` passes; open the app and try the happy path.

**Follow-ups**
- None.`;

const DESIGN_NOTE = `## Summary
A sample screen in the app's colours, with the empty, loading and error states.`;

// The sample design an agent sends before the build: one self-contained HTML page.
const designHtml = (title) => `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>${title}</title></head>
<body style="margin:0;font-family:system-ui,sans-serif;background:#f6f7fb;color:#1d2433">
<main style="max-width:720px;margin:48px auto;padding:0 20px">
<h1 style="font-size:26px">${title}</h1>
<p style="color:#5b6478">Sample design: the layout, the main states and the copy. A person approves it before the build.</p>
<section style="background:#fff;border-radius:14px;padding:22px;box-shadow:0 1px 3px rgba(0,0,0,.08)">
<p style="margin:0 0 14px">Order #10482 is confirmed. A receipt is on its way to your email.</p>
<button style="padding:10px 18px;border:0;border-radius:999px;background:#3b5bfd;color:#fff;font-weight:600">Continue shopping</button>
</section>
</main></body></html>
`;

export async function seedDemo(app) {
  const users = {};
  for (const u of TEAM) users[u.username] = (await app.users.byUsername(u.username)) ?? (await app.users.create({ ...u, role: 'member' }));
  const lead = { ...users.ayse, role: 'admin' }; // approves on the team's behalf in the demo history

  const slug = await app.projects.uniqueSlug('Acme Shop');
  const project = await app.projects.create({
    name: 'Acme Shop',
    slug,
    description: 'Storefront: catalog, cart and checkout. Milestone: Checkout v2.',
    repo: 'git@github.com:acme/shop.git',
    flow: { reviewer: null, tester: users.can.id, deploy: true },
  });
  const docs = app.projects.docs(project);
  for (const [rel, text] of Object.entries(DOCS)) writeText(path.join(docs.root, rel), text);

  // The history is replayed on a wound-back clock, so rows, events, archive
  // files and month folders all agree. Approved tasks were created the day
  // before, worked on for a few hours and approved `daysAgo` days ago; open
  // ones were created in the last day or so.
  const HOUR = 3_600_000;
  const real = Date.now();
  const at = (ms) => setClock(() => ms);
  let count = 0;
  try {
    for (const [title, type, who, priority, status, relevant, daysAgo = 0, extra = {}] of TASKS) {
      const assignee = users[who];
      const approvedAt = real - daysAgo * 86_400_000 - (count % 4) * HOUR;
      const startedAt = status === 'approved' ? approvedAt - (2 + ((count * 5) % 9)) * HOUR : real - (TASKS.length - count + 1) * HOUR;
      at(startedAt - 20 * HOUR);
      const task = await app.tasks.create(
        {
          project: project.id,
          title,
          area: relevant.find((d) => d.includes('/'))?.split('/')[0] ?? '',
          type,
          priority,
          ...extra,
          assignee: assignee.id,
          docs: relevant,
          description: `Implement “${title}” as described in the linked documents. Keep the change focused and covered by tests.`,
          acceptance: ['Behaviour matches the spec', 'Tests cover the main path and one failure case', 'No new lint or type errors'],
          // One task shows the review agent at work.
          ...(status === 'review' ? { reviewer: 'agent' } : {}),
        },
        lead,
      );
      const row = () => app.tasks.require(task.id);
      const past = PAST[status] ?? 0;
      // Steps of an open task happen in the last hour; an approved one's in the hours before its approval.
      const step = (n) => at(status === 'approved' ? approvedAt - (4 - n) * 20 * 60_000 : real - (5 - n) * 10 * 60_000);
      if (status !== 'todo') {
        at(startedAt);
        await app.tasks.start(await row(), assignee);
      }
      // A design first: the agent sends a sample page, the lead approves it (one waits for that).
      if ((await row()).status === 'design') {
        step(0);
        await app.tasks.submit(await row(), assignee, DESIGN_NOTE, { via: 'agent', files: { design: designHtml(title) } });
        if (status !== 'design') await app.tasks.approve(await row(), lead, { note: 'Matches the spec. Build it.' });
      }
      if (past >= 1) {
        step(1);
        await app.tasks.submit(await row(), assignee, REPORT, { via: 'agent' });
      }
      if (past >= 2) {
        step(2);
        await app.tasks.approve(await row(), lead, { note: 'Read the diff. Looks good.' });
      }
      if (past >= 3) {
        step(3);
        await app.tasks.approve(await row(), users.can, { note: 'Tried it on the staging site.' });
      }
      if (past >= 4) {
        at(approvedAt);
        await app.tasks.approve(await row(), lead, { note: 'Deployed to production.' });
      }
      count++;
    }
  } finally {
    setClock(null);
  }
  return { project: project.name, tasks: count, users: TEAM.length };
}
