// Moving Hamsi's data in and out of PostgreSQL: the one-time import of the
// SQLite database that Hamsi kept before (<data>/hamsi.db), and the copy that
// `hamsi backup` writes and `hamsi restore` reads back.

import fs from 'node:fs';
import path from 'node:path';
import { now } from './db.js';
import { httpError } from './lib/http.js';
import { localStamp } from './lib/time.js';

// Every table and its columns, in the order rows go in (people before their tasks).
const COLUMNS = {
  users: ['id', 'username', 'name', 'email', 'role', 'password_hash', 'active', 'notify', 'shell', 'language', 'created_at', 'last_login_at'],
  projects: ['id', 'slug', 'name', 'description', 'repo', 'default_model', 'docs_dir', 'flow', 'created_at'],
  tasks: ['id', 'project_id', 'title', 'description', 'acceptance', 'area', 'priority', 'status', 'assignee_id', 'model', 'due_date', 'docs', 'report', 'review_note', 'checks', 'created_by', 'created_at', 'updated_at', 'started_at', 'submitted_at', 'approved_at', 'approved_by', 'archived_at', 'archive_path', 'reviewer_id', 'review_agent', 'tester_id', 'test_agent', 'deploy', 'test_note', 'deploy_note', 'feedback', 'agent_passed', 'agent_file', 'review_agent_file', 'test_agent_file', 'type', 'design', 'design_ready', 'design_html', 'design_note', 'design_approved_at', 'design_approved_by', 'lab_test', 'agent_rounds', 'run_requested_by', 'run_requested_at', 'skill', 'review_skill', 'test_skill', 'cli', 'run_auto_by'],
  events: ['id', 'task_id', 'project_id', 'user_id', 'type', 'data', 'created_at'],
  runs: ['id', 'task_id', 'project_id', 'user_id', 'stage', 'agent_file', 'model', 'host', 'via', 'outcome', 'started_at', 'finished_at', 'seconds', 'turns', 'cost_usd', 'skill', 'effort'],
  settings: ['key', 'value'],
  api_tokens: ['id', 'user_id', 'token_hash', 'prefix', 'label', 'created_at', 'last_used_at'],
  sessions: ['token_hash', 'user_id', 'created_at', 'expires_at'],
  one_time_tokens: ['token_hash', 'user_id', 'purpose', 'expires_at'],
  mail_log: ['id', 'to_addr', 'subject', 'status', 'error', 'created_at'],
};
const TABLES = Object.keys(COLUMNS);
const NUMBERED = ['users', 'projects', 'tasks', 'events', 'runs', 'api_tokens', 'mail_log'];
const BOOLEAN = new Set(['active', 'notify', 'review_agent', 'test_agent', 'deploy', 'agent_passed', 'design', 'design_ready']);
const TIME = /(_at|^due_date)$/;
// Columns older Hamsi versions did not have yet.
const ADDED = {
  docs_dir: '',
  language: 'auto',
  flow: '{}',
  test_note: '',
  deploy_note: '',
  feedback: '',
  agent_file: '',
  review_agent_file: '',
  test_agent_file: '',
  type: '',
  design_html: '',
  design_note: '',
  lab_test: '',
  agent_rounds: 0,
  skill: '',
  review_skill: '',
  test_skill: '',
  cli: '',
  effort: '',
};

function value(column, v) {
  if (BOOLEAN.has(column)) return v === true || v === 1 || v === '1' || v === 't' || v === 'true';
  if (v === undefined) return column in ADDED ? ADDED[column] : null;
  if (TIME.test(column) && v === '') return null;
  return v;
}

/** Nothing in it yet: no people, projects or tasks. */
export async function isEmpty(db) {
  const r = await db.get('SELECT (SELECT COUNT(*) FROM users) + (SELECT COUNT(*) FROM projects) + (SELECT COUNT(*) FROM tasks) AS n');
  return r.n === 0;
}

/** Every row of every table, read at one moment. */
export function exportData(db) {
  return db.tx(async () => {
    await db.query('SET TRANSACTION ISOLATION LEVEL REPEATABLE READ, READ ONLY');
    const tables = {};
    for (const t of TABLES) tables[t] = await db.all(`SELECT ${COLUMNS[t].join(', ')} FROM ${t} ORDER BY ${COLUMNS[t][0]}`);
    return { hamsi: 1, exportedAt: now(), tables };
  });
}

/** Put rows into an empty database, keeping their ids. Returns how many went into each table. */
export function loadData(db, tables) {
  return db.tx(async () => {
    if (!(await isEmpty(db))) throw httpError(409, 'db.notEmptyRestore');
    const counts = {};
    for (const t of TABLES) {
      const cols = COLUMNS[t];
      const rows = tables[t] ?? [];
      // A few hundred rows per statement: quick, and well under PostgreSQL's parameter limit.
      for (let i = 0; i < rows.length; i += 200) {
        const chunk = rows.slice(i, i + 200);
        const marks = chunk.map(() => `(${cols.map(() => '?').join(', ')})`).join(', ');
        await db.run(`INSERT INTO ${t} (${cols.join(', ')}) VALUES ${marks}`, ...chunk.flatMap((r) => cols.map((c) => value(c, r[c]))));
      }
      counts[t] = rows.length;
    }
    // From a Hamsi without Test and Deploy: a task sent back from Review keeps the reviewer's words as its feedback.
    const tasks = tables.tasks ?? [];
    if (tasks.length && !tasks.some((r) => 'feedback' in r)) {
      await db.run("UPDATE tasks SET feedback = review_note WHERE status IN ('todo', 'in_progress') AND archived_at IS NULL AND review_note <> ''");
    }
    // New rows continue after the highest number in use. A task number is never
    // reused, not even one whose task was deleted but still has history.
    for (const t of NUMBERED) {
      const highest = t === 'tasks' ? 'GREATEST((SELECT MAX(id) FROM tasks), (SELECT MAX(task_id) FROM events))' : `(SELECT MAX(id) FROM ${t})`;
      await db.query(`SELECT setval(pg_get_serial_sequence('${t}', 'id'), COALESCE(${highest}, 0) + 1, false)`);
    }
    return counts;
  });
}

/** The tables of an SQLite database from an older Hamsi, and its schema version. */
export async function readSqlite(file) {
  const { DatabaseSync } = await import('node:sqlite');
  const src = new DatabaseSync(file);
  try {
    const version = src.prepare('PRAGMA user_version').get().user_version;
    const tables = {};
    for (const t of TABLES) {
      const have = new Set(src.prepare(`PRAGMA table_info(${t})`).all().map((c) => c.name));
      const cols = COLUMNS[t].filter((c) => have.has(c));
      tables[t] = cols.length ? src.prepare(`SELECT ${cols.join(', ')} FROM ${t}`).all().map((r) => ({ ...r })) : [];
    }
    return { version, tables };
  } finally {
    // Closing the last connection folds the write-ahead log back into hamsi.db.
    src.close();
  }
}

/**
 * First start on PostgreSQL with the SQLite data of an older Hamsi next to it:
 * bring everything over once (people, passwords, tokens, tasks, history,
 * settings), then rename hamsi.db to hamsi.db.imported. Null when there is
 * nothing to import or the database already has data.
 */
export async function importOldData(app) {
  const file = path.join(app.dataDir, 'hamsi.db');
  if (!fs.existsSync(file) || !(await isEmpty(app.db))) return null;
  const { version, tables } = await readSqlite(file);
  const counts = await loadData(app.db, tables);
  // Projects from before docs folders could live in the code folder.
  if (version === 1) await app.projects.adoptCodeDocs();
  await app.settings.load(true);
  try {
    for (const ext of ['', '-wal', '-shm']) if (fs.existsSync(file + ext)) fs.renameSync(file + ext, path.join(app.dataDir, `hamsi.db.imported${ext}`));
  } catch (err) {
    // Another program (DBeaver?) has it open. The data is in PostgreSQL either way.
    console.error(`  ! Imported ${file}, but could not rename it: ${err.message}`);
  }
  return { users: counts.users, projects: counts.projects, tasks: counts.tasks, file };
}

// ------------------------------------------------------------------ backup and restore

/**
 * A copy of everything Hamsi keeps: the database as JSON (read at one moment,
 * safe while Hamsi runs), the projects' docs and the key that decrypts the SMTP
 * password. Returns the folder it made.
 */
export async function writeBackup(app, parent = '.') {
  const stamp = localStamp(new Date().toISOString()).replace(/[-:]/g, '').replace(' ', '-');
  const dest = path.resolve(String(parent), `hamsi-backup-${stamp}`);
  if (fs.existsSync(dest)) throw new Error(`${dest} already exists.`);
  fs.mkdirSync(dest, { recursive: true });
  const data = await exportData(app.db);
  fs.writeFileSync(path.join(dest, 'database.json'), JSON.stringify(data));
  for (const name of ['projects', 'secret.key']) {
    const from = path.join(app.dataDir, name);
    if (fs.existsSync(from)) fs.cpSync(from, path.join(dest, name), { recursive: true });
  }
  return dest;
}

/** Load a backup into an empty database; docs and the key go to the data folder when it has none. */
export async function restoreBackup(app, folder) {
  const file = path.join(path.resolve(String(folder)), 'database.json');
  if (!fs.existsSync(file)) throw new Error(`There is no database.json in ${folder}.`);
  const data = JSON.parse(fs.readFileSync(file, 'utf8'));
  if (data?.hamsi !== 1 || typeof data.tables !== 'object') throw new Error(`${file} is not a Hamsi backup.`);
  const counts = await loadData(app.db, data.tables);
  const copied = [];
  for (const name of ['projects', 'secret.key']) {
    const from = path.join(path.dirname(file), name);
    const to = path.join(app.dataDir, name);
    const empty = !fs.existsSync(to) || (fs.statSync(to).isDirectory() && !fs.readdirSync(to).length);
    if (fs.existsSync(from) && empty) {
      fs.cpSync(from, to, { recursive: true });
      copied.push(name);
    }
  }
  await app.settings.load(true);
  return { counts, copied };
}
