// Phase 4: task types, the design a person approves, a bug fix's lab test, the
// kit (HAMSI.md + hamsi.py) and the runner, and the AI governance around them.

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn, spawnSync } from 'node:child_process';
import { startServer } from '../src/server.js';
import { testDb } from './helpers.js';
import { parseType, listTypes, typeDefaults, BUILT_IN } from '../src/tasktypes.js';
import { frontMatter, listOf } from '../src/agentfiles.js';
import { kitFiles, scriptVersion, clientScript } from '../src/kit.js';
import { DocsFolder } from '../src/docs.js';

function client(base) {
  let cookie = '';
  const call = async (method, url, body, { headers = {}, raw = false } = {}) => {
    const res = await fetch(base + url, {
      method,
      headers: { 'Content-Type': 'application/json', 'X-Hamsi': '1', ...(cookie ? { Cookie: cookie } : {}), ...headers },
      body: body === undefined ? undefined : typeof body === 'string' ? body : JSON.stringify(body),
    });
    const set = res.headers.get('set-cookie');
    if (set) cookie = set.split(';')[0].endsWith('=') ? '' : set.split(';')[0];
    const text = await res.text();
    let parsed = text;
    if (!raw) {
      try {
        parsed = text ? JSON.parse(text) : null;
      } catch {
        parsed = text;
      }
    }
    return { status: res.status, body: parsed, headers: res.headers };
  };
  return { call, get: (u, o) => call('GET', u, undefined, o), post: (u, b, o) => call('POST', u, b ?? {}, o), patch: (u, b) => call('PATCH', u, b), del: (u) => call('DELETE', u) };
}

/** A Hamsi with an admin (boss) and a member (mert) who has a token, and a code folder with docs/. */
async function world() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'hamsi-kit-'));
  const code = path.join(dir, 'shop');
  fs.mkdirSync(path.join(code, 'docs'), { recursive: true });
  const server = await startServer({ dataDir: path.join(dir, 'data'), port: 0, host: '127.0.0.1', baseUrl: '', trustProxy: false, secureCookies: null, admin: {}, db: await testDb() });
  const base = `http://127.0.0.1:${server.port}`;
  const admin = client(base);
  await admin.post('/api/setup', { code: server.setupCode, username: 'boss', name: 'Boss', email: 'boss@example.com', password: 'correct horse' });
  await admin.post('/api/users', { username: 'mert', name: 'Mert', email: 'mert@example.com', password: 'mert-pass-1' });
  const r = await admin.post('/api/projects', { name: 'Shop', repo: code });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  const mert = client(base);
  await mert.post('/api/login', { login: 'mert', password: 'mert-pass-1' });
  const { body: tok } = await mert.post('/api/me/tokens', { label: 'laptop' });
  const agent = client(base);
  const as = (extra = {}) => ({ headers: { Authorization: `Bearer ${tok.token}`, 'X-Hamsi-Host': 'MERT-PC', 'X-Hamsi-Client': '1', ...extra }, raw: true });
  const json = (extra = {}) => ({ headers: { Authorization: `Bearer ${tok.token}`, 'X-Hamsi-Host': 'MERT-PC', 'X-Hamsi-Client': '1', ...extra } });
  return { dir, code, server, base, admin, mert, agent, as, json, token: tok.token, close: () => server.close() };
}

test('task type pages: front matter, defaults, and a project page over the built-in one', () => {
  const t = parseType('task-types/bug.md', '---\nlabel: Hata\nagent: agents/dev.md\nreviewer: same\ntester: none\nlabtest: yes\nskills:\n  - fix-it\n  - "trace"\n---\n# Bug fix\n\n1. Reproduce.\n');
  assert.deepEqual([t.id, t.label, t.agent, t.reviewer, t.tester, t.labtest, t.design, t.skills], ['bug', 'Hata', 'agents/dev.md', 'agent', 'none', true, false, ['fix-it', 'trace']]);
  assert.deepEqual(listOf('[a, "b" , c]'), ['a', 'b', 'c']);
  assert.equal(frontMatter('---\nskills: [x, y]\n---\nbody').meta.skills, '[x, y]');
  const has = { agent: (rel) => rel === 'agents/dev.md', skill: (name) => name === 'fix-it' };
  assert.deepEqual(typeDefaults(t, has), { design: false, agent: 'agents/dev.md', reviewer: 'agent', tester: null });
  assert.deepEqual(typeDefaults({ ...t, agent: 'agents/gone.md', reviewer: 'agent:agents/gone.md' }, has), { design: false, tester: null });
  // A type gives its task to a skill, and a skill may check it: kept only when the project has them.
  const ui = parseType('task-types/ui.md', '---\nskill: fix-it\nreviewer: skill:fix-it\ntester: skill:gone\ndesign: yes\n---\n# UI change\n');
  assert.deepEqual([ui.skill, ui.reviewer, ui.tester, ui.design], ['fix-it', 'skill:fix-it', 'skill:gone', true]);
  assert.deepEqual(typeDefaults(ui, has), { design: true, skill: 'fix-it', reviewer: 'skill:fix-it' });
  assert.deepEqual(typeDefaults({ ...ui, skill: 'gone' }, has), { design: true, reviewer: 'skill:fix-it' });

  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'hamsi-types-'));
  fs.mkdirSync(path.join(dir, 'task-types'));
  fs.writeFileSync(path.join(dir, 'task-types', 'bug.md'), '---\nlabel: Hata düzeltme\nlabtest: no\n---\n# Ours\n');
  fs.writeFileSync(path.join(dir, 'task-types', 'migration.md'), '---\ndesign: no\n---\n# Data migration\n\nSteps.\n');
  // An older page with no design line: the built-in type's design step stays.
  fs.writeFileSync(path.join(dir, 'task-types', 'ui.md'), '---\nlabel: Arayüz\n---\n# UI\n');
  fs.writeFileSync(path.join(dir, 'task-types', 'README.md'), '# Not a type\n');
  const types = listTypes(new DocsFolder(dir, path.join(dir, '.trash')));
  assert.deepEqual(types.map((x) => x.id), [...BUILT_IN, 'migration']);
  const bug = types.find((x) => x.id === 'bug');
  assert.deepEqual([bug.label, bug.labtest, bug.own, bug.builtIn], ['Hata düzeltme', false, true, true]);
  assert.equal(types.find((x) => x.id === 'design').design, true, "Hamsi's own design type asks for a design");
  // Six types of its own; a UI change starts with a sample design a person approves, like a new design.
  assert.deepEqual(BUILT_IN, ['feature', 'bug', 'design', 'ui', 'backend', 'chore']);
  assert.deepEqual(['label', 'design', 'own'].map((k) => types.find((x) => x.id === 'ui')[k]), ['Arayüz', true, true]);
  assert.equal(types.find((x) => x.id === 'feature').design, false);
  assert.equal(types.find((x) => x.id === 'migration').label, 'Data migration');
  // Hamsi's kit ships every built-in type, and the script says its version.
  for (const id of BUILT_IN) assert.ok(kitFiles().includes(`task-types/${id}.md`), id);
  assert.ok(scriptVersion(clientScript()) >= 1);
});

test('the kit goes into the code folder once, without touching the team’s own files', async () => {
  const w = await world();
  try {
    fs.writeFileSync(path.join(w.code, 'docs', 'README.md'), '# Our own docs\n');
    let r = await w.admin.get('/api/projects/shop/kit');
    assert.deepEqual([r.body.inCode, r.body.installed, r.body.starter], [true, false, false]);
    r = await w.mert.post('/api/projects/shop/kit');
    assert.equal(r.status, 403, 'only an admin installs it');
    r = await w.admin.post('/api/projects/shop/kit');
    assert.equal(r.status, 200, JSON.stringify(r.body));
    // A project with docs of its own gets the core only: no starter pages, profiles or type copies.
    assert.deepEqual([...r.body.added].sort(), ['HAMSI.md', 'hamsi.json', 'hamsi.py']);
    assert.ok(!fs.existsSync(path.join(w.code, 'docs', 'agents')) && !fs.existsSync(path.join(w.code, 'docs', 'task-types')));
    assert.deepEqual(r.body.outside, ['CLAUDE.md', 'AGENTS.md']);
    assert.equal(fs.readFileSync(path.join(w.code, 'docs', 'README.md'), 'utf8'), '# Our own docs\n');
    const hamsi = fs.readFileSync(path.join(w.code, 'docs', 'HAMSI.md'), 'utf8');
    assert.match(hamsi, /python docs\/hamsi\.py start <KEY>/);
    assert.doesNotMatch(hamsi, /\{\{/, 'every placeholder is filled');
    assert.doesNotMatch(hamsi, /governance\.md/, 'it names no page the project may not have');
    assert.deepEqual(JSON.parse(fs.readFileSync(path.join(w.code, 'docs', 'hamsi.json'), 'utf8')), { url: w.base, project: 'shop' });
    assert.match(fs.readFileSync(path.join(w.code, 'CLAUDE.md'), 'utf8'), /follow docs\/HAMSI\.md/);
    r = await w.admin.post('/api/projects/shop/kit');
    assert.deepEqual([r.body.added, r.body.outside, r.body.status.installed, r.body.status.missing], [[], [], true, []], 'a second install adds nothing');
    // The script is public: a computer without it downloads it.
    r = await client(w.base).get('/api/kit/hamsi.py', { raw: true });
    assert.equal(r.status, 200);
    assert.match(r.body, /^VERSION = \d+/m);
    // The run panel offers the few words that start any Claude Code session.
    r = await w.mert.post('/api/tasks', { project: 'shop', title: 'Orders page', assignee: 'mert', type: 'feature' });
    const key = r.body.key;
    assert.equal(r.body.agent ?? null, null, 'no agent page here, so the type brings none');
    r = await w.mert.get(`/api/tasks/${key}/run`);
    assert.deepEqual(r.body.kit, { script: 'docs/hamsi.py', boot: `Do Hamsi task ${key}. Start with docs/HAMSI.md.`, run: `python docs/hamsi.py run ${key}`, watch: 'python docs/hamsi.py watch' });
    assert.equal(r.body.canRun, true);
    // Deleting the core brings the button back; the team's pages are never counted as missing.
    fs.rmSync(path.join(w.code, 'docs', 'HAMSI.md'));
    r = await w.admin.get('/api/projects/shop/kit');
    assert.deepEqual([r.body.installed, r.body.missing], [false, ['HAMSI.md']]);
  } finally {
    w.close();
  }
});

test('a new project with an empty docs folder gets the starter pages once; Hamsi never adds them back', async () => {
  const w = await world();
  try {
    fs.mkdirSync(path.join(w.code, 'docs', 'memory'), { recursive: true });
    fs.writeFileSync(path.join(w.code, 'docs', 'memory', 'TASK-0001.md'), '# A note Hamsi wrote\n');
    let r = await w.admin.get('/api/projects/shop/kit');
    assert.equal(r.body.starter, true, "Hamsi's own notes are not the team's docs");
    r = await w.admin.post('/api/projects/shop/kit');
    for (const f of ['README.md', 'overview.md', 'agents/developer.md', 'task-types/ui.md', 'HAMSI.md', 'hamsi.py']) assert.ok(r.body.added.includes(f), f);
    assert.deepEqual([r.body.status.starter, r.body.status.missing], [false, []]);
    fs.rmSync(path.join(w.code, 'docs', 'overview.md'));
    r = await w.admin.post('/api/projects/shop/kit');
    assert.deepEqual(r.body.added, [], 'a page the team deleted stays deleted');
  } finally {
    w.close();
  }
});

test('attachments: images go into the docs folder at attachments/<KEY>/, the brief names them, a deleted task takes them to the trash', async () => {
  const w = await world();
  try {
    let r = await w.mert.post('/api/tasks', { project: 'shop', title: 'Glass search bar', assignee: 'mert', type: 'ui', design: false });
    const key = r.body.key;
    const png = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(24)]).toString('base64');
    r = await w.mert.post(`/api/tasks/${key}/attachments`, { name: 'Ana sayfa örneği.PNG', data: `data:image/png;base64,${png}` });
    assert.equal(r.status, 200, JSON.stringify(r.body));
    assert.deepEqual(r.body.map((a) => a.path), [`attachments/${key}/Ana-sayfa-ornegi.png`], 'a name that is safe in any shell');
    assert.ok(fs.existsSync(path.join(w.code, 'docs', 'attachments', key, 'Ana-sayfa-ornegi.png')));
    // The same name again gets a number; a path in the name stays out of it.
    r = await w.mert.post(`/api/tasks/${key}/attachments`, { name: 'Ana sayfa örneği.png', data: png });
    r = await w.mert.post(`/api/tasks/${key}/attachments`, { name: '../../escape.png', data: png });
    assert.deepEqual(r.body.map((a) => a.name), ['Ana-sayfa-ornegi-2.png', 'Ana-sayfa-ornegi.png', 'escape.png']);
    // Only real images: not a page dressed as one, not SVG.
    for (const [name, data] of [['x.png', Buffer.from('<script>alert(1)</script>').toString('base64')], ['x.svg', Buffer.from('<svg/>').toString('base64')], ['x.png', '']]) {
      r = await w.mert.post(`/api/tasks/${key}/attachments`, { name, data });
      assert.equal(r.status, 400, name);
    }
    // The task shows them, and the brief names them as the agent opens them from the code folder.
    r = await w.mert.get(`/api/tasks/${key}`);
    assert.equal(r.body.attachments.length, 3);
    r = await w.agent.get(`/api/agent/tasks/${key}/brief`, w.as());
    assert.match(r.body, new RegExp(`## Attachments\n\nImages a person added to this task \\(sample designs, screenshots\\)\\. Open each one before you start\\.\n\n- docs/attachments/${key}/Ana-sayfa-ornegi-2\\.png\n- docs/attachments/${key}/Ana-sayfa-ornegi\\.png\n`));
    // Removing one moves it to the trash, and the history says who did what.
    r = await w.mert.del(`/api/tasks/${key}/attachments/escape.png`);
    assert.deepEqual(r.body.map((a) => a.name), ['Ana-sayfa-ornegi-2.png', 'Ana-sayfa-ornegi.png']);
    assert.equal((await w.mert.del(`/api/tasks/${key}/attachments/escape.png`)).status, 404);
    r = await w.mert.get(`/api/tasks/${key}`);
    assert.ok(r.body.events.some((e) => e.text === '@mert attached Ana-sayfa-ornegi.png'), JSON.stringify(r.body.events.map((e) => e.text)));
    assert.ok(r.body.events.some((e) => e.text === '@mert removed the attachment escape.png'));
    // The Docs section lists the folder among Hamsi's own, not as a part of the app.
    r = await w.mert.get('/api/projects/shop/docs');
    assert.ok(JSON.stringify(r.body).includes(`attachments/${key}/Ana-sayfa-ornegi.png`));
    // A deleted task takes its images to the trash.
    assert.equal((await w.mert.del(`/api/tasks/${key}`)).status, 200);
    assert.ok(!fs.existsSync(path.join(w.code, 'docs', 'attachments', key)));
  } finally {
    w.close();
  }
});

test('a bug fix: the brief names its documents, and the report needs the lab test', async () => {
  const w = await world();
  try {
    await w.admin.post('/api/projects/shop/kit');
    fs.writeFileSync(path.join(w.code, 'docs', 'spec.md'), '# Spec\n\nVery long spec text.\n');
    let r = await w.mert.post('/api/tasks', { project: 'shop', title: 'Login times out', assignee: 'mert', type: 'bug', docs: ['spec.md'], reviewer: 'agent:agents/reviewer.md' });
    const key = r.body.key;
    assert.deepEqual([r.body.type, r.body.agent, r.body.design], ['bug', 'agents/developer.md', false]);

    r = await w.agent.get(`/api/agent/tasks/${key}/brief`, w.as());
    assert.equal(r.status, 200, r.body);
    const brief = r.body;
    assert.match(brief, /^# .+ · Login times out\n\nType: Bug fix · Project: Shop/);
    assert.match(brief, /## Agent: Developer\n/);
    assert.match(brief, /## How to do a bug fix\n\n1\. Reproduce it first/);
    assert.match(brief, new RegExp(`write the lab test to docs/memory/bugfix-lab-test-${key}\\.md`));
    assert.match(brief, /## Read first\n\n- docs\/spec\.md\n/);
    assert.doesNotMatch(brief, /Very long spec text/, 'documents are named, not copied');
    assert.match(brief, new RegExp(`python docs/hamsi\\.py done ${key} <<'EOF'`));
    assert.doesNotMatch(brief, /curl|HAMSI_TOKEN/);
    r = await w.mert.get(`/api/tasks/${key}`);
    assert.equal(r.body.task.status, 'in_progress', 'fetching the brief started it');

    r = await w.agent.get(`/api/agent/tasks/${key}/state`, w.json());
    assert.deepEqual([r.body.turn, r.body.stage, r.body.yours, r.body.expects], ['agent', 'work', true, [{ field: 'labTest', path: `memory/bugfix-lab-test-${key}.md` }]]);

    r = await w.agent.post(`/api/agent/tasks/${key}/report`, { report: 'Fixed the timeout.' }, w.as());
    assert.equal(r.status, 400);
    assert.match(r.body, /needs its lab test: write memory\/bugfix-lab-test-.+\.md/);
    const lab = '# Bugfix lab test\n\n- **Bug:** the session ended after 5 minutes\n- **After:** 1 passed\n';
    r = await w.agent.post(`/api/agent/tasks/${key}/report`, { report: 'Fixed the timeout.', files: { labTest: lab } }, w.as());
    assert.equal(r.status, 200, r.body);
    assert.match(r.body, /is in Review\. The agent checks it next: run python docs\/hamsi\.py start/);
    // Hamsi keeps the lab test, writes it into the docs (Claude may be on another computer) and links it from the note.
    assert.equal(fs.readFileSync(path.join(w.code, 'docs', 'memory', `bugfix-lab-test-${key}.md`), 'utf8'), lab);
    const note = fs.readFileSync(path.join(w.code, 'docs', 'memory', `${key}.md`), 'utf8');
    assert.match(note, /\| Type +\| Bug fix +\|/);
    assert.match(note, new RegExp(`## Lab test\\n\\nThe fix's lab test: \\[bugfix-lab-test-${key}\\.md\\]\\(bugfix-lab-test-${key}\\.md\\)`));
    assert.match(note, /## Agent runs\n\n\| When +\| Step +\| Agent +\| Model +\| Computer +\| Result/);
    // No model chosen: the priority picked it (P2 → Sonnet 5.5, max effort).
    assert.match(note, /\| Runs in +\| Claude Code · claude-sonnet-5-5 · max +\|/);
    assert.match(note, /\| Work +\| Developer +\| claude-sonnet-5-5 · max +\| MERT-PC \(@mert\) +\| Sent for review/);

    // The reviewer agent sees the lab test.
    r = await w.agent.get(`/api/agent/tasks/${key}/brief`, w.as());
    assert.match(r.body, /## Agent: Reviewer\n/);
    assert.match(r.body, /## Lab test from the fix\n\n# Bugfix lab test/);
    assert.match(r.body, /VERDICT: PASS {3}\(or VERDICT: CHANGES\)/);

    // Admins see every run.
    r = await w.admin.get('/api/runs');
    assert.deepEqual(r.body.map((x) => [x.key, x.stage, x.host, x.outcome]), [
      [key, 'review', 'MERT-PC', 'running'],
      [key, 'work', 'MERT-PC', 'submitted'],
    ]);
    assert.equal((await w.mert.get('/api/runs')).status, 403);
  } finally {
    w.close();
  }
});

test('a new design: the agent sends an HTML design, only a person approves it, then the agent builds it', async () => {
  const w = await world();
  try {
    await w.admin.post('/api/projects/shop/kit');
    let r = await w.mert.post('/api/tasks', { project: 'shop', title: 'New checkout screen', assignee: 'mert', type: 'design' });
    const key = r.body.key;
    assert.deepEqual([r.body.design, r.body.agent, r.body.stages], [true, 'agents/designer.md', ['todo', 'design', 'in_progress', 'review', 'done']]);

    r = await w.agent.get(`/api/agent/tasks/${key}/brief`, w.as());
    assert.match(r.body, new RegExp(`## Your job now: the design\\n\\nMake the design only\\. Do not build it yet\\. Save it as one self-contained HTML file: docs/template-design/${key}\\.html`));
    assert.match(r.body, /## How to do a new design\n/);
    r = await w.mert.get(`/api/tasks/${key}`);
    assert.equal(r.body.task.status, 'design');

    r = await w.agent.post(`/api/agent/tasks/${key}/report`, { report: 'A two-column checkout.' }, w.as());
    assert.equal(r.status, 400);
    assert.match(r.body, /Save the design as template-design\/.+\.html/);
    const html = '<!doctype html><title>Checkout</title><style>body{font:16px system-ui}</style><h1>Checkout</h1><script>document.title += "!"</script>';
    r = await w.agent.post(`/api/agent/tasks/${key}/report`, { report: 'A two-column checkout.', files: { design: html } }, w.as());
    assert.equal(r.status, 200, r.body);
    assert.match(r.body, /design is waiting for a person to approve it in Hamsi\. Once it is approved, run python docs\/hamsi\.py start/);
    assert.equal(fs.readFileSync(path.join(w.code, 'docs', 'template-design', `${key}.html`), 'utf8'), html);

    // The agent cannot go on, or approve it itself.
    r = await w.agent.get(`/api/agent/tasks/${key}/brief`, w.as());
    assert.equal(r.status, 409);
    r = await w.agent.call('POST', `/api/tasks/${key}/approve`, {}, w.as());
    assert.equal(r.status, 403, 'a token never approves');

    // The design shows in Hamsi in a sandbox of its own.
    r = await w.mert.get(`/api/tasks/${key}/design`, { raw: true });
    assert.equal(r.status, 200);
    assert.equal(r.body, html);
    assert.match(r.headers.get('content-security-policy'), /^sandbox allow-scripts allow-popups; default-src 'none';.*frame-ancestors 'self'/);
    assert.equal(r.headers.get('x-frame-options'), 'SAMEORIGIN');
    assert.equal((await client(w.base).get(`/api/tasks/${key}/design`)).status, 401);
    // The docs' own file route serves images only, sandboxed: never the design's HTML on Hamsi's origin.
    assert.equal((await w.mert.get(`/api/projects/shop/asset?path=template-design/${key}.html`, { raw: true })).status, 404);
    fs.writeFileSync(path.join(w.code, 'docs', 'logo.svg'), '<svg xmlns="http://www.w3.org/2000/svg"/>');
    r = await w.mert.get('/api/projects/shop/asset?path=logo.svg', { raw: true });
    assert.deepEqual([r.status, r.headers.get('content-security-policy').startsWith('sandbox;')], [200, true]);

    r = await w.mert.get(`/api/tasks/${key}`);
    assert.deepEqual([r.body.task.status, r.body.task.designReady, r.body.canApprove, r.body.task.turn], ['design', true, true, { who: 'person', stage: 'design' }]);
    // The dashboard counts a task in Design as work in progress.
    r = await w.mert.get('/api/dashboard?project=shop');
    assert.equal(r.body.totals.inProgress, 1);
    // Sent back: the next brief starts from the notes.
    r = await w.mert.post(`/api/tasks/${key}/changes`, { note: 'Bigger pay button.' });
    assert.deepEqual([r.body.task.status, r.body.task.designReady], ['design', false]);
    r = await w.agent.get(`/api/agent/tasks/${key}/brief`, w.as());
    assert.match(r.body, /## Changes requested\n\nThe last design was sent back\. Start with this:\n\n> Bigger pay button\./);
    await w.agent.post(`/api/agent/tasks/${key}/report`, { report: 'Bigger button.', files: { design: html } }, w.as());
    r = await w.mert.post(`/api/tasks/${key}/approve`, { note: 'Looks right.' });
    assert.equal(r.status, 200, JSON.stringify(r.body));
    assert.deepEqual([r.body.task.status, r.body.task.designApprovedBy.username], ['in_progress', 'mert']);

    r = await w.agent.get(`/api/agent/tasks/${key}/brief`, w.as());
    assert.match(r.body, new RegExp(`## The approved design\\n\\nMert approved docs/template-design/${key}\\.html\\. Build exactly that\\.\\n\\nTheir note:\\n\\n> Looks right\\.`));
    assert.doesNotMatch(r.body, /Changes requested/, 'the approval cleared the old notes');
    const note = fs.readFileSync(path.join(w.code, 'docs', 'memory', `${key}.md`), 'utf8');
    assert.match(note, /\| Design +\| Approved .+ by @mert +\|/);
    assert.match(note, new RegExp(`## Design\\n\\nThe design: \\[template-design/${key}\\.html\\]\\(\\.\\./template-design/${key}\\.html\\)`));
    assert.match(note, /approved the design: Looks right\./);
  } finally {
    w.close();
  }
});

test('governance: agents stop after too many rounds, an admin pauses them all, and a runner takes queued tasks', async () => {
  const w = await world();
  try {
    await w.admin.post('/api/projects/shop/kit');
    await w.admin.patch('/api/settings', { 'agents.maxRounds': 2 });
    let r = await w.mert.post('/api/tasks', { project: 'shop', title: 'Cart totals', assignee: 'mert', reviewer: 'agent' });
    const key = r.body.key;
    const round = async () => {
      await w.agent.get(`/api/agent/tasks/${key}/brief`, w.as());
      await w.agent.post(`/api/agent/tasks/${key}/report`, { report: 'Done.' }, w.as());
      await w.agent.get(`/api/agent/tasks/${key}/brief`, w.as());
      return w.agent.post(`/api/agent/tasks/${key}/report`, { report: 'Totals are wrong.\nVERDICT: CHANGES' }, w.as());
    };
    await round();
    r = await round();
    assert.match(r.body, /went back to the work 2 times after agent checks\. A person looks at it in Hamsi/);
    r = await w.agent.get(`/api/agent/tasks/${key}/brief`, w.as());
    assert.equal(r.status, 409);
    r = await w.mert.get(`/api/tasks/${key}`);
    assert.deepEqual([r.body.task.agentRounds, r.body.task.turn], [2, { who: 'person', stage: 'work', reason: 'rounds' }]);
    r = await w.mert.post(`/api/tasks/${key}/continue`);
    assert.equal(r.body.task.agentRounds, 0);
    r = await w.agent.get(`/api/agent/tasks/${key}/brief`, w.as());
    assert.equal(r.status, 200, 'a person let it go on');

    // The queue: "Run on my computer" in Hamsi, taken by one runner only.
    r = await w.mert.post(`/api/tasks/${key}/queue`);
    assert.equal(r.body.task.runRequested.by, r.body.task.assignee.id);
    r = await w.agent.get('/api/agent/queue?project=shop', w.json());
    assert.deepEqual(r.body.tasks, [key]);
    assert.deepEqual((await w.mert.get('/api/runners')).body.map((x) => [x.host, x.project.slug]), [['MERT-PC', 'shop']]);
    assert.deepEqual((await w.agent.post(`/api/agent/tasks/${key}/claim`, {}, w.json())).body, { ok: true });
    assert.deepEqual((await w.agent.post(`/api/agent/tasks/${key}/claim`, {}, w.json())).body, { ok: false });
    r = await w.admin.post(`/api/tasks/${key}/queue`);
    assert.equal(r.status, 403, "only the task's own person runs its work");

    // The switch: no agent starts new work, and the runner gets nothing.
    await w.admin.patch('/api/settings', { 'agents.paused': true });
    r = await w.agent.get(`/api/agent/tasks/${key}/brief`, w.as());
    assert.equal(r.status, 423);
    assert.match(r.body, /An admin paused the agents/);
    await w.mert.post(`/api/tasks/${key}/queue`);
    r = await w.agent.get('/api/agent/queue?project=shop', w.json());
    assert.deepEqual([r.body.tasks, r.body.paused], [[], true]);
    r = await w.admin.patch('/api/settings', { 'agents.allow': ['Read', 'rm -rf /'] });
    assert.equal(r.status, 400, 'only Claude Code rules');
  } finally {
    w.close();
  }
});

/** Run a program without blocking this process: the Hamsi server under test lives here too. */
function exec(cmd, args, { cwd, env, input } = {}) {
  return new Promise((resolve) => {
    const p = spawn(cmd, args, { cwd, env });
    let stdout = '';
    let stderr = '';
    p.stdout.setEncoding('utf8').on('data', (d) => (stdout += d));
    p.stderr.setEncoding('utf8').on('data', (d) => (stderr += d));
    p.on('close', (status) => resolve({ status, stdout, stderr }));
    p.stdin.end(input ?? '');
  });
}

test('review findings: no commands through a model, no skipped design or stage, rounds and reopen hold', async () => {
  const w = await world();
  try {
    await w.admin.post('/api/projects/shop/kit');
    await w.admin.post('/api/users', { username: 'ayse', name: 'Ayşe', email: 'ayse@example.com', password: 'ayse-pass-1' });
    const ayse = (await w.admin.get('/api/users')).body.find((u) => u.username === 'ayse');

    // 1. A model or rule that would run a command on a teammate's computer is refused, wherever it comes from.
    let r = await w.mert.post('/api/tasks', { project: 'shop', title: 'Cart', assignee: 'mert' });
    const key = r.body.key;
    assert.equal((await w.admin.patch(`/api/tasks/${key}`, { model: 'x"&calc&"' })).status, 400);
    assert.equal((await w.mert.post('/api/tasks', { project: 'shop', title: 'X', model: 'a%PATH%' })).status, 400);
    assert.equal((await w.admin.patch('/api/projects/shop', { defaultModel: 'x&calc' })).status, 400);
    assert.equal((await w.admin.patch('/api/settings', { 'models.list': [{ id: 'ok"&calc', label: 'Bad' }] })).status, 400);
    assert.equal((await w.admin.patch('/api/settings', { 'models.default': 'x|y' })).status, 400);
    assert.equal((await w.admin.patch('/api/settings', { 'agents.allow': ['Bash(npm test "&calc)'] })).status, 400);
    assert.equal((await w.admin.patch(`/api/tasks/${key}`, { model: 'claude-sonnet-5-5[1m]' })).status, 200, 'a real model ID still works');

    // 2. Switching the design step off is deciding the design: not for someone who may not approve it.
    r = await w.mert.post('/api/tasks', { project: 'shop', title: 'Checkout', assignee: 'mert', type: 'design', reviewer: ayse.id });
    const design = r.body.key;
    await w.agent.get(`/api/agent/tasks/${design}/brief`, w.as());
    await w.agent.post(`/api/agent/tasks/${design}/report`, { report: 'Done.', files: { design: '<h1>x</h1>' } }, w.as());
    r = await w.mert.patch(`/api/tasks/${design}`, { design: false });
    assert.equal(r.status, 403, 'the assignee may not skip the named reviewer');
    assert.equal((await w.mert.get(`/api/tasks/${design}`)).body.task.status, 'design');

    // 7. A design step cannot be added once the work started.
    r = await w.mert.patch(`/api/tasks/${key}`, { status: 'in_progress' });
    r = await w.mert.patch(`/api/tasks/${key}`, { design: true });
    assert.equal(r.status, 409);

    // 3. A decision made on a stage the task already left is refused.
    await w.agent.get(`/api/agent/tasks/${key}/brief`, w.as());
    await w.agent.post(`/api/agent/tasks/${key}/report`, { report: 'Done.' }, w.as());
    r = await w.admin.post(`/api/tasks/${key}/approve`, { note: '', stage: 'test' });
    assert.equal(r.status, 409);
    assert.match(r.body.error, /moved on while you were looking/);
    r = await w.admin.post(`/api/tasks/${key}/changes`, { note: 'x', stage: 'deploy' });
    assert.equal(r.status, 409);

    // 9. Reopen is for finished tasks only.
    assert.equal((await w.mert.post(`/api/tasks/${key}/reopen`)).status, 409);

    // 4. At the round limit, the work report does not go back to the checks either.
    await w.admin.patch('/api/settings', { 'agents.maxRounds': 1 });
    r = await w.mert.post('/api/tasks', { project: 'shop', title: 'Totals', assignee: 'mert', reviewer: 'agent' });
    const loop = r.body.key;
    await w.agent.get(`/api/agent/tasks/${loop}/brief`, w.as());
    await w.agent.post(`/api/agent/tasks/${loop}/report`, { report: 'Done.' }, w.as());
    await w.agent.get(`/api/agent/tasks/${loop}/brief`, w.as());
    await w.agent.post(`/api/agent/tasks/${loop}/report`, { report: 'Wrong.\nVERDICT: CHANGES' }, w.as());
    r = await w.agent.post(`/api/agent/tasks/${loop}/report`, { report: 'Done again.' }, w.as());
    assert.equal(r.status, 409);
    assert.equal((await w.mert.get(`/api/tasks/${loop}`)).body.task.status, 'in_progress');

    // 6. Where only admins choose who checks, a member still creates a plain task from the New Task form.
    await w.admin.patch('/api/settings', { 'tasks.approval': 'admin' });
    r = await w.mert.post('/api/tasks', { project: 'shop', title: 'Plain', assignee: 'mert', design: false, deploy: false, reviewer: null, tester: null, agent: null });
    assert.equal(r.status, 200, JSON.stringify(r.body));
  } finally {
    w.close();
  }
});

/** A Python that runs, or null. */
function python() {
  for (const cmd of ['python', 'python3']) {
    const r = spawnSync(cmd, ['--version'], { encoding: 'utf8' });
    if (r.status === 0) return cmd;
  }
  return null;
}

// A stand-in for Claude Code: it reads the prompt, follows HAMSI.md the way an
// agent would with the runner's brief (it writes the files the brief asks for,
// and its last message is the report) and prints stream-json like
// `claude -p --output-format stream-json`. On its first go it forgets a bug
// fix's lab test; resumed (--resume), it writes it.
const FAKE_CLAUDE = String.raw`
import json, os, re, sys
prompt = sys.stdin.read()
resumed = "--resume" in sys.argv
saved = os.path.join(os.path.dirname(os.path.abspath(__file__)), "last_brief.txt")
if resumed:
    brief = open(saved, encoding="utf-8").read()
else:
    brief = prompt
    open(saved, "w", encoding="utf-8").write(brief)
assert "Do not run hamsi.py yourself" in brief, "the runner's brief"
print(json.dumps({"type": "assistant", "message": {"content": [{"type": "tool_use", "name": "Edit", "input": {"file_path": "src/app.py"}}]}}), flush=True)
m = re.search(r"Save it as one self-contained HTML file: (\S+)", brief)
if m:
    os.makedirs(os.path.dirname(m.group(1)), exist_ok=True)
    open(m.group(1), "w", encoding="utf-8").write("<!doctype html><h1>Ödeme</h1>")
m = re.search(r"write the lab test to (\S+?):", brief)
if m and resumed:
    os.makedirs(os.path.dirname(m.group(1)), exist_ok=True)
    open(m.group(1), "w", encoding="utf-8").write("# Lab test\n- Before: 1 failed\n- After: 1 passed\n")
report = "Checked it.\nVERDICT: PASS" if "VERDICT: PASS" in brief else "## What changed\nŞifre ekranı düzeldi."
print(json.dumps({"type": "result", "subtype": "success", "is_error": False, "num_turns": 3, "total_cost_usd": 0.12, "session_id": "s-1", "result": report}), flush=True)
`;

test('hamsi.py: start and done from a terminal, and the runner takes the agent steps until a person decides', { skip: !python() && 'no Python here' }, async () => {
  const w = await world();
  const py = python();
  try {
    await w.admin.post('/api/projects/shop/kit');
    const home = path.join(w.dir, 'home');
    fs.mkdirSync(home);
    const env = { ...process.env, HAMSI_URL: w.base, HAMSI_TOKEN: w.token, HOME: home, USERPROFILE: home, PYTHONUTF8: '1' };
    delete env.HAMSI_VIA;
    const hamsi = (args, input) => exec(py, [path.join('docs', 'hamsi.py'), ...args], { cwd: w.code, env, input });

    let r = await w.mert.post('/api/tasks', { project: 'shop', title: 'Şifre ekranı', assignee: 'mert', type: 'bug', reviewer: 'agent:agents/reviewer.md' });
    const key = r.body.key;
    let p = await hamsi(['list']);
    assert.equal(p.status, 0, p.stderr);
    assert.match(p.stdout, new RegExp(`${key}  Şifre ekranı  \\[Shop · bug · P2 · To Do · agent: developer\\]`));
    p = await hamsi(['start', key]);
    assert.equal(p.status, 0, p.stderr);
    assert.match(p.stdout, /Type: Bug fix/);
    p = await hamsi(['done', key], 'Düzeldi.');
    assert.equal(p.status, 1, 'no lab test yet');
    assert.match(p.stderr, /needs its lab test/);
    fs.mkdirSync(path.join(w.code, 'docs', 'memory'), { recursive: true });
    fs.writeFileSync(path.join(w.code, 'docs', 'memory', `bugfix-lab-test-${key}.md`), '# Lab test\n- After: 1 passed\n');
    p = await hamsi(['done', key], 'Düzeldi: oturum süresi.');
    assert.equal(p.status, 0, p.stderr);
    assert.match(p.stdout, /is in Review\. The agent checks it next/);
    r = await w.mert.get(`/api/tasks/${key}`);
    assert.deepEqual([r.body.task.status, r.body.task.report, r.body.task.labTest], ['review', 'Düzeldi: oturum süresi.', '# Lab test\n- After: 1 passed\n']);

    // The runner: a fake Claude Code does the review; the last check passes, and the task waits for a person.
    const bin = path.join(w.dir, 'bin');
    fs.mkdirSync(bin);
    fs.writeFileSync(path.join(bin, 'fake_claude.py'), FAKE_CLAUDE);
    if (process.platform === 'win32') fs.writeFileSync(path.join(bin, 'claude.cmd'), `@"${py}" "%~dp0fake_claude.py" %*\r\n`);
    else {
      fs.writeFileSync(path.join(bin, 'claude'), `#!/bin/sh\nexec "${py}" "$(dirname "$0")/fake_claude.py" "$@"\n`);
      fs.chmodSync(path.join(bin, 'claude'), 0o755);
    }
    const runEnv = { ...env, PATH: `${bin}${path.delimiter}${env.PATH ?? env.Path ?? ''}` };
    delete runEnv.Path;
    p = await exec(py, [path.join('docs', 'hamsi.py'), 'run', key], { cwd: w.code, env: runEnv });
    assert.equal(p.status, 0, p.stdout + p.stderr);
    assert.match(p.stdout, new RegExp(`▸ ${key} · Review · Reviewer · claude-sonnet-5-5 · max`));
    assert.match(p.stdout, /· Edit: src\/app\.py/);
    assert.match(p.stdout, /passed Review\. A person finishes it in Hamsi\./);
    r = await w.mert.get(`/api/tasks/${key}`);
    assert.deepEqual([r.body.task.status, r.body.task.agentPassed], ['review', true]);
    r = await w.admin.get('/api/runs');
    const review = r.body.find((x) => x.stage === 'review');
    assert.deepEqual([review.via, review.outcome, review.turns, review.cost], ['runner', 'pass', 3, 0.12]);

    // A new design through the runner: the design waits for a person; approved, the runner builds it.
    r = await w.mert.post('/api/tasks', { project: 'shop', title: 'Ödeme sayfası', assignee: 'mert', type: 'design' });
    const design = r.body.key;
    p = await exec(py, [path.join('docs', 'hamsi.py'), 'run', design], { cwd: w.code, env: runEnv });
    assert.equal(p.status, 0, p.stdout + p.stderr);
    assert.match(p.stdout, /design is waiting for a person to approve it/);
    assert.equal(fs.readFileSync(path.join(w.code, 'docs', 'template-design', `${design}.html`), 'utf8'), '<!doctype html><h1>Ödeme</h1>');
    await w.mert.post(`/api/tasks/${design}/approve`, {});
    p = await exec(py, [path.join('docs', 'hamsi.py'), 'run', design], { cwd: w.code, env: runEnv });
    assert.equal(p.status, 0, p.stdout + p.stderr);
    assert.match(p.stdout, /· Work · Designer/);
    r = await w.mert.get(`/api/tasks/${design}`);
    assert.equal(r.body.task.status, 'review', 'built and sent for review, where a person decides');

    // A bug fix all through the runner: Hamsi refuses the report without the lab test, Claude
    // fixes it in the same session, and the reviewer agent passes it.
    r = await w.mert.post('/api/tasks', { project: 'shop', title: 'Oturum süresi', assignee: 'mert', type: 'bug', reviewer: 'agent:agents/reviewer.md' });
    const bug = r.body.key;
    p = await exec(py, [path.join('docs', 'hamsi.py'), 'run', bug], { cwd: w.code, env: runEnv });
    assert.equal(p.status, 0, p.stdout + p.stderr);
    assert.match(p.stdout, /Hamsi did not take the report: A bug fix needs its lab test/);
    assert.match(p.stdout, /· Review · Reviewer/);
    r = await w.mert.get(`/api/tasks/${bug}`);
    assert.deepEqual([r.body.task.status, r.body.task.agentPassed, r.body.task.labTest.startsWith('# Lab test')], ['review', true, true]);
    r = await w.admin.get(`/api/runs`);
    const work = r.body.find((x) => x.key === bug && x.stage === 'work');
    assert.deepEqual([work.outcome, work.turns, work.cost], ['submitted', 6, 0.24], 'both goes add up in one run');

    // The runner after a person fetched the brief by hand: its step is a run of its own, and it ends well.
    r = await w.mert.post('/api/tasks', { project: 'shop', title: 'Started by hand', assignee: 'mert' });
    const hand = r.body.key;
    p = await hamsi(['start', hand]);
    assert.equal(p.status, 0, p.stderr);
    p = await exec(py, [path.join('docs', 'hamsi.py'), 'run', hand], { cwd: w.code, env: runEnv });
    assert.equal(p.status, 0, p.stdout + p.stderr);
    r = await w.admin.get('/api/runs');
    assert.deepEqual(r.body.filter((x) => x.key === hand).map((x) => x.outcome), ['submitted', 'stopped'], 'the runner closed the hand-started run as stopped and ran its own');

    // hamsi.py reads only files inside its docs folder, and never puts an unsafe model on a command line.
    const guard = await exec(py, ['-c', [
      'import importlib.util',
      "spec = importlib.util.spec_from_file_location('k', 'docs/hamsi.py'); k = importlib.util.module_from_spec(spec); spec.loader.exec_module(k)",
      "print([bool(k.docs_file(p)) for p in ['memory/a.md', '../x', 'C:/x/id_rsa', '//host/share/x', '/etc/passwd']])",
      "print(bool(k.MODEL.match('x\"&calc')), bool(k.UNSAFE.search('Bash(a %P%)')))",
    ].join('\n')], { cwd: w.code, env });
    assert.equal(guard.stdout.trim().replace(/\r\n/g, '\n'), '[True, False, False, False, False]\nFalse True', guard.stderr);

    // A step that never reports is recorded as stopped.
    fs.writeFileSync(path.join(bin, 'fake_claude.py'), 'import json,sys\nsys.stdin.read()\nprint(json.dumps({"type":"result","subtype":"success","is_error":True,"result":"Failed to authenticate"}))\n');
    r = await w.mert.post('/api/tasks', { project: 'shop', title: 'Silent', assignee: 'mert' });
    p = await exec(py, [path.join('docs', 'hamsi.py'), 'run', r.body.key], { cwd: w.code, env: runEnv });
    assert.equal(p.status, 1);
    assert.match(p.stderr, /stopped without sending its report \(Failed to authenticate\)/);
    r = await w.admin.get('/api/runs');
    assert.equal(r.body[0].outcome, 'stopped');
  } finally {
    w.close();
  }
});

test('skills: Hamsi lists them where the project keeps them, gives a task to one, and a skill checks it', async () => {
  const w = await world();
  try {
    const skill = (dir, name, title, body) => {
      fs.mkdirSync(path.join(dir, name), { recursive: true });
      fs.writeFileSync(path.join(dir, name, 'SKILL.md'), `---\nname: ${title}\ndescription: ${title} in this shop.\n---\n${body}\n`);
    };
    skill(path.join(w.code, 'skills'), 'verify', 'Verify', '1. Run the tests.\n2. Try it in the browser.');
    skill(path.join(w.code, 'docs', 'skills'), 'ui-build', 'UI build', '1. Read the design.\n2. Build it with our components.');
    // The same skill again where Codex looks, and a link to it where Claude Code looks: listed once, where found first.
    skill(path.join(w.code, '.agents', 'skills'), 'ui-build', 'UI build (old copy)', 'Old steps.');
    skill(path.join(w.code, '.agents', 'skills'), 'api-build', 'API build', '1. Write the endpoint.');
    if (process.platform !== 'win32') {
      fs.mkdirSync(path.join(w.code, '.claude', 'skills'), { recursive: true });
      fs.symlinkSync(path.join(w.code, 'docs', 'skills', 'ui-build'), path.join(w.code, '.claude', 'skills', 'ui-link'));
    }
    let r = await w.mert.get('/api/projects/shop/skills');
    assert.deepEqual(r.body.map((s) => [s.name, s.title, s.path, s.place]), [
      ['verify', 'Verify', 'skills/verify/SKILL.md', 'skills'],
      ['ui-build', 'UI build', 'docs/skills/ui-build/SKILL.md', 'docs'],
      ['api-build', 'API build', '.agents/skills/api-build/SKILL.md', 'agents'],
    ]);

    // A task given to a skill, checked by another. A skill that is not there is refused.
    r = await w.mert.post('/api/tasks', { project: 'shop', title: 'Favourite button', assignee: 'mert', skill: 'nope' });
    assert.equal(r.status, 400);
    assert.match(r.body.error, /no skill "nope"/);
    r = await w.mert.post('/api/tasks', { project: 'shop', title: 'Favourite button', assignee: 'mert', skill: 'ui-build', reviewer: 'skill:verify' });
    assert.equal(r.status, 200, JSON.stringify(r.body));
    const key = r.body.key;
    assert.deepEqual([r.body.skill, r.body.reviewer], ['ui-build', 'skill:verify']);

    // The brief carries the skill's steps and says where the skill is.
    r = await w.agent.get(`/api/agent/tasks/${key}/brief`, w.as());
    assert.equal(r.status, 200, r.body);
    assert.match(r.body, /## Skill: UI build\n\nFollow this skill to do this task, step by step\. The skill is docs\/skills\/ui-build\/SKILL\.md/);
    assert.match(r.body, /1\. Read the design\.\n2\. Build it with our components\./);
    assert.doesNotMatch(r.body, /Old steps/);
    r = await w.agent.post(`/api/agent/tasks/${key}/report`, { report: '## Summary\nAdded the button.' }, w.as());
    assert.match(r.body, /is in Review\. The agent checks it next/);

    // The review follows the verify skill.
    r = await w.agent.get(`/api/agent/tasks/${key}/brief`, w.as());
    assert.match(r.body, /## Skill: Verify\n\nFollow this skill to review the work, step by step\. The skill is skills\/verify\/SKILL\.md/);
    await w.agent.post(`/api/agent/tasks/${key}/report`, { report: 'Tests pass.\nVERDICT: PASS' }, w.as());
    r = await w.mert.get(`/api/tasks/${key}`);
    assert.deepEqual([r.body.task.status, r.body.task.agentPassed], ['review', true]);

    // The runs and the memory note say which skill did each step.
    r = await w.admin.get('/api/runs');
    assert.deepEqual(r.body.filter((x) => x.key === key).map((x) => [x.stage, x.skill, x.model, x.effort]).reverse(), [
      ['work', 'ui-build', 'claude-sonnet-5-5', 'max'],
      ['review', 'verify', 'claude-sonnet-5-5', 'max'],
    ]);
    const note = fs.readFileSync(path.join(w.code, 'docs', 'memory', `${key}.md`), 'utf8');
    assert.match(note, /\| Skill +\| ui-build +\|/);
    assert.match(note, /\| Reviewer +\| Agent, skill verify +\|/);
    assert.match(note, /\| Review +\| skill verify +\| claude-sonnet-5-5 · max +\|/);
  } finally {
    w.close();
  }
});

test('skills kept as pages of their own (docs/skills/ui.md) are skills too, and a UI change without its design step says so', async () => {
  const w = await world();
  try {
    const page = (dir, file, text) => {
      fs.mkdirSync(dir, { recursive: true });
      fs.writeFileSync(path.join(dir, file), text);
    };
    const docsSkills = path.join(w.code, 'docs', 'skills');
    page(docsSkills, 'ui.md', '---\nname: ui\ndescription: Any change to the app alone.\n---\n# UI\n\n1. Read the [design system](../design-system/README.md).\n2. Build it.\n\n## Done when\n\n```bash\n# a comment, not a heading\n```\n');
    page(docsSkills, 'release.md', '# Release\n\n1. Tag it.\n');
    // Not skills: the folder's README, a stray SKILL.md, a page that is not Markdown.
    page(docsSkills, 'README.md', '# Our skills\n');
    page(docsSkills, 'SKILL.md', '---\nname: stray\n---\nNo.\n');
    page(docsSkills, 'notes.txt', 'scratch');
    // A folder and a page of the same name: the folder wins.
    page(path.join(docsSkills, 'verify'), 'SKILL.md', '---\nname: Verify\n---\n1. Run the tests.\n');
    page(docsSkills, 'verify.md', '---\nname: Verify (page)\n---\nOld steps.\n');
    page(path.join(w.code, 'skills'), 'backend.md', '---\nname: backend\ndescription: Server work.\n---\n1. Write the endpoint.\n');
    // A link to a page where Claude Code looks: the same skill, listed once.
    if (process.platform !== 'win32') {
      fs.mkdirSync(path.join(w.code, '.claude', 'skills'), { recursive: true });
      fs.symlinkSync(path.join(docsSkills, 'ui.md'), path.join(w.code, '.claude', 'skills', 'ui-link.md'));
    }
    let r = await w.mert.get('/api/projects/shop/skills');
    assert.deepEqual(r.body.map((s) => [s.name, s.title, s.path, s.place]), [
      ['backend', 'backend', 'skills/backend.md', 'skills'],
      ['release', 'release', 'docs/skills/release.md', 'docs'],
      ['ui', 'ui', 'docs/skills/ui.md', 'docs'],
      ['verify', 'Verify', 'docs/skills/verify/SKILL.md', 'docs'],
    ]);
    assert.equal(r.body[2].description, 'Any change to the app alone.');

    // A UI change given to a page skill, its design step switched off. The brief carries the
    // page's steps and says where it is, and says there is no design step. Hamsi's generic
    // UI page stays out: the skill already says how the work is done here.
    r = await w.mert.post('/api/tasks', { project: 'shop', title: 'Glass search bar', assignee: 'mert', type: 'ui', skill: 'ui', design: false });
    assert.equal(r.status, 200, JSON.stringify(r.body));
    assert.deepEqual([r.body.skill, r.body.design], ['ui', false]);
    r = await w.agent.get(`/api/agent/tasks/${r.body.key}/brief`, w.as());
    assert.equal(r.status, 200, r.body);
    assert.match(r.body, /## Skill: ui\n\nFollow this skill to do this task, step by step\. The skill is docs\/skills\/ui\.md; open the files it links when you need them\./);
    assert.match(r.body, /1\. Read the \[design system\]\(\.\.\/design-system\/README\.md\)\.\n2\. Build it\./);
    assert.doesNotMatch(r.body, /description: Any change/, 'the front matter stays out');
    // The page nests under "## Skill: ui": no second title, its sections one level down so its
    // "Done when" is not read as the task's, and its code untouched.
    assert.match(r.body, /2\. Build it\.\n\n### Done when\n\n```bash\n# a comment, not a heading\n```/);
    assert.doesNotMatch(r.body, /^# UI$/m);
    assert.doesNotMatch(r.body, /## How to do a/);
    assert.match(r.body, /## No design step\n\nA person switched off the design step for this task\. Do not make a sample design: build the change directly\./);

    // With its design step, a UI change starts with the design, and the brief says nothing of the kind.
    r = await w.mert.post('/api/tasks', { project: 'shop', title: 'Glass tab bar', assignee: 'mert', type: 'ui', skill: 'ui' });
    assert.equal(r.body.design, true);
    r = await w.agent.get(`/api/agent/tasks/${r.body.key}/brief`, w.as());
    assert.match(r.body, /## Your job now: the design/);
    assert.doesNotMatch(r.body, /No design step/);
    // A type with no design step never had one to switch off.
    r = await w.mert.post('/api/tasks', { project: 'shop', title: 'Slow search', assignee: 'mert', type: 'backend', skill: 'backend' });
    r = await w.agent.get(`/api/agent/tasks/${r.body.key}/brief`, w.as());
    assert.match(r.body, /## Skill: backend\n\nFollow this skill to do this task, step by step\. The skill is skills\/backend\.md/);
    assert.doesNotMatch(r.body, /No design step/);

    // A type page the project wrote itself still goes in beside the skill; a kit copy nobody changed does not.
    page(path.join(w.code, 'docs', 'task-types'), 'ui.md', '---\nlabel: UI change\ndesign: yes\n---\n# UI change\n\n1. Check it on the smallest phone too.\n');
    r = await w.mert.post('/api/tasks', { project: 'shop', title: 'Dark tab bar', assignee: 'mert', type: 'ui', skill: 'ui', design: false });
    r = await w.agent.get(`/api/agent/tasks/${r.body.key}/brief`, w.as());
    assert.match(r.body, /## How to do a ui change\n\n1\. Check it on the smallest phone too\./);
    fs.copyFileSync(new URL('../kit/docs/task-types/ui.md', import.meta.url), path.join(w.code, 'docs', 'task-types', 'ui.md'));
    r = await w.mert.post('/api/tasks', { project: 'shop', title: 'Light tab bar', assignee: 'mert', type: 'ui', skill: 'ui', design: false });
    r = await w.agent.get(`/api/agent/tasks/${r.body.key}/brief`, w.as());
    assert.doesNotMatch(r.body, /## How to do a/);
  } finally {
    w.close();
  }
});

// A stand-in for Codex: `codex exec --json -o FILE … -` with the brief on stdin. It
// prints Codex's JSON events, makes the design when asked and writes its last message to FILE.
const FAKE_CODEX = String.raw`
import json, os, re, sys
args = sys.argv[1:]
here = os.path.dirname(os.path.abspath(__file__))
brief = sys.stdin.read()
with open(os.path.join(here, "codex_calls.txt"), "a", encoding="utf-8") as f:
    f.write(json.dumps(args) + "\n")
assert args[0] == "exec" and args[-1] == "-", args
out = args[args.index("-o") + 1]
print(json.dumps({"type": "thread.started", "thread_id": "th-1"}), flush=True)
print(json.dumps({"type": "item.started", "item": {"type": "command_execution", "command": "npm test"}}), flush=True)
m = re.search(r"Save it as one self-contained HTML file: (\S+)", brief)
if m:
    os.makedirs(os.path.dirname(m.group(1)), exist_ok=True)
    open(m.group(1), "w", encoding="utf-8").write("<!doctype html><h1>Favori</h1>")
print(json.dumps({"type": "item.completed", "item": {"type": "file_change", "changes": [{"path": "src/card.js", "kind": "update"}]}}), flush=True)
print(json.dumps({"type": "turn.completed", "usage": {"input_tokens": 10, "output_tokens": 5}}), flush=True)
report = "Checked it.\nVERDICT: PASS" if "VERDICT: PASS" in brief else "## Summary\nKalp butonu eklendi."
open(out, "w", encoding="utf-8").write(report)
`;

test('hamsi.py: Codex takes a task given to a skill, and after a person approves its design the runner goes on by itself', { skip: !python() && 'no Python here' }, async () => {
  const w = await world();
  const py = python();
  try {
    await w.admin.post('/api/projects/shop/kit');
    fs.mkdirSync(path.join(w.code, 'docs', 'skills', 'ui-build'), { recursive: true });
    fs.writeFileSync(path.join(w.code, 'docs', 'skills', 'ui-build', 'SKILL.md'), '---\nname: UI build\n---\n1. Build it with our components.\n');
    fs.mkdirSync(path.join(w.code, 'skills', 'verify'), { recursive: true });
    fs.writeFileSync(path.join(w.code, 'skills', 'verify', 'SKILL.md'), '---\nname: Verify\n---\n1. Run the tests.\n');
    const home = path.join(w.dir, 'home');
    fs.mkdirSync(home);
    const bin = path.join(w.dir, 'bin');
    fs.mkdirSync(bin);
    fs.writeFileSync(path.join(bin, 'fake_codex.py'), FAKE_CODEX);
    if (process.platform === 'win32') fs.writeFileSync(path.join(bin, 'codex.cmd'), `@"${py}" "%~dp0fake_codex.py" %*\r\n`);
    else {
      fs.writeFileSync(path.join(bin, 'codex'), `#!/bin/sh\nexec "${py}" "$(dirname "$0")/fake_codex.py" "$@"\n`);
      fs.chmodSync(path.join(bin, 'codex'), 0o755);
    }
    const env = { ...process.env, HAMSI_URL: w.base, HAMSI_TOKEN: w.token, HOME: home, USERPROFILE: home, PYTHONUTF8: '1', PATH: `${bin}${path.delimiter}${process.env.PATH ?? process.env.Path ?? ''}` };
    delete env.HAMSI_VIA;
    delete env.Path;
    const runner = (key) => exec(py, [path.join('docs', 'hamsi.py'), 'run', key], { cwd: w.code, env });
    const calls = () => fs.readFileSync(path.join(bin, 'codex_calls.txt'), 'utf8').trim().split('\n').map((l) => JSON.parse(l));
    const queue = async () => (await w.agent.get('/api/agent/queue?project=shop', w.json())).body.tasks;
    const claim = async (key) => (await w.agent.post(`/api/agent/tasks/${key}/claim`, {}, w.json())).body.ok;

    // A UI change in Codex at P1: a sample design first, built with the ui-build skill, checked by the verify skill.
    let r = await w.mert.post('/api/tasks', { project: 'shop', title: 'Favori butonu', assignee: 'mert', type: 'ui', skill: 'ui-build', reviewer: 'skill:verify', cli: 'codex', priority: 'P1' });
    assert.equal(r.status, 200, JSON.stringify(r.body));
    const key = r.body.key;
    assert.deepEqual([r.body.design, r.body.cli, r.body.model, r.body.effort], [true, 'codex', 'gpt-6-astra', 'medium']);

    // "Run on my computer": the runner takes it and makes the design. Then a person decides.
    await w.mert.post(`/api/tasks/${key}/queue`);
    assert.deepEqual(await queue(), [key]);
    assert.equal(await claim(key), true);
    let p = await runner(key);
    assert.equal(p.status, 0, p.stdout + p.stderr);
    assert.match(p.stdout, new RegExp(`▸ ${key} · Design · UI build · gpt-6-astra · medium`));
    assert.match(p.stdout, /· Bash: npm test/);
    assert.match(p.stdout, /· Edit: src\/card\.js/);
    assert.match(p.stdout, /design is waiting for a person to approve it/);
    assert.equal(fs.readFileSync(path.join(w.code, 'docs', 'template-design', `${key}.html`), 'utf8'), '<!doctype html><h1>Favori</h1>');
    const [first] = calls();
    assert.equal(first[0], 'exec');
    for (const want of ['--json', '--skip-git-repo-check', 'sandbox_mode=workspace-write', 'model_reasoning_effort=medium']) assert.ok(first.includes(want), want);
    assert.equal(first[first.indexOf('-m') + 1], 'gpt-6-astra');
    r = await w.mert.get(`/api/tasks/${key}`);
    assert.deepEqual([r.body.task.status, r.body.task.designReady, r.body.task.runRequested, r.body.task.runAuto], ['design', true, null, true]);
    assert.deepEqual(await queue(), [], 'nothing runs while the design waits');

    // A person approves the design: the build goes back on the same runner's queue by itself.
    r = await w.mert.post(`/api/tasks/${key}/approve`, {});
    assert.equal(r.status, 200, JSON.stringify(r.body));
    assert.equal(r.body.task.runRequested?.by, r.body.task.assignee.id);
    assert.deepEqual(await queue(), [key]);
    assert.equal(await claim(key), true);
    p = await runner(key);
    assert.equal(p.status, 0, p.stdout + p.stderr);
    assert.match(p.stdout, new RegExp(`▸ ${key} · Work · UI build · gpt-6-astra · medium`));
    assert.match(p.stdout, new RegExp(`▸ ${key} · Review · Verify · gpt-6-astra · medium`));
    assert.match(p.stdout, /passed Review\. A person finishes it in Hamsi\./);
    r = await w.mert.get(`/api/tasks/${key}`);
    assert.deepEqual([r.body.task.status, r.body.task.agentPassed], ['review', true]);
    r = await w.admin.get('/api/runs');
    assert.deepEqual(r.body.filter((x) => x.key === key).map((x) => [x.stage, x.skill, x.model, x.effort, x.via]).reverse(), [
      ['design', 'ui-build', 'gpt-6-astra', 'medium', 'runner'],
      ['work', 'ui-build', 'gpt-6-astra', 'medium', 'runner'],
      ['review', 'verify', 'gpt-6-astra', 'medium', 'runner'],
    ]);
    assert.equal(calls().length, 3, 'one Codex run per step');
  } finally {
    w.close();
  }
});
