import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import net from 'node:net';
import { PassThrough } from 'node:stream';

import { App } from '../src/app.js';
import { numbered, splitSchema, migrate, fromPGlite } from '../src/db.js';
import { PGlite } from '@electric-sql/pglite';
import { findDocsFolder } from '../src/projects.js';
import { agentOf, checkAgents, compareVersions } from '../src/agents.js';
import { hashPassword, verifyPassword } from '../src/auth.js';
import { buildPrompt, buildCommands } from '../src/prompts.js';
import { buildMessage, sendMail } from '../src/mail.js';
import { makeBuckets } from '../src/reports.js';
import { writeBackup, restoreBackup } from '../src/transfer.js';
import { databaseUrl, describeUrl, connectionError, writeEnv, loadEnv } from '../src/setup.js';
import { ask } from '../src/cli.js';
import { testDb, oldSqlite } from './helpers.js';

async function tempApp() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'hamsi-svc-'));
  const app = await App.open({ dataDir: dir, port: 0, baseUrl: 'https://hamsi.test', db: await testDb() });
  const admin = await app.users.create({ username: 'boss', name: 'Big Boss', email: 'boss@example.com', password: 'correct horse', role: 'admin' });
  const mert = await app.users.create({ username: 'mert', name: 'Mert Kaya', email: 'mert@example.com', password: 'mert-password' });
  const ayse = await app.users.create({ username: 'ayse', name: 'Ayşe Yılmaz', email: 'ayse@example.com', password: 'ayse-password' });
  const project = await app.projects.create({ name: 'Acme Shop', description: 'A shop' });
  return {
    dir,
    app,
    admin,
    mert,
    ayse,
    project,
    done: async () => {
      await app.close();
      fs.rmSync(dir, { recursive: true, force: true });
    },
  };
}

test('passwords hash and verify', () => {
  const h = hashPassword('s3cret-pass');
  assert.ok(verifyPassword('s3cret-pass', h));
  assert.ok(!verifyPassword('wrong', h));
  assert.ok(!verifyPassword('x', null));
});

test('sessions, API tokens, one-time tokens and the login rate limit', async () => {
  const t = await tempApp();
  try {
    const { token } = await t.app.auth.createSession(t.mert.id);
    assert.equal((await t.app.auth.sessionUser(token)).username, 'mert');
    await t.app.auth.destroySession(token);
    assert.equal(await t.app.auth.sessionUser(token), null);

    const api = await t.app.auth.createApiToken(t.mert.id, 'laptop');
    assert.match(api.token, /^kol_/);
    assert.equal((await t.app.auth.apiTokenUser(api.token)).username, 'mert');
    assert.ok(await t.app.auth.revokeApiToken(t.mert.id, api.id));
    assert.equal(await t.app.auth.apiTokenUser(api.token), null);
    assert.equal(await t.app.auth.revokeApiToken(t.mert.id, NaN), false);

    const once = await t.app.auth.createOneTimeToken(t.ayse.id, 'invite');
    // Two people opening the same link at once: only one of them gets it.
    const both = await Promise.all([t.app.auth.consumeOneTimeToken(once), t.app.auth.consumeOneTimeToken(once)]);
    assert.deepEqual(both.sort(), [t.ayse.id, null].sort());

    for (let i = 0; i < 10; i++) t.app.auth.recordFailure('k');
    assert.throws(() => t.app.auth.guard('k'), /Too many attempts/);
  } finally {
    await t.done();
  }
});

test("a task key sends one step of one task for two weeks, and only while its person is on the team", async () => {
  const t = await tempApp();
  try {
    const at = Date.parse('2026-12-03T10:00:00Z');
    const key = t.app.auth.taskKey(7, t.mert.id, 'work', at);
    assert.match(key, /^htk_7_[0-9a-z]+_work_[0-9a-z]+_[0-9a-f]{40}$/);
    assert.equal(t.app.auth.taskKey(7, t.mert.id, 'work', at + 5 * 3600_000), key, 'the same key all day');
    assert.notEqual(t.app.auth.taskKey(7, t.mert.id, 'review', at), key, 'each step its own');
    assert.throws(() => t.app.auth.taskKey(7, t.mert.id, 'deploy', at), /No task key for the step "deploy"/);
    assert.ok(t.app.auth.isTaskKey(key));
    assert.ok(!t.app.auth.isTaskKey('kol_abcdef'));

    const who = await t.app.auth.taskKeyUser(key, at);
    assert.deepEqual([who.user.username, who.taskId, who.step], ['mert', 7, 'work']);
    assert.ok(await t.app.auth.taskKeyUser(key, at + 14 * 86400_000), 'still good two weeks later');
    assert.equal(await t.app.auth.taskKeyUser(key, at + 15 * 86400_000), null, 'then it runs out');

    // Another task, person or step in the key, one changed letter, or no key at all: nobody.
    assert.equal(await t.app.auth.taskKeyUser(key.replace('htk_7_', 'htk_8_'), at), null);
    assert.equal(await t.app.auth.taskKeyUser(t.app.auth.taskKey(7, t.ayse.id, 'work', at).replace(`_${t.ayse.id.toString(36)}_`, `_${t.mert.id.toString(36)}_`), at), null);
    assert.equal(await t.app.auth.taskKeyUser(key.replace('_work_', '_review_'), at), null);
    assert.equal(await t.app.auth.taskKeyUser(key.slice(0, -1) + (key.endsWith('0') ? '1' : '0'), at), null);
    for (const raw of ['htk_', 'htk_7_1_zz_abc', '', null]) assert.equal(await t.app.auth.taskKeyUser(raw, at), null, String(raw));

    // Someone who leaves the team: their keys stop working.
    await t.app.users.update(t.mert.id, { active: false });
    assert.equal(await t.app.auth.taskKeyUser(key, at), null);
  } finally {
    await t.done();
  }
});

test('sign-in finds the account by username or email in any case, Turkish İ and ı included', async () => {
  const t = await tempApp();
  try {
    await t.app.users.create({ username: 'elif', name: 'Elif Demir', email: 'Elif.Demir@Example.com', password: 'elif-password' });
    for (const typed of ['elif', 'ELİF', 'ELIF', 'elıf', ' Elif ', 'elif.demir@example.com', 'ELİF.DEMİR@EXAMPLE.COM']) {
      assert.equal((await t.app.users.byLogin(typed))?.username, 'elif', typed);
    }
    assert.equal(await t.app.users.byLogin('elif.demir@example.com.tr'), null);
    // One account per username, whatever its case.
    await assert.rejects(t.app.users.create({ username: 'ELIF', name: 'Other', email: 'o@example.com' }), { status: 409 });
  } finally {
    await t.done();
  }
});

test('the first run issues a setup code, then removes it once an admin exists', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'hamsi-boot-'));
  const app = await App.open({ dataDir: dir, port: 0, db: await testDb() });
  try {
    const { setupCode } = await app.bootstrap();
    assert.match(setupCode, /^[0-9A-F]{4}-[0-9A-F]{4}$/);
    assert.ok(app.checkSetupCode(setupCode.toLowerCase()));
    const admin = await app.users.create({ username: 'admin', name: 'Admin', email: 'a@example.com', password: 'password1', role: 'admin' });
    assert.equal((await app.bootstrap()).setupCode, null);
    assert.ok(!fs.existsSync(path.join(dir, 'setup-code.txt')));
    await assert.rejects(app.users.update(admin.id, { role: 'member' }), /at least one active admin/);
  } finally {
    await app.close();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('two admins stepping down at the same moment still leave one', async () => {
  const t = await tempApp();
  try {
    const other = await t.app.users.create({ username: 'zeynep', name: 'Zeynep', email: 'z@example.com', role: 'admin' });
    const results = await Promise.allSettled([t.app.users.update(t.admin.id, { role: 'member' }), t.app.users.update(other.id, { role: 'member' })]);
    assert.deepEqual(results.map((r) => r.status).sort(), ['fulfilled', 'rejected']);
    assert.equal((await t.app.users.admins()).length, 1);
  } finally {
    await t.done();
  }
});

test('settings keep secrets encrypted and never return them', async () => {
  const t = await tempApp();
  try {
    await t.app.settings.set({ 'smtp.password': 'hunter22', 'smtp.port': '2525', 'prompt.maxChars': 'nope' });
    assert.equal(t.app.settings.get('smtp.password'), 'hunter22');
    assert.equal(t.app.settings.get('smtp.port'), 2525);
    assert.equal(t.app.settings.get('prompt.maxChars'), 24000);
    const raw = (await t.app.db.get("SELECT value FROM settings WHERE key = 'smtp.password'")).value;
    assert.ok(!raw.includes('hunter22'));
    assert.equal(t.app.settings.forClient()['smtp.password'], '••••••••');
    await t.app.settings.set({ 'smtp.password': '••••••••' });
    assert.equal(t.app.settings.get('smtp.password'), 'hunter22');

    // Values that reach shell commands and links are validated.
    await t.app.settings.set({ 'tasks.prefix': 'acme', 'site.baseUrl': 'https://hamsi.example.com/' });
    assert.equal(t.app.settings.get('tasks.prefix'), 'ACME');
    assert.equal(t.app.settings.get('site.baseUrl'), 'https://hamsi.example.com');
    await assert.rejects(t.app.settings.set({ 'site.name': 'Changed', 'tasks.prefix': "a'b" }), { status: 400 });
    assert.equal(t.app.settings.get('site.name'), 'Hamsi', 'nothing is saved when one value is bad');
    await assert.rejects(t.app.settings.set({ 'site.baseUrl': 'https://x.test/$(id)' }), { status: 400 });
    await assert.rejects(t.app.settings.set({ 'site.baseUrl': 'javascript:alert(1)' }), { status: 400 });

    // A restart reads them back from the database.
    await t.app.settings.load();
    assert.equal(t.app.settings.get('tasks.prefix'), 'ACME');
    assert.equal(t.app.settings.get('smtp.password'), 'hunter22');
  } finally {
    await t.done();
  }
});

test('projects get their own docs folder with a README', async () => {
  const t = await tempApp();
  try {
    const docs = t.app.projects.docs(t.project);
    assert.ok(fs.existsSync(path.join(docs.root, 'README.md')));
    assert.ok(fs.existsSync(path.join(docs.root, 'archive')));
    assert.equal(t.project.slug, 'acme-shop');
    assert.equal((await t.app.projects.create({ name: 'Acme Shop' })).slug, 'acme-shop-2');
    assert.throws(() => docs.read('../../secret.key'), /outside the docs folder/);
    docs.create('specs/auth', { template: 'spec', title: 'Auth' });
    assert.deepEqual(docs.files().map((f) => f.path), ['README.md', 'specs/auth.md']);

    // Saving aligns tables; code blocks and over-wide rows are left as typed.
    const saved = docs.write('notes.md', '| A | Long header |\n|-|-|\n| wide cell | x |\n\n```\n|a|b|\n|-|-|\n```\n\n| H |\n|-|\n| one | extra |\n');
    assert.equal(saved.content, '| A         | Long header |\n| --------- | ----------- |\n| wide cell | x           |\n\n```\n|a|b|\n|-|-|\n```\n\n| H |\n|-|\n| one | extra |\n');
    assert.equal(docs.write('plain.txt', '|a|b|\n|-|-|\n').content, '|a|b|\n|-|-|\n');
  } finally {
    await t.done();
  }
});

test('task lifecycle: only a human with permission approves, approval archives', async () => {
  const t = await tempApp();
  try {
    // The task's docs folder is one of the project's, as the folder spells it.
    t.app.projects.docs(t.project).create('web/login', { title: 'Login' });
    await assert.rejects(t.app.tasks.create({ project: t.project.slug, title: 'X', area: 'Frontend' }, t.admin), /no folder "Frontend"/);
    const task = await t.app.tasks.create({ project: t.project.slug, title: 'Login form', assignee: 'mert', area: 'WEB/', acceptance: '- [ ] Works\n- Has tests' }, t.admin);
    assert.equal(task.key, 'TASK-0001');
    assert.equal(task.area, 'web');
    assert.deepEqual(task.acceptance, ['Works', 'Has tests']);
    // No model chosen: the priority picks it (P2 → Sonnet 5.5, max effort).
    assert.deepEqual([task.cli, task.model, task.effort, task.modelSet], ['claude', 'claude-sonnet-5-5', 'max', false]);
    assert.equal(task.assignee.username, 'mert');

    const row = () => t.app.tasks.require('task-0001');
    await assert.rejects(t.app.tasks.approve(await row(), t.admin), /Submit the task for review/);
    await t.app.tasks.start(await row(), t.mert, { via: 'agent' });
    assert.equal((await row()).status, 'in_progress');
    await t.app.tasks.submit(await row(), t.mert, 'Did it', { via: 'agent' });
    assert.equal((await row()).status, 'review');
    await assert.rejects(t.app.tasks.approve(await row(), t.ayse), /Only the assignee or an admin/);

    await t.app.tasks.requestChanges(await row(), t.ayse, 'Add a test');
    assert.equal((await row()).status, 'in_progress');
    assert.equal((await row()).review_note, 'Add a test');
    // The next Claude session is told what the reviewer asked for.
    const promptFor = async () => buildPrompt({ task: t.app.tasks.toJSON(await row()), project: t.project, docs: { found: [], missing: [] }, assignee: null, settings: t.app.settings }).text;
    assert.match(await promptFor(), /## Changes requested\n\nThe last attempt was sent back[^\n]*\n\n> Add a test\n\nThe report from that attempt[^\n]*\n\n<previous-report>\nDid it\n<\/previous-report>/);
    await t.app.tasks.submit(await row(), t.mert, '## What changed\nDid it, with tests\n```\n# a comment, not a heading\n```');

    const done = await t.app.tasks.approve(await row(), t.mert, { note: 'Checked', checks: [0] });
    assert.equal(done.status, 'done');
    assert.equal(done.stage, 'archived');
    assert.match(done.archivePath, /^archive\/\d{4}-\d{2}\/TASK-0001-login-form\.md$/);
    const file = path.join(t.app.projects.docs(t.project).root, done.archivePath);
    const md = fs.readFileSync(file, 'utf8');
    assert.match(md, /# TASK-0001 · Login form/);
    assert.match(md, /Did it, with tests/);
    // The summary comes first: here the report's first line, as it has no Summary section.
    assert.match(md, /\n## Summary\n\nDid it, with tests\n\n\| Field/);
    assert.match(md, /\| Docs folder +\| web\/ +\|/);
    // The report's headings nest under "## Report"; code blocks are left alone.
    assert.match(md, /\n#### What changed\n/);
    assert.match(md, /\n# a comment, not a heading\n/);
    assert.match(md, /- \[x\] Works\n- \[ \] Has tests/);
    assert.match(md, /Done and archived on \d{4}-\d{2}-\d{2} \d{2}:\d{2} \(UTC[+-:\d]*\)/);
    assert.match(md, /requested changes: Add a test/);
    assert.equal((await t.app.tasks.list({ project: t.project.slug })).length, 0);
    assert.equal((await t.app.tasks.list({ project: t.project.slug, archived: 'only' })).length, 1);

    await t.app.tasks.reopen('TASK-0001', t.admin);
    assert.equal((await row()).status, 'todo');
    assert.ok(!fs.existsSync(file));
    assert.ok(!(await promptFor()).includes('Changes requested'), 'the approval note is not a change request');

    await t.app.settings.set({ 'tasks.approval': 'admin' });
    await t.app.tasks.submit(await row(), t.mert, 'again');
    await assert.rejects(t.app.tasks.approve(await row(), t.mert), /Only an admin/);
    assert.equal((await t.app.tasks.approve(await row(), t.admin)).status, 'done');
  } finally {
    await t.done();
  }
});

test('two people acting on one task at the same moment take turns', async () => {
  const t = await tempApp();
  try {
    const task = await t.app.tasks.create({ project: t.project.slug, title: 'Race', assignee: 'mert' }, t.admin);
    const row = () => t.app.tasks.require(task.key);
    await t.app.tasks.start(await row(), t.mert);
    await t.app.tasks.submit(await row(), t.mert, 'Done');
    // Both pages still show Review: one approval wins, the other is told it is done.
    const [a, b] = [await row(), await row()];
    const results = await Promise.allSettled([t.app.tasks.approve(a, t.admin), t.app.tasks.approve(b, t.mert)]);
    assert.deepEqual(results.map((r) => r.status).sort(), ['fulfilled', 'rejected']);
    assert.match(results.find((r) => r.status === 'rejected').reason.message, /already done/);
    const types = (await t.app.tasks.events(task.id)).map((e) => e.type);
    assert.equal(types.filter((x) => x === 'approved').length, 1);
    assert.equal(types.filter((x) => x === 'archived').length, 1);
  } finally {
    await t.done();
  }
});

test('Review, Test and Deploy: each check belongs to its person or the agent, and a person finishes the task', async () => {
  const t = await tempApp();
  try {
    const tasks = t.app.tasks;
    const task = await tasks.create({ project: t.project.slug, title: 'Checkout', assignee: 'mert', reviewer: 'ayse', tester: 'agent', deploy: true, acceptance: 'Pays\nRefunds' }, t.admin);
    assert.deepEqual(task.stages, ['todo', 'in_progress', 'review', 'test', 'deploy', 'done']);
    assert.equal(task.reviewer, t.ayse.id);
    assert.equal(task.reviewerUser.username, 'ayse');
    assert.equal(task.tester, 'agent');
    const row = () => tasks.require(task.key);

    await tasks.start(await row(), t.mert);
    await tasks.submit(await row(), t.mert, 'Built it');
    assert.equal((await row()).status, 'review');
    // Ayşe reviews: not the assignee, not an admin under someone else's name.
    await assert.rejects(tasks.approve(await row(), t.mert), /Only Ayşe Yılmaz or an admin/);
    assert.deepEqual(
      (await tasks.list({ waiting: 'me' }, t.ayse)).map((x) => x.key),
      [task.key],
    );
    assert.equal((await tasks.approve(await row(), t.ayse, { note: 'Clean' })).status, 'test');

    // Test is the agent's: people cannot pass it for it, and only its runners send its report.
    await assert.rejects(tasks.approve(await row(), t.admin), /The agent decides this stage/);
    await assert.rejects(tasks.agentReport(await row(), t.ayse, 'VERDICT: PASS'), /Only the assignee or someone who may approve runs the agent/);
    await assert.rejects(tasks.agentReport(await row(), t.mert, 'Looks fine'), /VERDICT: PASS or VERDICT: CHANGES/);
    let out = await tasks.agentReport(await row(), t.mert, 'Refund fails with a 500.\n\nVERDICT: CHANGES');
    assert.equal(out.status, 'in_progress');
    assert.equal((await row()).feedback, 'Refund fails with a 500.\n\nVERDICT: CHANGES');
    // The next attempt starts from the agent's feedback; the review note stays the reviewer's.
    const prompt = buildPrompt({ task: tasks.toJSON(await row()), project: t.project, docs: { found: [], missing: [] }, assignee: null, settings: t.app.settings }).text;
    assert.match(prompt, /## Changes requested\n\nThe last attempt was sent back[^\n]*\n\n> Refund fails with a 500\./);
    assert.equal((await row()).review_note, 'Clean');

    await tasks.submit(await row(), t.mert, 'Fixed refunds');
    await tasks.approve(await row(), t.ayse);
    // The tester's prompt: test, change nothing, end with the verdict line.
    const testPrompt = buildPrompt({ task: tasks.toJSON(await row()), project: t.project, docs: { found: [], missing: [] }, assignee: null, settings: t.app.settings, stage: 'test', connected: true }).text;
    assert.match(testPrompt, /## Your job\n\nTest the work done for TASK-0001\./);
    assert.match(testPrompt, /## Report from the work\n\nFixed refunds/);
    assert.match(testPrompt, /VERDICT: PASS or VERDICT: CHANGES/);
    assert.match(testPrompt, /api\/agent\/tasks\/TASK-0001\/report/);
    out = await tasks.agentReport(await row(), t.mert, 'All green.\n**VERDICT: PASS**');
    assert.equal(out.status, 'deploy');

    // Deploy is always a person's: under "assignee or admin", Ayşe may not, Mert may.
    await assert.rejects(tasks.approve(await row(), t.ayse), /Only the assignee or an admin/);
    const done = await tasks.approve(await row(), t.mert, { note: 'v1.4.0 on production' });
    assert.equal(done.stage, 'archived');
    const types = (await tasks.events(task.id)).map((e) => `${e.type}${e.data.stage ? ':' + e.data.stage : ''}`);
    assert.deepEqual(types.filter((x) => /passed|changes|approved/.test(x)), ['passed:review', 'changes_requested:test', 'passed:review', 'passed:test', 'approved:deploy']);
    const md = fs.readFileSync(path.join(t.app.projects.docs(t.project).root, done.archivePath), 'utf8');
    assert.match(md, /\| Reviewer +\| Ayşe Yılmaz \(@ayse\) +\|/);
    assert.match(md, /\| Tester +\| Agent +\|/);
    assert.match(md, /## Test note\n\nAll green\./);
    assert.match(md, /## Deploy note\n\nv1\.4\.0 on production/);
    assert.match(md, /The agent sent it back from Test \(run by @mert\)/);
    assert.match(md, /@mert deployed it/);
  } finally {
    await t.done();
  }
});

test('the agent may pass the last check, but a person finishes the task', async () => {
  const t = await tempApp();
  try {
    const tasks = t.app.tasks;
    const task = await tasks.create({ project: t.project.slug, title: 'Docs fix', assignee: 'mert', reviewer: 'agent' }, t.admin);
    assert.deepEqual(task.stages, ['todo', 'in_progress', 'review', 'done']);
    const row = () => tasks.require(task.key);
    await tasks.submit(await row(), t.mert, 'Done');
    assert.equal(tasks.toJSON(await row()).checkBy, 'agent');
    await assert.rejects(tasks.approve(await row(), t.mert), /The agent decides this stage/);
    const out = await tasks.agentReport(await row(), t.mert, 'Good.\nVERDICT: PASS');
    assert.equal(out.waiting, true);
    assert.equal(out.task.status, 'review');
    assert.equal(out.task.agentPassed, true);
    // Now a person finishes it, and the agent's review stays as the note.
    const done = await tasks.approve(await row(), t.mert);
    assert.equal(done.status, 'done');
    assert.equal(done.reviewNote, 'Good.\nVERDICT: PASS');
    const last = (await tasks.events(task.id)).filter((e) => e.type === 'passed').at(-1);
    assert.deepEqual([last.data.via, last.data.waiting], ['agent', true]);
  } finally {
    await t.done();
  }
});

test('who checks a task: project defaults, the admin-only rule, and no changes in the middle of a check', async () => {
  const t = await tempApp();
  try {
    const tasks = t.app.tasks;
    await t.app.projects.update(t.project.slug, { flow: { reviewer: 'agent', tester: 'ayse', deploy: true } });
    const project = await t.app.projects.require(t.project.slug);
    let task = await tasks.create({ project: project.slug, title: 'From defaults', assignee: 'mert' }, t.mert);
    assert.deepEqual([task.reviewer, task.tester, task.deploy], ['agent', t.ayse.id, true]);
    // Someone deactivated since is left out of new tasks, not an error.
    await t.app.users.update(t.ayse.id, { active: false });
    assert.equal((await tasks.create({ project: project.slug, title: 'Without Ayşe' }, t.mert)).tester, null);
    await t.app.users.update(t.ayse.id, { active: true });
    await assert.rejects(tasks.create({ project: project.slug, title: 'Bad', reviewer: 'nobody' }, t.mert), /Pick an active user or the agent to review/);

    // A check in progress keeps who decides it, unless an admin changes it.
    await tasks.submit(await tasks.require(task.key), t.mert, 'Done');
    await assert.rejects(tasks.update(task.key, { reviewer: 'mert' }, t.mert), /Only an admin can change who checks/);
    assert.equal((await tasks.update(task.key, { reviewer: 'ayse' }, t.admin)).reviewer, t.ayse.id);
    // A task moves forward one stage at a time.
    await assert.rejects(tasks.update(task.key, { status: 'done' }, t.ayse), /one stage at a time/);
    assert.equal((await tasks.update(task.key, { status: 'test' }, t.ayse)).status, 'test');
    await assert.rejects(tasks.start(await tasks.require(task.key), t.mert), /Send it back with a note/);

    // Where only admins approve, only admins name who checks.
    await t.app.settings.set({ 'tasks.approval': 'admin' });
    await assert.rejects(tasks.create({ project: project.slug, title: 'Mine', reviewer: 'mert' }, t.mert), /Only an admin can choose who reviews/);
    task = await tasks.create({ project: project.slug, title: 'Defaults are fine' }, t.mert);
    await assert.rejects(tasks.update(task.key, { deploy: false }, t.mert), /Only an admin can choose/);
    assert.equal((await tasks.update(task.key, { deploy: false }, t.admin)).deploy, false);
  } finally {
    await t.done();
  }
});

test('the demo shows a task in every stage, with two weeks of finished work', async () => {
  const t = await tempApp();
  try {
    const { seedDemo } = await import('../src/demo.js');
    const { project } = await seedDemo(t.app);
    const slug = (await t.app.projects.list()).find((p) => p.name === project && p.id !== t.project.id).slug;
    const open = await t.app.tasks.list({ project: slug });
    assert.deepEqual(open.map((x) => x.status).sort(), ['deploy', 'design', 'in_progress', 'review', 'test', 'todo', 'todo']);
    // One design waits for a person; the UI change in progress had its design approved first.
    assert.equal(open.find((x) => x.status === 'design').designReady, true);
    assert.ok(open.find((x) => x.status === 'in_progress').designApprovedAt);
    // The priority picks the model; one task runs with Codex.
    assert.deepEqual(open.filter((x) => x.cli === 'codex').map((x) => x.title), ['Load test cart and checkout APIs']);
    assert.ok(open.every((x) => !x.modelSet));
    assert.equal(open.find((x) => x.status === 'review').reviewer, 'agent');
    assert.equal(open.find((x) => x.status === 'test').testerUser.username, 'can');
    const archived = await t.app.tasks.list({ project: slug, archived: 'only' });
    assert.equal(archived.length, 6);
    assert.ok(archived.every((x) => x.deployNote === 'Deployed to production.'));
  } finally {
    await t.done();
  }
});

test('agents from docs/agents do the work and the checks, and a memory note follows every step', async () => {
  const t = await tempApp();
  try {
    const tasks = t.app.tasks;
    const docs = t.app.projects.docs(t.project);
    const { listAgents } = await import('../src/agentfiles.js');
    const { flowOf } = await import('../src/projects.js');
    fs.mkdirSync(path.join(docs.root, 'agents'), { recursive: true });
    fs.writeFileSync(path.join(docs.root, 'agents', 'backend.md'), '---\nname: backend-developer\ndescription: Builds the API\nmodel: sonnet\n---\n\n# Backend Developer\n\nYou build the API.\n');
    fs.writeFileSync(path.join(docs.root, 'agents', 'reviewer.md'), '---\nname: code-reviewer\n---\nYou review strictly.\n');
    assert.deepEqual(
      listAgents(docs).map((a) => [a.path, a.title]),
      [
        ['agents/backend.md', 'Backend Developer'],
        ['agents/reviewer.md', 'code-reviewer'],
      ],
    );

    await assert.rejects(tasks.create({ project: t.project.slug, title: 'X', agent: 'agents/nope.md' }, t.admin), /There is no agent at agents\/nope\.md/);
    await assert.rejects(tasks.create({ project: t.project.slug, title: 'X', agent: 'README.md' }, t.admin), /There is no agent/);
    const task = await tasks.create({ project: t.project.slug, title: 'Orders API', assignee: 'mert', agent: 'agents/backend.md', reviewer: 'agent:agents/reviewer.md', tester: 'agent' }, t.admin);
    assert.deepEqual([task.agent, task.reviewer, task.tester], ['agents/backend.md', 'agent:agents/reviewer.md', 'agent']);
    const row = () => tasks.require(task.key);
    // Each stage's agent: the review has its own, the test uses the one that did the work.
    const created = await row();
    assert.deepEqual(
      ['work', 'review', 'test'].map((s) => tasks.agentFileFor(created, s)),
      ['agents/backend.md', 'agents/reviewer.md', 'agents/backend.md'],
    );

    // The memory note: written after every step, never before anything ran.
    const notePath = path.join(docs.root, 'memory', `${task.key}.md`);
    const note = () => fs.readFileSync(notePath, 'utf8');
    assert.ok(!fs.existsSync(notePath));
    await tasks.start(await row(), t.mert);
    await tasks.submit(await row(), t.mert, 'Built the orders endpoint.');
    assert.match(note(), /^# TASK-0001 · Orders API\n\n> Hamsi rewrites this note after every step of the task\. Stage: Review\./);
    assert.match(note(), /\| Agent +\| Backend Developer \(agents\/backend\.md\) +\|/);
    assert.match(note(), /\| Reviewer +\| Agent: code-reviewer \(agents\/reviewer\.md\) +\|/);
    assert.match(note(), /## Report\n\nBuilt the orders endpoint\./);
    await tasks.agentReport(await row(), t.mert, 'Clean.\nVERDICT: PASS');
    await tasks.agentReport(await row(), t.mert, 'Refunds fail.\nVERDICT: CHANGES');
    assert.match(note(), /Stage: In Progress\./);
    assert.match(note(), /## Feedback\n\nRefunds fail\./);
    assert.match(note(), /## Review note\n\nClean\./);
    // Hamsi's own notes are not counted as the project's docs: README and two agents.
    assert.equal((await t.app.projects.list()).find((p) => p.id === t.project.id).docs, 3);

    // A renamed agent: open tasks and the project's defaults follow it.
    await t.app.projects.update(t.project.slug, { flow: { agent: 'agents/backend.md', reviewer: 'agent:agents/reviewer.md' } });
    docs.rename('agents/reviewer.md', 'agents/strict-reviewer.md');
    await tasks.renameDoc(t.project.id, 'agents/reviewer.md', 'agents/strict-reviewer.md');
    await t.app.projects.renameAgent(await t.app.projects.require(t.project.slug), 'agents/reviewer.md', 'agents/strict-reviewer.md');
    assert.equal(tasks.toJSON(await row()).reviewer, 'agent:agents/strict-reviewer.md');
    assert.equal(flowOf(await t.app.projects.require(t.project.slug)).reviewer, 'agent:agents/strict-reviewer.md');
    // New tasks start with the project's agent. A default agent file that is gone falls back to the one doing the work.
    fs.rmSync(path.join(docs.root, 'agents', 'strict-reviewer.md'));
    const next = await tasks.create({ project: t.project.slug, title: 'Next' }, t.mert);
    assert.deepEqual([next.agent, next.reviewer], ['agents/backend.md', 'agent']);
    await assert.rejects(t.app.projects.update(t.project.slug, { flow: { agent: 'agents/gone.md' } }), /There is no agent/);

    // A deleted task's note moves to the trash with it.
    await tasks.remove(task.key, t.admin);
    assert.ok(!fs.existsSync(notePath));
  } finally {
    await t.done();
  }
});

test('agent files: front matter, instructions, models; the docs viewer shows front matter as a table', async () => {
  const { frontMatter, parseAgent, instructions, agentModel, isAgentPath } = await import('../src/agentfiles.js');
  const { MODELS } = await import('../src/settings.js');
  const { renderMarkdown } = await import('../web/js/markdown.js');
  const qa = parseAgent('agents/qa.md', '---\r\nname: qa\r\ndescription: "Tests it"\r\nmodel: haiku\r\n---\r\n# QA Tester\n\nYou test.\n\n## Steps\n\n```\n# not a heading\n```\n');
  assert.deepEqual([qa.name, qa.title, qa.description, qa.model], ['qa', 'QA Tester', 'Tests it', 'haiku']);
  // Under "## Agent: QA Tester" in the prompt: no second title, headings one level down, code untouched.
  assert.equal(instructions(qa), 'You test.\n\n### Steps\n\n```\n# not a heading\n```');
  assert.deepEqual(frontMatter('No front matter\n---\n'), { meta: {}, body: 'No front matter\n---\n' });
  assert.deepEqual([agentModel(qa, MODELS), agentModel({ model: 'inherit' }, MODELS), agentModel({ model: 'gpt-6-luna' }, MODELS), agentModel({}, MODELS)], ['claude-haiku-5-5', null, 'gpt-6-luna', null]);
  assert.deepEqual(['agents/a.md', 'Agents/team/b.md', 'agents/../README.md', 'specs/a.md', 'agents/a.txt'].map(isAgentPath), [true, true, false, false, false]);
  // Profiles are agents too; a README is about its folder. An agent may name the docs folders it owns.
  assert.deepEqual(['profiles/recon.md', 'agents/README.md', 'profiles/team/readme.md'].map(isAgentPath), [true, false, false]);
  assert.deepEqual(parseAgent('agents/ai-module.md', '---\nname: ai-module\nfolders: [ai, ai/design/]\n---\n# AI module specialist\n').folders, ['ai', 'ai/design']);
  const profile = parseAgent('profiles/recon.md', '# Profile: Reconciliation Agent\n\n**Handle:** `@recon`\n**Scope:** Reconciliation (source-target) rules  \n\nYou compare.\n');
  assert.deepEqual([profile.name, profile.title, profile.description, profile.folders], ['recon', 'Reconciliation Agent', 'Reconciliation (source-target) rules', []]);
  assert.match(renderMarkdown('---\nname: qa\ndescription: Tests *it*\n---\n# QA'), /^<table class="front-matter"><tbody><tr><th>name<\/th><td>qa<\/td><\/tr><tr><th>description<\/th><td>Tests <em>it<\/em><\/td><\/tr><\/tbody><\/table><h1/);
  assert.equal(renderMarkdown('---\n\nA rule above and below\n\n---'), '<hr><p>A rule above and below</p><hr>');
});

test('a skill description is cut after a whole sentence, or between words', async () => {
  const { clip } = await import('../src/skills.js');
  assert.equal(clip('Short.', 240), 'Short.');
  assert.equal(clip('Use it for drafts. A Hamsi step uses it too.', 30), 'Use it for drafts.');
  assert.equal(clip('One two. Three four five six.', 20), 'One two. Three four…');
  assert.equal(clip('x'.repeat(50), 10), 'xxxxxxxxx…');
});

test('the verdict is the last VERDICT line of the report', async () => {
  const { verdictOf } = await import('../src/tasks.js');
  assert.equal(verdictOf('All good\nVERDICT: PASS'), 'pass');
  assert.equal(verdictOf('**Verdict:** approved'), 'pass');
  assert.equal(verdictOf('> VERDICT - CHANGES'), 'changes');
  assert.equal(verdictOf('VERDICT: PASS\n…on second thought\nVERDICT: FAIL'), 'changes');
  assert.equal(verdictOf('The verdict is up to you'), null);
  assert.equal(verdictOf('VERDICT: PASSABLE'), null);
  assert.equal(verdictOf(''), null);
});

test('task fields validate and list filters work', async () => {
  const t = await tempApp();
  try {
    const docs = t.app.projects.docs(t.project);
    docs.create('api/orders', { title: 'Orders' });
    docs.create('web/cart', { title: 'Cart' });
    const a = await t.app.tasks.create({ project: t.project.id, title: 'API', area: 'api', priority: 'P0', assignee: t.mert.id }, t.admin);
    await t.app.tasks.create({ project: t.project.id, title: 'UI 100% done_ish', area: 'web', model: 'claude-haiku-5-5', dueDate: '2026-12-31' }, t.admin);
    await assert.rejects(t.app.tasks.update(a.key, { area: '../secret' }, t.admin), /no folder/);
    await assert.rejects(t.app.tasks.create({ project: t.project.id, title: ' ' }, t.admin), /needs a title/);
    await assert.rejects(t.app.tasks.update(a.key, { priority: 'P9' }, t.admin), /P0, P1, P2 or P3/);
    await assert.rejects(t.app.tasks.update(a.key, { docs: Array.from({ length: 13 }, (_, i) => `d${i}.md`) }, t.admin), /at most 12/);
    await assert.rejects(t.app.tasks.update(a.key, { dueDate: '31/12/2026' }, t.admin), /2026-12-31/);
    const titles = async (f, viewer) => (await t.app.tasks.list(f, viewer)).map((x) => x.title);
    assert.deepEqual(await titles({ area: 'api' }), ['API']);
    assert.deepEqual(await titles({ assignee: 'me' }, t.mert), ['API']);
    assert.deepEqual(await titles({ assignee: 'none' }), ['UI 100% done_ish']);
    assert.deepEqual(await titles({ assignee: 'nobody' }), []);
    assert.deepEqual(await titles({ model: 'claude-haiku-5-5' }), ['UI 100% done_ish']);
    assert.deepEqual(await titles({ q: 'TASK-0002' }), ['UI 100% done_ish']);
    // Search ignores case, and % and _ are plain characters.
    assert.deepEqual(await titles({ q: 'api' }), ['API']);
    assert.deepEqual(await titles({ q: '100%' }), ['UI 100% done_ish']);
    assert.deepEqual(await titles({ q: '%' }), ['UI 100% done_ish']);
    assert.deepEqual(await titles({ q: 'done_' }), ['UI 100% done_ish']);
    assert.deepEqual((await t.app.tasks.list({ sort: 'priority' })).map((x) => x.priority), ['P0', 'P2']);
    assert.deepEqual((await t.app.tasks.list({ sort: 'due' })).map((x) => x.dueDate), ['2026-12-31', null]);
    await t.app.tasks.update(a.key, { title: 'API v2', assignee: 'ayse' }, t.admin);
    const types = (await t.app.tasks.events(a.id)).map((e) => e.type);
    assert.deepEqual(types, ['created', 'assigned', 'edited', 'assigned']);
    await assert.rejects(t.app.tasks.remove(a.key, t.mert), /Only an admin or the person who created it/);
    // Numbers too large for an id find nothing instead of failing.
    assert.equal(await t.app.tasks.row('TASK-99999999999'), null);
    assert.equal(await t.app.projects.get('99999999999'), null);
    assert.equal(await t.app.users.get(Number('x')), null);
  } finally {
    await t.done();
  }
});

test('prompts include only the chosen docs, within the budget', async () => {
  const t = await tempApp();
  try {
    const docs = t.app.projects.docs(t.project);
    docs.write('specs/auth.md', '# Auth\n\n' + 'Sessions last 30 days.\n'.repeat(800));
    docs.write('notes.md', 'Unrelated notes');
    await t.app.settings.set({ 'prompt.maxChars': 6000, 'prompt.maxDocChars': 3000 });
    const task = await t.app.tasks.create({ project: t.project.id, title: 'Sign-in', description: 'Build sign-in.', acceptance: ['Works'], assignee: 'mert', docs: ['specs/auth.md', 'gone.md'] }, t.admin);
    const p = buildPrompt({ task, project: t.project, docs: docs.collect(task.docs), assignee: task.assignee, settings: t.app.settings });
    assert.match(p.text, /^# TASK-0001 · Sign-in/);
    assert.match(p.text, /<document path="specs\/auth.md">/);
    assert.ok(!p.text.includes('Unrelated notes'));
    assert.match(p.text, /more characters trimmed/);
    assert.deepEqual(p.size.trimmed, ['specs/auth.md']);
    assert.deepEqual(p.size.missing, ['gone.md']);
    assert.ok(p.size.chars <= 6000 * 1.05, `prompt is ${p.size.chars} chars`);
    assert.match(p.text, /Work only on TASK-0001/);
    assert.ok(!p.text.includes('HAMSI_TOKEN'));
    const connected = buildPrompt({ task, project: t.project, docs: docs.collect(task.docs), assignee: task.assignee, settings: t.app.settings, connected: true });
    assert.match(connected.text, /api\/agent\/tasks\/TASK-0001\/report/);

    // Without an address the person pastes the report into Hamsi themselves.
    assert.equal(p.reports, false);
    assert.match(p.text, /Then tell me to type \/copy and paste it into Hamsi\./);
    // The copied command: the prompt ends with the one command that sends the report and moves the task on.
    const token = `htk_1_2_tq7s00_${'a'.repeat(40)}`;
    const send = (reportTo, extra = {}) => buildPrompt({ task, project: t.project, docs: docs.collect(task.docs), assignee: task.assignee, settings: t.app.settings, reportTo, ...extra });
    const sent = send({ url: 'https://hamsi.test/', token });
    assert.equal(sent.reports, true);
    assert.match(sent.text, /\nWhen you finish, send your report to Hamsi with the command under "Finish" at the end\. Only that moves TASK-0001 on to its next step\.\n/);
    assert.match(sent.text, /\n## Finish\n\nWhen the work is done, send your report to Hamsi with this command\. It moves TASK-0001 on to Review; until you send it, the task stays In Progress\./);
    assert.ok(
      sent.text.includes(`\ncurl -sS -X POST -H "Authorization: Bearer ${token}" -H "Content-Type: text/plain; charset=utf-8" --data-binary @- "https://hamsi.test/api/agent/tasks/TASK-0001/report" <<'HAMSI_REPORT'\n## Summary\n`),
      'curl reads the report from a heredoc',
    );
    assert.match(sent.text, /\| curl\.exe -sS .* --data-binary "@-" "https:\/\/hamsi\.test\/api\/agent\/tasks\/TASK-0001\/report"\n/);
    assert.doesNotMatch(sent.text, /\/copy/);
    // The review agent sends its verdict the same way; an agent that only advises the person who tests sends nothing.
    const review = send({ url: 'https://hamsi.test', token }, { stage: 'review', decides: true });
    assert.match(review.text, /Its last line is the verdict: VERDICT: PASS moves TASK-0001 on, VERDICT: CHANGES sends it back to the work\./);
    const advice = send({ url: 'https://hamsi.test', token }, { stage: 'test', decides: false });
    assert.equal(advice.reports, false);
    assert.doesNotMatch(advice.text, /curl|htk_/);
    // An address or key that could do more than name Hamsi on a command line is not used.
    for (const url of ['https://hamsi.test/$(id)', 'https://hamsi.test/" ; id #', 'https://user@hamsi.test', 'javascript:alert(1)', 'file:///etc/passwd', '']) {
      assert.equal(send({ url, token }).reports, false, url);
    }
    for (const bad of ['htk_1_2"; id', 'kol_abc', '']) assert.equal(send({ url: 'https://hamsi.test', token: bad }).reports, false, bad);
    assert.equal(send({ url: 'http://[::1]:4747', token }).reports, true, 'a local address is fine');

    const cmds = buildCommands({ key: task.key, model: 'claude-opus-5-5', prompt: "Line one\n'@ tricky\nEnd" });
    assert.match(cmds.bash, /^hamsi="\$\{TMPDIR:-\/tmp\}\/hamsi-TASK-0001\.md"\ncat > "\$hamsi" <<'HAMSI_TASK_0001'\nLine one\n/);
    assert.match(cmds.bash, /\nEnd\nHAMSI_TASK_0001\nclaude --model claude-opus-5-5 "\$\(cat "\$hamsi"\)"$/);
    // A prompt line that equals the heredoc delimiter must not end it early.
    assert.match(buildCommands({ key: task.key, model: '', prompt: 'a\nHAMSI_TASK_0001\nb' }).bash, /<<'HAMSI_TASK_0001_'\n/);
    assert.match(cmds.powershell, /\n' @ tricky\n/);
    assert.match(cmds.powershell, /\nclaude --model claude-opus-5-5 "@\$hamsi Do the task this file describes\."$/);
    assert.equal(buildCommands({ key: 'TASK-1', model: 'bad; rm -rf /', prompt: 'x' }).model, '');
    // [1m] is quoted, so bash and zsh do not read it as a file pattern.
    assert.match(buildCommands({ key: 'TASK-1', model: 'claude-sonnet-5-5[1m]', prompt: 'x' }).bash, / --model 'claude-sonnet-5-5\[1m\]' /);
  } finally {
    await t.done();
  }
});

test('hamsi backup copies the database, the docs and the key; restore fills an empty database', async () => {
  const t = await tempApp();
  const out = fs.mkdtempSync(path.join(os.tmpdir(), 'hamsi-bak-'));
  const dir2 = fs.mkdtempSync(path.join(os.tmpdir(), 'hamsi-restore-'));
  let copy = null;
  try {
    await t.app.settings.set({ 'smtp.password': 'secret-pass' }); // creates secret.key
    const made = await t.app.tasks.create({ project: t.project.slug, title: 'Backed up', type: 'design', assignee: t.admin.id }, t.admin);
    // A design sent by the agent, and the run that sent it: both go into the backup.
    const row = await t.app.tasks.require(made.key);
    await t.app.tasks.start(row, t.admin, { via: 'agent' });
    await t.app.runs.open(await t.app.tasks.require(made.key), t.admin, { stage: 'design', host: 'PC-1', via: 'hamsi.py' });
    await t.app.tasks.submit(await t.app.tasks.require(made.key), t.admin, 'The design.', { via: 'agent', files: { design: '<h1>Hi</h1>' } });
    await t.app.runs.close(await t.app.tasks.require(made.key), t.admin, { stage: 'design', outcome: 'design' });
    const dest = await writeBackup(t.app, out);
    assert.match(path.basename(dest), /^hamsi-backup-\d{8}-\d{4}$/);
    assert.ok(fs.existsSync(path.join(dest, 'database.json')));

    copy = await App.open({ dataDir: dir2, port: 0, db: await testDb() });
    const { counts, copied } = await restoreBackup(copy, dest);
    assert.equal(counts.tasks, 1);
    assert.deepEqual(copied.sort(), ['projects', 'secret.key']);
    assert.equal((await copy.tasks.list({})).length, 1);
    const back = (await copy.tasks.list({}))[0];
    assert.deepEqual([back.type, back.design, back.designReady, back.status, back.hasDesign], ['design', true, true, 'design', true]);
    assert.deepEqual((await copy.runs.list({})).map((r) => [r.stage, r.host, r.outcome]), [['design', 'PC-1', 'design']]);
    assert.equal(copy.settings.get('smtp.password'), 'secret-pass');
    assert.ok(verifyPassword('mert-password', (await copy.users.byUsername('mert')).password_hash));
    assert.ok(fs.existsSync(path.join(dir2, 'projects', 'acme-shop', 'docs', 'README.md')));
    // New tasks continue after the restored numbers.
    assert.equal((await copy.tasks.create({ project: 'acme-shop', title: 'Next' }, null)).key, 'TASK-0002');
    // A database with data in it is never overwritten.
    await assert.rejects(restoreBackup(copy, dest), { status: 409 });
  } finally {
    await copy?.close();
    await t.done();
    fs.rmSync(out, { recursive: true, force: true });
    fs.rmSync(dir2, { recursive: true, force: true });
  }
});

test('the first start on PostgreSQL brings over the SQLite data of an older Hamsi, once', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'hamsi-import-'));
  let app = null;
  try {
    oldSqlite(dir);
    app = await App.open({ dataDir: dir, port: 0, db: await testDb() });
    assert.deepEqual({ ...app.imported, file: undefined }, { users: 2, projects: 1, tasks: 2, file: undefined });
    assert.ok(!fs.existsSync(path.join(dir, 'hamsi.db')), 'the old file is renamed');
    assert.ok(fs.existsSync(path.join(dir, 'hamsi.db.imported')));

    const me = await app.users.byLogin('ali@example.com');
    assert.ok(verifyPassword('old-password', me.password_hash), 'the password still works');
    assert.equal(me.language, 'tr');
    assert.equal(me.active, true);
    const mert = await app.users.byUsername('mert');
    assert.equal(mert.active, false);
    assert.equal(mert.notify, false);
    assert.equal(app.settings.get('tasks.prefix'), 'ACM');
    assert.equal((await app.auth.listApiTokens(me.id)).length, 1, 'Claude Code tokens keep working');
    const old = app.tasks.toJSON(await app.tasks.require('ACM-0004'));
    assert.equal(old.title, 'Old task');
    assert.equal(old.dueDate, null);
    assert.equal(old.createdAt, '2026-10-27T21:20:16.925Z');
    assert.equal((await app.tasks.list({ archived: 'only' })).length, 1);
    assert.equal((await app.reports.completions({ from: new Date('2026-01-01') })).length, 1);
    // Numbers continue after the highest one in use, the deleted TASK-0007 included.
    assert.equal((await app.tasks.create({ project: 'acme', title: 'New' }, me)).key, 'ACM-0008');
    assert.equal((await app.users.create({ username: 'ayse', name: 'Ayşe', email: 'a@example.com' })).id, 3);
    assert.equal((await app.bootstrap()).setupCode, null, 'the imported admin finishes the setup');
  } finally {
    await app?.close();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('a title that starts like a formula stays text in the CSV export', async () => {
  const t = await tempApp();
  try {
    const task = await t.app.tasks.create({ project: t.project.id, title: '=HYPERLINK("http://evil.example","open")', assignee: 'mert' }, t.admin);
    const row = () => t.app.tasks.require(task.key);
    await t.app.tasks.start(await row(), t.mert);
    await t.app.tasks.submit(await row(), t.mert, 'ok');
    await t.app.tasks.approve(await row(), t.admin);
    assert.match(await t.app.reports.csv({}), /"'=HYPERLINK\(""http/);
  } finally {
    await t.done();
  }
});

test('archive purge clears old entries but keeps them in reports by default', async () => {
  const t = await tempApp();
  try {
    for (const title of ['One', 'Two']) {
      const task = await t.app.tasks.create({ project: t.project.id, title, assignee: 'mert' }, t.admin);
      const row = () => t.app.tasks.require(task.key);
      await t.app.tasks.start(await row(), t.mert);
      await t.app.tasks.submit(await row(), t.mert, 'ok');
      await t.app.tasks.approve(await row(), t.admin);
    }
    await t.app.db.run("UPDATE tasks SET archived_at = '2020-01-01T00:00:00.000Z' WHERE id = 1");
    const dash = await t.app.reports.dashboard({ period: 'daily' });
    assert.equal(dash.totals.completed, 2);
    assert.equal(dash.people.find((p) => p.name === 'Mert Kaya').completed, 2);
    assert.deepEqual(await t.app.archive.purge(30), { removed: 1 });
    assert.equal((await t.app.tasks.list({ archived: 'only' })).length, 1);
    assert.equal((await t.app.reports.dashboard({ period: 'weekly' })).totals.completed, 2);
    assert.match(await t.app.reports.csv({}), /TASK-0002","Two","Acme Shop","Mert Kaya","Big Boss"/);
  } finally {
    await t.done();
  }
});

test('report buckets: 14 days or 8 Monday-based weeks', () => {
  const ref = new Date(2026, 9, 28, 15); // Wednesday
  const days = makeBuckets('daily', undefined, ref);
  assert.equal(days.length, 14);
  assert.equal(days.at(-1).key, '2026-10-28');
  const weeks = makeBuckets('weekly', undefined, ref);
  assert.equal(weeks.length, 8);
  assert.equal(weeks.at(-1).key, '2026-10-26');
  assert.equal(weeks.at(-1).start.getDay(), 1);
});

test('mail: builds UTF-8 MIME and talks SMTP (AUTH PLAIN, dot-stuffing)', async () => {
  const msg = buildMessage({ from: 'hamsi@acme.test', fromName: 'Hamsi', to: [{ email: 'ayse@acme.test', name: 'Ayşe Yılmaz' }], subject: 'Görev atandı: TASK-0001', text: 'Merhaba\n.leading dot', html: '<p>Merhaba</p>' });
  assert.match(msg.data, /Subject: =\?UTF-8\?B\?/);
  assert.match(msg.data, /To: =\?UTF-8\?B\?.*\?= <ayse@acme\.test>/);

  const seen = { commands: [], data: '' };
  const server = net.createServer((sock) => {
    let inData = false;
    let buf = '';
    sock.write('220 fake ESMTP\r\n');
    sock.on('data', (chunk) => {
      buf += chunk.toString();
      let i;
      while ((i = buf.indexOf('\r\n')) !== -1) {
        const line = buf.slice(0, i);
        buf = buf.slice(i + 2);
        if (inData) {
          if (line === '.') {
            inData = false;
            sock.write('250 queued\r\n');
          } else seen.data += line + '\n';
          continue;
        }
        seen.commands.push(line);
        if (line.startsWith('EHLO')) sock.write('250-fake\r\n250 AUTH PLAIN LOGIN\r\n');
        else if (line.startsWith('AUTH PLAIN')) sock.write('235 ok\r\n');
        else if (line.startsWith('MAIL') || line.startsWith('RCPT')) sock.write('250 ok\r\n');
        else if (line === 'DATA') {
          inData = true;
          sock.write('354 go\r\n');
        } else if (line === 'QUIT') {
          sock.write('221 bye\r\n');
          sock.end();
        }
      }
    });
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  try {
    await sendMail(
      { host: '127.0.0.1', port: server.address().port, security: 'none', user: 'u', password: 'p', fromEmail: 'hamsi@acme.test', fromName: 'Hamsi' },
      { to: 'mert@acme.test', subject: 'Hello', text: 'Line\n.dot line', html: '<p>Hi</p>' },
    );
  } finally {
    server.close();
  }
  assert.ok(seen.commands.includes(`AUTH PLAIN ${Buffer.from('\0u\0p').toString('base64')}`));
  assert.ok(seen.commands.includes('RCPT TO:<mert@acme.test>'));
  assert.match(seen.data, /Subject: Hello/);
  assert.ok(seen.commands.includes('QUIT'));
});

test('a project uses the docs folder in its code folder, whatever its case, and never deletes it', async () => {
  const t = await tempApp();
  const code = fs.mkdtempSync(path.join(os.tmpdir(), 'hamsi-code-'));
  try {
    fs.mkdirSync(path.join(code, 'DOCS', 'specs'), { recursive: true });
    fs.writeFileSync(path.join(code, 'DOCS', 'specs', 'login.md'), '# Login\n\nEmail and password.\n');
    fs.mkdirSync(path.join(code, 'DOCS', 'node_modules', 'pkg'), { recursive: true });
    fs.writeFileSync(path.join(code, 'DOCS', 'node_modules', 'pkg', 'README.md'), 'not a doc');
    assert.equal(findDocsFolder(`"${code}"`), path.join(code, 'DOCS'), 'quotes from "Copy as path" are fine');
    assert.equal(findDocsFolder('git@github.com:acme/shop.git'), null);

    const p = await t.app.projects.create({ name: 'Code Docs', repo: `"${code}"` });
    assert.equal(p.repo, code);
    assert.equal(p.docs_dir, path.join(code, 'DOCS'));
    const docs = t.app.projects.docs(p);
    assert.deepEqual(docs.files().map((f) => f.path), ['specs/login.md'], 'no starter README in a folder of yours, node_modules skipped');
    const info = (await t.app.projects.list()).find((x) => x.slug === p.slug).docsFolder;
    assert.deepEqual(info, { path: path.join(code, 'DOCS'), name: 'DOCS', own: false, missing: false });

    // The prompt names a doc as Claude finds it in the code folder.
    const docsInCode = t.app.projects.docsInCode(p);
    assert.equal(docsInCode, 'DOCS');
    const task = await t.app.tasks.create({ project: p.slug, title: 'Login form', assignee: 'mert', docs: ['specs/login.md'] }, t.admin);
    const prompt = buildPrompt({ task, project: p, docs: docs.collect(task.docs), docsInCode, assignee: null, settings: t.app.settings }).text;
    assert.match(prompt, /<document path="DOCS\/specs\/login\.md">\n# Login/);

    // Approval writes the record into that folder's archive.
    const row = () => t.app.tasks.require(task.key);
    await t.app.tasks.start(await row(), t.mert);
    await t.app.tasks.submit(await row(), t.mert, 'Done');
    const done = await t.app.tasks.approve(await row(), t.mert);
    assert.ok(fs.existsSync(path.join(code, 'DOCS', done.archivePath)));

    await assert.rejects(t.app.projects.update(p.slug, { docsDir: 'docs' }), /full path/);
    await assert.rejects(t.app.projects.update(p.slug, { docsDir: path.join(code, 'nope') }), /no folder/);
    // Back to Hamsi's own folder, which gets the starter README.
    const own = await t.app.projects.update(p.slug, { docsDir: '' });
    assert.deepEqual(t.app.projects.docs(own).files().map((f) => f.path), ['README.md']);
    await t.app.projects.update(p.slug, { docsDir: path.join(code, 'DOCS') });

    await t.app.projects.remove(p.slug);
    assert.ok(fs.existsSync(path.join(code, 'DOCS', 'specs', 'login.md')), 'deleting the project leaves the code folder alone');
    assert.ok(!fs.existsSync(path.join(t.dir, 'projects', p.slug)), "Hamsi's own folder went to the trash");
  } finally {
    await t.done();
    fs.rmSync(code, { recursive: true, force: true });
  }
});

test('older projects switch to the code folder docs only when Hamsi holds nothing of theirs', async () => {
  const t = await tempApp();
  const code = fs.mkdtempSync(path.join(os.tmpdir(), 'hamsi-code-'));
  try {
    fs.mkdirSync(path.join(code, 'docs'));
    const fresh = await t.app.projects.create({ name: 'Fresh', repo: code, docsDir: '' });
    const edited = await t.app.projects.create({ name: 'Edited', repo: code, docsDir: '' });
    t.app.projects.docs(edited).write('README.md', '# Edited\n\nOur notes.\n');
    await t.app.projects.adoptCodeDocs();
    assert.equal((await t.app.projects.get(fresh.id)).docs_dir, path.join(code, 'docs'));
    assert.equal((await t.app.projects.get(edited.id)).docs_dir, '', 'edited docs stay where they are');
  } finally {
    await t.done();
    fs.rmSync(code, { recursive: true, force: true });
  }
});

test('task numbers are never reused, reopening keeps the record and counts once, renamed docs follow', async () => {
  const t = await tempApp();
  try {
    const a = await t.app.tasks.create({ project: t.project.slug, title: 'First', assignee: 'mert' }, t.admin);
    const b = await t.app.tasks.create({ project: t.project.slug, title: 'Second', assignee: 'mert' }, t.admin);
    await t.app.tasks.remove(b.key, t.admin);
    const c = await t.app.tasks.create({ project: t.project.slug, title: 'Third', assignee: 'mert' }, t.admin);
    assert.equal(c.key, 'TASK-0003', 'the deleted TASK-0002 keeps its number');
    assert.deepEqual((await t.app.tasks.events((await t.app.tasks.require(c.key)).id)).map((e) => e.type), ['created', 'assigned']);

    const row = () => t.app.tasks.require(a.key);
    await t.app.tasks.start(await row(), t.mert);
    await t.app.tasks.submit(await row(), t.mert, 'Done');
    const file = path.join(t.app.projects.docs(t.project).root, (await t.app.tasks.approve(await row(), t.mert)).archivePath);
    await assert.rejects(t.app.tasks.reopen(a.key, t.ayse), /Only the people who can approve/);
    await t.app.tasks.reopen(a.key, t.mert);
    assert.ok(!fs.existsSync(file));
    assert.ok(fs.readdirSync(path.join(t.dir, 'trash')).some((n) => n.endsWith(path.basename(file))), 'the record moved to the trash');
    await t.app.tasks.start(await row(), t.mert);
    await t.app.tasks.submit(await row(), t.mert, 'Done again');
    await t.app.tasks.approve(await row(), t.mert);
    const done = (await t.app.reports.completions({ from: new Date(Date.now() - 86400_000) })).filter((x) => x.key === a.key);
    assert.equal(done.length, 1, 'approved, reopened and approved again counts once');

    // Renaming a page updates the open tasks that picked it; folders and archive/ stay put.
    const docs = t.app.projects.docs(t.project);
    docs.create('specs/old_name.md', { title: 'Old' });
    const d = await t.app.tasks.create({ project: t.project.slug, title: 'Docs', docs: ['specs/old_name.md', 'specs/oldXname.md'] }, t.admin);
    const renamed = docs.rename('specs/old_name.md', 'specs/new');
    await t.app.tasks.renameDoc(t.project.id, 'specs/old_name.md', renamed.path);
    assert.deepEqual(t.app.tasks.toJSON(await t.app.tasks.require(d.key)).docs, ['specs/new.md', 'specs/oldXname.md']);
    assert.throws(() => docs.remove('archive'), /is a folder/);
    assert.throws(() => docs.rename('specs', 'notes'), /is a folder/);
  } finally {
    await t.done();
  }
});

test('the database layer numbers ? placeholders and leaves quoted ones alone', () => {
  assert.equal(numbered('SELECT * FROM t WHERE a = ? AND b = ?'), 'SELECT * FROM t WHERE a = $1 AND b = $2');
  assert.equal(numbered("SELECT '?', 'it''s ?', \"col?\" FROM t WHERE x = ?"), "SELECT '?', 'it''s ?', \"col?\" FROM t WHERE x = $1");
});

test("in a shared database Hamsi makes its own schema and puts every table there, nowhere else", async () => {
  const pg = new PGlite();
  await pg.waitReady;
  try {
    // Another app's table, in the schema its user starts in.
    await pg.exec('CREATE SCHEMA app; CREATE TABLE app.users (id int); SET search_path TO "hamsi";');
    const db = fromPGlite(pg);
    db.schema = 'hamsi';
    assert.deepEqual(await migrate(db), { from: 0, to: 5 });
    const where = await db.all("SELECT table_schema AS s, COUNT(*)::int AS n FROM information_schema.tables WHERE table_schema IN ('hamsi', 'app', 'public') GROUP BY table_schema ORDER BY 1");
    assert.deepEqual(where.map((r) => r.s), ['app', 'hamsi']);
    assert.equal(where.find((r) => r.s === 'app').n, 1, "the other app's schema is untouched");
    assert.ok(where.find((r) => r.s === 'hamsi').n >= 9);
    // A connection that does not land in the schema changes nothing.
    await pg.exec('SET search_path TO public');
    const other = fromPGlite(pg);
    other.schema = 'elsewhere';
    await pg.exec('CREATE SCHEMA elsewhere; SET search_path TO app');
    await assert.rejects(migrate(other), { key: 'db.schemaNotUsed' });
    assert.equal((await db.get("SELECT COUNT(*)::int AS n FROM information_schema.tables WHERE table_schema = 'elsewhere'")).n, 0);
  } finally {
    await pg.close();
  }
});

test('the setup screen turns its fields into a database URL and .env keeps other lines', () => {
  assert.equal(databaseUrl({ host: 'db.local', port: '5433', database: 'hamsi', user: 'hamsi', password: 'p@ss:w/rd#1' }), 'postgres://hamsi:p%40ss%3Aw%2Frd%231@db.local:5433/hamsi');
  assert.equal(databaseUrl({ host: '10.0.0.5', database: 'hamsi', user: 'app', ssl: true }), 'postgres://app@10.0.0.5:5432/hamsi?uselibpqcompat=true&sslmode=require');
  assert.throws(() => databaseUrl({ host: 'db.local/evil', database: 'k', user: 'u' }), { status: 400 });
  assert.throws(() => databaseUrl({ host: 'db', port: '70000', database: 'k', user: 'u' }), { status: 400 });
  assert.throws(() => databaseUrl({ host: 'db', database: '', user: 'u' }), { status: 400 });
  assert.equal(describeUrl('postgres://hamsi:secret@db.local:5433/hamsi'), 'hamsi@db.local:5433/hamsi');
  // Hamsi's own schema in a shared database: part of the URL, taken out before pg sees it.
  assert.equal(databaseUrl({ host: 'db', database: 'appdb', user: 'app', schema: 'hamsi', ssl: true }), 'postgres://app@db:5432/appdb?uselibpqcompat=true&sslmode=require&schema=hamsi');
  assert.throws(() => databaseUrl({ host: 'db', database: 'k', user: 'u', schema: 'Hamsi; DROP' }), { status: 400 });
  assert.equal(describeUrl('postgres://app:x@db:5432/appdb?schema=hamsi'), 'app@db:5432/appdb (schema hamsi)');
  assert.deepEqual(splitSchema('postgres://app:p%40ss@db:5432/appdb?sslmode=require&schema=hamsi'), { url: 'postgres://app:p%40ss@db:5432/appdb?sslmode=require', schema: 'hamsi' });
  assert.deepEqual(splitSchema('postgres://app@db:5432/appdb'), { url: 'postgres://app@db:5432/appdb', schema: null });
  assert.throws(() => splitSchema('postgres://app@db/x?schema=a"b'), { status: 400 });

  assert.equal(connectionError({ code: 'ECONNREFUSED' }, 'postgres://u@db:5432/k').key, 'db.refused');
  assert.equal(connectionError({ code: '28P01' }, 'postgres://u@db:5432/k').key, 'db.password');
  assert.equal(connectionError({ code: '3D000' }, 'postgres://u@db:5432/hamsi').vars.database, 'hamsi');
  assert.equal(connectionError(new Error('timeout expired'), 'postgres://u@db:5432/k').key, 'db.timeout');

  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'hamsi-env-'));
  try {
    const file = path.join(dir, '.env');
    fs.writeFileSync(file, '# mine\nHAMSI_PORT=8080\nDATABASE_URL=old\n');
    writeEnv(file, { DATABASE_URL: 'postgres://u:p@h:5432/k' });
    assert.equal(fs.readFileSync(file, 'utf8'), '# mine\nHAMSI_PORT=8080\nDATABASE_URL="postgres://u:p@h:5432/k"\n');
    const saved = { ...process.env };
    fs.appendFileSync(file, 'HAMSI_TEST_ONLY=from-file\nHAMSI_TEST_NEW=new\n');
    process.env.HAMSI_TEST_ONLY = 'already-set';
    try {
      loadEnv(file);
      assert.equal(process.env.HAMSI_TEST_ONLY, 'already-set', 'what is already set wins');
      assert.equal(process.env.HAMSI_TEST_NEW, 'new');
    } finally {
      for (const k of Object.keys(process.env)) if (!(k in saved)) delete process.env[k];
      Object.assign(process.env, saved);
    }
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('a task runs in Claude Code or Codex, as its model says', () => {
  const list = [{ id: 'my-model', agent: 'codex' }, { id: 'claude-opus-5-5', agent: 'claude' }];
  assert.equal(agentOf('my-model', list), 'codex', 'the models list decides');
  assert.equal(agentOf('claude-opus-5-5', list), 'claude');
  assert.equal(agentOf('gpt-6.1-sol'), 'codex', 'an unlisted gpt-… model is Codex');
  assert.equal(agentOf('sonnet'), 'claude');
  const codex = buildCommands({ key: 'TASK-0001', model: 'gpt-6.1-sol', prompt: 'Do it', agent: 'codex' });
  assert.match(codex.bash, /\ncodex --model gpt-6\.1-sol "\$\(cat "\$hamsi"\)"$/);
  assert.match(codex.powershell, /\ncodex --model gpt-6\.1-sol "Read \$hamsi and do the task it describes\."$/);
  assert.equal(codex.slash, null, '/hamsi is a Claude Code command');
  assert.equal(buildCommands({ key: 'TASK-0001', model: 'claude-opus-5-5', prompt: 'Do it' }).slash, '/hamsi TASK-0001');
});

test('the update check compares npm releases with what is installed, without needing either tool', async () => {
  assert.ok(compareVersions('2.1.312', '2.1.40') > 0);
  assert.ok(compareVersions('0.50.0', '0.165.0') < 0);
  assert.equal(compareVersions('1.2.3', '1.2.3'), 0);
  const asked = [];
  const fetchFn = async (url) => {
    asked.push(url);
    return { ok: true, json: async () => ({ version: url.includes('claude-code') ? '2.1.312' : '0.165.0' }) };
  };
  // Claude Code is installed and current; Codex is missing, as on a server.
  const run = (cmd, opts, done) => (cmd.startsWith('claude') ? done(null, '2.1.312 (Claude Code)\n') : done(new Error('not found'), ''));
  const { tools } = await checkAgents({ refresh: true, fetchFn, run });
  assert.deepEqual(asked.sort(), ['https://registry.npmjs.org/@anthropic-ai/claude-code/latest', 'https://registry.npmjs.org/@openai/codex/latest']);
  const [claude, codex] = tools;
  assert.deepEqual([claude.name, claude.latest, claude.here, claude.upToDate], ['Claude Code', '2.1.312', '2.1.312', true]);
  assert.deepEqual([codex.name, codex.latest, codex.here, codex.upToDate], ['Codex', '0.165.0', null, null]);
  // No internet on the server: say so, do not fail.
  const offline = await checkAgents({ refresh: true, fetchFn: async () => Promise.reject(new Error('getaddrinfo ENOTFOUND')), run });
  assert.match(offline.tools[0].error, /Could not reach the npm registry/);
  assert.equal(offline.tools[0].here, '2.1.312');
});

test('the hidden password prompt shows only stars, also after a backspace', async () => {
  const input = new PassThrough();
  Object.assign(input, { isTTY: true, setRawMode: () => {} });
  const output = new PassThrough();
  Object.assign(output, { isTTY: true, columns: 80 });
  let shown = '';
  output.on('data', (c) => (shown += c));
  const answer = ask('  Password: ', { hidden: true, input, output });
  input.write('1234\x7f5678\r');
  assert.equal(await answer, '1235678');
  const visible = shown.replace(/\x1b\[[0-9;]*[A-Za-z]/g, '');
  assert.match(visible, /^[ A-Za-z:*\r\n]+$/, `no character of the password is shown: ${JSON.stringify(visible)}`);
  assert.ok(visible.endsWith('*******\r\n'));
});

test('the priority picks the model and how hard it thinks; a person picks only Claude or Codex', async () => {
  const t = await tempApp();
  try {
    const tasks = t.app.tasks;
    const run = (x) => [x.cli, x.model, x.effort, x.modelSet];
    let task = await tasks.create({ project: t.project.slug, title: 'Urgent fix', priority: 'P0' }, t.admin);
    assert.deepEqual(run(task), ['claude', 'claude-opus-5-5', 'max', false]);
    assert.deepEqual(run(await tasks.update(task.key, { priority: 'P1' }, t.admin)), ['claude', 'claude-opus-5-5', 'medium', false]);
    assert.deepEqual(run(await tasks.update(task.key, { priority: 'P2' }, t.admin)), ['claude', 'claude-sonnet-5-5', 'max', false]);
    assert.deepEqual(run(await tasks.update(task.key, { priority: 'P3' }, t.admin)), ['claude', 'claude-sonnet-5-5', 'medium', false]);
    // Codex: the same idea, with its own models and efforts.
    task = await tasks.update(task.key, { cli: 'codex' }, t.admin);
    assert.deepEqual([...run(task), task.cliSet], ['codex', 'gpt-6.1-sol', 'medium', false, true]);
    assert.deepEqual(run(await tasks.update(task.key, { priority: 'P0' }, t.admin)), ['codex', 'gpt-6-astra', 'xhigh', false]);
    await assert.rejects(tasks.update(task.key, { cli: 'gemini' }, t.admin), /Claude|Codex/);
    // A model picked by hand wins over the priority, until it is taken away.
    assert.deepEqual(run(await tasks.update(task.key, { model: 'claude-haiku-5-5' }, t.admin)), ['claude', 'claude-haiku-5-5', '', true]);
    assert.deepEqual(run(await tasks.update(task.key, { model: null }, t.admin)), ['codex', 'gpt-6-astra', 'xhigh', false]);

    // Settings → Models changes the table; a row left out keeps Hamsi's own.
    await t.app.settings.set({ 'models.byPriority': { claude: { P2: { model: 'claude-haiku-5-5', effort: 'low' } } } });
    task = await tasks.create({ project: t.project.slug, title: 'Small thing' }, t.admin);
    assert.deepEqual(run(task), ['claude', 'claude-haiku-5-5', 'low', false]);
    assert.deepEqual(t.app.settings.get('models.byPriority').codex.P0, { model: 'gpt-6-astra', effort: 'xhigh' });
    // Fixed words only: they go on command lines. Codex has no "max".
    await assert.rejects(t.app.settings.set({ 'models.byPriority': { codex: { P0: { model: 'gpt-6-astra', effort: 'max' } } } }), /effort|max/i);

    // The commands carry the effort, each in its agent's own words.
    const claude = buildCommands({ key: 'TASK-0001', model: 'claude-opus-5-5', effort: 'max', prompt: 'Do it.' });
    assert.match(claude.bash, /\nclaude --model claude-opus-5-5 --effort max "\$\(cat "\$hamsi"\)"$/);
    assert.deepEqual([claude.agent, claude.effort, claude.slash], ['claude', 'max', '/hamsi TASK-0001']);
    const codex = buildCommands({ key: 'TASK-0001', model: 'gpt-6-astra', effort: 'xhigh', prompt: 'Do it.', agent: 'codex' });
    assert.match(codex.bash, /\ncodex --model gpt-6-astra -c model_reasoning_effort=xhigh "\$\(cat "\$hamsi"\)"$/);
    assert.match(codex.powershell, /codex --model gpt-6-astra -c model_reasoning_effort=xhigh/);
    assert.deepEqual([codex.agent, codex.slash], ['codex', null]);
    // A word the agent does not take is left off, never passed on.
    assert.doesNotMatch(buildCommands({ key: 'TASK-0001', model: 'gpt-6-astra', effort: 'max', prompt: 'x', agent: 'codex' }).bash, /reasoning_effort/);
    assert.doesNotMatch(buildCommands({ key: 'TASK-0001', model: 'claude-opus-5-5', effort: 'max; rm -rf ~', prompt: 'x' }).bash, /--effort/);
  } finally {
    await t.done();
  }
});
