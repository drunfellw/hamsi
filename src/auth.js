// Passwords (scrypt), browser sessions, personal API tokens for Claude Code,
// one-time tokens (invites, password resets) and a login rate limit.

import crypto from 'node:crypto';
import { now, isId } from './db.js';
import { httpError } from './lib/http.js';

const SESSION_DAYS = 30;

export function hashPassword(password) {
  const salt = crypto.randomBytes(16);
  const hash = crypto.scryptSync(String(password), salt, 64, { N: 16384, r: 8, p: 1 });
  return `scrypt$16384$8$1$${salt.toString('base64')}$${hash.toString('base64')}`;
}

export function verifyPassword(password, stored) {
  if (!stored || !stored.startsWith('scrypt$')) return false;
  const [, N, r, p, salt, hash] = stored.split('$');
  const expected = Buffer.from(hash, 'base64');
  const actual = crypto.scryptSync(String(password), Buffer.from(salt, 'base64'), expected.length, { N: Number(N), r: Number(r), p: Number(p) });
  return crypto.timingSafeEqual(actual, expected);
}

/** null for a usable password, else the key of the message (src/i18n.js) that says why not. */
export function checkPasswordStrength(password) {
  const p = String(password ?? '');
  if (p.length < 8) return 'password.short';
  if (p.length > 200) return 'password.long';
  return null;
}

const sha256 = (s) => crypto.createHash('sha256').update(String(s)).digest('hex');
const token = (bytes = 32) => crypto.randomBytes(bytes).toString('base64url');

/** Failed attempts per key (an address, an account), kept in memory for 15 minutes. */
export class RateLimit {
  constructor() {
    this.attempts = new Map();
  }

  /** Throws 429 after `max` failed attempts for the same key within 15 minutes. */
  guard(key, max = 10) {
    const entry = this.attempts.get(key);
    if (entry && entry.until > Date.now() && entry.count >= max) {
      throw httpError(429, 'auth.tooMany', { n: Math.ceil((entry.until - Date.now()) / 60_000) });
    }
  }

  recordFailure(key) {
    // Forget windows that ended, so the map does not grow for ever.
    if (this.attempts.size > 1000) for (const [k, e] of this.attempts) if (e.until < Date.now()) this.attempts.delete(k);
    const entry = this.attempts.get(key);
    if (!entry || entry.until < Date.now()) this.attempts.set(key, { count: 1, until: Date.now() + 15 * 60_000 });
    else entry.count++;
  }

  recordSuccess(key) {
    this.attempts.delete(key);
  }
}

export class Auth extends RateLimit {
  constructor(db) {
    super();
    this.db = db;
  }

  // ------------------------------------------------------------ sessions

  async createSession(userId) {
    const raw = token();
    const expires = new Date(Date.now() + SESSION_DAYS * 86400_000).toISOString();
    await this.db.run('INSERT INTO sessions (token_hash, user_id, created_at, expires_at) VALUES (?, ?, ?, ?)', sha256(raw), userId, now(), expires);
    await this.db.run('UPDATE users SET last_login_at = ? WHERE id = ?', now(), userId);
    return { token: raw, maxAge: SESSION_DAYS * 86400 };
  }

  sessionUser(raw) {
    if (!raw) return null;
    return this.db.get(
      `SELECT u.* FROM sessions s JOIN users u ON u.id = s.user_id
       WHERE s.token_hash = ? AND s.expires_at > ? AND u.active`,
      sha256(raw),
      now(),
    );
  }

  async destroySession(raw) {
    if (raw) await this.db.run('DELETE FROM sessions WHERE token_hash = ?', sha256(raw));
  }

  async destroyUserSessions(userId) {
    await this.db.run('DELETE FROM sessions WHERE user_id = ?', userId);
  }

  async pruneSessions() {
    await this.db.run('DELETE FROM sessions WHERE expires_at <= ?', now());
    await this.db.run('DELETE FROM one_time_tokens WHERE expires_at <= ?', now());
  }

  // ------------------------------------------------------------ API tokens (Claude Code)

  async createApiToken(userId, label = '') {
    const raw = `kol_${token(24)}`;
    const row = await this.db.get(
      'INSERT INTO api_tokens (user_id, token_hash, prefix, label, created_at) VALUES (?, ?, ?, ?, ?) RETURNING id',
      userId,
      sha256(raw),
      raw.slice(0, 10),
      String(label).slice(0, 80),
      now(),
    );
    return { id: row.id, token: raw, prefix: raw.slice(0, 10) };
  }

  async apiTokenUser(raw) {
    if (!raw || !raw.startsWith('kol_')) return null;
    const row = await this.db.get('SELECT u.*, t.id AS token_id FROM api_tokens t JOIN users u ON u.id = t.user_id WHERE t.token_hash = ? AND u.active', sha256(raw));
    if (row) await this.db.run('UPDATE api_tokens SET last_used_at = ? WHERE id = ?', now(), row.token_id);
    return row;
  }

  listApiTokens(userId) {
    return this.db.all('SELECT id, prefix, label, created_at, last_used_at FROM api_tokens WHERE user_id = ? ORDER BY id DESC', userId);
  }

  async revokeApiToken(userId, id) {
    if (!isId(id)) return false;
    return (await this.db.run('DELETE FROM api_tokens WHERE id = ? AND user_id = ?', id, userId)).changes > 0;
  }

  // ------------------------------------------------------------ one-time tokens

  async createOneTimeToken(userId, purpose, hours = 72) {
    const raw = token();
    await this.db.tx(async () => {
      await this.db.run('DELETE FROM one_time_tokens WHERE user_id = ? AND purpose = ?', userId, purpose);
      await this.db.run(
        'INSERT INTO one_time_tokens (token_hash, user_id, purpose, expires_at) VALUES (?, ?, ?, ?)',
        sha256(raw),
        userId,
        purpose,
        new Date(Date.now() + hours * 3600_000).toISOString(),
      );
    });
    return raw;
  }

  /** Returns the user id and deletes the token, or null. Two people using one link: one of them gets it. */
  async consumeOneTimeToken(raw, purposes = ['invite', 'reset']) {
    if (!raw || !purposes.length) return null;
    const row = await this.db.get(
      `DELETE FROM one_time_tokens WHERE token_hash = ? AND expires_at > ? AND purpose IN (${purposes.map(() => '?').join(', ')}) RETURNING user_id`,
      sha256(raw),
      now(),
      ...purposes,
    );
    return row?.user_id ?? null;
  }

  peekOneTimeToken(raw) {
    if (!raw) return null;
    return this.db.get('SELECT user_id, purpose FROM one_time_tokens WHERE token_hash = ? AND expires_at > ?', sha256(String(raw)), now());
  }
}
