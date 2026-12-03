// First run: the setup code that proves you can see the server's terminal,
// the PostgreSQL connection the setup screen asks for, and the .env file it
// writes so the next start finds the database on its own.

import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { httpError } from './lib/http.js';

// ------------------------------------------------------------------ setup code

export const setupCodeFile = (dataDir) => path.join(dataDir, 'setup-code.txt');

/** The setup code: made once, kept in <data>/setup-code.txt until an admin exists. */
export function setupCode(dataDir) {
  const file = setupCodeFile(dataDir);
  try {
    const code = fs.readFileSync(file, 'utf8').trim();
    if (code) return code;
  } catch {
    /* make one below */
  }
  const code = crypto.randomBytes(4).toString('hex').toUpperCase().replace(/(.{4})(.{4})/, '$1-$2');
  fs.mkdirSync(dataDir, { recursive: true });
  fs.writeFileSync(file, code + '\n', { mode: 0o600 });
  return code;
}

/** Forgiving about case, spaces, the dash and look-alikes (O for 0, I or L for 1). */
export function checkSetupCode(dataDir, code) {
  const norm = (s) => String(s ?? '').toUpperCase().replace(/O/g, '0').replace(/[IL]/g, '1').replace(/[^0-9A-Z]/g, '');
  try {
    const expected = norm(fs.readFileSync(setupCodeFile(dataDir), 'utf8'));
    return Boolean(expected) && norm(code) === expected;
  } catch {
    return false;
  }
}

export function clearSetupCode(dataDir) {
  fs.rmSync(setupCodeFile(dataDir), { force: true });
}

// ------------------------------------------------------------------ the database

/** postgres://user:password@host:port/database from the setup form. */
export function databaseUrl({ host, port, database, user, password, ssl, schema } = {}) {
  const h = String(host ?? '').trim();
  if (!/^[A-Za-z0-9._-]{1,253}$/.test(h)) throw httpError(400, 'db.host');
  const p = port === undefined || port === null || port === '' ? 5432 : Number(port);
  if (!Number.isInteger(p) || p < 1 || p > 65535) throw httpError(400, 'db.port');
  const d = String(database ?? '').trim();
  if (!d || d.length > 63) throw httpError(400, 'db.name');
  const u = String(user ?? '').trim();
  if (!u || u.length > 63) throw httpError(400, 'db.user');
  const enc = encodeURIComponent;
  const login = password ? `${enc(u)}:${enc(String(password))}` : enc(u);
  // SSL as psql means it: encrypted, without checking the certificate (internal servers
  // often have their own). For a checked certificate, use sslmode=verify-full in .env.
  const params = ssl ? ['uselibpqcompat=true', 'sslmode=require'] : [];
  // Hamsi's own schema, in a database other apps use too.
  const s = String(schema ?? '').trim();
  if (s) {
    if (!/^[a-z_][a-z0-9_]{0,62}$/.test(s)) throw httpError(400, 'db.schema', { schema: s.slice(0, 63) });
    params.push(`schema=${s}`);
  }
  return `postgres://${login}@${h}:${p}/${enc(d)}${params.length ? `?${params.join('&')}` : ''}`;
}

/** Where a database URL points, without its password: for messages and logs. */
export function describeUrl(url) {
  try {
    const u = new URL(url);
    const schema = u.searchParams.get('schema');
    return `${decodeURIComponent(u.username)}@${u.hostname}:${u.port || 5432}/${decodeURIComponent(u.pathname.slice(1))}${schema ? ` (schema ${schema})` : ''}`;
  } catch {
    return 'PostgreSQL';
  }
}

/** A failed connection, as something the person at the setup screen can act on. */
export function connectionError(err, url) {
  let host = '?';
  let port = 5432;
  let user = '';
  let database = '';
  try {
    const u = new URL(url);
    host = u.hostname;
    port = Number(u.port) || 5432;
    user = decodeURIComponent(u.username);
    database = decodeURIComponent(u.pathname.slice(1));
  } catch {
    /* keep the defaults */
  }
  const address = `${host}:${port}`;
  if (err?.key) return err; // already one of ours (an occupied database, a newer schema)
  switch (err?.code) {
    case 'ECONNREFUSED':
      return httpError(400, 'db.refused', { address });
    case 'ENOTFOUND':
    case 'EAI_AGAIN':
      return httpError(400, 'db.unknownHost', { host });
    case 'ETIMEDOUT':
      return httpError(400, 'db.timeout', { address });
    case '28P01':
      return httpError(400, 'db.password', { user });
    case '28000':
      return httpError(400, 'db.denied', { user, database });
    case '3D000':
      return httpError(400, 'db.noDatabase', { database });
    case '42501':
      return httpError(400, 'db.rights', { user, database });
  }
  const message = String(err?.message ?? err);
  if (/timeout|timed out/i.test(message)) return httpError(400, 'db.timeout', { address });
  if (/SSL|TLS|certificate|self.signed/i.test(message)) return httpError(400, 'db.ssl', { message });
  return httpError(400, 'db.failed', { message });
}

// ------------------------------------------------------------------ .env

/** Load KEY=value lines from `file` into process.env; variables already set win. */
export function loadEnv(file) {
  if (!file || !fs.existsSync(file)) return false;
  const before = { ...process.env };
  process.loadEnvFile(file);
  Object.assign(process.env, before);
  return true;
}

/** Set keys in a .env file and keep its other lines. */
export function writeEnv(file, vars) {
  let text = '';
  try {
    text = fs.readFileSync(file, 'utf8');
  } catch {
    text = '# Hamsi settings. Keep this file private: it holds the database password.\n';
  }
  const lines = text.split(/\r?\n/);
  while (lines.length && lines.at(-1) === '') lines.pop();
  for (const [key, value] of Object.entries(vars)) {
    if (/["\r\n]/.test(value)) throw new Error(`${key} cannot hold quotes or line breaks.`);
    const line = `${key}="${value}"`;
    const at = lines.findIndex((l) => new RegExp(`^\\s*(export\\s+)?${key}\\s*=`).test(l));
    if (at === -1) lines.push(line);
    else lines[at] = line;
  }
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, lines.join('\n') + '\n', { mode: 0o600 });
}
