// Projects. Each one has a task list and a docs folder: the docs folder in its
// code folder when there is one (docs, Docs or DOCS), otherwise Hamsi's own
// <data>/projects/<slug>/docs.

import fs from 'node:fs';
import path from 'node:path';
import { now, isId, isUnique, MAX_ID } from './db.js';
import { httpError } from './users.js';
import { DocsFolder, moveToTrash } from './docs.js';
import { projectReadme } from './templates.js';
import { readText, writeText } from './lib/fsutil.js';
import { slugify } from './lib/text.js';
import { isAgentPath, readAgent } from './agentfiles.js';
import { isModelId, CLIS } from './settings.js';
import { isSkillName, readSkill } from './skills.js';

/** '' (Hamsi's default) or a plain model ID: it ends up on command lines. */
function cleanModel(value) {
  const m = String(value ?? '').trim();
  if (m && !isModelId(m)) throw httpError(400, 'tasks.model');
  return m;
}

const isDir = (p) => {
  try {
    return fs.statSync(p).isDirectory();
  } catch {
    return false;
  }
};

/** Windows "Copy as path" wraps the path in quotes. */
const unquote = (v) => String(v ?? '').trim().replace(/^(["'])(.*)\1$/, '$2').trim();
// An all-digit slug would read as a project id in links and API calls.
const noDigitsOnly = (s) => (/^\d+$/.test(s) ? `p-${s}` : s);

/**
 * The docs folder inside a code folder on this machine, whatever its case
 * (docs, Docs, DOCS). Null for git addresses and folders without one.
 */
export function findDocsFolder(code) {
  const dir = unquote(code);
  if (!dir || !path.isAbsolute(dir) || !isDir(dir)) return null;
  let names;
  try {
    names = fs.readdirSync(dir, { withFileTypes: true }).filter((e) => e.isDirectory() && e.name.toLowerCase() === 'docs').map((e) => e.name);
  } catch {
    return null;
  }
  const best = ['docs', 'Docs', 'DOCS'].find((n) => names.includes(n)) ?? names.sort()[0];
  return best ? path.join(path.resolve(dir), best) : null;
}

/** '' keeps the docs in Hamsi; anything else must be an existing folder. */
function cleanDocsDir(value) {
  const dir = unquote(value);
  if (!dir) return '';
  if (!path.isAbsolute(dir)) throw httpError(400, 'projects.docsFullPath');
  const abs = path.resolve(dir);
  if (abs === path.parse(abs).root) throw httpError(400, 'projects.docsDrive');
  if (!isDir(abs)) throw httpError(400, 'projects.docsMissing', { path: abs });
  return abs;
}

export class Projects {
  constructor(db, dataDir) {
    this.db = db;
    this.dataDir = dataDir;
    this.trashDir = path.join(dataDir, 'trash');
  }

  ownDocs(project) {
    return path.join(this.dataDir, 'projects', project.slug, 'docs');
  }

  docs(project) {
    return new DocsFolder(project.docs_dir || this.ownDocs(project), this.trashDir);
  }

  /** Where a project's docs live, for the UI. */
  docsInfo(project) {
    const root = project.docs_dir || this.ownDocs(project);
    return { path: root, name: path.basename(root), own: !project.docs_dir, missing: !isDir(root) };
  }

  /** The docs folder as seen from the code folder ("docs"), when it is inside it. */
  docsInCode(project) {
    const code = unquote(project.repo);
    if (!project.docs_dir || !code || !path.isAbsolute(code)) return null;
    const rel = path.relative(path.resolve(code), project.docs_dir);
    return rel && !rel.startsWith('..') && !path.isAbsolute(rel) ? rel.split(path.sep).join('/') : null;
  }

  /** The code folder on this computer, or null (a git address, or a folder that is not here). */
  codeFolder(project) {
    const code = unquote(project.repo);
    return code && path.isAbsolute(code) && isDir(code) ? path.resolve(code) : null;
  }

  /** Where the project's skills are looked for (skills.js): its docs and code folders. */
  skillsContext(project) {
    return { docs: this.docs(project), code: this.codeFolder(project), docsInCode: this.docsInCode(project) };
  }

  ensureOwnDocs(project) {
    const docs = new DocsFolder(this.ownDocs(project), this.trashDir);
    docs.ensure();
    const readme = path.join(docs.root, 'README.md');
    if (!fs.existsSync(readme)) writeText(readme, projectReadme({ name: project.name, description: project.description }));
  }

  /** A number is an id. Text is a slug first, so links keep working, and an id only after that. */
  async get(idOrSlug) {
    const byId = (id) => (isId(id) ? this.db.get('SELECT * FROM projects WHERE id = ?', id) : null);
    if (typeof idOrSlug === 'number') return byId(idOrSlug);
    const text = String(idOrSlug ?? '');
    const row = await this.db.get('SELECT * FROM projects WHERE slug = ?', text);
    return row ?? (/^\d+$/.test(text) ? byId(Number(text)) : null);
  }

  async require(idOrSlug) {
    const p = await this.get(idOrSlug);
    if (!p) throw httpError(404, 'projects.notFound');
    return p;
  }

  async list() {
    const rows = await this.db.all('SELECT * FROM projects ORDER BY lower(name), id');
    const counts = await this.db.all('SELECT project_id, status, COUNT(*) AS n FROM tasks WHERE archived_at IS NULL GROUP BY project_id, status');
    const archived = await this.db.all('SELECT project_id, COUNT(*) AS n FROM tasks WHERE archived_at IS NOT NULL GROUP BY project_id');
    return rows.map((p) => {
      const c = { todo: 0, in_progress: 0, review: 0, test: 0, deploy: 0, done: 0, archived: 0 };
      for (const r of counts) if (r.project_id === p.id) c[r.status] = r.n;
      c.archived = archived.find((r) => r.project_id === p.id)?.n ?? 0;
      return { ...toJSON(p), counts: c, docs: this.docs(p).files().length, docsFolder: this.docsInfo(p) };
    });
  }

  async uniqueSlug(name) {
    const base = noDigitsOnly(slugify(name, 40)) || 'project';
    let slug = base;
    for (let n = 2; await this.get(slug); n++) slug = `${base}-${n}`;
    return slug;
  }

  /**
   * What a new task in this project starts with: { skill, agent, reviewer,
   * tester, deploy, cli }. The skill is one of the project's skills, by name, or
   * null; the agent an agent file (agents/….md) or null. A reviewer
   * or tester is null (nobody named), 'agent' (the agent that did the work, with
   * its skill), 'skill:<name>' (the agent, with a skill of its own),
   * 'agent:agents/….md' or a person's id. cli: 'claude', 'codex' or null (Hamsi's
   * default model decides). With the project at hand its agent files and skills
   * must be there; for a new project they must look like one.
   */
  async cleanFlow(flow, project = null) {
    const f = flow && typeof flow === 'object' ? flow : {};
    const agentFile = (rel) => {
      const clean = String(rel ?? '').replace(/\\/g, '/').replace(/^\/+/, '');
      const found = project ? readAgent(this.docs(project), clean)?.path : isAgentPath(clean) ? clean : null;
      if (!found) throw httpError(400, 'tasks.agentFile', { path: clean });
      return found;
    };
    const skill = (name) => {
      const found = project ? readSkill(this.skillsContext(project), name)?.name : isSkillName(name) ? name : null;
      if (!found) throw httpError(400, 'tasks.skill', { name: String(name).slice(0, 64) });
      return found;
    };
    const who = async (v, error) => {
      if (v === null || v === undefined || v === '' || v === 'none') return null;
      if (v === 'agent') return 'agent';
      if (typeof v === 'string' && v.startsWith('agent:')) return `agent:${agentFile(v.slice(6))}`;
      if (typeof v === 'string' && v.startsWith('skill:')) return `skill:${skill(v.slice(6))}`;
      const text = String(v);
      const user = /^\d+$/.test(text)
        ? await this.db.get('SELECT id, active FROM users WHERE id = ?', Number(text) <= MAX_ID ? Number(text) : -1)
        : await this.db.get('SELECT id, active FROM users WHERE lower(username) = lower(?)', text);
      if (!user?.active) throw httpError(400, error);
      return user.id;
    };
    if (f.cli !== undefined && f.cli !== null && f.cli !== '' && !CLIS.includes(f.cli)) throw httpError(400, 'tasks.cli');
    return {
      skill: f.skill ? skill(String(f.skill)) : null,
      agent: f.agent ? agentFile(f.agent) : null,
      reviewer: await who(f.reviewer, 'tasks.reviewer'),
      tester: await who(f.tester, 'tasks.tester'),
      deploy: f.deploy === true,
      cli: CLIS.includes(f.cli) ? f.cli : null,
    };
  }

  /** An agent file was renamed: the project's defaults follow it (moved out of agents/, it is no agent any more). */
  async renameAgent(project, from, to) {
    const f = flowOf(project);
    const target = isAgentPath(to) ? to : null;
    const check = (v) => (v === `agent:${from}` ? (target ? `agent:${target}` : 'agent') : v);
    const next = { ...f, agent: f.agent === from ? target : f.agent, reviewer: check(f.reviewer), tester: check(f.tester) };
    if (JSON.stringify(next) !== JSON.stringify(f)) await this.db.run('UPDATE projects SET flow = ? WHERE id = ?', JSON.stringify(next), project.id);
  }

  /** Without docsDir, Hamsi uses the docs folder it finds in the code folder. */
  async create({ name, slug, description = '', repo = '', defaultModel = '', docsDir, flow } = {}) {
    const clean = String(name ?? '').replace(/\s+/g, ' ').trim();
    if (!clean) throw httpError(400, 'projects.name');
    const s = slug ? noDigitsOnly(slugify(slug, 40)) : await this.uniqueSlug(clean);
    if (!s) throw httpError(400, 'projects.slug');
    if (await this.get(s)) throw httpError(409, 'projects.exists', { slug: s });
    const code = unquote(repo).slice(0, 300);
    const model = cleanModel(defaultModel);
    const docsAt = docsDir === undefined ? (findDocsFolder(code) ?? '') : cleanDocsDir(docsDir);
    const defaults = await this.cleanFlow(flow);
    let project;
    try {
      project = await this.db.get(
        'INSERT INTO projects (slug, name, description, repo, default_model, docs_dir, flow, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?) RETURNING *',
        s,
        clean.slice(0, 80),
        String(description).slice(0, 500),
        code,
        model,
        docsAt,
        JSON.stringify(defaults),
        now(),
      );
    } catch (err) {
      if (isUnique(err)) throw httpError(409, 'projects.exists', { slug: s });
      throw err;
    }
    if (!project.docs_dir) this.ensureOwnDocs(project);
    return project;
  }

  async update(idOrSlug, patch) {
    const p = await this.require(idOrSlug);
    const fields = {};
    if (patch.name !== undefined) {
      const name = String(patch.name).replace(/\s+/g, ' ').trim();
      if (!name) throw httpError(400, 'projects.name');
      fields.name = name.slice(0, 80);
    }
    if (patch.description !== undefined) fields.description = String(patch.description).slice(0, 500);
    if (patch.repo !== undefined) fields.repo = unquote(patch.repo).slice(0, 300);
    if (patch.defaultModel !== undefined) fields.default_model = cleanModel(patch.defaultModel);
    if (patch.docsDir !== undefined) fields.docs_dir = cleanDocsDir(patch.docsDir);
    if (patch.flow !== undefined) fields.flow = JSON.stringify(await this.cleanFlow({ ...flowOf(p), ...patch.flow }, p));
    const keys = Object.keys(fields);
    if (keys.length) await this.db.run(`UPDATE projects SET ${keys.map((k) => `${k} = ?`).join(', ')} WHERE id = ?`, ...keys.map((k) => fields[k]), p.id);
    const updated = await this.get(p.id);
    if (!updated.docs_dir) this.ensureOwnDocs(updated);
    return updated;
  }

  /**
   * Delete a project and its tasks. Hamsi's own docs folder moves to
   * <data>/trash; a docs folder in the code folder is never touched.
   */
  async remove(idOrSlug) {
    const p = await this.require(idOrSlug);
    await this.db.run('DELETE FROM projects WHERE id = ?', p.id);
    const own = path.join(this.dataDir, 'projects', p.slug);
    if (fs.existsSync(own)) moveToTrash(own, this.trashDir);
    return p;
  }

  /**
   * Projects made before Hamsi looked in the code folder: switch them to the
   * code folder's docs when Hamsi's own folder holds only the starter README.
   */
  async adoptCodeDocs() {
    for (const p of await this.db.all("SELECT * FROM projects WHERE docs_dir = ''")) {
      const found = findDocsFolder(p.repo);
      if (found && (await this.untouched(p))) await this.db.run('UPDATE projects SET docs_dir = ? WHERE id = ?', found, p.id);
    }
  }

  async untouched(p) {
    const own = new DocsFolder(this.ownDocs(p), this.trashDir);
    const files = own.files({ includeArchive: true }).map((f) => f.path);
    if (files.some((f) => f !== 'README.md')) return false;
    if (files.length && readText(path.join(own.root, 'README.md')) !== projectReadme({ name: p.name, description: p.description })) return false;
    return !(await this.db.get('SELECT 1 AS x FROM tasks WHERE project_id = ? AND archive_path IS NOT NULL', p.id));
  }
}

/** The project's defaults for new tasks, as stored. */
export function flowOf(p) {
  try {
    const f = JSON.parse(p?.flow || '{}');
    const skill = typeof f.skill === 'string' && isSkillName(f.skill) ? f.skill : null;
    return { skill, agent: f.agent ?? null, reviewer: f.reviewer ?? null, tester: f.tester ?? null, deploy: f.deploy === true, cli: CLIS.includes(f.cli) ? f.cli : null };
  } catch {
    return { skill: null, agent: null, reviewer: null, tester: null, deploy: false, cli: null };
  }
}

export function toJSON(p) {
  return {
    id: p.id,
    slug: p.slug,
    name: p.name,
    description: p.description,
    repo: p.repo,
    docsDir: p.docs_dir,
    defaultModel: p.default_model,
    flow: flowOf(p),
    createdAt: p.created_at,
  };
}
