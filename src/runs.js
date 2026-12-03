// The record of agent runs: one row each time an agent (Claude Code through
// docs/hamsi.py, the runner or the /hamsi command) takes a step of a task, with
// who ran it, on which computer, with which skill or agent profile, model and
// effort, and how it ended. It is part of Hamsi's AI governance: admins see every run in Settings.
//
// A run opens when the agent fetches its brief and closes when it reports. The
// runner adds what Claude Code said it used (turns, cost), or that it stopped
// without a report.

import { now } from './db.js';

// A brief fetched again within this time continues the same run.
const SAME_RUN_MS = 6 * 3600_000;
const clean = (v, max) => String(v ?? '').replace(/[\u0000-\u001f\u007f]/g, '').trim().slice(0, max);

export class Runs {
  /** @param {import('./app.js').App} app */
  constructor(app) {
    this.app = app;
    this.db = app.db;
  }

  /** The open run of this person on this task's step, if it is recent. */
  async current(row, user, stage) {
    const since = new Date(Date.now() - SAME_RUN_MS).toISOString();
    return this.db.get(
      'SELECT * FROM runs WHERE task_id = ? AND user_id = ? AND stage = ? AND finished_at IS NULL AND started_at > ? ORDER BY id DESC LIMIT 1',
      row.id,
      user.id,
      stage,
      since,
    );
  }

  /**
   * The agent took a step: design, work, review or test. A brief fetched again in
   * the same session continues the open run; `fresh` (the runner) always starts a
   * new one, and an earlier run left open counts as stopped.
   */
  async open(row, user, { stage, agentFile = '', skill = '', model = '', effort = '', host = '', via = '', fresh = false }) {
    const open = await this.current(row, user, stage);
    if (open && !fresh) return open.id;
    if (open) await this.db.run("UPDATE runs SET finished_at = ?, outcome = 'stopped' WHERE id = ?", now(), open.id);
    const r = await this.db.get(
      'INSERT INTO runs (task_id, project_id, user_id, stage, agent_file, skill, model, effort, host, via, started_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?) RETURNING id',
      row.id,
      row.project_id,
      user.id,
      stage,
      clean(agentFile, 300),
      clean(skill, 64),
      clean(model, 80),
      clean(effort, 20),
      clean(host, 120),
      clean(via, 20),
      now(),
    );
    return r.id;
  }

  /** The agent reported: submitted, design (ready for a person), pass or changes. */
  async close(row, user, { stage, outcome, host = '', via = '', agentFile = '', skill = '', model = '', effort = '' }) {
    let id = (await this.current(row, user, stage))?.id;
    // A report with no brief before it (a pasted prompt): record the step anyway.
    if (!id) id = await this.open(row, user, { stage, agentFile, skill, model, effort, host, via });
    const r = await this.db.get('SELECT started_at FROM runs WHERE id = ?', id);
    const seconds = Math.max(0, Math.round((Date.now() - Date.parse(r.started_at)) / 1000));
    await this.db.run('UPDATE runs SET finished_at = ?, outcome = ?, seconds = COALESCE(seconds, ?) WHERE id = ?', now(), clean(outcome, 20), seconds, id);
    return id;
  }

  /**
   * What the runner learned once Claude Code stopped: the turns, cost and time it
   * used. `since` is when the runner started it (Hamsi's clock). A run that
   * never reported is closed as 'stopped'; when the agent did not even fetch
   * its brief, a 'failed' run is recorded. Returns { finished, outcome }: whether
   * the agent sent its report.
   */
  async usage(row, user, { since, stage, turns, cost, seconds, host = '', model = '', effort = '', agentFile = '', skill = '' } = {}) {
    const from = Date.parse(since);
    const after = new Date((Number.isFinite(from) ? from : Date.now()) - 5000).toISOString();
    const num = (v, max) => (v !== null && v !== '' && Number.isFinite(Number(v)) && Number(v) >= 0 ? Math.min(Number(v), max) : null);
    const used = { turns: num(turns, 100000), cost_usd: num(cost, 100000), seconds: num(seconds, 864000) };
    if (used.turns !== null) used.turns = Math.round(used.turns);
    if (used.seconds !== null) used.seconds = Math.round(used.seconds);
    // The run this step opened, or one it closed (a report closes the run it reported on).
    let run = await this.db.get(
      'SELECT * FROM runs WHERE task_id = ? AND user_id = ? AND (started_at >= ? OR finished_at >= ?) ORDER BY id DESC LIMIT 1',
      row.id,
      user.id,
      after,
      after,
    );
    if (!run) {
      const id = await this.open(row, user, { stage: stage || 'work', agentFile, skill, model, effort, host, via: 'runner' });
      await this.db.run('UPDATE runs SET outcome = ?, finished_at = ? WHERE id = ?', 'failed', now(), id);
      run = await this.db.get('SELECT * FROM runs WHERE id = ?', id);
    }
    const sets = Object.fromEntries(Object.entries(used).filter(([, v]) => v !== null));
    const finished = Boolean(run.finished_at) && run.outcome !== 'failed';
    if (!run.finished_at) Object.assign(sets, { outcome: 'stopped', finished_at: now() });
    const keys = Object.keys(sets);
    if (keys.length) await this.db.run(`UPDATE runs SET ${keys.map((k) => `${k} = ?`).join(', ')} WHERE id = ?`, ...keys.map((k) => sets[k]), run.id);
    return { finished, outcome: finished ? run.outcome : (sets.outcome ?? run.outcome) };
  }

  /** The latest runs, newest first: for the governance page and a task's note. */
  async list({ project = null, task = null, limit = 100 } = {}) {
    const where = [];
    const args = [];
    if (project) {
      const p = await this.app.projects.get(project);
      if (!p) return [];
      where.push('r.project_id = ?');
      args.push(p.id);
    }
    if (task) {
      where.push('r.task_id = ?');
      args.push(task);
    }
    const n = Math.min(Math.max(1, Math.floor(Number(limit)) || 100), 500);
    const rows = await this.db.all(
      `SELECT r.*, u.username, u.name, p.slug AS p_slug, p.name AS p_name, t.title AS t_title
       FROM runs r LEFT JOIN users u ON u.id = r.user_id LEFT JOIN projects p ON p.id = r.project_id LEFT JOIN tasks t ON t.id = r.task_id
       ${where.length ? `WHERE ${where.join(' AND ')}` : ''} ORDER BY r.id DESC LIMIT ${n}`,
      ...args,
    );
    return rows.map((r) => ({
      id: r.id,
      key: r.task_id ? this.app.tasks.key(r.task_id) : null,
      title: r.t_title ?? null,
      project: r.p_slug ? { slug: r.p_slug, name: r.p_name } : null,
      by: r.user_id ? { id: r.user_id, username: r.username, name: r.name } : null,
      stage: r.stage,
      agent: r.agent_file || null,
      skill: r.skill || null,
      model: r.model || null,
      effort: r.effort || null,
      host: r.host || null,
      via: r.via || null,
      outcome: r.outcome || (r.finished_at ? 'done' : 'running'),
      startedAt: r.started_at,
      finishedAt: r.finished_at,
      seconds: r.seconds,
      turns: r.turns,
      cost: r.cost_usd,
    }));
  }

  /** Runs in the last `days`: how many, how many failed, and what they cost. */
  async summary(days = 30) {
    const since = new Date(Date.now() - days * 86400_000).toISOString();
    const r = await this.db.get(
      `SELECT COUNT(*) AS runs,
         COUNT(*) FILTER (WHERE outcome = 'changes') AS sent_back,
         COUNT(*) FILTER (WHERE outcome IN ('stopped', 'failed')) AS stopped,
         COALESCE(SUM(cost_usd), 0) AS cost
       FROM runs WHERE started_at > ?`,
      since,
    );
    return { days, runs: Number(r.runs), sentBack: Number(r.sent_back), stopped: Number(r.stopped), cost: Number(r.cost) };
  }
}
