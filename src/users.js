// People who use Hamsi. Admins register members (with their email, which
// Hamsi uses for task notifications) and manage the instance.

import { hashPassword, checkPasswordStrength } from './auth.js';
import { now, isId, isUnique } from './db.js';
import { httpError } from './lib/http.js';
import { LANGUAGES } from './i18n.js';

const HANDLE = /^[a-z0-9][a-z0-9._-]{1,31}$/i;
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export { httpError };

/** Public shape of a user (never includes the password hash). */
export function publicUser(u) {
  if (!u) return null;
  return {
    id: u.id,
    username: u.username,
    name: u.name,
    email: u.email,
    role: u.role,
    active: Boolean(u.active),
    notify: Boolean(u.notify),
    shell: u.shell,
    language: u.language,
    hasPassword: Boolean(u.password_hash),
    createdAt: u.created_at,
    lastLoginAt: u.last_login_at,
  };
}

/** Minimal shape used inside tasks and events. */
export const userRef = (u) => (u ? { id: u.id, username: u.username, name: u.name } : null);

export class Users {
  constructor(db) {
    this.db = db;
  }

  async count() {
    return (await this.db.get('SELECT COUNT(*) AS n FROM users')).n;
  }

  async hasAdmin() {
    return (await this.db.get("SELECT COUNT(*) AS n FROM users WHERE role = 'admin' AND active")).n > 0;
  }

  async get(id) {
    return isId(id) ? this.db.get('SELECT * FROM users WHERE id = ?', id) : null;
  }

  byUsername(username) {
    return this.db.get('SELECT * FROM users WHERE lower(username) = lower(?)', String(username ?? '').trim());
  }

  /** Username or email, whatever the case: also the İ a Turkish keyboard types with Caps Lock on. */
  byLogin(login) {
    const v = String(login ?? '').trim().replace(/[İIı]/g, 'i').toLowerCase();
    return this.db.get('SELECT * FROM users WHERE lower(username) = ? OR lower(email) = ? ORDER BY id LIMIT 1', v, v);
  }

  async list() {
    const rows = await this.db.all(
      `SELECT u.*,
         (SELECT COUNT(*) FROM tasks t WHERE t.assignee_id = u.id AND t.archived_at IS NULL AND t.status <> 'done') AS open_tasks
       FROM users u ORDER BY u.active DESC, lower(u.name), u.id`,
    );
    return rows.map((u) => ({ ...publicUser(u), openTasks: u.open_tasks }));
  }

  admins() {
    return this.db.all("SELECT * FROM users WHERE role = 'admin' AND active ORDER BY id");
  }

  active() {
    return this.db.all('SELECT * FROM users WHERE active ORDER BY id');
  }

  validate(fields, { creating }) {
    const out = {};
    if (creating || fields.username !== undefined) {
      const username = String(fields.username ?? '').trim();
      if (!HANDLE.test(username)) throw httpError(400, 'users.username');
      out.username = username;
    }
    if (creating || fields.name !== undefined) {
      const name = String(fields.name ?? '').replace(/\s+/g, ' ').trim();
      if (!name) throw httpError(400, 'users.name');
      out.name = name.slice(0, 80);
    }
    if (creating || fields.email !== undefined) {
      const email = String(fields.email ?? '').trim();
      if (!EMAIL.test(email)) throw httpError(400, 'users.email');
      out.email = email.slice(0, 160);
    }
    if (fields.role !== undefined) {
      if (!['admin', 'member'].includes(fields.role)) throw httpError(400, 'users.role');
      out.role = fields.role;
    }
    if (fields.notify !== undefined) out.notify = Boolean(fields.notify);
    if (fields.active !== undefined) out.active = Boolean(fields.active);
    if (fields.shell !== undefined) {
      if (!['auto', 'bash', 'powershell'].includes(fields.shell)) throw httpError(400, 'users.shell');
      out.shell = fields.shell;
    }
    // 'auto' reads Hamsi in the site's language.
    if (fields.language !== undefined) {
      if (!['auto', ...LANGUAGES].includes(fields.language)) throw httpError(400, 'users.language');
      out.language = fields.language;
    }
    return out;
  }

  async create(fields) {
    const v = this.validate(fields, { creating: true });
    if (await this.byUsername(v.username)) throw httpError(409, 'users.taken', { username: v.username });
    let hash = null;
    if (fields.password) {
      const weak = checkPasswordStrength(fields.password);
      if (weak) throw httpError(400, weak);
      hash = hashPassword(fields.password);
    }
    try {
      return await this.db.get(
        'INSERT INTO users (username, name, email, role, password_hash, notify, created_at) VALUES (?, ?, ?, ?, ?, ?, ?) RETURNING *',
        v.username,
        v.name,
        v.email,
        v.role ?? 'member',
        hash,
        v.notify ?? true,
        now(),
      );
    } catch (err) {
      // Someone took the name a moment ago.
      if (isUnique(err)) throw httpError(409, 'users.taken', { username: v.username });
      throw err;
    }
  }

  /**
   * Lock this person and the admins, in id order, so two admins stepping down
   * at the same moment cannot leave Hamsi without one.
   */
  async lockAdmins(id) {
    await this.db.all("SELECT id FROM users WHERE id = ? OR (role = 'admin' AND active) ORDER BY id FOR UPDATE", id);
    return this.db.all("SELECT id FROM users WHERE role = 'admin' AND active AND id <> ?", id);
  }

  update(id, fields) {
    return this.db.tx(async () => {
      if (!isId(id)) throw httpError(404, 'users.notFound');
      const others = await this.lockAdmins(id);
      const user = await this.get(id);
      if (!user) throw httpError(404, 'users.notFound');
      const v = this.validate(fields, { creating: false });
      if (v.username && v.username.toLowerCase() !== user.username.toLowerCase() && (await this.byUsername(v.username))) {
        throw httpError(409, 'users.taken', { username: v.username });
      }
      if ((v.role === 'member' || v.active === false) && user.role === 'admin' && others.length === 0) {
        throw httpError(400, 'users.lastAdmin');
      }
      const keys = Object.keys(v);
      if (keys.length) {
        try {
          await this.db.run(`UPDATE users SET ${keys.map((k) => `${k} = ?`).join(', ')} WHERE id = ?`, ...keys.map((k) => v[k]), id);
        } catch (err) {
          if (isUnique(err)) throw httpError(409, 'users.taken', { username: v.username });
          throw err;
        }
      }
      return this.get(id);
    });
  }

  async setPassword(id, password) {
    const weak = checkPasswordStrength(password);
    if (weak) throw httpError(400, weak);
    await this.db.run('UPDATE users SET password_hash = ? WHERE id = ?', hashPassword(password), id);
  }

  remove(id) {
    return this.db.tx(async () => {
      if (!isId(id)) throw httpError(404, 'users.notFound');
      const others = await this.lockAdmins(id);
      const user = await this.get(id);
      if (!user) throw httpError(404, 'users.notFound');
      if (user.role === 'admin' && others.length === 0) throw httpError(400, 'users.lastAdmin');
      await this.db.run('DELETE FROM users WHERE id = ?', id);
      return user;
    });
  }
}
