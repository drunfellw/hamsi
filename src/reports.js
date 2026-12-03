// Who completed what: dashboard numbers, CSV export, and daily/weekly email
// reports. "Completed" means approved by a human. Days and weeks use the
// server's local time zone; weeks start on Monday.

import { layout, escapeHtml } from './mail.js';
import { localStamp, zoneName } from './lib/time.js';
import { httpError } from './lib/http.js';
import { isId } from './db.js';
import { t } from './i18n.js';

const pad = (n) => String(n).padStart(2, '0');
const dayKey = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
// English names as Hamsi always wrote them; other languages get theirs from Intl ("Pzt", "Eki").
const dayName = (d, lang) => (lang === 'en' ? WEEKDAYS[d.getDay()] : new Intl.DateTimeFormat(lang, { weekday: 'short' }).format(d));
const monthName = (d, lang) => (lang === 'en' ? MONTHS[d.getMonth()] : new Intl.DateTimeFormat(lang, { month: 'short' }).format(d));

function startOfDay(d) {
  return new Date(d.getFullYear(), d.getMonth(), d.getDate());
}

function startOfWeek(d) {
  const s = startOfDay(d);
  const offset = (s.getDay() + 6) % 7; // Monday = 0
  s.setDate(s.getDate() - offset);
  return s;
}

export function makeBuckets(period, count, ref = new Date(), lang = 'en') {
  const out = [];
  if (period === 'weekly') {
    const n = count ?? 8;
    const first = startOfWeek(ref);
    first.setDate(first.getDate() - 7 * (n - 1));
    for (let i = 0; i < n; i++) {
      const start = new Date(first);
      start.setDate(first.getDate() + 7 * i);
      const end = new Date(start);
      end.setDate(start.getDate() + 7);
      out.push({ key: dayKey(start), label: `${start.getDate()} ${monthName(start, lang)}`, start, end });
    }
  } else {
    const n = count ?? 14;
    const first = startOfDay(ref);
    first.setDate(first.getDate() - (n - 1));
    for (let i = 0; i < n; i++) {
      const start = new Date(first);
      start.setDate(first.getDate() + i);
      const end = new Date(start);
      end.setDate(start.getDate() + 1);
      out.push({ key: dayKey(start), label: `${dayName(start, lang)} ${start.getDate()}`, start, end });
    }
  }
  return out;
}

export class Reports {
  /** @param {import('./app.js').App} app */
  constructor(app) {
    this.app = app;
    this.db = app.db;
  }

  async completions({ from, to = null, project = null, lang = 'en' }) {
    const args = [from.toISOString()];
    // An approval undone by a later reopen does not count: a reopened task counts once, when approved again.
    let sql = `SELECT e.*, u.name AS approver_name, u.username AS approver_username, p.name AS project_name, p.slug AS project_slug
      FROM events e LEFT JOIN users u ON u.id = e.user_id LEFT JOIN projects p ON p.id = e.project_id
      WHERE e.type = 'approved' AND e.created_at >= ?
        AND NOT EXISTS (SELECT 1 FROM events r WHERE r.task_id = e.task_id AND r.type = 'reopened' AND r.id > e.id)`;
    if (to) {
      sql += ' AND e.created_at < ?';
      args.push(to.toISOString());
    }
    if (project) {
      sql += ' AND e.project_id = ?';
      args.push(project.id);
    }
    sql += ' ORDER BY e.created_at DESC, e.id DESC';
    return (await this.db.all(sql, ...args)).map((e) => {
      const d = JSON.parse(e.data);
      return {
        taskId: e.task_id,
        key: this.app.tasks.key(e.task_id),
        title: d.title ?? '',
        project: e.project_name ?? d.project ?? '',
        projectSlug: e.project_slug ?? null,
        assigneeId: d.assigneeId ?? null,
        assignee: d.assignee ?? t(lang, 'reports.unassigned'),
        approvedBy: e.approver_name ?? null,
        at: e.created_at,
      };
    });
  }

  async dashboard({ period = 'daily', project = null, lang = 'en' } = {}) {
    const p = project ? await this.app.projects.require(project) : null;
    const buckets = makeBuckets(period, undefined, new Date(), lang);
    const items = await this.completions({ from: buckets[0].start, project: p, lang });
    const people = new Map();
    const person = (id, name) => {
      const k = id ?? `name:${name}`;
      if (!people.has(k)) people.set(k, { id, name, completed: 0, perBucket: buckets.map(() => 0), todo: 0, inProgress: 0, review: 0, test: 0, deploy: 0 });
      return people.get(k);
    };
    for (const c of items) {
      const at = new Date(c.at);
      const idx = buckets.findIndex((b) => at >= b.start && at < b.end);
      if (idx === -1) continue;
      const row = person(c.assigneeId, c.assignee);
      row.completed++;
      row.perBucket[idx]++;
    }
    // Work in flight, per person (active list only).
    const args = [];
    let sql = `SELECT t.assignee_id, u.name, t.status, COUNT(*) AS n FROM tasks t LEFT JOIN users u ON u.id = t.assignee_id
      WHERE t.archived_at IS NULL AND t.status != 'done'`;
    if (p) {
      sql += ' AND t.project_id = ?';
      args.push(p.id);
    }
    sql += ' GROUP BY t.assignee_id, u.name, t.status';
    const totals = { completed: items.length, todo: 0, inProgress: 0, review: 0, test: 0, deploy: 0 };
    for (const r of await this.db.all(sql, ...args)) {
      // A design being made or waiting for approval is work in progress.
      const field = r.status === 'in_progress' || r.status === 'design' ? 'inProgress' : r.status;
      if (!(field in totals)) continue;
      totals[field] += r.n;
      if (r.assignee_id) person(r.assignee_id, r.name)[field] += r.n;
    }
    // Make sure every active user appears, even with nothing to show.
    for (const u of await this.app.users.active()) person(u.id, u.name);
    // Average time from start to approval for tasks approved in this window.
    const ids = [...new Set(items.map((c) => c.taskId).filter(isId))];
    const times = ids.length ? await this.db.all('SELECT id, started_at, created_at, approved_at FROM tasks WHERE id = ANY(?::int[])', ids) : [];
    const timeOf = new Map(times.map((r) => [r.id, r]));
    const durations = [];
    for (const c of items) {
      const t = timeOf.get(c.taskId);
      if (t?.approved_at) durations.push(new Date(t.approved_at) - new Date(t.started_at ?? t.created_at));
    }
    return {
      period,
      project: p ? { slug: p.slug, name: p.name } : null,
      buckets: buckets.map((b) => ({ key: b.key, label: b.label })),
      people: [...people.values()].sort((a, b) => b.completed - a.completed || a.name.localeCompare(b.name, lang)),
      totals: { ...totals, avgHours: durations.length ? Math.round(durations.reduce((a, b) => a + b, 0) / durations.length / 36e5 * 10) / 10 : null },
      completions: items.slice(0, 200),
    };
  }

  async csv({ period = 'daily', project = null, lang = 'en' } = {}) {
    const p = project ? await this.app.projects.require(project) : null;
    const buckets = makeBuckets(period);
    const rows = await this.completions({ from: buckets[0].start, project: p, lang });
    // A cell that starts like a formula gets a ' so Excel shows it as text (=HYPERLINK… in a title).
    const q = (v) => `"${String(v ?? '').replace(/^[=+\-@\t\r]/, "'$&").replace(/"/g, '""')}"`;
    const head = ['reports.csvTask', 'reports.csvTitle', 'reports.csvProject', 'reports.csvCompletedBy', 'reports.csvApprovedBy', 'reports.csvApprovedAt'];
    const lines = [head.map((key) => q(t(lang, key, { zone: zoneName(new Date().toISOString()) }))).join(',')];
    for (const r of rows) lines.push([r.key, r.title, r.project, r.assignee, r.approvedBy ?? '', localStamp(r.at)].map(q).join(','));
    return lines.join('\r\n') + '\r\n';
  }

  /** The email report, in `lang`: completions in the last day or week plus what is in flight. */
  async digest(period = 'daily', lang = 'en') {
    const since = new Date(Date.now() - (period === 'weekly' ? 7 : 1) * 86400_000);
    const items = await this.completions({ from: since, lang });
    const byPerson = new Map();
    for (const c of items) byPerson.set(c.assignee, (byPerson.get(c.assignee) ?? 0) + 1);
    const dash = await this.dashboard({ period, lang });
    const base = (this.app.settings.get('site.baseUrl') || this.app.config.baseUrl || '').replace(/\/+$/, '');
    const list = items
      .slice(0, 40)
      .map((c) => `<li style="margin:0 0 6px;font:14px/1.45 -apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;color:#1d1d1f"><b>${escapeHtml(c.key)}</b> ${escapeHtml(c.title)} <span style="color:#86868b">· ${escapeHtml(c.assignee)} · ${escapeHtml(c.project)}</span></li>`)
      .join('');
    const extra = items.length ? `<ul style="padding-left:18px;margin:0 0 18px">${list}</ul>` : `<p style="font:14px -apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;color:#86868b">${escapeHtml(t(lang, 'reports.nothing'))}</p>`;
    const title = t(lang, period === 'weekly' ? 'reports.weekly' : 'reports.daily', { n: items.length });
    return {
      subject: `[Hamsi] ${title}`,
      content: layout({
        lang,
        title,
        intro: t(lang, 'reports.inFlight', { todo: dash.totals.todo, doing: dash.totals.inProgress, review: dash.totals.review, test: dash.totals.test, deploy: dash.totals.deploy }),
        rows: [...byPerson.entries()].sort((a, b) => b[1] - a[1]).map(([name, n]) => [name, t(lang, 'reports.completed', { n })]),
        extra,
        button: base ? { label: t(lang, 'reports.open'), url: `${base}/#/dashboard` } : null,
      }),
    };
  }

  async recipients() {
    const who = this.app.settings.get('reports.recipients') === 'all' ? await this.app.users.active() : await this.app.users.admins();
    return who.filter((u) => u.email && u.notify).map((u) => ({ email: u.email, name: u.name, lang: this.app.language(u) }));
  }

  /** One email per language, each to the people who read Hamsi in it. */
  async sendDigest(period) {
    const to = await this.recipients();
    if (!to.length) throw httpError(400, 'reports.nobody');
    for (const lang of new Set(to.map((r) => r.lang))) {
      const { subject, content } = await this.digest(period, lang);
      await this.app.mail.sendNow(to.filter((r) => r.lang === lang).map(({ email, name }) => ({ email, name })), subject, content);
    }
    return { sent: to.length };
  }

  /** Called every minute: scheduled reports, automatic archive cleanup, session pruning. */
  async tick(ref = new Date()) {
    const s = this.app.settings;
    const today = dayKey(ref);
    if (s.get('maintenance.lastRun') !== today) {
      await s.set({ 'maintenance.lastRun': today });
      await this.app.auth.pruneSessions();
      const days = Number(s.get('archive.purgeDays')) || 0;
      if (days > 0) await this.app.archive.purge(days);
    }
    const schedule = s.get('reports.schedule');
    if (schedule === 'off' || !this.app.mail.enabled()) return false;
    if (ref.getHours() < Number(s.get('reports.hour'))) return false;
    const isoDay = ((ref.getDay() + 6) % 7) + 1;
    if (schedule === 'weekly' && isoDay !== Number(s.get('reports.weekday'))) return false;
    if (s.get('reports.lastSent') === today) return false;
    await s.set({ 'reports.lastSent': today });
    try {
      await this.sendDigest(schedule === 'weekly' ? 'weekly' : 'daily');
      return true;
    } catch {
      return false;
    }
  }

  start() {
    this.timer = setInterval(() => this.tick().catch(() => {}), 60_000);
    this.timer.unref?.();
    this.tick().catch(() => {});
  }

  stop() {
    clearInterval(this.timer);
  }
}
