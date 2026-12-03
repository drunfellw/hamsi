// Tasks: the team's task list as a database table, plus the stages every
// task moves through:
//
//   To Do ─▶ (Design) ─▶ In Progress ─▶ Review ─▶ Test ─▶ Deploy ─▶ Done ─▶ archived
//                             ▲            │        │        │
//                             └────── sent back with feedback ┘
//
// Design comes first for a task that needs one (a new design): the agent makes
// an HTML design and a person approves it before the agent builds it. Review
// always happens. Test happens when someone (a person or the agent) is named to
// test, and Deploy when the task is to be deployed. Each check belongs to the
// person named for it, to the agent, or, with nobody named, to whoever the
// approval rule allows. The agent moves a task through Review and Test, but
// only a person approves a design or finishes a task. Every step locks the
// task's row first, so two people acting at the same moment take turns and
// the second one sees what the first did.

import fs from 'node:fs';
import { now, isId } from './db.js';
import { writeText } from './lib/fsutil.js';
import { isModelId, pickModel, CLIS } from './settings.js';
import { httpError, userRef } from './users.js';
import { flowOf } from './projects.js';
import { isAgentPath, readAgent } from './agentfiles.js';
import { readSkill } from './skills.js';
import { agentOf } from './agents.js';
import { cleanFolder } from './docs.js';
import { typeOf, typeId, typeDefaults, designPath, labTestPath } from './tasktypes.js';

export const STAGES = [
  { id: 'todo', label: 'To Do' },
  { id: 'design', label: 'Design' },
  { id: 'in_progress', label: 'In Progress' },
  { id: 'review', label: 'Review' },
  { id: 'test', label: 'Test' },
  { id: 'deploy', label: 'Deploy' },
  { id: 'done', label: 'Done' },
];
export const PRIORITIES = [
  { id: 'P0', label: 'Urgent' },
  { id: 'P1', label: 'High' },
  { id: 'P2', label: 'Normal' },
  { id: 'P3', label: 'Low' },
];
/** The checks between the work and Done. */
export const CHECKS = ['review', 'test', 'deploy'];
const STATUS_IDS = STAGES.map((s) => s.id);
const MAX_DOCS = 12;
const MAX_NOTE = 20000;
// Where each check keeps its note (a person's words or the agent's report).
const NOTE = { review: 'review_note', test: 'test_note', deploy: 'deploy_note' };
// Who checks the task: changing these hands someone an approval (or, for the
// design, takes a person's approval away).
const FLOW = ['reviewer_id', 'review_agent', 'review_agent_file', 'review_skill', 'tester_id', 'test_agent', 'test_agent_file', 'test_skill', 'deploy', 'design'];
// The largest design or lab test Hamsi keeps.
const MAX_DESIGN = 2_000_000;
const MAX_LAB_TEST = 100_000;
// Column → the field name the app and the history use.
const FIELD_NAME = {
  due_date: 'dueDate',
  agent_file: 'agent',
  reviewer_id: 'reviewer',
  review_agent: 'reviewer',
  review_agent_file: 'reviewer',
  review_skill: 'reviewer',
  tester_id: 'tester',
  test_agent: 'tester',
  test_agent_file: 'tester',
  test_skill: 'tester',
};
// The agent files a task names: the one that works, and the ones that review and test.
const AGENT_COLUMNS = ['agent_file', 'review_agent_file', 'test_agent_file'];

/** The agent's verdict: the last "VERDICT: PASS" or "VERDICT: CHANGES" line of its report. */
export function verdictOf(report) {
  const found = [...String(report ?? '').matchAll(/^[\s>*_`#-]*VERDICT\s*[:=-]?\s*[*_`]*\s*(PASS|PASSED|APPROVE|APPROVED|CHANGES|FAIL|FAILED|REJECT|REJECTED)\b/gim)];
  if (!found.length) return null;
  return /^(PASS|APPROVE)/i.test(found.at(-1)[1]) ? 'pass' : 'changes';
}

const BASE_SELECT = `
  SELECT t.*,
    dz.username AS dz_username, dz.name AS dz_name,
    p.slug AS p_slug, p.name AS p_name, p.default_model AS p_model, p.repo AS p_repo,
    a.username AS a_username, a.name AS a_name, a.email AS a_email, a.notify AS a_notify, a.active AS a_active, a.language AS a_language,
    c.username AS c_username, c.name AS c_name,
    r.username AS r_username, r.name AS r_name,
    rv.username AS rv_username, rv.name AS rv_name, rv.email AS rv_email, rv.notify AS rv_notify, rv.language AS rv_language,
    ts.username AS ts_username, ts.name AS ts_name, ts.email AS ts_email, ts.notify AS ts_notify, ts.language AS ts_language
  FROM tasks t
  JOIN projects p ON p.id = t.project_id
  LEFT JOIN users a ON a.id = t.assignee_id
  LEFT JOIN users c ON c.id = t.created_by
  LEFT JOIN users r ON r.id = t.approved_by
  LEFT JOIN users rv ON rv.id = t.reviewer_id
  LEFT JOIN users ts ON ts.id = t.tester_id
  LEFT JOIN users dz ON dz.id = t.design_approved_by`;

const parseList = (s) => {
  try {
    const v = JSON.parse(s ?? '[]');
    return Array.isArray(v) ? v : [];
  } catch {
    return [];
  }
};

/** Text found anywhere in a field: % and _ are letters here, not wildcards. */
const contains = (q) => `%${q.replace(/[\\%_]/g, '\\$&')}%`;

export class Tasks {
  /** @param {import('./app.js').App} app */
  constructor(app) {
    this.app = app;
    this.db = app.db;
  }

  // ------------------------------------------------------------ keys

  prefix() {
    return String(this.app.settings.get('tasks.prefix') || 'TASK').toUpperCase();
  }

  key(id) {
    return `${this.prefix()}-${String(id).padStart(4, '0')}`;
  }

  parseKey(value) {
    const m = String(value ?? '').trim().match(/^(?:[a-z][a-z0-9]*-)?0*(\d+)$/i);
    const id = m ? Number(m[1]) : null;
    return isId(id) ? id : null;
  }

  // ------------------------------------------------------------ the stages of one task

  tests(t) {
    return Boolean(t.test_agent || t.tester_id);
  }

  /** Whether the agent still has to make the design before building: it needs one and no person approved it yet. */
  designFirst(t) {
    // Only before the work: a design step is never asked for in the middle of the work.
    return Boolean(t.design) && !t.design_approved_at && (t.status === 'todo' || t.status === 'design');
  }

  /** Who decides a task's design (approves it, or takes the design step away): an admin, the named reviewer, or the approval rule. */
  mayDecideDesign(t, actor) {
    if (!actor) return false;
    if (actor.role === 'admin') return true;
    const o = this.owner(t, 'design');
    return o.by === 'person' ? o.id === actor.id : this.byRule(t, actor);
  }

  /** The page showed the task in `stage`. When it moved on since, the person looks again before deciding. */
  sameStage(cur, stage) {
    if (stage && cur.status !== stage) throw httpError(409, 'tasks.moved', { key: this.key(cur.id) });
  }

  /** The stages this task goes through, in order. The check it is in stays listed, even if switched off since. */
  stagesOf(t) {
    const list = ['todo'];
    if (t.design || t.status === 'design') list.push('design');
    list.push('in_progress', 'review');
    if (this.tests(t) || t.status === 'test') list.push('test');
    if (t.deploy || t.status === 'deploy') list.push('deploy');
    list.push('done');
    return list;
  }

  /** The stage after the one the task is in. */
  nextOf(t) {
    const list = this.stagesOf(t);
    return list[list.indexOf(t.status) + 1] ?? null;
  }

  /**
   * Who does a check: { by: 'agent', file, skill } | { by: 'person', id } | { by: 'rule' }
   * (whoever the approval rule allows). The agent follows the check's own skill
   * or agent file, or else the work's ('' for none).
   */
  owner(t, stage = t.status) {
    if (stage === 'review') return t.review_agent ? { by: 'agent', ...this.stageAgent(t, 'review') } : t.reviewer_id ? { by: 'person', id: t.reviewer_id } : { by: 'rule' };
    if (stage === 'test') return t.test_agent ? { by: 'agent', ...this.stageAgent(t, 'test') } : t.tester_id ? { by: 'person', id: t.tester_id } : { by: 'rule' };
    // A design is always a person's to approve: the reviewer, when that is a person.
    if (stage === 'design') return t.reviewer_id && !t.review_agent ? { by: 'person', id: t.reviewer_id } : { by: 'rule' };
    return { by: 'rule' };
  }

  /** A step a person decides now: a check, or a design that is ready. */
  decidable(t) {
    if (t.archived_at) return false;
    return CHECKS.includes(t.status) || (t.status === 'design' && Boolean(t.design_ready));
  }

  /**
   * Whose move it is: { who: 'agent', stage } (design, work, review or test),
   * { who: 'person', stage, reason? } or { who: 'nobody' }. 'rounds' as the
   * reason: agent checks sent it back too often, so a person looks first.
   */
  turn(t) {
    if (t.archived_at || t.status === 'done') return { who: 'nobody', stage: null };
    const max = Number(this.app.settings.get('agents.maxRounds')) || 3;
    const work = (stage) => (t.agent_rounds >= max ? { who: 'person', stage, reason: 'rounds' } : { who: 'agent', stage });
    if (t.status === 'todo') return work(this.designFirst(t) ? 'design' : 'work');
    if (t.status === 'design') return t.design_ready ? { who: 'person', stage: 'design' } : work('design');
    if (t.status === 'in_progress') return work('work');
    if (t.status === 'deploy') return { who: 'person', stage: 'deploy' };
    return this.owner(t).by === 'agent' && !t.agent_passed ? { who: 'agent', stage: t.status } : { who: 'person', stage: t.status };
  }

  /**
   * What the agent follows in a stage: { file, skill } (an agent file and a skill,
   * '' for none). The work's own; in a check the agent does, the check's own
   * skill or agent file, else the work's.
   */
  stageAgent(t, stage) {
    const work = { file: t.agent_file || '', skill: t.skill || '' };
    if (stage === 'review' && t.review_agent) return t.review_agent_file || t.review_skill ? { file: t.review_agent_file || '', skill: t.review_skill || '' } : work;
    if (stage === 'test' && t.test_agent) return t.test_agent_file || t.test_skill ? { file: t.test_agent_file || '', skill: t.test_skill || '' } : work;
    return work;
  }

  /** The agent file for a stage's prompt: the work's own; in a check, the checking agent's, else the work's. */
  agentFileFor(t, stage) {
    return this.stageAgent(t, stage).file;
  }

  /** Claude Code or Codex: the task's own choice, else what its model says (older tasks), else Hamsi's default model. */
  cliOf(t) {
    if (CLIS.includes(t.cli)) return t.cli;
    const s = this.app.settings;
    return agentOf(t.model || t.p_model || s.get('models.default'), s.get('models.list'));
  }

  /**
   * What the task runs with: { cli, model, effort, auto }. The priority picks the
   * model and effort (Settings → Models). A model set on the task itself (older
   * tasks, the API) wins, with the agent's own effort.
   */
  runWith(t) {
    const s = this.app.settings;
    if (t.model) return { cli: agentOf(t.model, s.get('models.list')), model: t.model, effort: '', auto: false };
    const cli = this.cliOf(t);
    const pick = pickModel(s.get('models.byPriority'), cli, t.priority);
    return { cli, model: pick.model, effort: pick.effort, auto: true };
  }

  /** The approval rule (Settings): admins always, and the assignee, everyone or nobody else. */
  byRule(t, actor) {
    if (!actor) return false;
    if (actor.role === 'admin') return true;
    const rule = this.app.settings.get('tasks.approval');
    if (rule === 'anyone') return true;
    if (rule === 'assignee_or_admin') return t.assignee_id === actor.id;
    return false;
  }

  /** Whether a person may decide the check the task is in, or approve its design. */
  canAct(t, actor) {
    if (!actor || !this.decidable(t)) return false;
    if (actor.role === 'admin') return true;
    const o = this.owner(t);
    return o.by === 'person' ? o.id === actor.id : this.byRule(t, actor);
  }

  /** Whether someone may run the agent for the check the task is in, with their own Claude Code. */
  canRunAgent(t, actor) {
    if (!actor || t.archived_at || !CHECKS.includes(t.status) || this.owner(t).by !== 'agent') return false;
    return t.assignee_id === actor.id || this.canAct(t, actor);
  }

  /** In a check (or a ready design): whether this person may decide it. Otherwise: whether they may reopen or approve by the rule. */
  canApprove(t, actor) {
    return this.decidable(t) ? this.canAct(t, actor) : this.byRule(t, actor);
  }

  /** Whether this person may start an agent run now: the work is the assignee's; a check, whoever may run its agent. */
  canRun(t, actor) {
    if (!actor) return false;
    const turn = this.turn(t);
    if (turn.who !== 'agent') return false;
    if (turn.stage === 'review' || turn.stage === 'test') return this.canRunAgent(t, actor);
    return t.assignee_id ? t.assignee_id === actor.id : true;
  }

  /** Why a person may not decide the check, in words. */
  refusal(t) {
    const o = this.owner(t);
    if (o.by === 'person') return httpError(403, 'tasks.onlyChecker', { name: (t.status === 'test' ? t.ts_name : t.rv_name) ?? '?' });
    return httpError(403, this.app.settings.get('tasks.approval') === 'admin' ? 'tasks.approveAdmin' : 'tasks.approveAssignee');
  }

  // ------------------------------------------------------------ reading

  /** The task with its project and people. With lock, inside a transaction, it waits for others and holds the row. */
  row(idOrKey, { lock = false } = {}) {
    const id = typeof idOrKey === 'number' ? idOrKey : this.parseKey(idOrKey);
    if (!isId(id)) return null;
    return this.db.get(`${BASE_SELECT} WHERE t.id = ?${lock ? ' FOR UPDATE OF t' : ''}`, id);
  }

  async require(idOrKey, opts) {
    const row = await this.row(idOrKey, opts);
    if (!row) throw httpError(404, 'tasks.notFound', { key: String(idOrKey).toUpperCase() });
    return row;
  }

  toJSON(t) {
    if (!t) return null;
    const user = (prefix, id) => (id ? { id, username: t[`${prefix}_username`], name: t[`${prefix}_name`] } : null);
    const inCheck = CHECKS.includes(t.status) && !t.archived_at;
    const turn = this.turn(t);
    const run = this.runWith(t);
    // Who checks: an agent with a skill of its own, with an agent file, or the agent that did the work.
    const checker = (on, skill, file, id) => (on ? (skill ? `skill:${skill}` : file ? `agent:${file}` : 'agent') : (id ?? null));
    return {
      id: t.id,
      key: this.key(t.id),
      project: { id: t.project_id, slug: t.p_slug, name: t.p_name, repo: t.p_repo },
      title: t.title,
      description: t.description,
      acceptance: t.acceptance ? t.acceptance.split('\n').filter((l) => l.trim()) : [],
      // The kind of work (bug, design, …): a type id, or '' for none.
      type: t.type || '',
      area: t.area,
      priority: t.priority,
      status: t.status,
      stage: t.archived_at ? 'archived' : t.status,
      stages: this.stagesOf(t),
      next: t.archived_at ? null : this.nextOf(t),
      // Whose move it is: { who: agent | person | nobody, stage, reason? }.
      turn,
      // A design a person approves before the build: needed, made (waiting for a person), approved.
      design: Boolean(t.design),
      designReady: Boolean(t.design_ready),
      hasDesign: Boolean(t.design_html),
      designNote: t.design_note ?? '',
      designApprovedAt: t.design_approved_at ?? null,
      designApprovedBy: user('dz', t.design_approved_by),
      // A bug fix's lab test (memory/bugfix-lab-test-<KEY>.md), as the agent sent it.
      labTest: t.lab_test ?? '',
      // Agent checks that sent it back in a row; at the limit a person decides.
      agentRounds: t.agent_rounds ?? 0,
      // Someone asked their runner to take the next step.
      runRequested: t.run_requested_by ? { by: t.run_requested_by, at: t.run_requested_at } : null,
      // Their runner takes the next agent step by itself, also after a person decides.
      runAuto: Boolean(t.run_auto_by),
      assignee: user('a', t.assignee_id),
      // The skill the task is given to (skills/<name>/SKILL.md), by name, or null.
      skill: t.skill || null,
      // The agent file that does the work (agents/….md), or null.
      agent: t.agent_file || null,
      // Who checks it: null (nobody named), a person's id, 'agent' (the agent
      // that did the work), 'skill:<name>' (the agent, with that skill) or
      // 'agent:agents/….md' (another agent).
      reviewer: checker(t.review_agent, t.review_skill, t.review_agent_file, t.reviewer_id),
      tester: checker(t.test_agent, t.test_skill, t.test_agent_file, t.tester_id),
      reviewerUser: user('rv', t.reviewer_id),
      testerUser: user('ts', t.tester_id),
      deploy: Boolean(t.deploy),
      // In a check: who does it now (agent | person | rule), and whether the agent passed the last one.
      checkBy: inCheck ? this.owner(t).by : null,
      agentPassed: Boolean(t.agent_passed),
      // Claude Code or Codex, and the model and effort the priority picks for it.
      cli: run.cli,
      cliSet: CLIS.includes(t.cli),
      model: run.model,
      effort: run.effort,
      // A model set on the task itself (older tasks): it wins over the priority.
      modelSet: Boolean(t.model),
      dueDate: t.due_date,
      docs: parseList(t.docs),
      report: t.report,
      reviewNote: t.review_note,
      testNote: t.test_note,
      deployNote: t.deploy_note,
      feedback: t.feedback,
      checks: parseList(t.checks),
      createdBy: user('c', t.created_by),
      approvedBy: user('r', t.approved_by),
      createdAt: t.created_at,
      updatedAt: t.updated_at,
      startedAt: t.started_at,
      submittedAt: t.submitted_at,
      approvedAt: t.approved_at,
      archivedAt: t.archived_at,
      archivePath: t.archive_path,
    };
  }

  /**
   * filters: { project, status, assignee ('me' | 'none' | id), waiting ('me': checks this person
   *            may decide or run), area, priority, model, q, archived (false | true | 'only'), sort, dir, limit }
   */
  async list(filters = {}, viewer = null) {
    const where = [];
    const args = [];
    if (filters.project) {
      const p = await this.app.projects.get(filters.project);
      if (!p) return [];
      where.push('t.project_id = ?');
      args.push(p.id);
    }
    // archived: 'only' → archived tasks, 'all' → everything, anything else → the active list.
    if (filters.archived === 'only') where.push('t.archived_at IS NOT NULL');
    else if (filters.archived !== 'all') where.push('t.archived_at IS NULL');
    if (filters.status) {
      const statuses = String(filters.status).split(',').filter((s) => STATUS_IDS.includes(s));
      if (statuses.length) {
        where.push(`t.status IN (${statuses.map(() => '?').join(',')})`);
        args.push(...statuses);
      }
    }
    if (filters.waiting === 'me') where.push("(t.status IN ('review', 'test', 'deploy') OR (t.status = 'design' AND t.design_ready)) AND t.archived_at IS NULL");
    if (filters.assignee) {
      if (filters.assignee === 'none') where.push('t.assignee_id IS NULL');
      else {
        const id = filters.assignee === 'me' ? viewer?.id : Number(filters.assignee);
        where.push('t.assignee_id = ?');
        args.push(isId(id) ? id : -1);
      }
    }
    for (const field of ['area', 'priority', 'type', 'skill']) {
      if (filters[field]) {
        where.push(`t.${field} = ?`);
        args.push(String(filters[field]));
      }
    }
    if (filters.model) {
      where.push("COALESCE(NULLIF(t.model, ''), NULLIF(p.default_model, ''), ?) = ?");
      args.push(this.app.settings.get('models.default'), String(filters.model));
    }
    if (filters.q) {
      const q = String(filters.q).trim();
      const id = this.parseKey(q);
      where.push("(t.title ILIKE ? ESCAPE '\\' OR t.description ILIKE ? ESCAPE '\\' OR t.id = ?)");
      args.push(contains(q), contains(q), id ?? -1);
    }
    const SORTS = {
      id: 't.id',
      title: 'lower(t.title)',
      status: "CASE t.status WHEN 'todo' THEN 0 WHEN 'design' THEN 1 WHEN 'in_progress' THEN 2 WHEN 'review' THEN 3 WHEN 'test' THEN 4 WHEN 'deploy' THEN 5 ELSE 6 END",
      priority: 't.priority',
      assignee: "lower(COALESCE(a.name, '~'))",
      updated: 't.updated_at',
      due: "COALESCE(t.due_date, '9999')",
      archived: 't.archived_at',
    };
    const sort = SORTS[filters.sort] ?? SORTS.id;
    const dir = filters.dir === 'desc' ? 'DESC' : 'ASC';
    // Empty values sort the way they always did: first going up, last going down.
    const nulls = dir === 'DESC' ? 'NULLS LAST' : 'NULLS FIRST';
    const asked = Math.floor(Number(filters.limit));
    const limit = asked >= 1 ? Math.min(asked, 5000) : 2000;
    const sql = `${BASE_SELECT} ${where.length ? 'WHERE ' + where.join(' AND ') : ''} ORDER BY ${sort} ${dir} ${nulls}, t.id ${dir} LIMIT ${limit}`;
    let rows = await this.db.all(sql, ...args);
    if (filters.waiting === 'me') rows = rows.filter((t) => this.canAct(t, viewer) || this.canRunAgent(t, viewer));
    return rows.map((t) => this.toJSON(t));
  }

  async events(taskId) {
    const rows = await this.db.all(
      `SELECT e.*, u.username, u.name FROM events e LEFT JOIN users u ON u.id = e.user_id
       WHERE e.task_id = ? ORDER BY e.id`,
      taskId,
    );
    return rows.map((e) => ({ id: e.id, type: e.type, at: e.created_at, by: e.user_id ? { id: e.user_id, username: e.username, name: e.name } : null, data: JSON.parse(e.data) }));
  }

  async logEvent(task, actor, type, data = {}) {
    await this.db.run(
      'INSERT INTO events (task_id, project_id, user_id, type, data, created_at) VALUES (?, ?, ?, ?, ?, ?)',
      task.id,
      task.project_id,
      actor?.id ?? null,
      type,
      JSON.stringify(data),
      now(),
    );
  }

  // ------------------------------------------------------------ validation

  /** A person by id or username. */
  person(v) {
    return /^\d+$/.test(String(v)) ? this.app.users.get(Number(v)) : this.app.users.byUsername(v);
  }

  /** An agent file of the project: checked, and kept as its docs folder spells it. */
  agentPath(project, rel) {
    const clean = String(rel ?? '').replace(/\\/g, '/').replace(/^\/+/, '');
    const agent = project ? readAgent(this.app.projects.docs(project), clean) : null;
    if (!agent) throw httpError(400, 'tasks.agentFile', { path: clean });
    return agent.path;
  }

  /** A skill of the project, by name: checked, and kept as its folder spells it. */
  skillName(project, name) {
    const clean = String(name ?? '').trim();
    const skill = project ? readSkill(this.app.projects.skillsContext(project), clean) : null;
    if (!skill) throw httpError(400, 'tasks.skill', { name: clean.slice(0, 64) });
    return skill.name;
  }

  async clean(fields, { creating, project = null }) {
    const out = {};
    if (creating || fields.title !== undefined) {
      const title = String(fields.title ?? '').replace(/\s+/g, ' ').trim();
      if (!title) throw httpError(400, 'tasks.title');
      out.title = title.slice(0, 200);
    }
    if (fields.description !== undefined) out.description = String(fields.description ?? '').slice(0, 20000);
    if (fields.acceptance !== undefined) {
      const lines = Array.isArray(fields.acceptance) ? fields.acceptance : String(fields.acceptance ?? '').split('\n');
      out.acceptance = lines.map((l) => String(l).replace(/^\s*[-*]\s*(\[[ xX]\]\s*)?/, '').trim()).filter(Boolean).slice(0, 30).join('\n');
    }
    // The task's docs folder (the "area" column): one of the project's docs folders, kept as
    // the folder spells it, or none. An older free-text area stays until it is changed.
    if (fields.area !== undefined) {
      const want = cleanFolder(fields.area);
      const found = want && project ? this.app.projects.docs(project).folder(want) : null;
      if (want && !found) throw httpError(400, 'tasks.folder', { path: want.slice(0, 120) });
      out.area = found?.path ?? '';
    }
    // The kind of work: one of the project's types, or none.
    if (fields.type !== undefined) {
      const id = typeId(fields.type);
      if (id && !(project && typeOf(this.app.projects.docs(project), id))) throw httpError(400, 'tasks.type', { type: String(fields.type).slice(0, 40) });
      out.type = id;
    }
    if (fields.design !== undefined) out.design = fields.design === true || fields.design === 'true';
    if (fields.priority !== undefined) {
      const p = String(fields.priority || 'P2').toUpperCase();
      if (!PRIORITIES.some((x) => x.id === p)) throw httpError(400, 'tasks.priority');
      out.priority = p;
    }
    // Claude Code or Codex. A model set on the task (older tasks) goes with a new choice:
    // from then on the priority picks the model.
    if (fields.cli !== undefined) {
      const cli = String(fields.cli ?? '').trim().toLowerCase();
      if (cli && !CLIS.includes(cli)) throw httpError(400, 'tasks.cli');
      out.cli = cli;
      if (fields.model === undefined) out.model = '';
    }
    if (fields.model !== undefined) {
      // The model goes onto command lines (the runner's `claude --model`): only a plain model ID.
      // Empty: the priority picks it.
      const model = String(fields.model ?? '').trim();
      if (model && !isModelId(model)) throw httpError(400, 'tasks.model');
      out.model = model;
    }
    if (fields.dueDate !== undefined) {
      const d = fields.dueDate ? String(fields.dueDate).slice(0, 10) : null;
      if (d && !/^\d{4}-\d{2}-\d{2}$/.test(d)) throw httpError(400, 'tasks.due');
      out.due_date = d;
    }
    if (fields.docs !== undefined) {
      const docs = (Array.isArray(fields.docs) ? fields.docs : []).map((d) => String(d).replace(/\\/g, '/').replace(/^\/+/, '')).filter(Boolean);
      const unique = [...new Set(docs)];
      if (unique.length > MAX_DOCS) throw httpError(400, 'tasks.tooManyDocs', { n: MAX_DOCS });
      out.docs = JSON.stringify(unique);
    }
    if (fields.assignee !== undefined) {
      if (fields.assignee === null || fields.assignee === '' || fields.assignee === 'none') out.assignee_id = null;
      else {
        const user = await this.person(fields.assignee);
        if (!user || !user.active) throw httpError(400, 'tasks.assignee');
        out.assignee_id = user.id;
      }
    }
    // The skill the task is given to: one of the project's skills, or none.
    if (fields.skill !== undefined) out.skill = fields.skill ? this.skillName(project, fields.skill) : '';
    // The agent that does the work: an agent file of the project, or none.
    if (fields.agent !== undefined) out.agent_file = fields.agent ? this.agentPath(project, fields.agent) : '';
    // Who reviews and who tests: nobody named (null), the agent that did the work
    // ('agent'), the agent with a skill of its own ('skill:<name>'), another agent
    // ('agent:agents/….md') or a person.
    for (const [field, idCol, agentCol, fileCol, skillCol] of [
      ['reviewer', 'reviewer_id', 'review_agent', 'review_agent_file', 'review_skill'],
      ['tester', 'tester_id', 'test_agent', 'test_agent_file', 'test_skill'],
    ]) {
      const v = fields[field];
      if (v === undefined) continue;
      const text = String(v ?? '');
      if (v === null || v === '' || v === 'none') Object.assign(out, { [idCol]: null, [agentCol]: false, [fileCol]: '', [skillCol]: '' });
      else if (v === 'agent') Object.assign(out, { [idCol]: null, [agentCol]: true, [fileCol]: '', [skillCol]: '' });
      else if (text.startsWith('skill:')) Object.assign(out, { [idCol]: null, [agentCol]: true, [fileCol]: '', [skillCol]: this.skillName(project, text.slice(6)) });
      else if (text.startsWith('agent:')) Object.assign(out, { [idCol]: null, [agentCol]: true, [fileCol]: this.agentPath(project, text.slice(6)), [skillCol]: '' });
      else {
        const user = await this.person(v);
        if (!user || !user.active) throw httpError(400, `tasks.${field}`);
        Object.assign(out, { [idCol]: user.id, [agentCol]: false, [fileCol]: '', [skillCol]: '' });
      }
    }
    if (fields.deploy !== undefined) out.deploy = fields.deploy === true || fields.deploy === 'true';
    return out;
  }

  /**
   * What a new task in the project starts with. Someone no longer active is
   * left out; an agent file that is gone too (a check falls back to the agent
   * that does the work).
   */
  async flowDefaults(project) {
    const f = flowOf(project);
    const docs = this.app.projects.docs(project);
    const agent = (rel) => (rel && readAgent(docs, rel) ? rel : null);
    const skill = (name) => Boolean(name && readSkill(this.app.projects.skillsContext(project), name));
    const who = async (x) => {
      if (x === 'agent') return 'agent';
      if (typeof x === 'string' && x.startsWith('agent:')) return agent(x.slice(6)) ? x : 'agent';
      if (typeof x === 'string' && x.startsWith('skill:')) return skill(x.slice(6)) ? x : 'agent';
      return isId(x) && (await this.app.users.get(x))?.active ? x : null;
    };
    return this.clean(
      { skill: skill(f.skill) ? f.skill : '', agent: agent(f.agent) ?? '', reviewer: await who(f.reviewer), tester: await who(f.tester), deploy: f.deploy, design: false, cli: f.cli ?? '' },
      { creating: false, project },
    );
  }

  /** Naming who checks a task hands them its approval: where only admins approve, only admins name them. */
  checkFlowChange(v, current, actor) {
    if (actor?.role === 'admin' || this.app.settings.get('tasks.approval') !== 'admin') return;
    // Adding a person's design approval is always fine; taking one away is not.
    const changed = (k) => k in v && String(v[k] ?? '') !== String(current[k] ?? '') && !(k === 'design' && v[k] === true);
    if (FLOW.some(changed)) throw httpError(403, 'tasks.flowAdmin');
  }

  // ------------------------------------------------------------ writing

  /** Run `fn` with the task's row locked: someone acting on it at the same moment waits until this is done. */
  locked(idOrRow, fn) {
    const id = typeof idOrRow === 'object' ? idOrRow.id : idOrRow;
    return this.db.tx(async () => fn(await this.require(id, { lock: true })));
  }

  /** After a change: tell open pages, and answer with the task as it is now. */
  async finish(id) {
    const fresh = await this.require(id);
    this.changed(fresh);
    return this.toJSON(fresh);
  }

  /** What a type fills in for a new task of the project: its skill (or agent), checks and design step, as columns. */
  async typeFields(project, id) {
    const docs = this.app.projects.docs(project);
    const type = typeOf(docs, typeId(id));
    if (!type) return {};
    const ctx = this.app.projects.skillsContext(project);
    const has = { agent: (rel) => Boolean(readAgent(docs, rel)), skill: (name) => Boolean(readSkill(ctx, name)) };
    return this.clean(typeDefaults(type, has), { creating: false, project });
  }

  async create(fields, actor) {
    const project = await this.app.projects.require(fields.project);
    // The project's defaults, then the type's: picking a bug fix brings its agent and checks.
    const defaults = { ...(await this.flowDefaults(project)), ...(fields.type ? await this.typeFields(project, fields.type) : {}) };
    const asked = await this.clean({ priority: 'P2', ...fields }, { creating: true, project });
    this.checkFlowChange(asked, defaults, actor);
    const v = { ...defaults, ...asked };
    // A new task starts at the beginning: the design (when it needs one) and the checks come after.
    const status = fields.status === 'in_progress' ? (v.design ? 'design' : 'in_progress') : 'todo';
    const ts = now();
    // The number comes from a sequence, so a deleted or purged task's number is never
    // given out again: its history and old links still point to it.
    const id = await this.db.tx(async () => {
      const { id } = await this.db.get(
        `INSERT INTO tasks (project_id, title, description, acceptance, area, priority, status, assignee_id, model, due_date, docs,
           reviewer_id, review_agent, tester_id, test_agent, deploy, agent_file, review_agent_file, test_agent_file,
           type, design, skill, review_skill, test_skill, cli, created_by, created_at, updated_at, started_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?) RETURNING id`,
        project.id,
        v.title,
        v.description ?? '',
        v.acceptance ?? '',
        v.area ?? '',
        v.priority,
        status,
        v.assignee_id ?? null,
        v.model ?? '',
        v.due_date ?? null,
        v.docs ?? '[]',
        v.reviewer_id ?? null,
        v.review_agent ?? false,
        v.tester_id ?? null,
        v.test_agent ?? false,
        v.deploy ?? false,
        v.agent_file ?? '',
        v.review_agent_file ?? '',
        v.test_agent_file ?? '',
        v.type ?? '',
        v.design ?? false,
        v.skill ?? '',
        v.review_skill ?? '',
        v.test_skill ?? '',
        v.cli ?? '',
        actor?.id ?? null,
        ts,
        ts,
        status === 'todo' ? null : ts,
      );
      const row = await this.row(id);
      await this.logEvent(row, actor, 'created', { title: row.title });
      if (row.assignee_id) await this.logEvent(row, actor, 'assigned', { to: row.a_name, toId: row.assignee_id });
      return id;
    });
    const row = await this.row(id);
    if (row.assignee_id && row.assignee_id !== actor?.id) this.app.notify.assigned(row, actor);
    this.changed(row);
    return this.toJSON(row);
  }

  async update(idOrKey, patchIn, actor) {
    const first = await this.require(idOrKey);
    if (first.archived_at) throw httpError(409, 'tasks.archivedEdit', { key: this.key(first.id) });
    const project = await this.app.projects.get(first.project_id);
    const patch = { ...patchIn };
    // A type the project no longer has stays on the task it is already on.
    if (patch.type !== undefined && typeId(patch.type) === first.type) delete patch.type;
    const v = await this.clean(patch, { creating: false, project });
    // A task that has not started takes the new type's design step, unless the design is set too.
    if (v.type !== undefined && patch.design === undefined && first.status === 'todo') {
      const type = typeOf(this.app.projects.docs(project), v.type);
      v.design = Boolean(type?.design);
    }
    const { row, keys } = await this.locked(first, async (row) => {
      if (row.archived_at) throw httpError(409, 'tasks.archivedEdit', { key: this.key(row.id) });
      // In a check or in Design, who decides stays who it is.
      const inCheck = CHECKS.includes(row.status) || row.status === 'design';
      // Under "assignee or admin", taking over a task in a check would let anyone approve it.
      if ('assignee_id' in v && v.assignee_id !== row.assignee_id && inCheck && actor?.role !== 'admin') {
        throw httpError(403, 'tasks.reviewReassign');
      }
      this.checkFlowChange(v, row, actor);
      // Who decides the check the task is in stays who it is, unless an admin changes it.
      if (inCheck && actor?.role !== 'admin') {
        const before = this.owner(row);
        const after = this.owner({ ...row, ...v });
        if (before.by !== after.by || before.id !== after.id || before.file !== after.file || before.skill !== after.skill) throw httpError(403, 'tasks.checkReassign');
      }
      const keys = Object.keys(v).filter((k) => String(v[k] ?? '') !== String(row[k] ?? ''));
      if (!keys.length) return { row, keys };
      // A design step is added before the work starts. Taking it away decides the design: only who may approve it does.
      if (keys.includes('design')) {
        if (v.design && !['todo', 'design'].includes(row.status)) throw httpError(409, 'tasks.designLate', { key: this.key(row.id) });
        if (!v.design && !this.mayDecideDesign(row, actor)) throw httpError(403, 'tasks.designOff');
      }
      // No design step any more: a task in Design goes on to the work.
      const extra = keys.includes('design') && !v.design && row.status === 'design' ? { status: 'in_progress', design_ready: false } : {};
      const set = { ...Object.fromEntries(keys.map((k) => [k, v[k]])), ...extra };
      await this.db.run(`UPDATE tasks SET ${Object.keys(set).map((k) => `${k} = ?`).join(', ')}, updated_at = ? WHERE id = ?`, ...Object.values(set), now(), row.id);
      const edited = [...new Set(keys.filter((k) => k !== 'assignee_id').map((k) => FIELD_NAME[k] ?? k))];
      if (edited.length) await this.logEvent(row, actor, 'edited', { fields: edited });
      if (keys.includes('assignee_id')) {
        const to = v.assignee_id ? await this.app.users.get(v.assignee_id) : null;
        await this.logEvent(row, actor, 'assigned', { from: row.a_name ?? null, to: to?.name ?? null, toId: to?.id ?? null });
      }
      return { row, keys };
    });
    if (keys.includes('assignee_id') && v.assignee_id && v.assignee_id !== actor?.id) this.app.notify.assigned(await this.row(row.id), actor);
    if (patch.status !== undefined && patch.status !== row.status) return this.transition(await this.require(row.id), patch.status, actor, patch);
    const fresh = await this.require(row.id);
    if (keys.length) this.changed(fresh);
    return this.toJSON(fresh);
  }

  /** Status changes go through the stage rules: back to the work, or forward one check at a time. */
  transition(row, status, actor, extra = {}) {
    if (!STATUS_IDS.includes(status)) throw httpError(400, 'tasks.status');
    const note = extra.reviewNote ?? extra.note ?? '';
    if (status === 'todo') return this.moveBack(row, actor);
    // Design is where a task that needs one starts.
    if (status === 'design') {
      if (row.status === 'todo') return this.start(row, actor);
      throw httpError(409, 'tasks.oneStep');
    }
    if (status === 'in_progress') {
      // From Design, on to the work: a person approves the design.
      if (row.status === 'design') return this.approveDesign(row, actor, { note });
      return CHECKS.includes(row.status) ? this.requestChanges(row, actor, note) : this.start(row, actor);
    }
    if (status === 'review' && !CHECKS.includes(row.status)) return this.submit(row, actor, extra.report ?? row.report);
    if (CHECKS.includes(row.status) && status === this.nextOf(row)) return this.approve(row, actor, { note, checks: extra.checks });
    throw httpError(409, 'tasks.oneStep');
  }

  /** The new status and its history line, in the transaction of the step that holds the lock. */
  async write(row, status, actor, eventType, data, extraSet = {}) {
    // A new stage starts without the agent's word on the last one, and a design waits only once it is sent.
    const sets = { status, updated_at: now(), agent_passed: false, design_ready: false, ...extraSet };
    const keys = Object.keys(sets);
    await this.db.run(`UPDATE tasks SET ${keys.map((k) => `${k} = ?`).join(', ')} WHERE id = ?`, ...keys.map((k) => sets[k]), row.id);
    await this.logEvent(row, actor, eventType, data);
  }

  async moveBack(row, actor) {
    await this.locked(row, (cur) => this.write(cur, 'todo', actor, 'moved', { to: 'todo' }));
    return this.finish(row.id);
  }

  /** Mark a task as being worked on (from the web or when Claude Code fetches its prompt). A task that needs a design starts in Design. */
  async start(row, actor, { via = 'web' } = {}) {
    const moved = await this.locked(row, async (cur) => {
      if (cur.archived_at) throw httpError(409, 'tasks.archived');
      if (cur.status === 'in_progress' || cur.status === 'design') return false;
      if (cur.status === 'done') throw httpError(409, 'tasks.done');
      if (CHECKS.includes(cur.status)) throw httpError(409, 'tasks.inCheck', { key: this.key(cur.id) });
      const extra = { started_at: cur.started_at ?? now() };
      if (!cur.assignee_id && actor) extra.assignee_id = actor.id;
      await this.write(cur, this.designFirst(cur) ? 'design' : 'in_progress', actor, 'started', { via }, extra);
      return true;
    });
    if (!moved) return this.toJSON(await this.require(row.id));
    return this.finish(row.id);
  }

  /** A file of the docs folder, when the folder is on this computer: '' when it is not there. */
  docFile(docs, rel) {
    try {
      const abs = docs.abs(rel);
      return fs.existsSync(abs) ? fs.readFileSync(abs, 'utf8') : '';
    } catch {
      return '';
    }
  }

  /** Keep the docs folder's copy of a file the agent sent from its computer. Best effort. */
  saveDocFile(project, docs, rel, content) {
    try {
      if (!fs.existsSync(docs.root) || this.docFile(docs, rel) === content) return;
      writeText(docs.abs(rel), content);
      this.app.bus.emit('change', { type: 'docs', project: project.slug, path: rel });
    } catch (err) {
      console.error(`  ! Could not save ${rel}: ${err.message}`);
    }
  }

  /**
   * Hand the work over, with Claude's (or the person's) report. When the design
   * comes first, this is the design: it waits in Design for a person. A bug fix
   * an agent sends needs its lab test. `files` is what Claude sent with the
   * report ({ design, labTest }); without it, the docs folder's copy counts.
   */
  async submit(row, actor, report = '', { via = 'web', files = {} } = {}) {
    const text = String(report ?? '').slice(0, MAX_NOTE);
    const key = this.key(row.id);
    const project = await this.app.projects.require(row.project_id);
    const docs = this.app.projects.docs(project);
    const type = typeOf(docs, row.type);
    const sent = (v) => (typeof v === 'string' ? v : '');
    const design = sent(files.design) || this.docFile(docs, designPath(key));
    const labTest = sent(files.labTest) || (type?.labtest ? this.docFile(docs, labTestPath(key)) : '');
    const outcome = await this.locked(row, async (cur) => {
      if (cur.archived_at || cur.status === 'done') throw httpError(409, 'tasks.done');
      // Past Review, the work comes back only through "send back".
      if (cur.status === 'test' || cur.status === 'deploy') throw httpError(409, 'tasks.inCheck', { key });
      if (cur.status === 'design' && cur.design_ready) throw httpError(409, 'tasks.designWaiting', { key });
      const started = cur.started_at ?? now();
      if (this.designFirst(cur)) {
        if (!design.trim()) throw httpError(400, 'tasks.designMissing', { path: designPath(key) });
        if (design.length > MAX_DESIGN) throw httpError(413, 'tasks.designTooBig');
        await this.write(cur, 'design', actor, 'design_ready', { via, report: text.slice(0, 280) }, { design_ready: true, design_html: design, design_note: text, started_at: started });
        return 'design';
      }
      if (via === 'agent' && type?.labtest && !labTest.trim()) throw httpError(400, 'tasks.labTestMissing', { path: labTestPath(key) });
      const lab = labTest ? { lab_test: labTest.slice(0, MAX_LAB_TEST) } : {};
      await this.write(cur, 'review', actor, 'submitted', { via, report: text.slice(0, 280) }, { report: text, submitted_at: now(), started_at: started, ...lab });
      return 'review';
    });
    // The docs folder keeps what Claude sent from its computer.
    if (outcome === 'design' && sent(files.design)) this.saveDocFile(project, docs, designPath(key), design);
    if (outcome === 'review' && sent(files.labTest)) this.saveDocFile(project, docs, labTestPath(key), labTest);
    const result = await this.finish(row.id);
    const fresh = await this.row(row.id);
    await this.remember(fresh);
    this.app.notify.check(fresh, actor);
    if (outcome === 'design') return result;
    if (this.app.settings.get('notify.submitted')) {
      // An email is best-effort: it never undoes or fails the step.
      await this.app.notify.submitted(fresh, actor).catch(() => {});
    }
    return result;
  }

  /**
   * A person passes the check the task is in, to the next stage. From the last
   * check the task is done and archived: that step is always a person's.
   */
  async approve(row, actor, { note = '', checks, stage = null } = {}) {
    if (row.status === 'design') return this.approveDesign(row, actor, { note, stage });
    const text = String(note ?? '').trim().slice(0, MAX_NOTE);
    const finished = await this.locked(row, async (cur) => {
      if (cur.archived_at || cur.status === 'done') throw httpError(409, 'tasks.done');
      this.sameStage(cur, stage);
      if (!CHECKS.includes(cur.status)) throw httpError(409, 'tasks.submitFirst');
      if (!this.canAct(cur, actor)) throw this.refusal(cur);
      const next = this.nextOf(cur);
      const byAgent = this.owner(cur).by === 'agent';
      // The agent decides its own check. After it passed the last one, a person finishes the task.
      if (byAgent && !(next === 'done' && cur.agent_passed)) throw httpError(409, 'tasks.agentCheck', { key: this.key(cur.id) });
      // A person decided: the agents' back and forth starts counting again.
      const sets = { agent_rounds: 0 };
      // A person's empty note keeps the agent's report.
      if (text || !byAgent) sets[NOTE[cur.status]] = text;
      if (Array.isArray(checks)) sets.checks = JSON.stringify(checks.map(Number).filter(Number.isInteger));
      if (next === 'done') {
        // Done: no runner takes a step of it any more.
        Object.assign(sets, { approved_at: now(), approved_by: actor.id, run_requested_by: null, run_requested_at: null, run_auto_by: null });
        await this.write(
          cur,
          'done',
          actor,
          'approved',
          { stage: cur.status, assigneeId: cur.assignee_id, assignee: cur.a_name ?? null, title: cur.title, project: cur.p_name, note: text.slice(0, 4000) },
          sets,
        );
        return true;
      }
      await this.write(cur, next, actor, 'passed', { stage: cur.status, note: text.slice(0, 4000) }, sets);
      return false;
    });
    if (finished) await this.app.archive.archiveTask(await this.require(row.id), actor);
    else this.app.notify.check(await this.row(row.id), actor);
    await this.remember(row.id);
    // On to an agent's check (a test by the agent): the runner takes it.
    if (!finished) await this.autoQueue(row.id);
    return this.finish(row.id);
  }

  /**
   * A person approves the design the agent made: the agent builds it next. Only a
   * signed-in person does this, never an agent's token.
   */
  async approveDesign(row, actor, { note = '', stage = null } = {}) {
    const text = String(note ?? '').trim().slice(0, MAX_NOTE);
    const key = this.key(row.id);
    await this.locked(row, async (cur) => {
      this.sameStage(cur, stage);
      if (cur.archived_at || cur.status !== 'design') throw httpError(409, 'tasks.notInDesign', { key });
      if (!cur.design_ready) throw httpError(409, 'tasks.designNotReady', { key });
      if (!this.canAct(cur, actor)) throw this.refusal(cur);
      await this.write(cur, 'in_progress', actor, 'design_approved', { note: text.slice(0, 4000) }, { design_approved_at: now(), design_approved_by: actor.id, agent_rounds: 0, feedback: '' });
    });
    const fresh = await this.row(row.id);
    await this.remember(fresh);
    this.app.notify.designApproved(fresh, actor, text);
    // Approved: the build goes on by itself on the computer that runs the task.
    await this.autoQueue(row.id);
    return this.finish(row.id);
  }

  /** Send the work back from a check (or a design back to the designing), with feedback for the next attempt. */
  async requestChanges(row, actor, note = '', { stage = null } = {}) {
    const text = String(note ?? '').trim().slice(0, MAX_NOTE);
    const from = await this.locked(row, async (cur) => {
      this.sameStage(cur, stage);
      if (cur.status === 'design' && cur.design_ready && !cur.archived_at) {
        await this.write(cur, 'design', actor, 'changes_requested', { stage: 'design', note: text.slice(0, 4000) }, { feedback: text, agent_rounds: 0 });
        return 'design';
      }
      if (!CHECKS.includes(cur.status) || cur.archived_at) throw httpError(409, 'tasks.sendBack');
      await this.write(cur, 'in_progress', actor, 'changes_requested', { stage: cur.status, note: text.slice(0, 4000) }, { [NOTE[cur.status]]: text, feedback: text, agent_rounds: 0 });
      return cur.status;
    });
    const fresh = await this.row(row.id);
    await this.remember(fresh);
    this.app.notify.changesRequested(fresh, actor, text, from);
    // Sent back: the agent works on the feedback, on the computer that runs the task.
    await this.autoQueue(row.id);
    return this.finish(row.id);
  }

  /**
   * The agent's report on a check it does (Review or Test). Its last line says
   * "VERDICT: PASS" (on to the next stage) or "VERDICT: CHANGES" (back to the
   * work, with the report as feedback). After the last check the task waits
   * for a person. Returns { verdict, stage, status, waiting, task }.
   */
  async agentReport(row, actor, report, { via = 'agent', stage: shown = null } = {}) {
    const text = String(report ?? '').trim().slice(0, MAX_NOTE);
    const verdict = verdictOf(text);
    const out = await this.locked(row, async (cur) => {
      this.sameStage(cur, shown);
      if (cur.archived_at || cur.status === 'done') throw httpError(409, 'tasks.done');
      if (!CHECKS.includes(cur.status) || this.owner(cur).by !== 'agent') throw httpError(409, 'tasks.notAgentCheck', { key: this.key(cur.id) });
      if (!this.canRunAgent(cur, actor)) throw httpError(403, 'tasks.agentWho');
      if (!verdict) throw httpError(400, 'tasks.verdict');
      const stage = cur.status;
      // The history says the agent decided, run by the person whose token (or paste) brought its report.
      const said = { stage, agent: true, via };
      if (verdict === 'changes') {
        // One more round between agents: at the limit, a person decides the next step.
        const rounds = (cur.agent_rounds ?? 0) + 1;
        await this.write(cur, 'in_progress', actor, 'changes_requested', { ...said, note: text.slice(0, 600), rounds }, { [NOTE[stage]]: text, feedback: text, agent_rounds: rounds });
        return { verdict, stage, status: 'in_progress', waiting: false };
      }
      const next = this.nextOf(cur);
      if (next === 'done') {
        // Only a person finishes a task: it waits here, with the agent's word.
        await this.write(cur, stage, actor, 'passed', { ...said, waiting: true }, { [NOTE[stage]]: text, agent_passed: true });
        return { verdict, stage, status: stage, waiting: true };
      }
      await this.write(cur, next, actor, 'passed', said, { [NOTE[stage]]: text });
      return { verdict, stage, status: next, waiting: false };
    });
    const fresh = await this.row(row.id);
    await this.remember(fresh);
    if (out.verdict === 'changes') this.app.notify.changesRequested(fresh, actor, text, out.stage);
    else if (!out.waiting) this.app.notify.check(fresh, actor);
    this.changed(fresh);
    return { ...out, task: this.toJSON(fresh) };
  }

  /** Bring an archived (or done) task back to To Do. Its archive record moves to the trash. */
  async reopen(idOrKey, actor) {
    const first = await this.require(idOrKey);
    const before = await this.locked(first, async (cur) => {
      if (!this.byRule(cur, actor)) throw httpError(403, 'tasks.reopen');
      // Only a finished task comes back: one in the middle keeps its notes and approvals.
      if (!cur.archived_at && cur.status !== 'done') throw httpError(409, 'tasks.reopenActive', { key: this.key(cur.id) });
      // The notes belong to the old record; a reopened task starts clean, and a design is approved again.
      await this.write(cur, 'todo', actor, 'reopened', {}, {
        archived_at: null,
        archive_path: null,
        approved_at: null,
        approved_by: null,
        review_note: '',
        test_note: '',
        deploy_note: '',
        feedback: '',
        design_approved_at: null,
        design_approved_by: null,
        lab_test: '',
        agent_rounds: 0,
        run_requested_by: null,
        run_requested_at: null,
        run_auto_by: null,
      });
      return cur;
    });
    if (before.archived_at) await this.app.archive.removeFile(before, { trash: true });
    await this.remember(first.id);
    return this.finish(first.id);
  }

  /** After agent checks sent it back too often, a person lets the agent go on. */
  async continueAgent(row, actor) {
    await this.locked(row, async (cur) => {
      if (cur.archived_at) throw httpError(409, 'tasks.archived');
      if (cur.assignee_id !== actor?.id && !this.byRule(cur, actor)) throw httpError(403, 'tasks.continueWho');
      if (!cur.agent_rounds) return;
      await this.db.run('UPDATE tasks SET agent_rounds = 0, updated_at = ? WHERE id = ?', now(), cur.id);
      await this.logEvent(cur, actor, 'continued', { rounds: cur.agent_rounds });
    });
    await this.remember(row.id);
    await this.autoQueue(row.id);
    return this.finish(row.id);
  }

  // ------------------------------------------------------------ the runner's queue

  /**
   * Ask your own runner (python docs/hamsi.py watch) to take the task's next step.
   * From then on it takes every agent step of the task: after a person approves
   * the design, passes a check or sends the work back, the next step is queued
   * for it again (autoQueue), until the task is done or someone cancels.
   */
  async requestRun(row, actor) {
    await this.locked(row, async (cur) => {
      if (!this.canRun(cur, actor)) throw httpError(403, 'tasks.runWho', { key: this.key(cur.id) });
      await this.db.run('UPDATE tasks SET run_requested_by = ?, run_requested_at = ?, run_auto_by = ? WHERE id = ?', actor.id, now(), actor.id, cur.id);
    });
    return this.finish(row.id);
  }

  async cancelRun(row, actor) {
    await this.db.run(
      'UPDATE tasks SET run_requested_by = NULL, run_requested_at = NULL, run_auto_by = NULL WHERE id = ? AND (run_requested_by = ? OR run_auto_by = ? OR ?)',
      row.id,
      actor.id,
      actor.id,
      actor.role === 'admin',
    );
    return this.finish(row.id);
  }

  /**
   * A person decided (approved the design, passed a check, sent the work back,
   * let the agent go on). When someone runs this task on their computer and the
   * next step is their agent's, queue it for their runner: the work goes on by
   * itself. Best effort: it never undoes or fails the decision.
   */
  async autoQueue(id) {
    try {
      const row = await this.row(id);
      if (!row?.run_auto_by || row.archived_at || row.run_requested_by) return false;
      const user = await this.app.users.get(row.run_auto_by);
      if (!user?.active || !this.canRun(row, user)) return false;
      const hit = await this.db.get('UPDATE tasks SET run_requested_by = ?, run_requested_at = ? WHERE id = ? AND run_requested_by IS NULL RETURNING id', user.id, now(), row.id);
      if (hit) this.changed(row);
      return Boolean(hit);
    } catch (err) {
      console.error(`  ! Could not queue the next step of ${this.key(id)}: ${err.message}`);
      return false;
    }
  }

  /** The tasks waiting for this person's runner, oldest first. */
  async queued(user, projectId = null) {
    const rows = await this.db.all(
      `SELECT id FROM tasks WHERE run_requested_by = ? AND archived_at IS NULL${projectId ? ' AND project_id = ?' : ''} ORDER BY run_requested_at, id LIMIT 20`,
      ...[user.id, projectId].filter((v) => v !== null),
    );
    return rows.map((r) => this.key(r.id));
  }

  /** A runner takes a task off the queue. Only one runner gets it. */
  async claimRun(row, user) {
    const hit = await this.db.get('UPDATE tasks SET run_requested_by = NULL, run_requested_at = NULL WHERE id = ? AND run_requested_by = ? RETURNING id', row.id, user.id);
    if (hit) this.changed(row);
    return Boolean(hit);
  }

  /** A page was renamed: open tasks that picked it follow the new name. */
  renameDoc(projectId, from, to) {
    return this.db.tx(async () => {
      const rows = await this.db.all(
        "SELECT id, docs FROM tasks WHERE project_id = ? AND archived_at IS NULL AND docs LIKE ? ESCAPE '\\' ORDER BY id FOR UPDATE",
        projectId,
        contains(from),
      );
      for (const r of rows) {
        const list = parseList(r.docs);
        if (list.includes(from)) await this.db.run('UPDATE tasks SET docs = ? WHERE id = ?', JSON.stringify(list.map((p) => (p === from ? to : p))), r.id);
      }
      // An agent file moved: tasks that use it follow. Moved out of agents/, it is no agent any more.
      const target = isAgentPath(to) ? to : '';
      for (const col of AGENT_COLUMNS) {
        await this.db.run(`UPDATE tasks SET ${col} = ? WHERE project_id = ? AND archived_at IS NULL AND ${col} = ?`, target, projectId, from);
      }
    });
  }

  async remove(idOrKey, actor) {
    const first = await this.require(idOrKey);
    if (actor?.role !== 'admin' && first.created_by !== actor?.id) throw httpError(403, 'tasks.delete');
    await this.locked(first, async (cur) => {
      await this.logEvent(cur, actor, 'deleted', { title: cur.title });
      await this.db.run('DELETE FROM tasks WHERE id = ?', cur.id);
    });
    await this.app.archive.removeMemory(first).catch(() => {});
    await this.app.attachments.removeAll(first).catch(() => {});
    this.changed(first);
    return { ok: true };
  }

  /**
   * After a step: rewrite the task's note in memory/, so the next person or
   * agent knows what happened. Best-effort: a failed write never undoes the step.
   */
  async remember(idOrRow) {
    const id = typeof idOrRow === 'object' ? idOrRow?.id : idOrRow;
    try {
      const row = await this.row(id);
      if (row) await this.app.archive.writeMemory(row);
    } catch (err) {
      console.error(`  ! Could not write the memory note of ${this.key(id)}: ${err.message}`);
    }
  }

  changed(row) {
    this.app.bus.emit('change', { type: 'task', key: this.key(row.id), project: row.p_slug ?? null });
  }
}

export { userRef };
