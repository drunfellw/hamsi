import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { App } from '../src/app.js';
import { testDb } from './helpers.js';
import { STRINGS as SERVER, t as serverT } from '../src/i18n.js';
import { STRINGS as CLIENT, t, tm, setLanguage, modelHint, upper } from '../web/js/i18n.js';

const root = path.resolve(import.meta.dirname, '..');
const forms = (v) => (Array.isArray(v) ? v : [v]);
const placeholders = (s) => [...new Set([...s.matchAll(/\{(\w+)\}/g)].map((m) => m[1]))].sort();
const tagNames = (s) => [...new Set([...s.matchAll(/<\/?(\w+)>/g)].map((m) => m[1]).filter((n) => n !== 'br'))].sort();

function checkTable(name, table) {
  for (const [key, entry] of Object.entries(table)) {
    assert.ok(entry.en && entry.tr, `${name} "${key}" needs both en and tr`);
    const texts = [...forms(entry.en), ...forms(entry.tr)];
    for (const text of texts) {
      assert.equal(typeof text, 'string', `${name} "${key}"`);
      assert.deepEqual(placeholders(text), placeholders(texts[0]), `${name} "${key}": every text has the same {placeholders}: ${text}`);
      assert.deepEqual(tagNames(text), tagNames(texts[0]), `${name} "${key}": every text has the same tags: ${text}`);
      const opened = [...text.matchAll(/<(\w+)>/g)].filter((m) => m[1] !== 'br').length;
      assert.equal(opened, [...text.matchAll(/<\/\w+>/g)].length, `${name} "${key}": tags are closed: ${text}`);
    }
  }
}

/** Every literal key the code asks for, so a typo shows up here and not on screen. */
function keysUsed(dir, patterns) {
  const out = [];
  const walk = (d) => {
    for (const e of fs.readdirSync(d, { withFileTypes: true })) {
      const p = path.join(d, e.name);
      if (e.isDirectory()) e.name !== 'vendor' && walk(p);
      else if (e.name.endsWith('.js') && e.name !== 'i18n.js') {
        const src = fs.readFileSync(p, 'utf8');
        for (const re of patterns) for (const m of src.matchAll(re)) out.push([path.relative(root, p), m[1]]);
      }
    }
  };
  walk(dir);
  return out;
}

test('both string tables have English and Turkish with the same placeholders and tags', () => {
  checkTable('src/i18n.js', SERVER);
  checkTable('web/js/i18n.js', CLIENT);
});

test('every key the code uses is in its table', () => {
  const server = keysUsed(path.join(root, 'src'), [/httpError\(\s*\d+,\s*'([a-z]+\.[\w.]+)'/g, /\bt\(\s*\w+,\s*'([^']+)'/g, /new SmtpError\('([a-z]+\.[\w.]+)'/g, /\bsay\('([^']+)'/g]);
  assert.ok(server.length > 50, `found ${server.length} server keys`);
  for (const [file, key] of server) assert.ok(SERVER[key], `${file} uses "${key}", which src/i18n.js does not have`);
  const client = keysUsed(path.join(root, 'web', 'js'), [/\btm?\(\s*'([^']+)'/g]);
  assert.ok(client.length > 100, `found ${client.length} client keys`);
  for (const [file, key] of client) assert.ok(CLIENT[key], `${file} uses "${key}", which web/js/i18n.js does not have`);
});

test('texts fill in placeholders, pick plural forms and keep values as plain text', () => {
  try {
    setLanguage('tr');
    assert.equal(t('count.tasks', { n: 3 }), '3 görev');
    assert.equal(t('store.created', { key: 'TASK-0007' }), 'TASK-0007 oluşturuldu');
    assert.equal(modelHint('Small, well-defined edits'), 'Küçük ve net tanımlı değişiklikler');
    assert.equal(modelHint('Our own hint'), 'Our own hint');
    assert.equal(upper('dil seçimi'), 'DİL SEÇİMİ');
    // A name that looks like markup stays text; the <bm> in the sentence becomes an element.
    const parts = tm('welcome.lede', { name: '<b>Ayşe</b>', username: 'ayse' });
    assert.ok(parts.includes('<b>Ayşe</b>'));
    assert.equal(parts.filter((p) => typeof p === 'object').length, 1);
    setLanguage('en');
    assert.equal(t('count.tasks', { n: 1 }), '1 task');
    assert.equal(t('count.tasks', { n: 2 }), '2 tasks');
    assert.equal(serverT('tr', 'auth.tooMany', { n: 5 }), 'Çok fazla deneme yapıldı. 5 dakika sonra yeniden deneyin.');
    assert.equal(serverT('en', 'auth.tooMany', { n: 1 }), 'Too many attempts. Try again in 1 minute.');
    assert.equal(serverT('tr', 'A plain sentence passes through.'), 'A plain sentence passes through.');
  } finally {
    setLanguage('en');
  }
});

test("emails are in their reader's language: their own choice, else the site's", async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'hamsi-i18n-'));
  const app = await App.open({ dataDir: dir, port: 0, baseUrl: 'https://hamsi.test', db: await testDb() });
  try {
    const sent = [];
    app.mail.send = (to, subject, content) => sent.push({ to: to.email, subject, html: content.html });
    const boss = await app.users.create({ username: 'boss', name: 'Big Boss', email: 'boss@example.com', password: 'correct horse', role: 'admin' });
    const ayse = await app.users.create({ username: 'ayse', name: 'Ayşe Yılmaz', email: 'ayse@example.com', password: 'ayse-password' });
    const mert = await app.users.create({ username: 'mert', name: 'Mert Kaya', email: 'mert@example.com', password: 'mert-password' });
    await app.users.update(ayse.id, { language: 'tr' });
    const project = await app.projects.create({ name: 'Acme Shop' });
    await app.tasks.create({ project: project.id, title: 'Giriş formu', assignee: ayse.id, priority: 'P1' }, boss);
    await app.tasks.create({ project: project.id, title: 'Login form', assignee: mert.id }, boss);
    assert.equal(sent[0].subject, '[Hamsi] TASK-0001 size atandı: Giriş formu');
    assert.match(sent[0].html, /<html lang="tr">/);
    assert.match(sent[0].html, />Öncelik</, 'labels are in Turkish');
    assert.equal(sent[1].subject, '[Hamsi] TASK-0002 assigned to you: Login form');
    // People who did not pick a language get the site's.
    await app.settings.set({ 'site.language': 'tr' });
    await app.tasks.create({ project: project.id, title: 'Rapor', assignee: mert.id }, boss);
    assert.equal(sent[2].subject, '[Hamsi] TASK-0003 size atandı: Rapor');
  } finally {
    await app.close();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
