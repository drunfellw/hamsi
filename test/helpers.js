// Test databases: real PostgreSQL in WebAssembly (PGlite), so the tests need no
// server. One database gets the schema once; each test gets its own copy.

import path from 'node:path';
import { after } from 'node:test';
import { DatabaseSync } from 'node:sqlite';
import { PGlite } from '@electric-sql/pglite';
import { fromPGlite, migrate } from '../src/db.js';
import { hashPassword } from '../src/auth.js';

let template = null;

/** A fresh Hamsi database with the schema and nothing else. */
export async function testDb() {
  template ??= (async () => {
    const pg = new PGlite();
    await pg.waitReady;
    await migrate(fromPGlite(pg));
    return pg;
  })();
  return fromPGlite(await (await template).clone());
}

// The template keeps the process alive until it is closed.
after(async () => {
  if (template) await (await template).close();
});

// The schema older Hamsi versions kept in SQLite (user_version 3).
const OLD_SQLITE = `
  CREATE TABLE users (id INTEGER PRIMARY KEY, username TEXT NOT NULL UNIQUE COLLATE NOCASE, name TEXT NOT NULL, email TEXT NOT NULL,
    role TEXT NOT NULL DEFAULT 'member', password_hash TEXT, active INTEGER NOT NULL DEFAULT 1, notify INTEGER NOT NULL DEFAULT 1,
    shell TEXT NOT NULL DEFAULT 'auto', created_at TEXT NOT NULL, last_login_at TEXT, language TEXT NOT NULL DEFAULT 'auto');
  CREATE TABLE sessions (token_hash TEXT PRIMARY KEY, user_id INTEGER NOT NULL, created_at TEXT NOT NULL, expires_at TEXT NOT NULL);
  CREATE TABLE api_tokens (id INTEGER PRIMARY KEY, user_id INTEGER NOT NULL, token_hash TEXT NOT NULL UNIQUE, prefix TEXT NOT NULL,
    label TEXT NOT NULL DEFAULT '', created_at TEXT NOT NULL, last_used_at TEXT);
  CREATE TABLE one_time_tokens (token_hash TEXT PRIMARY KEY, user_id INTEGER NOT NULL, purpose TEXT NOT NULL, expires_at TEXT NOT NULL);
  CREATE TABLE projects (id INTEGER PRIMARY KEY, slug TEXT NOT NULL UNIQUE, name TEXT NOT NULL, description TEXT NOT NULL DEFAULT '',
    repo TEXT NOT NULL DEFAULT '', default_model TEXT NOT NULL DEFAULT '', created_at TEXT NOT NULL, docs_dir TEXT NOT NULL DEFAULT '');
  CREATE TABLE tasks (id INTEGER PRIMARY KEY, project_id INTEGER NOT NULL, title TEXT NOT NULL, description TEXT NOT NULL DEFAULT '',
    acceptance TEXT NOT NULL DEFAULT '', area TEXT NOT NULL DEFAULT '', priority TEXT NOT NULL DEFAULT 'P2', status TEXT NOT NULL DEFAULT 'todo',
    assignee_id INTEGER, model TEXT NOT NULL DEFAULT '', due_date TEXT, docs TEXT NOT NULL DEFAULT '[]', report TEXT NOT NULL DEFAULT '',
    review_note TEXT NOT NULL DEFAULT '', checks TEXT NOT NULL DEFAULT '[]', created_by INTEGER, created_at TEXT NOT NULL, updated_at TEXT NOT NULL,
    started_at TEXT, submitted_at TEXT, approved_at TEXT, approved_by INTEGER, archived_at TEXT, archive_path TEXT);
  CREATE TABLE events (id INTEGER PRIMARY KEY, task_id INTEGER, project_id INTEGER, user_id INTEGER, type TEXT NOT NULL, data TEXT NOT NULL DEFAULT '{}', created_at TEXT NOT NULL);
  CREATE TABLE settings (key TEXT PRIMARY KEY, value TEXT NOT NULL);
  CREATE TABLE mail_log (id INTEGER PRIMARY KEY, to_addr TEXT NOT NULL, subject TEXT NOT NULL, status TEXT NOT NULL, error TEXT, created_at TEXT NOT NULL);
  PRAGMA user_version = 3;
`;

/** An older Hamsi's hamsi.db: one admin, one member with a Claude Code token, a project, tasks and history. */
export function oldSqlite(dir) {
  const db = new DatabaseSync(path.join(dir, 'hamsi.db'));
  db.exec('PRAGMA journal_mode = WAL;');
  db.exec(OLD_SQLITE);
  const at = '2026-10-27T21:20:16.925Z';
  db.prepare('INSERT INTO users (id, username, name, email, role, password_hash, active, notify, created_at, language) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)').run(1, 'ali', 'Ali', 'ali@example.com', 'admin', hashPassword('old-password'), 1, 1, at, 'tr');
  db.prepare('INSERT INTO users (id, username, name, email, role, password_hash, active, notify, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)').run(2, 'mert', 'Mert', 'mert@example.com', 'member', null, 0, 0, at);
  db.prepare('INSERT INTO api_tokens (id, user_id, token_hash, prefix, label, created_at) VALUES (?, ?, ?, ?, ?, ?)').run(1, 1, 'f'.repeat(64), 'kol_abcdef', 'laptop', at);
  db.prepare('INSERT INTO projects (id, slug, name, created_at) VALUES (?, ?, ?, ?)').run(1, 'acme', 'Acme', at);
  db.prepare("INSERT INTO tasks (id, project_id, title, status, assignee_id, due_date, created_by, created_at, updated_at) VALUES (?, ?, ?, 'todo', ?, ?, ?, ?, ?)").run(4, 1, 'Old task', 1, '', 1, at, at);
  db.prepare("INSERT INTO tasks (id, project_id, title, status, created_at, updated_at, approved_at, archived_at, archive_path) VALUES (?, ?, ?, 'done', ?, ?, ?, ?, ?)").run(5, 1, 'Done task', at, at, at, at, 'archive/2026-10/TASK-0005-done-task.md');
  // TASK-0007 was deleted; its history keeps the number taken.
  db.prepare("INSERT INTO events (task_id, project_id, user_id, type, data, created_at) VALUES (?, ?, ?, 'created', '{}', ?)").run(7, 1, 1, at);
  db.prepare("INSERT INTO events (task_id, project_id, user_id, type, data, created_at) VALUES (?, ?, ?, 'approved', '{\"title\":\"Done task\"}', ?)").run(5, 1, 1, at);
  db.prepare('INSERT INTO settings (key, value) VALUES (?, ?)').run('tasks.prefix', '"ACM"');
  db.close();
}
