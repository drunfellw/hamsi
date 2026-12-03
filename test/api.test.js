import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import net from 'node:net';
import path from 'node:path';
import { startServer } from '../src/server.js';
import { testDb, oldSqlite } from './helpers.js';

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
    return { status: res.status, body: raw ? text : text ? JSON.parse(text) : null, headers: res.headers };
  };
  return { call, get: (u, o) => call('GET', u, undefined, o), post: (u, b, o) => call('POST', u, b ?? {}, o), patch: (u, b) => call('PATCH', u, b), del: (u) => call('DELETE', u) };
}

test('HTTP API: setup, accounts, tasks, Claude Code token flow, approval, dashboard', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'hamsi-api-'));
  // The update check talks to npm and the shell: both stand-ins here, so the test needs no network.
  const agentProbe = {
    fetchFn: async (url) => ({ ok: true, json: async () => ({ version: url.includes('claude-code') ? '9.9.9' : '1.2.3' }) }),
    run: (cmd, opts, done) => done(new Error('not installed'), ''),
  };
  const server = await startServer({ dataDir: dir, port: 0, host: '127.0.0.1', baseUrl: '', trustProxy: false, secureCookies: null, admin: {}, agentProbe, db: await testDb() });
  const base = `http://127.0.0.1:${server.port}`;
  try {
    const admin = client(base);
    let r = await admin.get('/api/session');
    assert.equal(r.body.setupRequired, true);
    assert.equal(r.body.user, null);

    r = await admin.post('/api/setup', { code: 'WRONG-CODE', username: 'boss', name: 'Big Boss', email: 'boss@example.com', password: 'correct horse' });
    assert.equal(r.status, 403);
    assert.match(r.body.error, /terminal where Hamsi is running/);
    // Typed by hand: lowercase, a space for the dash.
    const typed = server.setupCode.toLowerCase().replace('-', ' ');
    r = await admin.post('/api/setup', { code: typed, username: 'boss', name: 'Big Boss', email: 'boss@example.com', password: 'correct horse' });
    assert.equal(r.status, 200, JSON.stringify(r.body));
    assert.equal(r.body.user.role, 'admin');
    assert.equal((await admin.post('/api/setup', { code: server.setupCode })).status, 409);

    // CSRF: writes need X-Hamsi and a same-origin Origin.
    r = await admin.call('POST', '/api/projects', { name: 'X' }, { headers: { 'X-Hamsi': '' } });
    assert.equal(r.status, 403);
    r = await admin.call('POST', '/api/projects', { name: 'X' }, { headers: { Origin: 'https://evil.example' } });
    assert.equal(r.status, 403);
    r = await admin.call('POST', '/api/projects', { name: 'X' }, { headers: { Origin: 'null' } });
    assert.equal(r.status, 403, 'an opaque origin is refused, not a server error');
    // Behind a proxy the browser's origin is the public URL, not the Host Hamsi sees.
    await admin.patch('/api/settings', { 'site.baseUrl': 'https://hamsi.example.com' });
    r = await admin.call('PATCH', '/api/settings', { 'site.name': 'Hamsi' }, { headers: { Origin: 'https://hamsi.example.com' } });
    assert.equal(r.status, 200);
    await admin.patch('/api/settings', { 'site.baseUrl': '' });

    r = await admin.post('/api/projects', { name: 'Acme Shop', description: 'Shop' });
    assert.equal(r.body.slug, 'acme-shop');
    r = await admin.post('/api/users', { username: 'mert', name: 'Mert Kaya', email: 'mert@example.com', password: 'mert-pass-1' });
    assert.equal(r.status, 200);
    const mertId = r.body.user.id;
    r = await admin.post('/api/users', { username: 'ayse', name: 'Ayşe Yılmaz', email: 'ayse@example.com' });
    assert.match(r.body.invite.link, /#\/welcome\?token=/);
    assert.equal(r.body.invite.emailed, false);

    // Invite link → choose a password → signed in.
    const invitee = client(base);
    const token = decodeURIComponent(r.body.invite.link.split('token=')[1]);
    assert.equal((await invitee.get(`/api/welcome?token=${encodeURIComponent(token)}`)).body.username, 'ayse');
    r = await invitee.post('/api/welcome', { token, password: 'ayse-pass-1' });
    assert.equal(r.body.user.username, 'ayse');
    assert.equal((await invitee.post('/api/welcome', { token, password: 'again-pass' })).status, 400);

    // Docs + a task with relevant docs.
    r = await admin.post('/api/projects/acme-shop/doc', { path: 'specs/auth', template: 'spec', title: 'Auth' });
    assert.equal(r.body.path, 'specs/auth.md');
    r = await admin.post('/api/tasks', { project: 'acme-shop', title: 'Sign-in form', assignee: 'mert', docs: ['specs/auth.md'], model: 'claude-sonnet-5-5', acceptance: ['Form validates'] });
    const key = r.body.key;
    assert.equal(key, 'TASK-0001');

    // A member signs in, sees their list and the generated command.
    const mert = client(base);
    assert.equal((await mert.post('/api/login', { login: 'mert', password: 'nope' })).status, 401);
    // Caps Lock does not matter for the username.
    assert.equal((await client(base).post('/api/login', { login: 'MERT', password: 'mert-pass-1' })).status, 200);
    r = await mert.post('/api/login', { login: 'mert@example.com', password: 'mert-pass-1' });
    assert.equal(r.body.user.username, 'mert');
    assert.equal((await mert.post('/api/projects', { name: 'Nope' })).status, 403);
    assert.equal((await mert.get('/api/settings')).status, 403);
    assert.equal((await mert.get('/api/docs-folder?code=' + encodeURIComponent(dir))).status, 403, 'only admins probe folders');
    assert.equal((await admin.get('/api/docs-folder?code=' + encodeURIComponent(dir))).body.path, null);
    r = await mert.get('/api/tasks?assignee=me');
    assert.deepEqual(r.body.map((t) => t.key), [key]);
    r = await mert.get(`/api/tasks/${key}/run`);
    assert.equal(r.body.agent, 'claude');
    assert.match(r.body.commands.bash, /\nclaude --model claude-sonnet-5-5 "\$\(cat "\$hamsi"\)"$/);
    assert.match(r.body.prompt, /<document path="specs\/auth.md">/);
    assert.ok(r.body.size.tokens > 0);

    // Claude Code with a personal token: fetch prompt (starts it), report (→ Review).
    const { body: tok } = await mert.post('/api/me/tokens', { label: 'laptop' });
    const bearer = { Authorization: `Bearer ${tok.token}`, 'X-Hamsi': '' };
    const agent = client(base);
    r = await agent.get('/api/agent/tasks', { headers: bearer, raw: true });
    assert.match(r.body, /TASK-0001  Sign-in form/);
    r = await agent.get(`/api/agent/tasks/${key}/prompt`, { headers: bearer, raw: true });
    assert.equal(r.status, 200);
    assert.match(r.body, /api\/agent\/tasks\/TASK-0001\/report/);
    assert.equal((await mert.get(`/api/tasks/${key}`)).body.task.status, 'in_progress');
    assert.equal((await agent.get('/api/tasks', { headers: bearer })).status, 403, 'tokens cannot use the app API');
    assert.equal((await agent.call('POST', `/api/tasks/${key}/approve`, {}, { headers: bearer })).status, 403, 'tokens cannot approve');
    r = await agent.call('POST', `/api/agent/tasks/${key}/report`, 'What changed: the form.', { headers: { ...bearer, 'Content-Type': 'text/plain' }, raw: true });
    assert.equal(r.status, 200, r.body);
    r = await mert.get(`/api/tasks/${key}`);
    assert.equal(r.body.task.status, 'review');
    assert.equal(r.body.task.report, 'What changed: the form.');
    assert.equal(r.body.canApprove, true);

    // Ayşe is not the assignee: she cannot approve. Mert can.
    assert.equal((await invitee.post(`/api/tasks/${key}/approve`, {})).status, 403);
    r = await mert.post(`/api/tasks/${key}/approve`, { note: 'Checked locally' });
    assert.equal(r.body.task.stage, 'archived');
    assert.ok(r.body.events.some((e) => e.type === 'approved'));
    r = await admin.get('/api/projects/acme-shop/docs');
    const archive = r.body.find((n) => n.path === 'archive');
    assert.equal(archive.children.length, 1);

    r = await admin.get('/api/dashboard?period=weekly');
    assert.equal(r.body.totals.completed, 1);
    assert.equal(r.body.people.find((p) => p.name === 'Mert Kaya').completed, 1);
    r = await admin.get('/api/dashboard.csv?period=daily', { raw: true });
    assert.match(r.body, /TASK-0001/);

    // Agent cannot touch someone else's task.
    r = await admin.post('/api/tasks', { project: 'acme-shop', title: 'Other', assignee: 'ayse' });
    assert.equal((await agent.get(`/api/agent/tasks/${r.body.key}/prompt`, { headers: bearer, raw: true })).status, 403);

    // A Codex model gets a Codex command, and no /hamsi.
    r = await admin.post('/api/tasks', { project: 'acme-shop', title: 'Codex work', model: 'gpt-6.1-sol' });
    r = await admin.get(`/api/tasks/${r.body.key}/run`);
    assert.equal(r.body.agent, 'codex');
    assert.match(r.body.commands.bash, /\ncodex --model gpt-6\.1-sol "\$\(cat "\$hamsi"\)"$/);
    assert.equal(r.body.commands.slash, null);
    // The update check works with neither tool installed.
    r = await admin.get('/api/agents?refresh=1');
    assert.deepEqual(r.body.tools.map((t) => [t.name, t.latest, t.here]), [['Claude Code', '9.9.9', null], ['Codex', '1.2.3', null]]);

    // Settings never echo secrets; deactivated users are signed out.
    r = await admin.patch('/api/settings', { 'smtp.password': 'hunter22', 'smtp.host': 'smtp.example.com' });
    assert.equal(r.body['smtp.password'], '••••••••');
    r = await admin.patch(`/api/users/${mertId}`, { active: false });
    assert.equal(r.body.active, false);
    assert.equal((await mert.get('/api/tasks')).status, 401);
    assert.equal((await agent.get('/api/agent/tasks', { headers: bearer, raw: true })).status, 401);

    // Static app and headers.
    r = await admin.get('/', { raw: true });
    assert.match(r.body, /<div id="app">/);
    assert.match(r.headers.get('content-security-policy'), /default-src 'self'/);
  } finally {
    await server.close();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('language: the site setting, a personal choice, and errors in the reader\'s language', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'hamsi-lang-'));
  const server = await startServer({ dataDir: dir, port: 0, host: '127.0.0.1', baseUrl: '', trustProxy: false, secureCookies: null, admin: {}, db: await testDb() });
  const base = `http://127.0.0.1:${server.port}`;
  try {
    // Signed out, errors follow the language the app shows; the one picked at setup becomes the site's.
    const admin = client(base);
    let r = await admin.post('/api/setup', { code: 'WRONG-CODE' }, { headers: { 'Accept-Language': 'tr' } });
    assert.equal(r.status, 403);
    assert.match(r.body.error, /^Kurulum kodu doğru değil\./);
    r = await admin.post('/api/setup', { code: server.setupCode, username: 'boss', name: 'Big Boss', email: 'boss@example.com', password: 'correct horse', language: 'tr' });
    assert.equal(r.status, 200, JSON.stringify(r.body));
    assert.equal((await admin.get('/api/session')).body.language, 'tr');
    assert.equal((await admin.get('/api/meta')).body.language, 'tr');

    // The setting takes en or tr only, and a bad value saves nothing.
    r = await admin.patch('/api/settings', { 'site.name': 'Changed', 'site.language': 'de' });
    assert.equal(r.status, 400);
    assert.equal(r.body.error, 'Dil en (İngilizce) veya tr (Türkçe) olmalı.');
    assert.equal((await admin.get('/api/settings')).body['site.name'], 'Hamsi');
    r = await admin.patch('/api/settings', { 'site.language': 'en' });
    assert.equal(r.body['site.language'], 'en');

    // A server error in the viewer's language: the site is English, then the admin picks Turkish.
    await admin.post('/api/projects', { name: 'Acme Shop' });
    r = await admin.post('/api/tasks', { project: 'acme-shop', title: ' ' });
    assert.equal(r.body.error, 'A task needs a title.');
    r = await admin.patch('/api/me', { language: 'tr' });
    assert.equal(r.body.language, 'tr');
    r = await admin.post('/api/tasks', { project: 'acme-shop', title: ' ' });
    assert.equal(r.status, 400);
    assert.equal(r.body.error, 'Görevin bir başlığı olmalı.');
    assert.equal((await admin.patch('/api/me', { language: 'fr' })).status, 400);

    // The task history and the dashboard follow the reader too.
    r = await admin.post('/api/tasks', { project: 'acme-shop', title: 'Giriş formu' });
    r = await admin.get(`/api/tasks/${r.body.key}`);
    assert.equal(r.body.events[0].text, '@boss oluşturdu');
    r = await admin.get('/api/dashboard?period=daily');
    assert.ok(r.body.buckets.every((b) => /^(Pzt|Sal|Çar|Per|Cum|Cmt|Paz) \d+$/.test(b.label)), JSON.stringify(r.body.buckets));
    r = await admin.get('/api/dashboard.csv', { raw: true });
    assert.match(r.body, /"Görev","Başlık","Proje","Tamamlayan","Onaylayan"/);

    // Signed out on an English site: English unless the app asks for Turkish.
    const guest = client(base);
    r = await guest.post('/api/login', { login: 'boss', password: 'wrong-pass' });
    assert.match(r.body.error, /do not match/);
    r = await guest.post('/api/login', { login: 'boss', password: 'wrong-pass' }, { headers: { 'Accept-Language': 'tr' } });
    assert.match(r.body.error, /şifre uyuşmuyor/);
  } finally {
    await server.close();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('HTTP API: odd requests, tokens and taking over a task in Review cannot get around the rules', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'hamsi-api-'));
  const server = await startServer({ dataDir: dir, port: 0, host: '127.0.0.1', baseUrl: '', trustProxy: false, secureCookies: null, admin: {}, db: await testDb() });
  const base = `http://127.0.0.1:${server.port}`;
  try {
    // A path the URL parser refuses ("GET //") gets a 400, and the server keeps running.
    const status = await new Promise((resolve, reject) => {
      const s = net.connect(server.port, '127.0.0.1', () => s.write('GET // HTTP/1.1\r\nHost: x\r\nConnection: close\r\n\r\n'));
      let data = '';
      s.on('data', (d) => (data += d));
      s.on('end', () => resolve(Number(data.split(' ')[1])));
      s.on('error', reject);
    });
    assert.equal(status, 400);
    const admin = client(base);
    assert.equal((await admin.get('/api/session')).status, 200);
    // A cookie from another app that is not valid URI encoding is ignored.
    assert.equal((await admin.get('/api/session', { headers: { Cookie: 'other=100%' } })).status, 200);

    let r = await admin.post('/api/setup', { code: server.setupCode, username: 'boss', name: 'Boss', email: 'boss@example.com', password: 'correct horse' });
    assert.equal(r.status, 200);
    assert.equal((await admin.call('PATCH', '/api/me', 'null')).status, 400);
    assert.equal((await admin.get('/api/tasks?limit=1.5')).status, 200);

    // An all-digit name gets a slug that cannot be read as a project id.
    assert.equal((await admin.post('/api/projects', { name: '4' })).body.slug, 'p-4');
    assert.equal((await admin.post('/api/projects', { name: 'Acme' })).body.slug, 'acme');
    await admin.post('/api/users', { username: 'mert', name: 'Mert', email: 'mert@example.com', password: 'mert-pass-1' });
    await admin.post('/api/users', { username: 'ayse', name: 'Ayşe', email: 'ayse@example.com', password: 'ayse-pass-1' });
    const mert = client(base);
    assert.equal((await mert.post('/api/login', { login: 'mert', password: 'mert-pass-1' })).status, 200);
    const ayse = client(base);
    assert.equal((await ayse.post('/api/login', { login: 'ayse', password: 'ayse-pass-1' })).status, 200);

    r = await mert.post('/api/tasks', { project: 'acme', title: 'Login', assignee: 'mert' });
    const key = r.body.key;
    await mert.post(`/api/tasks/${key}/start`);
    assert.equal((await mert.post(`/api/tasks/${key}/submit`, { report: 'Done' })).status, 200);
    // Ayşe cannot make Mert's task in Review hers to approve it, in one request or two.
    assert.equal((await ayse.patch(`/api/tasks/${key}`, { assignee: 'ayse', status: 'done' })).status, 403);
    assert.equal((await ayse.patch(`/api/tasks/${key}`, { assignee: 'ayse' })).status, 403);
    assert.equal((await ayse.post(`/api/tasks/${key}/approve`)).status, 403);
    assert.equal((await mert.post(`/api/tasks/${key}/approve`)).status, 200);

    // A personal token reads neither doc files nor the CSV export.
    r = await mert.post('/api/me/tokens', { label: 'Claude Code' });
    const bearer = { raw: true, headers: { Authorization: `Bearer ${r.body.token}` } };
    assert.equal((await client(base).get('/api/projects/acme/asset?path=README.md', bearer)).status, 403);
    assert.equal((await client(base).get('/api/dashboard.csv', bearer)).status, 403);
    // Opening the prompt link in a browser does not start the task. Claude Code does.
    r = await mert.post('/api/tasks', { project: 'acme', title: 'Second', assignee: 'mert' });
    assert.equal((await mert.get(`/api/agent/tasks/${r.body.key}/prompt`, { raw: true })).status, 200);
    assert.equal((await mert.get(`/api/tasks/${r.body.key}`)).body.task.status, 'todo');
    assert.equal((await client(base).get(`/api/agent/tasks/${r.body.key}/prompt`, bearer)).status, 200);
    assert.equal((await mert.get(`/api/tasks/${r.body.key}`)).body.task.status, 'in_progress');

    // " Mert" and "MERT" count against the same sign-in limit as "mert".
    const stranger = client(base);
    for (let i = 0; i < 10; i++) await stranger.post('/api/login', { login: ['mert', ' Mert', 'MERT'][i % 3], password: 'wrong' });
    assert.equal((await stranger.post('/api/login', { login: ' mert ', password: 'mert-pass-1' })).status, 429);
  } finally {
    await server.close();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('HTTP API: Claude Code works, reviews as the agent, advises a person who tests, and a person deploys', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'hamsi-api-'));
  const server = await startServer({ dataDir: dir, port: 0, host: '127.0.0.1', baseUrl: '', trustProxy: false, secureCookies: null, admin: {}, db: await testDb() });
  const base = `http://127.0.0.1:${server.port}`;
  try {
    const admin = client(base);
    await admin.post('/api/setup', { code: server.setupCode, username: 'boss', name: 'Boss', email: 'boss@example.com', password: 'correct horse' });
    await admin.post('/api/users', { username: 'mert', name: 'Mert', email: 'mert@example.com', password: 'mert-pass-1' });
    const { body: ayseUser } = await admin.post('/api/users', { username: 'ayse', name: 'Ayşe', email: 'ayse@example.com', password: 'ayse-pass-1' });
    // The project's new tasks: the agent reviews, Ayşe tests, then a person deploys.
    let r = await admin.post('/api/projects', { name: 'Shop', flow: { reviewer: 'agent', tester: 'ayse', deploy: true } });
    assert.deepEqual(r.body.flow, { skill: null, agent: null, reviewer: 'agent', tester: ayseUser.user.id, deploy: true, cli: null });
    const mert = client(base);
    await mert.post('/api/login', { login: 'mert', password: 'mert-pass-1' });
    const ayse = client(base);
    await ayse.post('/api/login', { login: 'ayse', password: 'ayse-pass-1' });
    r = await mert.post('/api/tasks', { project: 'shop', title: 'Coupons', assignee: 'mert' });
    const key = r.body.key;
    assert.deepEqual(r.body.stages, ['todo', 'in_progress', 'review', 'test', 'deploy', 'done']);

    const token = async (who) => ({ Authorization: `Bearer ${(await who.post('/api/me/tokens', { label: 'cc' })).body.token}` });
    const mertCc = await token(mert);
    const ayseCc = await token(ayse);
    const cc = client(base);
    const report = (headers, body) => cc.call('POST', `/api/agent/tasks/${key}/report`, body, { headers: { ...headers, 'Content-Type': 'text/plain' }, raw: true });

    // The work: the prompt starts it, the report hands it to the review agent.
    r = await cc.get(`/api/agent/tasks/${key}/prompt`, { headers: mertCc, raw: true });
    assert.match(r.body, /## Rules\n\n- Work only on/);
    r = await report(mertCc, 'Added coupons.');
    assert.equal(r.status, 200, r.body);
    assert.match(r.body, /in Review\. The agent checks it next: run \/hamsi .* in a new session\./);
    r = await cc.get('/api/agent/tasks', { headers: mertCc, raw: true });
    assert.match(r.body, /Coupons {2}\[Shop · P2 · Review · the agent checks it\]/);

    // The review agent: a review prompt that ends with the verdict, sent back to Hamsi.
    r = await cc.get(`/api/agent/tasks/${key}/prompt`, { headers: mertCc, raw: true });
    assert.match(r.body, /## Your job\n\nReview the work done for /);
    assert.match(r.body, /## Report from the work\n\nAdded coupons\./);
    assert.match(r.body, /End with one line: VERDICT: PASS or VERDICT: CHANGES\.\n- Then send that review to Hamsi/);
    assert.equal((await cc.get(`/api/agent/tasks/${key}/prompt`, { headers: ayseCc, raw: true })).status, 403, 'not her agent to run');
    r = await report(mertCc, 'Looks right.');
    assert.equal(r.status, 400);
    assert.match(r.body, /VERDICT: PASS or VERDICT: CHANGES/);
    r = await report(mertCc, 'Looks right.\nVERDICT: PASS');
    assert.match(r.body, /is in Test\. Ayşe checks it in Hamsi\./);

    // Ayşe tests. Her Claude Code may help, but she decides in Hamsi.
    assert.deepEqual((await ayse.get('/api/tasks?waiting=me')).body.map((x) => x.key), [key]);
    r = await cc.get(`/api/agent/tasks/${key}/prompt`, { headers: ayseCc, raw: true });
    assert.match(r.body, /## Your job\n\nTest the work done for /);
    assert.match(r.body, /VERDICT: CHANGES\. I decide in Hamsi\./);
    assert.doesNotMatch(r.body, /curl/);
    assert.equal((await report(ayseCc, 'VERDICT: PASS')).status, 409);
    assert.equal((await cc.get(`/api/agent/tasks/${key}/prompt`, { headers: mertCc, raw: true })).status, 403);
    r = await mert.get(`/api/tasks/${key}/run`);
    assert.deepEqual([r.body.stage, r.body.decides], ['test', false]);
    assert.equal((await mert.post(`/api/tasks/${key}/approve`)).status, 403);
    r = await ayse.post(`/api/tasks/${key}/approve`, { note: 'Tried three coupons' });
    assert.equal(r.body.task.status, 'deploy');

    // Deploy: nothing to run, and only a person in Hamsi finishes it.
    assert.equal((await cc.get(`/api/agent/tasks/${key}/prompt`, { headers: mertCc, raw: true })).status, 409);
    assert.equal((await mert.get(`/api/tasks/${key}/run`)).body.stage, null);
    assert.equal((await cc.call('POST', `/api/tasks/${key}/approve`, {}, { headers: mertCc })).status, 403, 'tokens cannot deploy');
    r = await mert.post(`/api/tasks/${key}/approve`, { note: 'v2 is live' });
    assert.equal(r.body.task.stage, 'archived');
    assert.match(r.body.events.at(-2).text, /@mert deployed it/);

    // An agent's report pasted in the web counts like one sent by Claude Code.
    r = await mert.post('/api/tasks', { project: 'shop', title: 'Gift cards', assignee: 'mert', tester: null, deploy: false });
    const second = r.body.key;
    await mert.post(`/api/tasks/${second}/submit`, { report: 'Done' });
    r = await mert.post(`/api/tasks/${second}/agent-report`, { report: 'Missing tests.\nVERDICT: CHANGES' });
    assert.equal(r.body.task.status, 'in_progress');
    assert.equal(r.body.task.feedback, 'Missing tests.\nVERDICT: CHANGES');
    assert.equal(r.body.events.at(-1).text, 'The agent sent it back from Review (run by @mert)');
    assert.equal((await ayse.post(`/api/tasks/${second}/agent-report`, { report: 'VERDICT: PASS' })).status, 409, 'not waiting for the agent');
  } finally {
    await server.close();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("HTTP API: the copied command's key sends its task's report, the task moves on, and the key opens nothing else", async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'hamsi-api-'));
  const server = await startServer({ dataDir: dir, port: 0, host: '127.0.0.1', baseUrl: '', trustProxy: false, secureCookies: null, admin: {}, db: await testDb() });
  const base = `http://127.0.0.1:${server.port}`;
  try {
    const admin = client(base);
    await admin.post('/api/setup', { code: server.setupCode, username: 'boss', name: 'Boss', email: 'boss@example.com', password: 'correct horse' });
    await admin.post('/api/users', { username: 'mert', name: 'Mert', email: 'mert@example.com', password: 'mert-pass-1' });
    const { body: ayseUser } = await admin.post('/api/users', { username: 'ayse', name: 'Ayşe', email: 'ayse@example.com', password: 'ayse-pass-1' });
    // The agent reviews, Ayşe tests.
    await admin.post('/api/projects', { name: 'Shop', flow: { reviewer: 'agent', tester: 'ayse' } });
    const mert = client(base);
    await mert.post('/api/login', { login: 'mert', password: 'mert-pass-1' });
    const ayse = client(base);
    await ayse.post('/api/login', { login: 'ayse', password: 'ayse-pass-1' });
    let r = await mert.post('/api/tasks', { project: 'shop', title: 'Coupons', assignee: 'mert' });
    const key = r.body.key;
    const other = (await mert.post('/api/tasks', { project: 'shop', title: 'Gift cards', assignee: 'mert' })).body.key;

    // The command Mert copies ends with curl, Hamsi's address and a key for this one task.
    r = await mert.get(`/api/tasks/${key}/run`);
    assert.equal(r.body.reports, true);
    const taskKey = /Authorization: Bearer (htk_[0-9a-z_]+)"/.exec(r.body.prompt)?.[1];
    assert.ok(taskKey, r.body.prompt);
    assert.ok(r.body.prompt.includes(`--data-binary @- "${base}/api/agent/tasks/${key}/report" <<'HAMSI_REPORT'\n`), r.body.prompt);
    assert.ok(r.body.commands.bash.includes(taskKey), 'the copied command carries the key');
    assert.doesNotMatch(r.body.prompt, /\/copy/);
    await mert.post(`/api/tasks/${key}/start`);

    const cc = client(base);
    const as = (k) => ({ headers: { Authorization: `Bearer ${k}`, 'Content-Type': 'text/plain' }, raw: true });
    // The key opens nothing but this task's state and report: not another task, the prompt, lists, the app, or a token of its own.
    r = await cc.call('POST', `/api/agent/tasks/${other}/report`, 'Done', as(taskKey));
    assert.equal(r.status, 403);
    assert.match(r.body, new RegExp(`This key only sends the report of ${key}\\.`));
    for (const [method, url] of [['GET', `/api/agent/tasks/${key}/prompt`], ['GET', `/api/agent/tasks/${key}/brief`], ['GET', '/api/agent/tasks'], ['GET', '/api/tasks'], ['POST', '/api/me/tokens'], ['POST', `/api/tasks/${key}/approve`]]) {
      assert.equal((await cc.call(method, url, method === 'POST' ? '{}' : undefined, as(taskKey))).status, 403, `${method} ${url}`);
    }
    r = await cc.get(`/api/agent/tasks/${key}/state`, as(taskKey));
    assert.equal(JSON.parse(r.body).status, 'in_progress');
    // A changed letter, or a key made with another secret: Hamsi says to copy the command again.
    r = await cc.call('POST', `/api/agent/tasks/${key}/report`, 'Done', as(taskKey.slice(0, -1) + (taskKey.endsWith('0') ? '1' : '0')));
    assert.equal(r.status, 401);
    assert.match(r.body, /This task key is not valid any more\. Copy the task's command again in Hamsi/);

    // Claude Code runs the curl at the end of the prompt: the work moves on to Review.
    r = await cc.call('POST', `/api/agent/tasks/${key}/report`, '## Summary\nAdded coupons.\n## How I checked it\nnpm test', as(taskKey));
    assert.equal(r.status, 200, r.body);
    assert.equal(r.body, `${key} is in Review. The agent checks it next: run the task's command from Hamsi again in a new session.\n`);
    r = await mert.get(`/api/tasks/${key}`);
    assert.equal(r.body.task.status, 'review');
    assert.match(r.body.task.report, /Added coupons\./);
    // Sent twice, or with a verdict: the work's key does not pass the review.
    r = await cc.call('POST', `/api/agent/tasks/${key}/report`, 'Fine.\nVERDICT: PASS', as(taskKey));
    assert.equal(r.status, 409);
    assert.equal(r.body, `Hamsi: Nothing more to send: this command's step of ${key} is over. ${key} is in Review. The agent checks it next: run the task's command from Hamsi again in a new session.\n`);
    assert.equal((await mert.get(`/api/tasks/${key}`)).body.task.status, 'review');

    // The review agent's command has a key of its own: its verdict moves the task to Ayşe's test.
    r = await mert.get(`/api/tasks/${key}/run`);
    assert.deepEqual([r.body.stage, r.body.reports], ['review', true]);
    assert.match(r.body.prompt, /VERDICT: PASS moves .* on, VERDICT: CHANGES sends it back to the work\./);
    const reviewKey = /Authorization: Bearer (htk_[0-9a-z_]+)"/.exec(r.body.prompt)?.[1];
    assert.match(reviewKey, /^htk_[0-9a-z]+_[0-9a-z]+_review_/);
    r = await cc.call('POST', `/api/agent/tasks/${key}/report`, 'Looks right.', as(reviewKey));
    assert.equal(r.status, 400);
    r = await cc.call('POST', `/api/agent/tasks/${key}/report`, 'Looks right.\nVERDICT: PASS', as(reviewKey));
    assert.equal(r.body, `${key} is in Test. Ayşe checks it in Hamsi.\n`);

    // Ayşe tests herself: her agent only advises, so her prompt has no key and sends nothing.
    r = await ayse.get(`/api/tasks/${key}/run`);
    assert.deepEqual([r.body.stage, r.body.reports], ['test', false]);
    assert.doesNotMatch(r.body.prompt, /htk_|curl/);
    // A key for someone the task is not waiting for changes nothing.
    const ayseKey = server.app.auth.taskKey(Number(key.split('-')[1]), ayseUser.user.id, 'test');
    assert.equal((await cc.call('POST', `/api/agent/tasks/${key}/report`, 'VERDICT: PASS', as(ayseKey))).status, 409);
    assert.equal((await mert.get(`/api/tasks/${key}`)).body.task.status, 'test');
  } finally {
    await server.close();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("HTTP API: the team's agents shape the prompts, and memory notes land in the code folder's docs", async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'hamsi-api-'));
  // A code folder with its own docs, and two agents in docs/agents.
  const code = path.join(dir, 'shop');
  fs.mkdirSync(path.join(code, 'docs', 'agents'), { recursive: true });
  fs.writeFileSync(path.join(code, 'docs', 'agents', 'backend.md'), '---\nname: backend-developer\ndescription: Builds the API\nmodel: sonnet\n---\n\n# Backend Developer\n\nYou build the API.\n\n## Style\n\n- Small commits.\n');
  fs.writeFileSync(path.join(code, 'docs', 'agents', 'reviewer.md'), '---\nname: code-reviewer\ndescription: Reviews strictly\n---\nYou review strictly.\n');
  const server = await startServer({ dataDir: path.join(dir, 'data'), port: 0, host: '127.0.0.1', baseUrl: '', trustProxy: false, secureCookies: null, admin: {}, db: await testDb() });
  const base = `http://127.0.0.1:${server.port}`;
  try {
    const admin = client(base);
    await admin.post('/api/setup', { code: server.setupCode, username: 'boss', name: 'Boss', email: 'boss@example.com', password: 'correct horse' });
    await admin.post('/api/users', { username: 'mert', name: 'Mert', email: 'mert@example.com', password: 'mert-pass-1' });
    let r = await admin.post('/api/projects', { name: 'Shop', repo: code });
    assert.equal(r.body.docsDir, path.join(code, 'docs'));
    const mert = client(base);
    await mert.post('/api/login', { login: 'mert', password: 'mert-pass-1' });

    r = await mert.get('/api/projects/shop/agents');
    assert.deepEqual(
      r.body.map((a) => [a.path, a.title, a.model]),
      [
        ['agents/backend.md', 'Backend Developer', 'claude-sonnet-5-5'],
        ['agents/reviewer.md', 'code-reviewer', null],
      ],
    );

    r = await mert.post('/api/tasks', { project: 'shop', title: 'Orders', assignee: 'mert', agent: 'agents/backend.md', reviewer: 'agent:agents/reviewer.md' });
    const key = r.body.key;
    r = await mert.get(`/api/tasks/${key}/run`);
    assert.deepEqual([r.body.agentFile, r.body.agent], [{ path: 'agents/backend.md', title: 'Backend Developer' }, 'claude']);
    assert.match(r.body.prompt, /\n## Agent: Backend Developer\n\nYou build the API\.\n\n### Style\n\n- Small commits\.\n\n## Task\n/);
    assert.doesNotMatch(r.body.prompt, /Notes on earlier tasks/, 'no notes yet');

    // The work's report: Hamsi writes the task's note into the code folder's docs/memory.
    await mert.post(`/api/tasks/${key}/submit`, { report: 'Added orders.' });
    const note = fs.readFileSync(path.join(code, 'docs', 'memory', `${key}.md`), 'utf8');
    assert.match(note, /Stage: Review\./);
    assert.match(note, /## Report\n\nAdded orders\./);

    // The review agent's prompt carries the reviewer agent, and Claude Code lists the task for it.
    const { body: tok } = await mert.post('/api/me/tokens', { label: 'cc' });
    const cc = client(base);
    const bearer = { headers: { Authorization: `Bearer ${tok.token}` }, raw: true };
    r = await cc.get(`/api/agent/tasks/${key}/prompt`, bearer);
    assert.match(r.body, /\n## Agent: code-reviewer\n\nYou review strictly\.\n\n## Your job\n\nReview the work done for /);

    // The next task's work prompt points at the notes, as Claude sees them in the code folder.
    r = await mert.post('/api/tasks', { project: 'shop', title: 'Refunds', assignee: 'mert', agent: 'agents/backend.md' });
    const next = r.body.key;
    r = await cc.get('/api/agent/tasks', bearer);
    assert.match(r.body, new RegExp(`${next}  Refunds  \\[Shop · P2 · To Do · agent: backend\\]`));
    r = await mert.get(`/api/tasks/${next}/run`);
    assert.match(r.body.prompt, /- Notes on earlier tasks are in docs\/memory\/\. Read the ones about the same code\./);

    // An agent file that is gone: the prompt says so, and the app warns.
    fs.rmSync(path.join(code, 'docs', 'agents', 'backend.md'));
    r = await mert.get(`/api/tasks/${next}/run`);
    assert.equal(r.body.agentFile, null);
    assert.match(r.body.prompt, /\(The agent "docs\/agents\/backend\.md" was picked for this task but no longer exists\.\)/);
    assert.ok(r.body.size.missing.includes('agents/backend.md'));
    assert.equal((await mert.patch(`/api/tasks/${next}`, { agent: 'agents/backend.md' })).status, 400);
    assert.equal((await mert.patch(`/api/tasks/${next}`, { agent: null })).body.task.agent, null);
  } finally {
    await server.close();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('HTTP API: the docs architecture: folders, profiles as agents, HTML pages in a sandbox, a summary in memory', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'hamsi-api-'));
  const code = path.join(dir, 'acme');
  const put = (rel, text) => {
    fs.mkdirSync(path.dirname(path.join(code, 'docs', rel)), { recursive: true });
    fs.writeFileSync(path.join(code, 'docs', rel), text);
  };
  put('README.md', '# Docs\n\nThe [mock-up](ai/design/mock.html).\n');
  put('01-overview.md', '# Overview\n');
  put('dq-check/summary.md', '# DQ Check\n\nRules that check data.\n');
  put('dq-check/details.md', '# DQ Check details\n');
  put('dq-check/manual.md', '# Manual rules\n\nCOMPARE_TO is required.\n');
  put('dq-check/templates/README.md', '# Templates\n');
  put('components/apps-bff.md', '# BFF\n');
  put('components/apps-web.md', '# Web\n');
  put('components/intake.md', '# Intake\n');
  put('ai/design/mock.html', '<!doctype html><title>Mock</title><p>Mock-up</p>');
  put('_archive/old.md', '# Old guide\n');
  put('agents/developer.md', '---\nname: developer\ndescription: Builds it\n---\n# Developer\n\nYou build it.\n');
  put('agents/README.md', '# Agents\n');
  put('profiles/dq-manual-agent.md', '# Profile: DQ Manual Agent\n\n**Handle:** `@dq_manual_agent`\n**Scope:** DQ Check → Manual SQL rules\n\nYou design the shape of the result.\n');
  const server = await startServer({ dataDir: path.join(dir, 'data'), port: 0, host: '127.0.0.1', baseUrl: '', trustProxy: false, secureCookies: null, admin: {}, db: await testDb() });
  const base = `http://127.0.0.1:${server.port}`;
  try {
    const admin = client(base);
    await admin.post('/api/setup', { code: server.setupCode, username: 'boss', name: 'Boss', email: 'boss@example.com', password: 'correct horse' });
    let r = await admin.post('/api/projects', { name: 'Acme', repo: code });
    const slug = r.body.slug;

    // The whole docs folder: README, then the folders (set-aside ones last), then the pages; HTML pages too.
    r = await admin.get(`/api/projects/${slug}/docs`);
    assert.deepEqual(r.body.map((n) => n.name).slice(0, 7), ['README.md', 'agents', 'ai', 'components', 'dq-check', 'profiles', '01-overview.md']);
    assert.ok(r.body.slice(7).every((n) => n.name === '_archive' || n.name === 'archive'));
    const { size, ...page } = r.body.find((n) => n.name === 'ai').children[0].children[0];
    assert.deepEqual(page, { type: 'file', name: 'mock.html', path: 'ai/design/mock.html', asset: false, html: true });
    assert.ok(size > 0);

    // The folders a task can be about: Hamsi's own and set-aside ones are left out.
    r = await admin.get(`/api/projects/${slug}/folders`);
    assert.deepEqual(
      r.body.map((f) => [f.path, f.pages, f.entry]),
      [
        ['ai', 1, []],
        ['ai/design', 1, ['ai/design/mock.html']],
        ['components', 3, []],
        ['dq-check', 4, ['dq-check/summary.md', 'dq-check/details.md']],
        ['dq-check/templates', 1, ['dq-check/templates/README.md']],
      ],
    );

    // Agents: agents/ first, then the role profiles; a README is not an agent.
    r = await admin.get(`/api/projects/${slug}/agents`);
    assert.deepEqual(
      r.body.map((a) => [a.path, a.title, a.description, a.group]),
      [
        ['agents/developer.md', 'Developer', 'Builds it', 'agents'],
        ['profiles/dq-manual-agent.md', 'DQ Manual Agent', 'DQ Check → Manual SQL rules', 'profiles'],
      ],
    );

    // An HTML page is served in a sandbox of its own, to a signed-in person only; nothing else goes that way.
    r = await admin.get(`/api/projects/${slug}/page?path=ai/design/mock.html`, { raw: true });
    assert.equal(r.status, 200);
    assert.match(r.headers.get('content-type'), /^text\/html/);
    assert.match(r.headers.get('content-security-policy'), /^sandbox allow-scripts allow-popups; default-src 'none'/);
    assert.match(r.body, /Mock-up/);
    assert.equal((await admin.get(`/api/projects/${slug}/page?path=dq-check/manual.md`, { raw: true })).status, 404);
    assert.equal((await admin.get(`/api/projects/${slug}/page?path=../../data/hamsi.html`, { raw: true })).status, 404);
    assert.equal((await client(base).get(`/api/projects/${slug}/page?path=ai/design/mock.html`, { raw: true })).status, 401);

    // A task in dq-check/, done by a profile: the brief names the folder and brings its first pages.
    assert.equal((await admin.post('/api/tasks', { project: slug, title: 'X', area: 'agents' })).status, 400);
    r = await admin.post('/api/tasks', { project: slug, title: 'Keep COMPARE_TO', area: 'dq-check/', agent: 'profiles/dq-manual-agent.md', docs: ['dq-check/manual.md'] });
    assert.deepEqual([r.body.area, r.body.agent], ['dq-check', 'profiles/dq-manual-agent.md']);
    const key = r.body.key;
    r = await admin.get(`/api/tasks/${key}/run`);
    assert.match(r.body.prompt, / · Docs folder: docs\/dq-check\/\n/);
    assert.match(r.body.prompt, /\n## Agent: DQ Manual Agent\n\n\*\*Handle:\*\* `@dq_manual_agent`/);
    assert.match(r.body.prompt, /- This task's part of the docs is docs\/dq-check\/\. Look there first when you need more\./);
    assert.match(r.body.prompt, /Start your report with "## Summary"/);
    for (const doc of ['dq-check/manual.md', 'dq-check/summary.md', 'dq-check/details.md']) assert.ok(r.body.prompt.includes(doc), doc);
    assert.ok(r.body.prompt.indexOf('dq-check/manual.md') < r.body.prompt.indexOf('dq-check/summary.md'), "the task's own docs first");

    // The report's summary opens the memory note, and is not said twice.
    await admin.post(`/api/tasks/${key}/submit`, { report: '## Summary\nCOMPARE_TO stays when a fail-list rule is saved again.\n\n## What changed\n- The editor keeps the stored value.' });
    const note = fs.readFileSync(path.join(code, 'docs', 'memory', `${key}.md`), 'utf8');
    assert.match(note, /\n## Summary\n\nCOMPARE_TO stays when a fail-list rule is saved again\.\n\n\| Field/);
    assert.match(note, /\| Agent +\| DQ Manual Agent \(profiles\/dq-manual-agent\.md\) +\|/);
    assert.match(note, /\| Docs folder +\| dq-check\/ +\|/);
    assert.match(note, /## Report\n\n#### What changed\n- The editor keeps the stored value\./);
    assert.doesNotMatch(note, /#### Summary/);
  } finally {
    await server.close();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('first run without a database: the setup screen connects PostgreSQL, saves .env and brings old data over', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'hamsi-setup-'));
  const envFile = path.join(dir, 'config', '.env');
  const asked = [];
  // Instead of a PostgreSQL server: the test database, and the URL the screen built.
  const openDatabase = async (url) => {
    asked.push(url);
    if (url.includes('@nowhere:')) throw Object.assign(new Error('connect ECONNREFUSED'), { code: 'ECONNREFUSED' });
    return testDb();
  };
  oldSqlite(dir);
  const server = await startServer({ dataDir: dir, port: 0, host: '127.0.0.1', baseUrl: '', trustProxy: false, secureCookies: null, admin: {}, envFile, openDatabase });
  const base = `http://127.0.0.1:${server.port}`;
  try {
    assert.match(server.setupCode, /^[0-9A-F]{4}-[0-9A-F]{4}$/);
    assert.equal(server.app, null);
    const web = client(base);
    let r = await web.get('/api/session');
    assert.equal(r.body.databaseRequired, true);
    assert.equal(r.body.setupRequired, true);
    assert.equal((await web.get('/api/tasks')).status, 503, 'nothing else works yet');
    assert.match((await web.get('/', { raw: true })).body, /<div id="app">/, 'the app itself loads');

    const form = { code: server.setupCode, host: 'db.local', port: '5432', database: 'hamsi', user: 'hamsi', password: 'p@ss#1' };
    assert.equal((await web.post('/api/setup/database', { ...form, code: 'WRONG-CODE' })).status, 403);
    assert.equal((await web.call('POST', '/api/setup/database', form, { headers: { 'X-Hamsi': '' } })).status, 403, 'CSRF rules apply here too');
    r = await web.post('/api/setup/database', { ...form, host: 'db.local/evil' });
    assert.equal(r.status, 400);
    assert.match(r.body.error, /server name or IP address/);
    r = await web.post('/api/setup/database', { ...form, host: 'nowhere' }, { headers: { 'Accept-Language': 'tr' } });
    assert.equal(r.status, 400);
    assert.match(r.body.error, /nowhere:5432 adresinden yanıt gelmedi/);
    assert.ok(!fs.existsSync(envFile), 'nothing is saved until the connection works');

    r = await web.post('/api/setup/database', form);
    assert.equal(r.status, 200, JSON.stringify(r.body));
    assert.deepEqual(r.body.imported, { users: 2, projects: 1, tasks: 2 });
    assert.equal(r.body.setupRequired, false, 'the imported admin finishes the setup');
    assert.equal(asked.at(-1), 'postgres://hamsi:p%40ss%231@db.local:5432/hamsi');
    assert.match(fs.readFileSync(envFile, 'utf8'), /^DATABASE_URL="postgres:\/\/hamsi:p%40ss%231@db\.local:5432\/hamsi"$/m);
    assert.ok(fs.existsSync(path.join(dir, 'hamsi.db.imported')));
    assert.equal((await web.post('/api/setup/database', form)).status, 409);

    // The app is up: the old account signs in with its old password.
    r = await web.get('/api/session');
    assert.equal(r.body.setupRequired, false);
    assert.equal(r.body.databaseRequired, undefined);
    r = await web.post('/api/login', { login: 'ali', password: 'old-password' });
    assert.equal(r.status, 200, JSON.stringify(r.body));
    r = await web.get('/api/tasks?archived=all');
    assert.deepEqual(r.body.map((t) => t.key), ['ACM-0004', 'ACM-0005']);
  } finally {
    await server.close();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('first run without old data: connect the database, then create the admin with the same code', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'hamsi-setup-'));
  const envFile = path.join(dir, '.env');
  const server = await startServer({ dataDir: dir, port: 0, host: '127.0.0.1', baseUrl: '', trustProxy: false, secureCookies: null, admin: {}, envFile, openDatabase: () => testDb() });
  const base = `http://127.0.0.1:${server.port}`;
  try {
    const web = client(base);
    let r = await web.post('/api/setup/database', { code: server.setupCode, host: 'localhost', database: 'hamsi', user: 'postgres', ssl: true });
    assert.equal(r.status, 200, JSON.stringify(r.body));
    assert.equal(r.body.imported, null);
    assert.equal(r.body.setupRequired, true);
    assert.match(fs.readFileSync(envFile, 'utf8'), /DATABASE_URL="postgres:\/\/postgres@localhost:5432\/hamsi\?uselibpqcompat=true&sslmode=require"/);
    r = await web.get('/api/session');
    assert.equal(r.body.setupRequired, true);
    r = await web.post('/api/setup', { code: server.setupCode, username: 'boss', name: 'Boss', email: 'boss@example.com', password: 'correct horse' });
    assert.equal(r.status, 200, JSON.stringify(r.body));
    assert.equal(r.body.user.role, 'admin');
    assert.ok(!fs.existsSync(path.join(dir, 'setup-code.txt')), 'the code is used up');
  } finally {
    await server.close();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
