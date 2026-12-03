// The archive: every approved task becomes a Markdown file in the project's
// Docs (docs/archive/<YYYY-MM>/<KEY>-<slug>.md) and leaves the active task
// list, so it stays short. Old archive entries can be cleared out.

import fs from 'node:fs';
import path from 'node:path';
import { now } from './db.js';
import { formatTable } from './lib/mdtable.js';
import { slugify } from './lib/text.js';
import { writeText } from './lib/fsutil.js';
import { localStamp, zoneName } from './lib/time.js';
import { t, STRINGS } from './i18n.js';
import { childDir, readAgent, MEMORY_DIR } from './agentfiles.js';
import { typeOf } from './tasktypes.js';

const STAGE_NAMES = { todo: 'To Do', design: 'Design', in_progress: 'In Progress', review: 'Review', test: 'Test', deploy: 'Deploy', done: 'Done', archived: 'Done' };
const STEP_NAMES = { design: 'Design', work: 'Work', review: 'Review', test: 'Test' };
const OUTCOMES = { submitted: 'Sent for review', design: 'Design sent', pass: 'Passed', changes: 'Sent back', stopped: 'Stopped without a report', failed: 'Failed', running: 'Running' };

// Times use the server's local time zone, like the dashboard, and the record
// says which zone that is.
const day = (iso) => localStamp(iso) || '—';
const monthOf = (iso) => localStamp(iso).slice(0, 7);

/** Push Markdown headings down `by` levels, so pasted text nests under its section. */
function nestHeadings(md, by = 2) {
  let fence = null;
  return md
    .split('\n')
    .map((line) => {
      const f = line.match(/^\s{0,3}(`{3,}|~{3,})/);
      if (f) {
        if (!fence) fence = f[1][0];
        else if (f[1][0] === fence) fence = null;
        return line;
      }
      if (fence) return line;
      return line.replace(/^(#{1,6})(?=\s)/, (h) => '#'.repeat(Math.min(6, h.length + by)));
    })
    .join('\n');
}

/** A short text cut at a word, with "…" when it was longer. */
const clip = (s, max) => (s.length <= max ? s : `${s.slice(0, max).replace(/\s+\S*$/, '')}…`);

/**
 * A report's summary: its "Summary" (or "Özet") section, or else its first
 * paragraph. `rest` is the report without that section, so the note does not
 * say it twice. Headings inside code blocks do not count.
 */
export function summaryOf(report) {
  const src = String(report ?? '').replace(/\r\n?/g, '\n').trim();
  if (!src) return { text: '', rest: '' };
  const lines = src.split('\n');
  // Which lines are headings, and which belong to a code block (its fences too).
  let fence = null;
  const code = [];
  const heading = lines.map((line, i) => {
    const f = line.match(/^\s{0,3}(`{3,}|~{3,})/);
    code[i] = Boolean(f || fence);
    if (f) {
      fence = fence ? (f[1][0] === fence ? null : fence) : f[1][0];
      return false;
    }
    return !fence && (/^#{1,6}\s+\S/.test(line) || /^\*\*[^*\n]+\*\*:?\s*$/.test(line.trim()));
  });
  const name = (l) =>
    l
      .trim()
      .replace(/^#{1,6}\s+/, '')
      .replace(/^\*\*|\*\*:?$/g, '')
      .replace(/:$/, '')
      .trim()
      .toLocaleLowerCase('tr');
  const start = lines.findIndex((l, i) => heading[i] && ['summary', 'özet'].includes(name(l)));
  if (start >= 0) {
    const next = heading.findIndex((h, i) => i > start && h);
    const end = next < 0 ? lines.length : next;
    const text = lines.slice(start + 1, end).join('\n').trim();
    if (text) return { text: clip(text, 1500), rest: [...lines.slice(0, start), ...lines.slice(end)].join('\n').trim() };
  }
  // No summary section: the first lines of text, up to a blank line, a heading or a code block.
  const first = [];
  for (let i = 0; i < lines.length; i++) {
    if (heading[i] || code[i] || !lines[i].trim()) {
      if (first.length) break;
      continue;
    }
    first.push(lines[i]);
  }
  return { text: clip(first.join('\n').trim(), 600), rest: src };
}

/** One line of a task's history. The archive record keeps English; the app shows the reader's language. */
export function describeEvent(e, lang = 'en') {
  const who = e.by ? `@${e.by.username}` : 'Hamsi';
  const d = e.data ?? {};
  const say = (key, vars = {}) => t(lang, key, { who, ...vars });
  switch (e.type) {
    case 'created':
      return say('event.created');
    case 'assigned':
      return d.to ? say('event.assigned', { to: d.to }) : say('event.unassigned');
    case 'edited': {
      const fields = (d.fields ?? []).map((f) => (STRINGS[`field.${f}`] ? t(lang, `field.${f}`) : f));
      return say('event.edited', { fields: fields.join(', '), n: fields.length });
    }
    case 'started':
      return say(d.via === 'agent' ? 'event.startedAgent' : 'event.started');
    case 'submitted':
      return say(d.via === 'agent' ? 'event.submittedAgent' : 'event.submitted');
    case 'changes_requested': {
      // Older history has no stage: it was always Review.
      const stage = t(lang, `stageName.${d.stage ?? 'review'}`);
      if (d.agent) return say('event.agentSentBack', { stage });
      // One line per event, in the app and in the record's list.
      const note = String(d.note ?? '').replace(/\s+/g, ' ').trim();
      if (!d.stage || d.stage === 'review') return note ? say('event.changesNote', { note }) : say('event.changes');
      return note ? say('event.sentBackNote', { stage, note }) : say('event.sentBack', { stage });
    }
    case 'passed': {
      const stage = t(lang, `stageName.${d.stage}`);
      if (d.agent) return say(d.waiting ? 'event.agentPassedWaiting' : 'event.agentPassed', { stage });
      return say('event.passed', { stage });
    }
    case 'approved':
      return say(d.stage === 'deploy' ? 'event.deployed' : 'event.approved');
    case 'design_ready':
      return say(d.via === 'agent' ? 'event.designReadyAgent' : 'event.designReady');
    case 'design_approved': {
      const note = String(d.note ?? '').replace(/\s+/g, ' ').trim();
      return note ? say('event.designApprovedNote', { note }) : say('event.designApproved');
    }
    case 'continued':
      return say('event.continued');
    case 'archived':
      return say('event.archived', { path: d.path });
    case 'reopened':
      return say('event.reopened');
    case 'moved':
      return say('event.moved');
    case 'attached':
      return say('event.attached', { name: d.name });
    case 'detached':
      return say('event.detached', { name: d.name });
    default:
      return say('event.other', { type: e.type });
  }
}

export class Archive {
  /** @param {import('./app.js').App} app */
  constructor(app) {
    this.app = app;
    this.db = app.db;
  }

  /**
   * The task as Markdown: the archive record (when it is done), or with
   * memory, the note in memory/ that is rewritten after every step. `names`
   * maps agent files to their titles.
   */
  render(task, events, { memory = false, names = {}, typeLabel = '', runs = [], base = '../' } = {}) {
    const agentName = (file) => `${names[file] ?? file.split('/').pop().replace(/\.md$/i, '')} (${file})`;
    const who = (value, user) => {
      if (value === 'agent') return task.skill ? `Agent, skill ${task.skill}` : task.agent ? `Agent: ${agentName(task.agent)}` : 'Agent';
      if (typeof value === 'string' && value.startsWith('skill:')) return `Agent, skill ${value.slice(6)}`;
      if (typeof value === 'string' && value.startsWith('agent:')) return `Agent: ${agentName(value.slice(6))}`;
      return user ? `${user.name} (@${user.username})` : '—';
    };
    const cliName = { claude: 'Claude Code', codex: 'Codex' };
    const design = !task.design && !task.hasDesign
      ? null
      : task.designApprovedAt
        ? `Approved ${day(task.designApprovedAt)}${task.designApprovedBy ? ` by @${task.designApprovedBy.username}` : ''}`
        : task.designReady
          ? 'Waiting for a person to approve it'
          : 'Not sent yet';
    const rows = [
      ['Project', task.project.name],
      ['Type', typeLabel || task.type || '—'],
      ['Assignee', task.assignee ? `${task.assignee.name} (@${task.assignee.username})` : '—'],
      ['Skill', task.skill || '—'],
      ...(task.agent ? [['Agent', agentName(task.agent)]] : []),
      ...(design ? [['Design', design]] : []),
      ['Reviewer', who(task.reviewer, task.reviewerUser)],
      ['Tester', task.tester ? who(task.tester, task.testerUser) : 'No test'],
      ['Deploy', task.deploy ? 'Yes' : 'No'],
      ...(task.area ? [['Docs folder', `${task.area}/`]] : []),
      ['Priority', task.priority],
      ['Runs in', [cliName[task.cli] ?? task.cli, task.model, task.effort].filter(Boolean).join(' · ') || '—'],
      ['Created', `${day(task.createdAt)}${task.createdBy ? ` by @${task.createdBy.username}` : ''}`],
      ['Started', day(task.startedAt)],
      ['Submitted', day(task.submittedAt)],
      ['Approved', `${day(task.approvedAt)}${task.approvedBy ? ` by @${task.approvedBy.username}` : ''}`],
      ['Documents', task.docs.length ? task.docs.join(', ') : '—'],
    ];
    const checks = new Set(task.checks);
    const at = task.approvedAt ?? now();
    const updated = now();
    // The summary comes first: what was done, in the words of the last report (or the design's note).
    const report = summaryOf(task.report);
    const summary = report.text || summaryOf(task.designNote).text;
    const lines = [
      `# ${task.key} · ${task.title}`,
      '',
      memory
        ? `> Hamsi rewrites this note after every step of the task. Stage: ${STAGE_NAMES[task.stage] ?? task.stage}. Updated ${day(updated)} (${zoneName(updated)}).`
        : `> Done and archived on ${day(at)} (${zoneName(at)}). This is the record of the task, kept in the project's Docs.`,
      '',
      '## Summary',
      '',
      nestHeadings(summary) || '_Nothing reported yet. The summary comes with the first report._',
      '',
      ...formatTable(['Field', 'Value'], rows),
      '',
      '## Task',
      '',
      nestHeadings(task.description.trim()) || '_No description._',
      '',
    ];
    if (task.acceptance.length) {
      // Checkboxes only when the reviewer ticked some; never claim checks nobody made.
      const item = (a, i) => (task.checks.length ? `- [${checks.has(i) ? 'x' : ' '}] ${a}` : `- ${a}`);
      lines.push('## Done when', '', ...task.acceptance.map(item), '');
    }
    // Sent back: what the next attempt starts from.
    if (memory && task.feedback.trim() && ['todo', 'design', 'in_progress'].includes(task.status)) lines.push('## Feedback', '', nestHeadings(task.feedback.trim()), '');
    if (design) {
      const file = `template-design/${task.key}.html`;
      lines.push('## Design', '', `The design: [${file}](${base}${file})`, '');
      if (task.designNote.trim()) lines.push(nestHeadings(task.designNote.trim()), '');
    }
    lines.push('## Report', '', nestHeadings(report.rest) || (report.text ? '_Only the summary above._' : '_No report was submitted._'), '');
    if (task.labTest.trim()) {
      const file = `bugfix-lab-test-${task.key}.md`;
      lines.push('## Lab test', '', `The fix's lab test: [${file}](${memory ? '' : `${base}memory/`}${file})`, '');
    }
    if (task.reviewNote.trim()) lines.push('## Review note', '', nestHeadings(task.reviewNote.trim()), '');
    if (task.testNote.trim()) lines.push('## Test note', '', nestHeadings(task.testNote.trim()), '');
    if (task.deployNote.trim()) lines.push('## Deploy note', '', nestHeadings(task.deployNote.trim()), '');
    // Every agent step: who ran it, where, with which skill or agent and model, and how it ended.
    if (runs.length) {
      const minutes = (s) => (s === null || s === undefined ? '—' : s < 60 ? `${s} s` : `${Math.round(s / 60)} min`);
      const runRows = [...runs].reverse().map((r) => [
        day(r.startedAt),
        STEP_NAMES[r.stage] ?? r.stage,
        r.skill ? `skill ${r.skill}` : r.agent ? (names[r.agent] ?? r.agent.split('/').pop().replace(/\.md$/i, '')) : '—',
        r.model ? `${r.model}${r.effort ? ` · ${r.effort}` : ''}` : '—',
        `${r.host ?? '?'}${r.by ? ` (@${r.by.username})` : ''}`,
        OUTCOMES[r.outcome] ?? r.outcome,
        minutes(r.seconds),
      ]);
      lines.push('## Agent runs', '', ...formatTable(['When', 'Step', 'Agent', 'Model', 'Computer', 'Result', 'Time'], runRows), '');
    }
    lines.push('## History', '', ...events.map((e) => `- ${day(e.at)} · ${describeEvent(e)}`), '');
    return lines.join('\n');
  }

  /** What a task's note shows beside the task: its type's name and its agent runs. */
  async extras(docs, task) {
    const type = task.type ? typeOf(docs, task.type) : null;
    const runs = await this.app.runs.list({ task: task.id, limit: 60 });
    return { typeLabel: type?.label ?? task.type, runs };
  }

  /** The titles of the agent files a task names, from its project's docs folder. */
  agentNames(docs, task) {
    const names = {};
    const files = [task.agent, ...[task.reviewer, task.tester].filter((v) => typeof v === 'string' && v.startsWith('agent:')).map((v) => v.slice(6))];
    for (const file of files.filter(Boolean)) names[file] = readAgent(docs, file)?.title ?? file.split('/').pop().replace(/\.md$/i, '');
    return names;
  }

  /** Where a task's memory note lives in its docs folder: memory/<KEY>.md. */
  memoryPath(docs, row) {
    return `${childDir(docs.root, MEMORY_DIR) ?? MEMORY_DIR}/${this.app.tasks.key(row.id)}.md`;
  }

  /**
   * Rewrite the task's note in memory/: what it is, who works on and checks
   * it, the latest report and notes, and its history. It stays when the task
   * is done, so the next person or agent can read what happened.
   */
  async writeMemory(row) {
    const project = await this.app.projects.get(row.project_id);
    if (!project) return null;
    const docs = this.app.projects.docs(project);
    // A docs folder that is not on this computer is not created here.
    if (!fs.existsSync(docs.root)) return null;
    const task = this.app.tasks.toJSON(row);
    const rel = this.memoryPath(docs, row);
    const extras = await this.extras(docs, task);
    writeText(docs.abs(rel), this.render(task, await this.app.tasks.events(row.id), { memory: true, names: this.agentNames(docs, task), ...extras }));
    this.app.bus.emit('change', { type: 'docs', project: project.slug, path: rel });
    return rel;
  }

  /** A deleted task's memory note moves to the trash. */
  async removeMemory(row) {
    const project = await this.app.projects.get(row.project_id);
    if (!project) return;
    const docs = this.app.projects.docs(project);
    const abs = docs.abs(this.memoryPath(docs, row));
    if (fs.existsSync(abs)) {
      docs.toTrash(abs);
      this.app.bus.emit('change', { type: 'docs', project: project.slug });
    }
  }

  /** Write the archive file and take the task off the active list. */
  async archiveTask(row, actor) {
    const project = await this.app.projects.require(row.project_id);
    const docs = this.app.projects.docs(project);
    const task = this.app.tasks.toJSON(row);
    const month = monthOf(row.approved_at ?? now());
    const rel = `archive/${month}/${task.key}-${slugify(row.title, 40) || 'task'}.md`;
    const events = await this.app.tasks.events(row.id);
    const extras = await this.extras(docs, task);
    writeText(docs.abs(rel), this.render(task, [...events, { type: 'archived', at: now(), by: null, data: { path: rel } }], { names: this.agentNames(docs, task), base: '../../', ...extras }));
    await this.db.tx(async () => {
      await this.db.run('UPDATE tasks SET archived_at = ?, archive_path = ? WHERE id = ?', now(), rel, row.id);
      await this.app.tasks.logEvent(row, actor, 'archived', { path: rel });
    });
    this.app.bus.emit('change', { type: 'docs', project: project.slug });
    return rel;
  }

  /** Delete a task's archive file (purge), or move it to the trash (reopen). */
  async removeFile(row, { trash = false } = {}) {
    if (!row.archive_path) return;
    const project = await this.app.projects.get(row.project_id);
    if (!project) return;
    const docs = this.app.projects.docs(project);
    try {
      const abs = docs.abs(row.archive_path);
      if (trash && fs.existsSync(abs)) docs.toTrash(abs);
      else fs.rmSync(abs, { force: true });
      const dir = path.dirname(abs);
      if (fs.existsSync(dir) && !fs.readdirSync(dir).length) fs.rmdirSync(dir);
    } catch {
      /* already gone */
    }
  }

  /**
   * Clear out archived tasks older than `days`: their archive files and rows.
   * With keepInReports (default) the dashboard still counts them.
   */
  async purge(days, { project = null, keepInReports = true } = {}) {
    const d = Math.max(0, Number(days) || 0);
    const cutoff = new Date(Date.now() - d * 86400_000).toISOString();
    const args = [cutoff];
    let sql = 'SELECT * FROM tasks WHERE archived_at IS NOT NULL AND archived_at < ?';
    if (project) {
      const p = await this.app.projects.require(project);
      sql += ' AND project_id = ?';
      args.push(p.id);
    }
    const rows = await this.db.all(sql, ...args);
    for (const row of rows) await this.removeFile(row);
    await this.db.tx(async () => {
      for (const row of rows) {
        await this.db.run('DELETE FROM tasks WHERE id = ?', row.id);
        if (!keepInReports) await this.db.run('DELETE FROM events WHERE task_id = ?', row.id);
      }
    });
    if (rows.length) this.app.bus.emit('change', { type: 'task', key: null, project: null });
    return { removed: rows.length };
  }
}
