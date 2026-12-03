// Key/value settings stored in PostgreSQL, with defaults. Secrets (the SMTP
// password) are encrypted with a key kept in <data>/secret.key. Hamsi reads
// them from memory; a change is written first, then remembered.

import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { httpError } from './lib/http.js';
import { LANGUAGES } from './i18n.js';

// Each model belongs to an agent: claude (Claude Code) or codex (OpenAI Codex).
export const MODELS = [
  { id: 'claude-opus-5-5', label: 'Opus 5.5', hint: 'Best default for most coding tasks', agent: 'claude' },
  { id: 'claude-sonnet-5-5', label: 'Sonnet 5.5', hint: 'Fast and capable for everyday work', agent: 'claude' },
  { id: 'claude-haiku-5-5', label: 'Haiku 5.5', hint: 'Small, well-defined edits', agent: 'claude' },
  { id: 'claude-fable-5-1', label: 'Fable 5.1', hint: 'Hardest, long-running problems (priciest)', agent: 'claude' },
  { id: 'gpt-6.1-sol', label: 'GPT-6.1 Sol', hint: 'Codex: strong and lower cost, for long tasks', agent: 'codex' },
  { id: 'gpt-6-astra', label: 'GPT-6 Astra', hint: 'Codex: the most capable, for the hardest work', agent: 'codex' },
  { id: 'gpt-6.1-terra', label: 'GPT-6.1 Terra', hint: 'Codex: fast everyday work (Codex 0.159 or later)', agent: 'codex' },
  { id: 'gpt-6-luna', label: 'GPT-6 Luna', hint: 'Codex: the most efficient, small repeatable edits', agent: 'codex' },
];

/**
 * A model ID: letters, digits and . _ : - [ ] only. It ends up on a command line
 * (the pasted commands, and the runner's `claude --model`), where a quote, & or %
 * would let someone run their own command on a teammate's computer.
 */
export const isModelId = (v) => /^[A-Za-z0-9._:[\]-]{1,80}$/.test(String(v ?? ''));

/** The coding agents a task runs in. */
export const CLIS = ['claude', 'codex'];

/**
 * How hard the model thinks, as each agent takes it: Claude Code's
 * `--effort`, Codex's `model_reasoning_effort`. Fixed words only: they go on
 * command lines.
 */
export const EFFORTS = {
  claude: ['low', 'medium', 'high', 'xhigh', 'max'],
  codex: ['minimal', 'low', 'medium', 'high', 'xhigh'],
};

/**
 * The model and effort a task runs with, picked by its priority: the more
 * urgent, the stronger. A person picks only Claude Code or Codex.
 */
export const BY_PRIORITY = {
  claude: {
    P0: { model: 'claude-opus-5-5', effort: 'max' },
    P1: { model: 'claude-opus-5-5', effort: 'medium' },
    P2: { model: 'claude-sonnet-5-5', effort: 'max' },
    P3: { model: 'claude-sonnet-5-5', effort: 'medium' },
  },
  codex: {
    P0: { model: 'gpt-6-astra', effort: 'xhigh' },
    P1: { model: 'gpt-6-astra', effort: 'medium' },
    P2: { model: 'gpt-6.1-sol', effort: 'xhigh' },
    P3: { model: 'gpt-6.1-sol', effort: 'medium' },
  },
};
const PRIORITY_IDS = ['P0', 'P1', 'P2', 'P3'];

/** The { model, effort } for a priority in Claude Code or Codex, from the table in Settings. */
export function pickModel(table, cli, priority) {
  const rows = table?.[cli] ?? BY_PRIORITY[cli] ?? BY_PRIORITY.claude;
  const fallback = BY_PRIORITY[cli] ?? BY_PRIORITY.claude;
  const row = rows[priority] ?? rows.P2 ?? fallback.P2;
  return { model: row.model || fallback[priority]?.model || fallback.P2.model, effort: row.effort ?? '' };
}

// What the runner lets Claude Code do on its own (Claude Code's --allowedTools
// rules). Sending the report back (docs/hamsi.py) is always allowed.
export const AGENT_ALLOW = [
  'Read',
  'Edit',
  'Write',
  'Glob',
  'Grep',
  'Bash(git status *)',
  'Bash(git diff *)',
  'Bash(git log *)',
  'Bash(npm test *)',
  'Bash(npm run *)',
  'Bash(python -m pytest *)',
  'Bash(pytest *)',
];

export const DEFAULTS = {
  'site.name': 'Hamsi',
  'site.baseUrl': '',
  // The language of the app and its emails: en | tr. Each person can pick their own in Profile.
  'site.language': 'en',
  'tasks.prefix': 'TASK',
  // Who may approve work in Review: assignee_or_admin | admin | anyone
  'tasks.approval': 'assignee_or_admin',
  'models.list': MODELS,
  'models.default': 'claude-opus-5-5',
  // Priority → model and effort, for Claude Code and for Codex.
  'models.byPriority': BY_PRIORITY,
  // Prompt budget, to keep each Claude session focused.
  'prompt.maxChars': 24000,
  'prompt.maxDocChars': 8000,
  'prompt.extra': '',
  'smtp.host': '',
  'smtp.port': 587,
  'smtp.security': 'starttls', // starttls | tls | none
  'smtp.user': '',
  'smtp.password': '',
  'smtp.fromName': 'Hamsi',
  'smtp.fromEmail': '',
  'smtp.allowInvalidCert': false,
  'notify.assigned': true,
  'notify.changes': true,
  'notify.submitted': false,
  'reports.schedule': 'off', // off | daily | weekly
  'reports.hour': 18,
  'reports.weekday': 5, // 1 = Monday … 7 = Sunday
  'reports.recipients': 'admins', // admins | all
  'reports.lastSent': '',
  'archive.purgeDays': 0, // 0 = keep archived tasks forever
  // AI governance. paused: no agent starts new work. maxRounds: how often agent
  // checks may send a task back before a person decides. maxTurns: Claude Code's
  // turns per run. allow: what the runner lets Claude Code do on its own.
  'agents.paused': false,
  'agents.maxRounds': 3,
  'agents.maxTurns': 80,
  'agents.allow': AGENT_ALLOW,
  'maintenance.lastRun': '',
};

const SECRET_KEYS = new Set(['smtp.password']);

// Values that end up in shell commands and links are checked, not just coerced.
const VALIDATORS = {
  'tasks.prefix': (v) => {
    const s = String(v ?? '').trim().toUpperCase() || 'TASK';
    if (!/^[A-Z][A-Z0-9]{0,7}$/.test(s)) throw httpError(400, 'settings.prefix');
    return s;
  },
  'site.baseUrl': (v) => {
    const s = String(v ?? '').trim().replace(/\/+$/, '');
    if (s && !/^https?:\/\/[^\s"'`$\\<>]+$/i.test(s)) throw httpError(400, 'settings.baseUrl');
    return s;
  },
  'site.language': (v) => {
    const s = String(v ?? '').trim().toLowerCase();
    if (!LANGUAGES.includes(s)) throw httpError(400, 'settings.language');
    return s;
  },
  'agents.maxRounds': (v) => Math.min(20, Math.max(1, Math.round(Number(v)) || 3)),
  'agents.maxTurns': (v) => Math.min(500, Math.max(5, Math.round(Number(v)) || 80)),
  // One Claude Code rule per line: a tool name, or a tool with a pattern ("Bash(npm test *)").
  // No quotes, &, |, <, >, ^, %, ! or backticks: the rules go on the runner's command line.
  'agents.allow': (v) => {
    const list = (Array.isArray(v) ? v : String(v ?? '').split('\n')).map((r) => String(r).trim()).filter(Boolean);
    for (const r of list) if (!/^[A-Za-z][A-Za-z0-9_]*(\([^\n()"'`%&|<>^!]{1,200}\))?$/.test(r)) throw httpError(400, 'settings.allowRule', { rule: r.slice(0, 80) });
    return [...new Set(list)].slice(0, 60);
  },
  'models.list': (v) => {
    if (!Array.isArray(v)) throw httpError(400, 'settings.modelId', { id: '' });
    return v.map((m) => {
      const id = String(m?.id ?? '').trim();
      if (!isModelId(id)) throw httpError(400, 'settings.modelId', { id: id.slice(0, 80) });
      const out = { id, label: String(m?.label ?? '').trim().slice(0, 60) || id, hint: String(m?.hint ?? '').slice(0, 200) };
      if (m?.agent === 'claude' || m?.agent === 'codex') out.agent = m.agent;
      return out;
    });
  },
  'models.default': (v) => {
    const id = String(v ?? '').trim();
    if (!isModelId(id)) throw httpError(400, 'settings.modelId', { id: id.slice(0, 80) });
    return id;
  },
  // { claude: { P0: { model, effort }, … }, codex: { … } }. A row left out keeps Hamsi's default.
  'models.byPriority': (v) => {
    const out = {};
    for (const cli of CLIS) {
      out[cli] = {};
      for (const p of PRIORITY_IDS) {
        const given = v && typeof v === 'object' ? v[cli]?.[p] : null;
        const row = given && typeof given === 'object' ? given : {};
        const model = String(row.model ?? '').trim() || BY_PRIORITY[cli][p].model;
        if (!isModelId(model)) throw httpError(400, 'settings.modelId', { id: model.slice(0, 80) });
        // No effort given: Hamsi's own. An empty one: none (the agent's own default).
        const effort = String(row.effort ?? BY_PRIORITY[cli][p].effort).trim().toLowerCase();
        if (effort && !EFFORTS[cli].includes(effort)) throw httpError(400, 'settings.effort', { effort: effort.slice(0, 20) });
        out[cli][p] = { model, effort };
      }
    }
    return out;
  },
};

export class Settings {
  constructor(db, dataDir) {
    this.db = db;
    this.keyFile = path.join(dataDir, 'secret.key');
    this.cache = {};
  }

  key() {
    if (!this._key) {
      if (!fs.existsSync(this.keyFile)) fs.writeFileSync(this.keyFile, crypto.randomBytes(32), { mode: 0o600 });
      this._key = fs.readFileSync(this.keyFile);
    }
    return this._key;
  }

  encrypt(text) {
    if (!text) return '';
    const iv = crypto.randomBytes(12);
    const cipher = crypto.createCipheriv('aes-256-gcm', this.key(), iv);
    const enc = Buffer.concat([cipher.update(String(text), 'utf8'), cipher.final()]);
    return `enc:${iv.toString('base64')}:${cipher.getAuthTag().toString('base64')}:${enc.toString('base64')}`;
  }

  decrypt(value) {
    if (!value || !String(value).startsWith('enc:')) return value ?? '';
    try {
      const [, iv, tag, data] = value.split(':');
      const decipher = crypto.createDecipheriv('aes-256-gcm', this.key(), Buffer.from(iv, 'base64'));
      decipher.setAuthTag(Buffer.from(tag, 'base64'));
      return Buffer.concat([decipher.update(Buffer.from(data, 'base64')), decipher.final()]).toString('utf8');
    } catch {
      return '';
    }
  }

  /** Read every stored setting into memory (at start, and after a restore). */
  async load() {
    const rows = await this.db.all('SELECT key, value FROM settings');
    const cache = {};
    for (const r of rows) {
      try {
        cache[r.key] = JSON.parse(r.value);
      } catch {
        /* a value edited by hand into something that is not JSON: use the default */
      }
    }
    this.cache = cache;
    return cache;
  }

  get(key) {
    const stored = this.cache[key];
    const value = stored === undefined ? structuredClone(DEFAULTS[key]) : stored;
    return SECRET_KEYS.has(key) ? this.decrypt(value) : value;
  }

  all() {
    const out = {};
    for (const key of Object.keys(DEFAULTS)) out[key] = this.get(key);
    return out;
  }

  /** Settings for the admin UI: secrets are never sent back, only whether they are set. */
  forClient() {
    const out = this.all();
    for (const key of SECRET_KEYS) out[key] = out[key] ? '••••••••' : '';
    return out;
  }

  async set(patch) {
    // Check every value first, so a bad one leaves nothing half-saved.
    const rows = [];
    for (const [key, raw] of Object.entries(patch)) {
      if (!(key in DEFAULTS)) continue;
      if (SECRET_KEYS.has(key) && raw === '••••••••') continue; // unchanged placeholder
      const value = SECRET_KEYS.has(key) ? this.encrypt(raw) : VALIDATORS[key] ? VALIDATORS[key](raw) : coerce(raw, DEFAULTS[key]);
      rows.push([key, value]);
    }
    if (rows.length) {
      await this.db.tx(async () => {
        for (const [key, value] of rows) {
          await this.db.run('INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT (key) DO UPDATE SET value = excluded.value', key, JSON.stringify(value));
        }
      });
      for (const [key, value] of rows) this.cache[key] = value;
    }
    return this.forClient();
  }
}

function coerce(value, def) {
  if (typeof def === 'number') {
    const n = Number(value);
    return Number.isFinite(n) ? n : def;
  }
  if (typeof def === 'boolean') return value === true || value === 'true' || value === 1;
  if (Array.isArray(def)) return Array.isArray(value) ? value : def;
  return value === null || value === undefined ? def : typeof def === 'string' ? String(value) : value;
}
