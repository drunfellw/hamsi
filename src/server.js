// The Hamsi web server: the app in web/ plus a JSON API.
//
// Browsers sign in with a session cookie (HttpOnly, SameSite=Lax); writes also
// need the X-Hamsi header and a same-origin Origin, which blocks CSRF.
// Claude Code uses a personal API token (Authorization: Bearer kol_…) and may
// only read its own tasks' prompts and submit reports, never approve.
//
// Without a database yet, the server only shows the setup screen: it asks for
// the PostgreSQL connection (with the setup code from the terminal), writes it
// to .env and carries on as the full app.

import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Router, sendJSON, sendError, readBody, sendFile, httpError } from './lib/http.js';
import { App } from './app.js';
import { connect } from './db.js';
import { publicUser, userRef } from './users.js';
import { verifyPassword, checkPasswordStrength, RateLimit } from './auth.js';
import { STAGES, PRIORITIES } from './tasks.js';
import { buildPrompt, buildCommands, claudeCodeSetup, promptStage, bootPrompt } from './prompts.js';
import { agentOf, checkAgents } from './agents.js';
import { toJSON as projectJSON, findDocsFolder } from './projects.js';
import { DOC_TEMPLATES } from './templates.js';
import { describeEvent } from './archive.js';
import { setupCode, checkSetupCode, databaseUrl, connectionError, describeUrl, writeEnv } from './setup.js';
import { listAgents, readAgent, instructions, agentModel, childDir, MEMORY_DIR } from './agentfiles.js';
import { listSkills, readSkill, findSkills } from './skills.js';
import { CLIS, EFFORTS } from './settings.js';
import { listTypes, typeOf, typeJSON, playbook, designPath, labTestPath } from './tasktypes.js';
import { kitStatus, installKit, clientScript, scriptVersion, SCRIPT } from './kit.js';
import { LANGUAGES, t } from './i18n.js';

const WEB_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', 'web');
/** "1 person, 2 projects and 5 tasks" */
const countOf = (c) => `${c.users} ${c.users === 1 ? 'person' : 'people'}, ${c.projects} ${c.projects === 1 ? 'project' : 'projects'} and ${c.tasks} ${c.tasks === 1 ? 'task' : 'tasks'}`;
const pkg = JSON.parse(fs.readFileSync(new URL('../package.json', import.meta.url), 'utf8'));
const COOKIE = 'hamsi_sid';
// How the agent of a copied command goes on: with the next command copied from Hamsi.
const AGAIN = "the task's command from Hamsi again";

const SECURITY_HEADERS = {
  'X-Content-Type-Options': 'nosniff',
  'X-Frame-Options': 'DENY',
  'Referrer-Policy': 'same-origin',
  'Content-Security-Policy':
    "default-src 'self'; img-src 'self' data: https:; style-src 'self' 'unsafe-inline'; script-src 'self'; font-src 'self'; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'",
};

// An HTML page from a docs folder (a task's design, a mock-up), shown inside Hamsi. It runs in
// a sandbox of its own: it cannot reach Hamsi, its cookies or its API, and loads nothing from here.
const SANDBOXED_PAGE = {
  'Content-Type': 'text/html; charset=utf-8',
  'Cache-Control': 'no-store',
  'X-Frame-Options': 'SAMEORIGIN',
  'Content-Security-Policy':
    "sandbox allow-scripts allow-popups; default-src 'none'; img-src data: blob: https:; style-src 'unsafe-inline' https:; font-src data: https:; script-src 'unsafe-inline' https:; media-src data: https:; frame-ancestors 'self'",
};

function parseCookies(header = '') {
  const out = {};
  for (const part of header.split(';')) {
    const i = part.indexOf('=');
    if (i <= 0) continue;
    // Another app on the same host may set a cookie that is not valid URI encoding: skip it.
    try {
      out[part.slice(0, i).trim()] = decodeURIComponent(part.slice(i + 1).trim());
    } catch {
      /* not ours */
    }
  }
  return out;
}

class Server {
  constructor(config, app = null) {
    this.config = config;
    this.router = new Router();
    this.access = new Map();
    this.clients = new Set();
    // Runners (python docs/hamsi.py watch) seen in the last minute, by person, computer and project.
    this.runners = new Map();
    // Setup-code attempts before the app (and its own limit) exists.
    this.limit = new RateLimit();
    this.heartbeat = setInterval(() => this.broadcast({ type: 'ping' }), 25_000);
    this.heartbeat.unref?.();
    this.app = null;
    if (app) this.attach(app);
  }

  /** The app is ready: serve all of it. */
  attach(app) {
    this.app = app;
    this.routes();
    app.bus.on('change', (msg) => this.broadcast(msg));
  }

  // ------------------------------------------------------------ helpers

  configuredUrl() {
    return (this.app?.settings.get('site.baseUrl') || this.config.baseUrl || '').replace(/\/+$/, '');
  }

  baseUrl(req) {
    const configured = this.configuredUrl();
    if (configured) return configured;
    const proto = this.config.trustProxy && req.headers['x-forwarded-proto'] ? String(req.headers['x-forwarded-proto']).split(',')[0] : req.socket.encrypted ? 'https' : 'http';
    const host = (this.config.trustProxy && req.headers['x-forwarded-host']) || req.headers.host || `localhost:${this.config.port}`;
    return `${proto}://${host}`;
  }

  /**
   * Whether a browser request's Origin is Hamsi itself: the Host it was sent
   * to, the public URL, or (behind a trusted proxy) the forwarded host.
   * "Origin: null" and anything unparsable count as cross-origin.
   */
  sameOrigin(req) {
    let host;
    try {
      host = new URL(req.headers.origin).host;
    } catch {
      return false;
    }
    if (!host) return false;
    const ok = new Set([req.headers.host]);
    const configured = this.configuredUrl();
    try {
      if (configured) ok.add(new URL(configured).host);
    } catch {
      /* a malformed HAMSI_BASE_URL only loses this extra match */
    }
    if (this.config.trustProxy && req.headers['x-forwarded-host']) ok.add(String(req.headers['x-forwarded-host']).split(',')[0].trim());
    return ok.has(host);
  }

  /** Writes from a browser: the X-Hamsi header and Hamsi's own origin. */
  checkWrite(req) {
    if (req.headers['x-hamsi'] !== '1') throw httpError(403, 'http.header');
    if (req.headers.origin && !this.sameOrigin(req)) throw httpError(403, 'http.origin');
  }

  ip(req) {
    // nginx appends the address it saw, so the last entry is the one a client cannot forge.
    if (this.config.trustProxy && req.headers['x-forwarded-for']) return String(req.headers['x-forwarded-for']).split(',').at(-1).trim();
    return req.socket.remoteAddress ?? '?';
  }

  secure(req) {
    if (this.config.secureCookies !== null && this.config.secureCookies !== undefined) return this.config.secureCookies;
    return Boolean(req.socket.encrypted) || (this.config.trustProxy && String(req.headers['x-forwarded-proto'] ?? '').startsWith('https'));
  }

  async setSession(req, res, user) {
    const { token, maxAge } = await this.app.auth.createSession(user.id);
    res.setHeader('Set-Cookie', `${COOKIE}=${token}; HttpOnly; SameSite=Lax; Path=/; Max-Age=${maxAge}${this.secure(req) ? '; Secure' : ''}`);
  }

  clearSession(req, res) {
    res.setHeader('Set-Cookie', `${COOKIE}=; HttpOnly; SameSite=Lax; Path=/; Max-Age=0${this.secure(req) ? '; Secure' : ''}`);
  }

  async identify(req) {
    const auth = req.headers.authorization;
    if (auth && /^Bearer\s+/i.test(auth)) {
      const raw = auth.replace(/^Bearer\s+/i, '').trim();
      // A task key (from a copied command): one step of one task, as the person who copied it.
      if (this.app.auth.isTaskKey(raw)) {
        const scoped = await this.app.auth.taskKeyUser(raw);
        return scoped ? { user: scoped.user, via: 'token', taskId: scoped.taskId, taskStep: scoped.step } : { user: null, via: 'token', taskKey: true };
      }
      const user = await this.app.auth.apiTokenUser(raw);
      return user ? { user, via: 'token' } : { user: null, via: 'token' };
    }
    const sid = parseCookies(req.headers.cookie)[COOKIE];
    const user = await this.app.auth.sessionUser(sid);
    return { user, via: user ? 'session' : null, sid };
  }

  broadcast(msg) {
    const data = `data: ${JSON.stringify(msg)}\n\n`;
    for (const res of this.clients) res.write(data);
  }

  /**
   * Register a route. access: public | user | admin | agent (token or session) |
   * task (agent, and also a task key for the task in its :key).
   */
  on(method, pattern, access, handler) {
    this.router.add(method, pattern, handler);
    this.access.set(handler, access);
  }

  siteLanguage() {
    return this.app?.settings.get('site.language') ?? 'en';
  }

  /**
   * The language a person reads errors in: signed in, their own (Profile) or
   * the site's; signed out, the one the app shows (it sends Accept-Language).
   */
  language(req, user) {
    if (user && this.app) return this.app.language(user);
    const asked = String(req.headers['accept-language'] ?? '').slice(0, 2).toLowerCase();
    return LANGUAGES.includes(asked) ? asked : this.siteLanguage();
  }

  meta() {
    const s = this.app.settings;
    return {
      // The site's language; a person's own choice comes with their user.
      language: s.get('site.language'),
      stages: STAGES,
      priorities: PRIORITIES,
      models: s.get('models.list'),
      defaultModel: s.get('models.default'),
      // Claude Code or Codex; the priority picks the model and effort for each (Settings → Models).
      clis: CLIS,
      efforts: EFFORTS,
      byPriority: s.get('models.byPriority'),
      approval: s.get('tasks.approval'),
      prefix: this.app.tasks.prefix(),
      promptBudget: s.get('prompt.maxChars'),
      templates: Object.entries(DOC_TEMPLATES).map(([id, t]) => ({ id, label: t.label })),
      mailEnabled: this.app.mail.enabled(),
      // Invite and reset emails also need the public URL (Settings → General).
      mailLinks: this.app.notify.canSendLinks(),
      envBaseUrl: this.config.baseUrl || '',
    };
  }

  async taskDetail(row, viewer) {
    const tasks = this.app.tasks;
    const task = tasks.toJSON(row);
    const events = (await tasks.events(row.id)).map((e) => ({ ...e, text: describeEvent(e, this.app.language(viewer)) }));
    return {
      task,
      events,
      // In a check: may this person decide it? Done: may they reopen it?
      canApprove: tasks.canApprove(row, viewer),
      // May they run the agent on the check it is in, with their own Claude Code?
      canRunAgent: tasks.canRunAgent(row, viewer),
      canDelete: viewer.role === 'admin' || row.created_by === viewer.id,
      // Images a person added (attachments/<KEY>/ in the docs folder).
      attachments: await this.app.attachments.forTask(row).catch(() => []),
    };
  }

  /** The kit's script as Claude sees it from the code folder ("docs/hamsi.py"), or null without the kit there. */
  kitScript(project) {
    const docsInCode = this.app.projects.docsInCode(project);
    if (!docsInCode) return null;
    try {
      return fs.statSync(path.join(this.app.projects.docs(project).root, SCRIPT)).isFile() ? `${docsInCode}/${SCRIPT}` : null;
    } catch {
      return null;
    }
  }

  /**
   * What a stage runs with: { cli, model, effort }. An agent file that asks for a
   * model wins, with the agent's own effort. Otherwise the task's priority picks
   * the model and effort for Claude Code or Codex (or the model set on the task).
   */
  runFor(row, agent = null) {
    const models = this.app.settings.get('models.list');
    const asked = agent && agentModel(agent, models);
    if (asked) return { cli: agentOf(asked, models), model: asked, effort: '' };
    const { cli, model, effort } = this.app.tasks.runWith(row);
    return { cli, model, effort };
  }

  /**
   * The prompt for the stage the task is in, with the agent picked for that
   * stage. In a check, `decides` says whether the agent's verdict moves it.
   * With kit, the brief that docs/hamsi.py prints: the documents are named,
   * not copied, and the report goes back with the script. With reportTo
   * ({ url, token }), the copied command: the agent sends its report with curl.
   */
  async prompt(row, { connected = false, kit = false, runner = false, reportTo = null } = {}) {
    const tasks = this.app.tasks;
    const task = tasks.toJSON(row);
    const key = task.key;
    const stage = promptStage(row.status, { designFirst: tasks.designFirst(row) }) ?? 'work';
    const decides = stage === 'work' || stage === 'design' || tasks.owner(row).by === 'agent';
    const project = await this.app.projects.require(row.project_id);
    const folder = this.app.projects.docs(project);
    // The task's docs folder: the agent reads its first pages (README, summary…) too.
    const part = task.area ? folder.folder(task.area) : null;
    const docs = folder.collect([...new Set([...task.docs, ...(part?.entry ?? [])])]);
    const docsInCode = this.app.projects.docsInCode(project);
    const script = kit ? this.kitScript(project) : null;
    const inCode = (rel) => (docsInCode ? `${docsInCode}/${rel}` : rel);
    const { file, skill: skillName } = tasks.stageAgent(row, stage);
    const found = file ? readAgent(folder, file) : null;
    const agent = found ? { path: found.path, title: found.title, text: instructions(found) } : null;
    // The skill the stage follows (a SKILL.md folder or a page): its steps go into the prompt,
    // nested under its own heading like an agent's, so its "## Done when" is not the task's.
    const ctx = this.app.projects.skillsContext(project);
    const skillFound = skillName ? readSkill(ctx, skillName) : null;
    const skill = skillFound ? { name: skillFound.name, title: skillFound.title, path: skillFound.path, inCode: skillFound.inCode, text: instructions(skillFound) } : null;
    // Hamsi's notes on earlier tasks, when they sit in the code folder the agent works in.
    const memoryDir = docsInCode && (stage === 'work' || stage === 'design') ? childDir(folder.root, MEMORY_DIR) : null;
    const memory = memoryDir ? `${docsInCode}/${memoryDir}` : null;
    // The type: its playbook, and whether the fix leaves a lab test.
    const typeFound = row.type ? typeOf(folder, row.type) : null;
    const type = typeFound ? { label: typeFound.label, text: playbook(typeFound), design: Boolean(typeFound.design), own: Boolean(typeFound.own) } : row.type ? { label: row.type, text: '' } : null;
    let design = null;
    if (stage === 'design') design = { path: inCode(designPath(key)) };
    else if (row.design_approved_at) {
      const approval = (await tasks.events(row.id)).filter((e) => e.type === 'design_approved').at(-1);
      design = { approved: true, path: inCode(designPath(key)), note: row.design_note, approval: approval?.data?.note ?? '', by: row.dz_name };
    }
    const labTestFor = stage === 'work' && typeFound?.labtest ? inCode(labTestPath(key)) : null;
    // Skills the agent's profile and the type name, where the agent finds them.
    const skills = findSkills([...(found?.skills ?? []), ...(typeFound?.skills ?? [])], ctx);
    // Images a person added, as the agent opens them: from the code folder, or where they are.
    const attachments = this.app.attachments.list(folder, key).map((a) => (docsInCode ? `${docsInCode}/${a.path}` : folder.abs(a.path)));
    const built = buildPrompt({
      task,
      project,
      docs,
      docsInCode,
      assignee: task.assignee,
      settings: this.app.settings,
      connected,
      reportTo,
      stage,
      decides,
      agent,
      agentMissing: file && !found ? file : null,
      memory,
      kit: script ? { script, runner } : null,
      type,
      design,
      labTest: stage === 'review' || stage === 'test' ? row.lab_test : '',
      labTestPath: labTestFor,
      skill,
      skillMissing: skillName && !skillFound ? skillName : null,
      skills,
      folder: part?.path ?? null,
      attachments,
    });
    return {
      stage,
      decides,
      agentFile: agent && { path: agent.path, title: agent.title },
      skill: skill && { name: skill.name, title: skill.title, path: skill.path },
      ...this.runFor(row, found),
      ...built,
    };
  }

  /**
   * What this person's agent may do with a task now: 'work' it (or make its
   * design), 'check' it (the agent decides), 'advise' (it helps the person who
   * checks), or nothing (null).
   */
  agentRole(row, user) {
    const tasks = this.app.tasks;
    if (row.archived_at || row.status === 'done') return null;
    if (row.status === 'design' && row.design_ready) return null;
    if (['todo', 'design', 'in_progress'].includes(row.status)) return !row.assignee_id || row.assignee_id === user.id ? 'work' : null;
    if (row.status !== 'review' && row.status !== 'test') return null;
    if (tasks.canRunAgent(row, user)) return 'check';
    const owner = tasks.owner(row);
    return owner.by === 'person' && owner.id === user.id ? 'advise' : null;
  }

  /**
   * Where this person's agent sends its report: { url, token } with a key for
   * the step the task is in, when that step is theirs to run and their agent's
   * report moves the task (the design, the work, a check the agent decides). Else null.
   */
  reportTo(row, user, req) {
    const role = this.agentRole(row, user);
    const { stage } = this.app.tasks.turn(row);
    if ((role !== 'work' && role !== 'check') || !['design', 'work', 'review', 'test'].includes(stage)) return null;
    return { url: this.baseUrl(req), token: this.app.auth.taskKey(row.id, user.id, stage) };
  }

  /** What comes next for a task, in a line Claude Code shows its user. `again` is how to run it again. */
  nextLine(row, { again = null } = {}) {
    const tasks = this.app.tasks;
    const key = tasks.key(row.id);
    const run = again ?? `/hamsi ${key}`;
    if (row.archived_at || row.status === 'done') return `${key} is done.`;
    const turn = tasks.turn(row);
    if (turn.reason === 'rounds') return `${key} went back to the work ${row.agent_rounds} times after agent checks. A person looks at it in Hamsi before the agent goes on.`;
    if (row.status === 'design') {
      if (row.design_ready) return `${key}'s design is waiting for a person to approve it in Hamsi. Once it is approved, run ${run} to build it.`;
      return `${key} is in Design. Run ${run} to make the design${row.feedback ? ' again, with the feedback' : ''}.`;
    }
    if (row.status === 'todo' || row.status === 'in_progress') return `${key} is In Progress. Run ${run} to ${row.feedback ? 'work on the feedback' : 'do the work'}.`;
    const name = { review: 'Review', test: 'Test', deploy: 'Deploy' }[row.status];
    const owner = tasks.owner(row);
    if (row.agent_passed) return `${key} passed ${name}. A person finishes it in Hamsi.`;
    if (row.status === 'deploy') return `${key} is waiting to be deployed. A person deploys it in Hamsi.`;
    if (owner.by === 'agent') return `${key} is in ${name}. The agent checks it next: run ${run} in a new session.`;
    if (owner.by === 'person') return `${key} is in ${name}. ${(row.status === 'test' ? row.ts_name : row.rv_name) ?? 'A person'} checks it in Hamsi.`;
    return `${key} is in ${name}. A person checks it in Hamsi.`;
  }

  /** Where a request from docs/hamsi.py comes from: its computer, and whether the runner sent it. */
  client(req) {
    const clean = (v, max) => String(v ?? '').replace(/[^\w.@ -]/g, '').trim().slice(0, max);
    const via = clean(req.headers['x-hamsi-via'], 20);
    return { host: clean(req.headers['x-hamsi-host'], 120), via: ['runner', 'hamsi.py'].includes(via) ? via : req.headers['x-hamsi-client'] ? 'hamsi.py' : 'curl' };
  }

  /** A runner asked for work: it is online. */
  seeRunner(user, req, project) {
    const { host } = this.client(req);
    this.runners.set(`${user.id}:${host}:${project?.id ?? ''}`, { userId: user.id, host, project: project ? { slug: project.slug, name: project.name } : null, seenAt: Date.now() });
  }

  /** This person's runners seen in the last minute. */
  runnersOf(userId) {
    const out = [];
    for (const [k, r] of this.runners) {
      if (Date.now() - r.seenAt > 60_000) this.runners.delete(k);
      else if (r.userId === userId) out.push({ host: r.host, project: r.project, seenAt: new Date(r.seenAt).toISOString() });
    }
    return out;
  }

  /**
   * Where a task stands for docs/hamsi.py: whose move it is, whether it is this
   * person's agent's, the tiny prompt that starts it, what to run it with, and
   * the files the report must bring (the design, a bug fix's lab test).
   */
  async agentState(row, user, role) {
    const tasks = this.app.tasks;
    const key = tasks.key(row.id);
    const project = await this.app.projects.require(row.project_id);
    const folder = this.app.projects.docs(project);
    const turn = tasks.turn(row);
    const stage = turn.stage;
    const { file, skill: skillName } = stage ? tasks.stageAgent(row, stage) : { file: '', skill: '' };
    const agent = file ? readAgent(folder, file) : null;
    const skill = skillName ? readSkill(this.app.projects.skillsContext(project), skillName) : null;
    const type = row.type ? typeOf(folder, row.type) : null;
    const expects = [];
    if (stage === 'design') expects.push({ field: 'design', path: designPath(key) });
    if (stage === 'work' && type?.labtest) expects.push({ field: 'labTest', path: labTestPath(key) });
    const script = this.kitScript(project);
    const run = this.runFor(row, agent);
    const s = this.app.settings;
    return {
      key,
      title: row.title,
      project: project.slug,
      status: row.status,
      type: row.type || null,
      turn: turn.who,
      stage,
      reason: turn.reason ?? null,
      yours: turn.who === 'agent' && (role === 'work' || role === 'check'),
      stageLabel: { design: 'Design', work: 'Work', review: 'Review', test: 'Test', deploy: 'Deploy' }[stage] ?? null,
      // Changes whenever the task moves on: the runner sees whether a run did anything.
      step: [row.status, row.design_ready, row.agent_passed, row.agent_rounds, row.submitted_at, row.design_approved_at].join('|'),
      message: this.nextLine(row, { again: script ? `python ${script} start ${key}` : null }),
      agentFile: file || null,
      agentTitle: agent?.title ?? null,
      // The skill the step follows, by name, and its title (null when it is gone).
      skill: skillName || null,
      skillTitle: skill?.title ?? null,
      model: run.model,
      // How hard the model thinks: --effort for Claude Code, model_reasoning_effort for Codex.
      effort: run.effort,
      runsWith: run.cli,
      boot: bootPrompt(key, this.app.projects.docsInCode(project) ?? 'docs'),
      expects,
      allow: s.get('agents.allow'),
      maxTurns: s.get('agents.maxTurns'),
      paused: Boolean(s.get('agents.paused')),
      rounds: row.agent_rounds ?? 0,
      maxRounds: s.get('agents.maxRounds'),
      now: new Date().toISOString(),
    };
  }

  // ------------------------------------------------------------ first run: the database

  /** The setup screen's first step: check the code, connect, save .env, start the app. */
  async setupDatabase(req, body) {
    const key = `setup:${this.ip(req)}`;
    this.limit.guard(key);
    if (!checkSetupCode(this.config.dataDir, body.code)) {
      this.limit.recordFailure(key);
      throw httpError(403, 'auth.setupCode');
    }
    // A second click waits for the first and gets its answer.
    this.settingUp ??= this.connectDatabase(body).finally(() => (this.settingUp = null));
    return this.settingUp;
  }

  async connectDatabase(body) {
    if (this.app) throw httpError(409, 'setup.databaseDone');
    const url = databaseUrl(body);
    let db = null;
    try {
      // Tests hand in their own database here.
      db = this.config.openDatabase ? await this.config.openDatabase(url) : connect(url, { max: this.config.dbPoolMax || 10 });
      await db.get('SELECT 1 AS ok');
    } catch (err) {
      await db?.close().catch(() => {});
      throw connectionError(err, url);
    }
    let app;
    try {
      app = await App.open({ ...this.config, databaseUrl: url, db });
    } catch (err) {
      throw connectionError(err, url);
    }
    try {
      writeEnv(this.config.envFile, { DATABASE_URL: url });
    } catch (err) {
      await app.close();
      throw httpError(500, 'setup.envWrite', { path: this.config.envFile, message: err.message });
    }
    this.config.databaseUrl = url;
    const boot = await app.bootstrap();
    app.reports.start();
    this.attach(app);
    console.log(`  ▸ database  ${describeUrl(url)} (saved in ${this.config.envFile})`);
    if (app.imported) console.log(`  ▸ brought over ${countOf(app.imported)} from ${app.imported.file}`);
    const imported = app.imported ? { users: app.imported.users, projects: app.imported.projects, tasks: app.imported.tasks } : null;
    return { ok: true, imported, setupRequired: Boolean(boot.setupCode) };
  }

  /** Before the database is connected: the app's files, the session (setup) and the database step. */
  async handleSetup(req, res, url) {
    const pathname = url.pathname;
    if (!pathname.startsWith('/api/')) return this.serveStatic(res, pathname);
    if (req.method === 'GET' && pathname === '/api/session') {
      return sendJSON(res, 200, { user: null, setupRequired: true, databaseRequired: true, siteName: 'Hamsi', language: this.siteLanguage(), version: pkg.version });
    }
    if (req.method === 'POST' && pathname === '/api/setup/database') {
      this.checkWrite(req);
      return sendJSON(res, 200, await this.setupDatabase(req, await readBody(req)));
    }
    throw httpError(503, 'setup.notReady');
  }

  // ------------------------------------------------------------ routes

  routes() {
    const app = this.app;
    const r = this;

    // ---- session & accounts
    r.on('GET', '/api/session', 'public', async ({ user }) => ({
      user: user ? publicUser(user) : null,
      setupRequired: !(await app.users.hasAdmin()),
      siteName: app.settings.get('site.name'),
      // Signed out, the app shows the site's language (or the one picked on the sign-in screen).
      language: app.settings.get('site.language'),
      version: pkg.version,
    }));

    r.on('POST', '/api/setup/database', 'public', () => {
      throw httpError(409, 'setup.databaseDone');
    });

    r.on('POST', '/api/setup', 'public', async ({ body, req, res }) => {
      if (await app.users.hasAdmin()) throw httpError(409, 'auth.setupDone');
      app.auth.guard(`setup:${this.ip(req)}`);
      if (!app.checkSetupCode(body.code)) {
        app.auth.recordFailure(`setup:${this.ip(req)}`);
        throw httpError(403, 'auth.setupCode');
      }
      const admin = await app.users.create({ ...body, role: 'admin' });
      // The language picked on the setup screen becomes the site's.
      if (LANGUAGES.includes(body.language)) await app.settings.set({ 'site.language': body.language });
      await app.bootstrap();
      await this.setSession(req, res, admin);
      return { user: publicUser(admin) };
    });

    r.on('POST', '/api/login', 'public', async ({ body, req, res }) => {
      // One limit per address and account (" Boss" and "boss" are the same account),
      // and a wider one per address, so guessing across accounts is slow too.
      const user = await app.users.byLogin(body.login);
      const account = user ? `u${user.id}` : String(body.login ?? '').trim().toLocaleLowerCase('tr').replace(/ı/g, 'i');
      const key = `login:${this.ip(req)}:${account}`;
      const ipKey = `login-ip:${this.ip(req)}`;
      app.auth.guard(key);
      app.auth.guard(ipKey, 30);
      if (!user || !user.active || !verifyPassword(body.password ?? '', user.password_hash)) {
        app.auth.recordFailure(key);
        app.auth.recordFailure(ipKey);
        // The page stays vague; the terminal tells whoever runs Hamsi why (never the password).
        const why = !user ? 'no account has that username or email' : !user.active ? 'the account is deactivated' : !user.password_hash ? 'the account has no password yet' : 'wrong password';
        console.log(`  ✗ Sign-in refused for ${JSON.stringify(String(body.login ?? ''))}: ${why}.`);
        throw httpError(401, 'auth.mismatch');
      }
      app.auth.recordSuccess(key);
      await this.setSession(req, res, user);
      return { user: publicUser(user) };
    });

    r.on('POST', '/api/logout', 'public', async ({ req, res, sid }) => {
      await app.auth.destroySession(sid);
      this.clearSession(req, res);
      return { ok: true };
    });

    r.on('GET', '/api/welcome', 'public', async ({ query }) => {
      const t = await app.auth.peekOneTimeToken(query.get('token'));
      if (!t) return { valid: false };
      const u = await app.users.get(t.user_id);
      return { valid: Boolean(u?.active), purpose: t.purpose, username: u?.username, name: u?.name };
    });

    r.on('POST', '/api/welcome', 'public', async ({ body, req, res }) => {
      if (!(await app.auth.peekOneTimeToken(body.token))) throw httpError(400, 'auth.linkExpired');
      const weak = checkPasswordStrength(body.password);
      if (weak) throw httpError(400, weak);
      // Used up in the same step that reads it: one link sets one password.
      const userId = await app.auth.consumeOneTimeToken(body.token);
      if (!userId) throw httpError(400, 'auth.linkExpired');
      await app.users.setPassword(userId, body.password);
      await app.auth.destroyUserSessions(userId);
      const user = await app.users.get(userId);
      await this.setSession(req, res, user);
      return { user: publicUser(user) };
    });

    r.on('POST', '/api/forgot', 'public', async ({ body, req }) => {
      app.auth.guard(`forgot:${this.ip(req)}`);
      app.auth.recordFailure(`forgot:${this.ip(req)}`);
      const user = await app.users.byLogin(body.login);
      if (user?.active && app.notify.canSendLinks()) {
        const token = await app.auth.createOneTimeToken(user.id, 'reset', 2);
        // Not awaited: the answer takes as long whether the account exists or not.
        app.notify.reset(user, token).catch(() => {});
      }
      return { ok: true, mailEnabled: app.notify.canSendLinks() };
    });

    r.on('PATCH', '/api/me', 'user', async ({ user, body }) => {
      const me = publicUser(await app.users.update(user.id, { name: body.name, email: body.email, notify: body.notify, shell: body.shell, language: body.language }));
      app.bus.emit('change', { type: 'users' });
      return me;
    });

    r.on('POST', '/api/me/password', 'user', async ({ user, body, req, res }) => {
      if (user.password_hash && !verifyPassword(body.current ?? '', user.password_hash)) throw httpError(400, 'auth.currentPassword');
      await app.users.setPassword(user.id, body.next);
      await app.auth.destroyUserSessions(user.id);
      await this.setSession(req, res, user);
      return { ok: true };
    });

    r.on('GET', '/api/me/tokens', 'user', ({ user }) => app.auth.listApiTokens(user.id));
    r.on('POST', '/api/me/tokens', 'user', ({ user, body }) => app.auth.createApiToken(user.id, body.label || 'Claude Code'));
    r.on('DELETE', '/api/me/tokens/:id', 'user', async ({ user, params }) => ({ ok: await app.auth.revokeApiToken(user.id, Number(params.id)) }));
    r.on('GET', '/api/claude-setup', 'user', ({ req }) => claudeCodeSetup(this.baseUrl(req)));

    r.on('GET', '/api/meta', 'user', () => this.meta());

    // ---- users
    r.on('GET', '/api/users', 'user', async ({ user }) => {
      const list = await app.users.list();
      return user.role === 'admin' ? list : list.filter((u) => u.active).map(({ id, username, name, role, active }) => ({ id, username, name, role, active }));
    });

    r.on('POST', '/api/users', 'admin', async ({ body, req }) => {
      const created = await app.users.create({ ...body, password: body.password || null });
      let invite = null;
      if (!body.password) {
        const token = await app.auth.createOneTimeToken(created.id, 'invite', 72);
        const link = `${this.baseUrl(req)}/#/welcome?token=${encodeURIComponent(token)}`;
        let emailed = false;
        if (body.sendInvite !== false && app.notify.canSendLinks()) emailed = await app.notify.invite(created, token).then(() => true, () => false);
        invite = { link, emailed };
      }
      app.bus.emit('change', { type: 'users' });
      return { user: publicUser(created), invite };
    });

    r.on('PATCH', '/api/users/:id', 'admin', async ({ params, body, user }) => {
      const id = Number(params.id);
      if (id === user.id && (body.active === false || body.role === 'member')) throw httpError(400, 'users.selfDemote');
      const updated = await app.users.update(id, body);
      if (body.active === false) await app.auth.destroyUserSessions(id);
      app.bus.emit('change', { type: 'users' });
      return publicUser(updated);
    });

    r.on('POST', '/api/users/:id/password', 'admin', async ({ params, body, req }) => {
      const target = await app.users.get(Number(params.id));
      if (!target) throw httpError(404, 'users.notFound');
      if (body.password) {
        await app.users.setPassword(target.id, body.password);
        await app.auth.destroyUserSessions(target.id);
        return { ok: true };
      }
      const token = await app.auth.createOneTimeToken(target.id, 'reset', 72);
      const link = `${this.baseUrl(req)}/#/welcome?token=${encodeURIComponent(token)}`;
      const emailed = app.notify.canSendLinks() ? await app.notify.reset(target, token).then(() => true, () => false) : false;
      return { link, emailed };
    });

    r.on('DELETE', '/api/users/:id', 'admin', async ({ params, user }) => {
      if (Number(params.id) === user.id) throw httpError(400, 'users.selfDelete');
      const removed = publicUser(await app.users.remove(Number(params.id)));
      app.bus.emit('change', { type: 'users' });
      return removed;
    });

    // ---- projects
    r.on('GET', '/api/projects', 'user', () => app.projects.list());
    r.on('GET', '/api/projects/:slug', 'user', async ({ params }) => {
      const p = await app.projects.require(params.slug);
      return (await app.projects.list()).find((x) => x.id === p.id);
    });
    r.on('POST', '/api/projects', 'admin', async ({ body }) => {
      const p = projectJSON(await app.projects.create(body));
      app.bus.emit('change', { type: 'project', project: p.slug });
      return p;
    });
    r.on('PATCH', '/api/projects/:slug', 'admin', async ({ params, body }) => {
      const p = projectJSON(await app.projects.update(params.slug, body));
      app.bus.emit('change', { type: 'project', project: p.slug });
      return p;
    });
    r.on('DELETE', '/api/projects/:slug', 'admin', async ({ params }) => {
      const p = await app.projects.remove(params.slug);
      app.bus.emit('change', { type: 'project', project: p.slug });
      return { ok: true };
    });
    // The project form fills in the docs folder it finds in a code folder.
    r.on('GET', '/api/docs-folder', 'admin', ({ query }) => ({ path: findDocsFolder(query.get('code')) }));

    // ---- tasks
    r.on('GET', '/api/tasks', 'user', ({ query, user }) => app.tasks.list(Object.fromEntries(query), user));
    r.on('POST', '/api/tasks', 'user', ({ body, user }) => app.tasks.create(body, user));
    r.on('GET', '/api/tasks/:key', 'user', async ({ params, user }) => this.taskDetail(await app.tasks.require(params.key), user));
    r.on('PATCH', '/api/tasks/:key', 'user', async ({ params, body, user }) => {
      await app.tasks.update(params.key, body, user);
      return this.taskDetail(await app.tasks.require(params.key), user);
    });
    r.on('DELETE', '/api/tasks/:key', 'user', ({ params, user }) => app.tasks.remove(params.key, user));
    // A task's images, kept in its docs folder (attachments/<KEY>/): { name, data } in base64.
    r.on('GET', '/api/tasks/:key/attachments', 'user', async ({ params }) => app.attachments.forTask(await app.tasks.require(params.key)));
    r.on('POST', '/api/tasks/:key/attachments', 'user', async ({ params, body, user }) => app.attachments.add(await app.tasks.require(params.key), body, user));
    r.on('DELETE', '/api/tasks/:key/attachments/:name', 'user', async ({ params, user }) => app.attachments.remove(await app.tasks.require(params.key), params.name, user));

    const act = (fn) => async ({ params, body, user }) => {
      const row = await app.tasks.require(params.key);
      await fn(row, body, user);
      return this.taskDetail(await app.tasks.require(row.id), user);
    };
    r.on('POST', '/api/tasks/:key/start', 'user', act((row, body, user) => app.tasks.start(row, user)));
    r.on('POST', '/api/tasks/:key/submit', 'user', act((row, body, user) => app.tasks.submit(row, user, body.report)));
    // `stage` is the stage the page showed: a decision made on a task that moved on since is refused.
    r.on('POST', '/api/tasks/:key/approve', 'user', act((row, body, user) => app.tasks.approve(row, user, { note: body.note, checks: body.checks, stage: body.stage })));
    r.on('POST', '/api/tasks/:key/changes', 'user', act((row, body, user) => app.tasks.requestChanges(row, user, body.note, { stage: body.stage })));
    r.on('POST', '/api/tasks/:key/reopen', 'user', act((row, body, user) => app.tasks.reopen(row.id, user)));
    // The agent's review or test report, pasted by the person who ran it: its verdict decides.
    r.on('POST', '/api/tasks/:key/agent-report', 'user', act((row, body, user) => app.tasks.agentReport(row, user, body.report, { via: 'web', stage: body.stage })));

    r.on('GET', '/api/tasks/:key/run', 'user', async ({ params, user, req }) => {
      const row = await app.tasks.require(params.key);
      const task = app.tasks.toJSON(row);
      const project = await app.projects.require(row.project_id);
      const script = this.kitScript(project);
      const base = {
        key: task.key,
        turn: task.turn,
        // May this person start the next agent step (on their own computer)?
        canRun: app.tasks.canRun(row, user),
        // The kit in the code folder: a few words start any Claude Code session.
        kit: script ? { script, boot: bootPrompt(task.key, app.projects.docsInCode(project)), run: `python ${script} run ${task.key}`, watch: `python ${script} watch` } : null,
        runners: this.runnersOf(user.id).filter((r) => !r.project || r.project.slug === project.slug),
        paused: Boolean(app.settings.get('agents.paused')),
      };
      // Deploy and Done have nothing to run; neither does a design waiting for a person.
      if (row.archived_at || !promptStage(row.status) || (row.status === 'design' && row.design_ready)) return { ...base, stage: null };
      // The agent this person starts sends its report back itself: the command carries a key for this step.
      const reportTo = this.reportTo(row, user, req);
      const standalone = await this.prompt(row, { reportTo });
      const connected = await this.prompt(row, { connected: true });
      // Claude Code or Codex, as the task says; the priority picked the model and effort.
      const agent = standalone.cli;
      return {
        ...base,
        stage: standalone.stage,
        decides: standalone.decides,
        // The team's agent this stage uses ({ path, title }), or null. `agent` below is Claude Code or Codex.
        agentFile: standalone.agentFile,
        // The skill this stage follows ({ name, title, path }), or null.
        skill: standalone.skill,
        model: standalone.model,
        effort: standalone.effort,
        agent,
        // The command and the prompt send the report back to Hamsi by themselves.
        reports: standalone.reports,
        prompt: standalone.text,
        size: standalone.size,
        commands: buildCommands({ key: task.key, model: standalone.model, prompt: standalone.text, agent, effort: standalone.effort }),
        connectedSize: connected.size,
      };
    });

    // The runner on this person's computer takes the task's next agent step, or not after all.
    r.on('POST', '/api/tasks/:key/queue', 'user', act((row, body, user) => app.tasks.requestRun(row, user)));
    r.on('DELETE', '/api/tasks/:key/queue', 'user', act((row, body, user) => app.tasks.cancelRun(row, user)));
    // After agent checks sent it back too often, a person lets the agent go on.
    r.on('POST', '/api/tasks/:key/continue', 'user', act((row, body, user) => app.tasks.continueAgent(row, user)));
    // This person's runners that asked for work in the last minute.
    r.on('GET', '/api/runners', 'user', ({ user }) => this.runnersOf(user.id));

    // Latest Claude Code and Codex releases, and what this computer has. Never runs an agent.
    r.on('GET', '/api/agents', 'user', ({ query }) => checkAgents({ refresh: query.get('refresh') === '1', ...(this.config.agentProbe ?? {}) }));

    // ---- Claude Code integration (personal API token or task key): docs/hamsi.py, the runner,
    // /hamsi and the copied command. Claude Code reads these answers and errors, so they stay
    // English like the prompts.
    const agentRole = (row, user) => this.agentRole(row, user);

    /** The agent may take this step now, or why not, in words Claude Code shows. */
    const agentMay = (row, user) => {
      const key = app.tasks.key(row.id);
      if (row.archived_at || row.status === 'done') throw httpError(409, `${key} is already done.`);
      if (row.status === 'deploy') throw httpError(409, `${key} is waiting to be deployed. A person deploys it in Hamsi.`);
      if (row.status === 'design' && row.design_ready) throw httpError(409, `${key}'s design is waiting for a person to approve it in Hamsi. Run this again once it is approved.`);
      const role = agentRole(row, user);
      if (!role) {
        if (['todo', 'design', 'in_progress'].includes(row.status)) throw httpError(403, `${key} is assigned to ${row.a_name ?? 'someone else'}. Claude Code only works on your own tasks.`);
        if (row.agent_passed) throw httpError(409, `${key} passed its last check. A person finishes it in Hamsi.`);
        throw httpError(403, `${key} is in ${row.status === 'test' ? 'Test' : 'Review'}, and someone else checks it.`);
      }
      if (role !== 'advise') {
        if (app.settings.get('agents.paused')) throw httpError(423, 'An admin paused the agents in Hamsi. Nothing runs until they are switched back on.');
        if (app.tasks.turn(row).reason === 'rounds') throw httpError(409, `${key} went back to the work ${row.agent_rounds} times after agent checks. A person looks at it in Hamsi before the agent goes on.`);
      }
      return role;
    };

    /** What a run records from a built prompt: the agent file, the skill, the model and effort. */
    const runOf = (built) => ({ agentFile: built.agentFile?.path ?? '', skill: built.skill?.name ?? '', model: built.model, effort: built.effort });
    /** The same for a stage of the task, when there is no prompt at hand (a report, the runner's usage). */
    const stepRun = async (row, stage) => {
      const { file, skill } = stage ? app.tasks.stageAgent(row, stage) : { file: '', skill: '' };
      const agent = file ? readAgent(app.projects.docs(await app.projects.require(row.project_id)), file) : null;
      const { model, effort } = this.runFor(row, agent);
      return { agentFile: file, skill, model, effort };
    };

    r.on('GET', '/api/agent/whoami', 'agent', ({ user }) => ({ id: user.id, username: user.username, name: user.name }));

    r.on('GET', '/api/agent/tasks', 'agent', async ({ user, res }) => {
      const mine = await app.tasks.list({ assignee: 'me', status: 'todo,design,in_progress' }, user);
      const checks = (await app.tasks.list({ waiting: 'me' }, user)).filter((t) => t.status === 'review' || t.status === 'test');
      const label = { todo: 'To Do', design: 'Design', in_progress: 'In Progress', review: 'Review', test: 'Test' };
      // The team's agent for the work, by its file name: "· agent: backend-developer".
      const agentName = (t) => (t.agent ? ` · agent: ${t.agent.split('/').pop().replace(/\.md$/i, '')}` : '');
      const kind = (t) => (t.type ? ` · ${t.type}` : '');
      const line = (t, note = '') => `${t.key}  ${t.title}  [${t.project.name}${kind(t)} · ${t.priority} · ${label[t.status]}${note || agentName(t)}]`;
      const lines = [
        ...mine.map((t) => line(t, t.status === 'design' && t.designReady ? ' · design waiting for approval' : '')),
        ...checks.filter((t) => t.checkBy === 'agent' && !t.agentPassed).map((t) => line(t, ' · the agent checks it')),
        ...checks.filter((t) => t.checkBy === 'person').map((t) => line(t, ' · you check it')),
      ];
      return text(res, (lines.length ? lines : ['You have no open tasks in Hamsi.']).join('\n') + '\n');
    });

    // The /hamsi command (curl): the whole prompt, with the report sent back by curl.
    r.on('GET', '/api/agent/tasks/:key/prompt', 'agent', async ({ params, user, via, req, res }) => {
      const row = await app.tasks.require(params.key);
      const role = agentMay(row, user);
      // Only Claude Code starts the task: a link opened in a browser must not change it.
      if (row.status === 'todo' && via === 'token') await app.tasks.start(row, user, { via: 'agent' });
      const fresh = await app.tasks.require(row.id);
      const built = await this.prompt(fresh, { connected: true });
      if (via === 'token' && role !== 'advise') await app.runs.open(fresh, user, { stage: built.stage, ...runOf(built), ...this.client(req) });
      return text(res, built.text);
    });

    // docs/hamsi.py start: the brief, with the documents named rather than copied. For the
    // runner (?for=runner) it ends with "reply with your report": the runner sends it.
    r.on('GET', '/api/agent/tasks/:key/brief', 'agent', async ({ params, user, via, req, res, query }) => {
      const row = await app.tasks.require(params.key);
      const role = agentMay(row, user);
      if (row.status === 'todo' && via === 'token') await app.tasks.start(row, user, { via: 'agent' });
      const fresh = await app.tasks.require(row.id);
      const runner = query.get('for') === 'runner';
      const built = await this.prompt(fresh, { connected: true, kit: true, runner });
      // A runner's step is a run of its own; Claude fetching the brief again in one session continues one.
      if (via === 'token' && role !== 'advise') await app.runs.open(fresh, user, { stage: built.stage, ...runOf(built), fresh: runner, ...this.client(req) });
      const latest = scriptVersion(clientScript());
      if (Number(req.headers['x-hamsi-client']) && Number(req.headers['x-hamsi-client']) < latest) res.setHeader('X-Hamsi-Latest', String(latest));
      return text(res, built.text);
    });

    // docs/hamsi.py and the runner: where the task stands, as JSON.
    r.on('GET', '/api/agent/tasks/:key/state', 'task', async ({ params, user }) => {
      const row = await app.tasks.require(params.key);
      return this.agentState(row, user, agentRole(row, user));
    });

    // The report: the work (or the design) goes on to its check; a check's verdict moves the task.
    r.on('POST', '/api/agent/tasks/:key/report', 'task', async ({ params, user, body, req, res, taskKey }) => {
      const row = await app.tasks.require(params.key);
      // A copied command sends its own step only: a work session that sends twice does not pass the review.
      if (taskKey && app.tasks.turn(row).stage !== taskKey.step) {
        throw httpError(409, `Nothing more to send: this command's step of ${app.tasks.key(row.id)} is over. ${this.nextLine(row, { again: AGAIN })}`);
      }
      const isText = typeof body === 'string';
      const report = isText ? body : (body.report ?? body.summary ?? '');
      const files = !isText && body.files && typeof body.files === 'object' ? body.files : {};
      if (!String(report).trim()) throw httpError(400, 'Send the report text in the request body.');
      const role = agentRole(row, user);
      const stage = app.tasks.turn(row).stage;
      let outcome;
      if (role === 'work') {
        // At the limit of agent rounds, a person looks first: the work does not go back to the checks.
        if (app.tasks.turn(row).reason === 'rounds') throw httpError(409, `${app.tasks.key(row.id)} went back to the work ${row.agent_rounds} times after agent checks. A person looks at it in Hamsi before the agent goes on.`);
        await app.tasks.submit(row, user, report, { via: 'agent', files });
        outcome = stage === 'design' ? 'design' : 'submitted';
      } else if (role === 'check') {
        // Its message goes back to Claude Code as it is: in English, like the prompt.
        try {
          outcome = (await app.tasks.agentReport(row, user, report, { via: 'agent' })).verdict;
        } catch (err) {
          if (err.status === 400) throw httpError(400, 'End the report with one line: VERDICT: PASS or VERDICT: CHANGES. Then send it again.');
          throw err;
        }
      } else if (role === 'advise') {
        throw httpError(409, 'You check this task yourself: read the review here, then decide in Hamsi.');
      } else if (row.status === 'design' && row.design_ready) {
        throw httpError(409, `${app.tasks.key(row.id)}'s design is already waiting for a person in Hamsi.`);
      } else {
        throw httpError(403, 'This task is not waiting for you or your agent.');
      }
      await app.runs.close(row, user, { stage, outcome, ...(await stepRun(row, stage)), ...this.client(req) });
      await app.tasks.remember(row.id);
      const fresh = await app.tasks.require(row.id);
      const project = await app.projects.require(row.project_id);
      const script = this.kitScript(project);
      // A copied command's agent goes on with the next command copied from Hamsi.
      const again = taskKey ? AGAIN : this.client(req).via === 'curl' || !script ? null : `python ${script} start ${app.tasks.key(row.id)}`;
      return text(res, `${this.nextLine(fresh, { again })}\n`);
    });

    // The runner, once Claude Code stopped: what it used, and whether the agent reported.
    r.on('POST', '/api/agent/tasks/:key/usage', 'agent', async ({ params, user, body, req }) => {
      const row = await app.tasks.require(params.key);
      const turn = app.tasks.turn(row);
      const out = await app.runs.usage(row, user, {
        since: body.since,
        stage: turn.stage,
        turns: body.turns,
        cost: body.cost,
        seconds: body.seconds,
        ...(await stepRun(row, turn.stage)),
        host: this.client(req).host,
      });
      await app.tasks.remember(row.id);
      return out;
    });

    // The runner (docs/hamsi.py watch): the tasks this person asked it to run. Asking says it is online.
    r.on('GET', '/api/agent/queue', 'agent', async ({ user, query, req }) => {
      const slug = query.get('project');
      const project = slug ? await app.projects.get(slug) : null;
      if (slug && !project) throw httpError(404, `Hamsi has no project "${slug}".`);
      this.seeRunner(user, req, project);
      const paused = Boolean(app.settings.get('agents.paused'));
      return { tasks: paused ? [] : await app.tasks.queued(user, project?.id ?? null), paused, poll: 10 };
    });
    r.on('POST', '/api/agent/tasks/:key/claim', 'agent', async ({ params, user }) => ({ ok: await app.tasks.claimRun(await app.tasks.require(params.key), user) }));

    // The script itself, for a computer that does not have it yet (python docs/hamsi.py update).
    r.on('GET', '/api/kit/hamsi.py', 'public', ({ res }) => text(res, clientScript()));

    // ---- docs
    const docs = async (slug) => app.projects.docs(await app.projects.require(slug));
    // The team's agents (agents/*.md and profiles/*.md in the docs folder), for the pickers. The model is one of Hamsi's, or null.
    r.on('GET', '/api/projects/:slug/agents', 'user', async ({ params }) =>
      listAgents(await docs(params.slug)).map((a) => ({ path: a.path, name: a.name, title: a.title, description: a.description, group: a.group, folders: a.folders, model: agentModel(a, app.settings.get('models.list')) })),
    );
    // The skills a task can be given to (skills/, docs/skills/, .claude/skills/, .agents/skills/), for the pickers.
    r.on('GET', '/api/projects/:slug/skills', 'user', async ({ params }) => listSkills(app.projects.skillsContext(await app.projects.require(params.slug))));
    // The docs folders a task can belong to, with the pages an agent reads first.
    r.on('GET', '/api/projects/:slug/folders', 'user', async ({ params }) => (await docs(params.slug)).folders());
    // The project's task types: Hamsi's own, changed or added by pages in task-types/.
    r.on('GET', '/api/projects/:slug/types', 'user', async ({ params }) => listTypes(await docs(params.slug)).map(typeJSON));
    // Hamsi's kit in the project's docs folder: whether it is there, and adding it.
    r.on('GET', '/api/projects/:slug/kit', 'user', async ({ params }) => kitStatus(app, await app.projects.require(params.slug)));
    r.on('POST', '/api/projects/:slug/kit', 'admin', async ({ params, req }) => {
      const project = await app.projects.require(params.slug);
      return installKit(app, project, { url: this.baseUrl(req) });
    });
    r.on('GET', '/api/projects/:slug/docs', 'user', async ({ params }) => (await docs(params.slug)).tree());
    r.on('GET', '/api/projects/:slug/doc', 'user', async ({ params, query }) => (await docs(params.slug)).read(query.get('path')));
    r.on('PUT', '/api/projects/:slug/doc', 'user', async ({ params, query, body }) => {
      const d = (await docs(params.slug)).write(query.get('path'), body.content, { baseMtime: body.baseMtime });
      app.bus.emit('change', { type: 'docs', project: params.slug, path: d.path });
      return d;
    });
    r.on('POST', '/api/projects/:slug/doc', 'user', async ({ params, body, user }) => {
      const d = (await docs(params.slug)).create(body.path, { template: body.template, title: body.title, owner: user.username });
      app.bus.emit('change', { type: 'docs', project: params.slug, path: d.path });
      return d;
    });
    r.on('DELETE', '/api/projects/:slug/doc', 'user', async ({ params, query }) => {
      (await docs(params.slug)).remove(query.get('path'));
      app.bus.emit('change', { type: 'docs', project: params.slug });
      return { ok: true };
    });
    r.on('POST', '/api/projects/:slug/doc/rename', 'user', async ({ params, body }) => {
      const project = await app.projects.require(params.slug);
      const folder = app.projects.docs(project);
      const from = folder.rel(folder.abs(body.from));
      const d = folder.rename(body.from, body.to);
      // Open tasks that picked the page (or use it as their agent) keep it under its new name, and so do the project's defaults.
      await app.tasks.renameDoc(project.id, from, d.path);
      await app.projects.renameAgent(project, from, d.path);
      app.bus.emit('change', { type: 'project', project: params.slug });
      app.bus.emit('change', { type: 'docs', project: params.slug });
      // Open task pages show the new name, and do not save the old one back.
      app.bus.emit('change', { type: 'task', key: null, project: params.slug });
      return d;
    });

    // ---- archive
    r.on('POST', '/api/archive/purge', 'admin', ({ body }) => {
      // 0 days would clear everything; in Settings, 0 means "keep forever".
      if (!(Number(body.days) >= 1)) throw httpError(400, 'archive.minDays');
      return app.archive.purge(body.days, { project: body.project || null, keepInReports: body.keepInReports !== false });
    });

    // ---- dashboard
    r.on('GET', '/api/dashboard', 'user', ({ query, lang }) => app.reports.dashboard({ period: query.get('period') === 'weekly' ? 'weekly' : 'daily', project: query.get('project') || null, lang }));
    r.on('POST', '/api/dashboard/email', 'admin', ({ body }) => app.reports.sendDigest(body.period === 'weekly' ? 'weekly' : 'daily'));

    // ---- settings
    r.on('GET', '/api/settings', 'admin', () => app.settings.forClient());
    r.on('PATCH', '/api/settings', 'admin', async ({ body }) => {
      // Hamsi keeps these itself: an old copy sent back from a settings page must not
      // overwrite them (a stale reports.lastSent sends the report a second time).
      const { 'reports.lastSent': _sent, 'maintenance.lastRun': _run, ...changes } = body;
      const out = await app.settings.set(changes);
      app.bus.emit('change', { type: 'settings' });
      return out;
    });
    r.on('POST', '/api/settings/test-email', 'admin', async ({ body, user, lang }) => {
      const { layout } = await import('./mail.js');
      const to = body.to || user.email;
      await app.mail.sendNow({ email: to, name: user.name }, t(lang, 'mail.test.subject'), layout({ lang, title: t(lang, 'mail.test.title'), intro: t(lang, 'mail.test.intro') }));
      return { ok: true, to };
    });
    r.on('GET', '/api/settings/mail-log', 'admin', () => app.mail.recent(30));

    // ---- AI governance: every agent run, and the last 30 days in numbers
    r.on('GET', '/api/runs', 'admin', ({ query }) => app.runs.list({ project: query.get('project') || null, limit: query.get('limit') || 100 }));
    r.on('GET', '/api/runs/summary', 'admin', () => app.runs.summary(30));
  }

  // ------------------------------------------------------------ dispatch

  async handle(req, res) {
    for (const [k, v] of Object.entries(SECURITY_HEADERS)) res.setHeader(k, v);
    let url;
    try {
      url = new URL(req.url, 'http://localhost');
    } catch {
      // "GET //" and the like: not a path Hamsi serves.
      return sendJSON(res, 400, { error: 'Bad request.' });
    }
    const pathname = url.pathname;
    let who = null;
    try {
      if (!this.app) return await this.handleSetup(req, res, url);
      if (pathname === '/api/events') return await this.events(req, res);
      const asset = pathname.match(/^\/api\/projects\/([^/]+)\/asset$/);
      if (asset && req.method === 'GET') {
        who = await this.identify(req);
        if (!who.user) throw httpError(401, 'auth.signInFirst');
        if (who.via !== 'session') throw httpError(403, 'auth.tokenScope');
        const folder = this.app.projects.docs(await this.app.projects.require(decodeURIComponent(asset[1])));
        // Only the images a page shows. Anything else in a docs folder (an agent's HTML or
        // script) is never served from Hamsi's origin, where it could act as the signed-in person.
        const rel = url.searchParams.get('path') ?? '';
        if (!/\.(png|jpe?g|gif|svg|webp|avif)$/i.test(rel)) throw httpError(404, 'docs.notFound', { path: rel });
        res.setHeader('Content-Security-Policy', "sandbox; default-src 'none'; img-src 'self' data:; style-src 'unsafe-inline'");
        return sendFile(res, folder.abs(rel));
      }
      // An HTML page of the docs (a design, a mock-up), in the same sandbox as a task's design.
      const page = pathname.match(/^\/api\/projects\/([^/]+)\/page$/);
      if (page && req.method === 'GET') {
        who = await this.identify(req);
        if (!who.user) throw httpError(401, 'auth.signInFirst');
        if (who.via !== 'session') throw httpError(403, 'auth.tokenScope');
        const folder = this.app.projects.docs(await this.app.projects.require(decodeURIComponent(page[1])));
        const rel = url.searchParams.get('path') ?? '';
        const html = /\.html?$/i.test(rel) ? this.app.tasks.docFile(folder, rel) : '';
        if (!html) throw httpError(404, 'docs.notFound', { path: rel });
        res.writeHead(200, SANDBOXED_PAGE);
        return res.end(html);
      }
      // A task's design, shown in Hamsi for a person to approve. The page runs in a
      // sandbox of its own: it cannot reach Hamsi, its cookies or its API.
      const designOf = pathname.match(/^\/api\/tasks\/([^/]+)\/design$/);
      if (designOf && req.method === 'GET') {
        who = await this.identify(req);
        if (!who.user) throw httpError(401, 'auth.signInFirst');
        if (who.via !== 'session') throw httpError(403, 'auth.tokenScope');
        const row = await this.app.tasks.require(decodeURIComponent(designOf[1]));
        let html = row.design_html;
        if (!html) html = this.app.tasks.docFile(this.app.projects.docs(await this.app.projects.require(row.project_id)), designPath(this.app.tasks.key(row.id)));
        if (!html) throw httpError(404, 'tasks.noDesign');
        res.writeHead(200, SANDBOXED_PAGE);
        return res.end(html);
      }
      if (pathname === '/api/dashboard.csv') {
        who = await this.identify(req);
        if (!who.user) throw httpError(401, 'auth.signInFirst');
        if (who.via !== 'session') throw httpError(403, 'auth.tokenScope');
        const csv = await this.app.reports.csv({ period: url.searchParams.get('period') === 'weekly' ? 'weekly' : 'daily', project: url.searchParams.get('project') || null, lang: this.app.language(who.user) });
        res.writeHead(200, { 'Content-Type': 'text/csv; charset=utf-8', 'Content-Disposition': 'attachment; filename="hamsi-completed.csv"' });
        return res.end('﻿' + csv);
      }
      if (!pathname.startsWith('/api/')) return this.serveStatic(res, pathname);

      const hit = this.router.match(req.method, pathname);
      if (!hit) throw httpError(404, 'http.noRoute', { method: req.method, path: pathname });
      const access = this.access.get(hit.handler) ?? 'user';
      who = await this.identify(req);

      if (access !== 'public') {
        if (!who.user) throw httpError(401, who.taskKey ? 'auth.badTaskKey' : who.via === 'token' ? 'auth.badToken' : 'auth.signInFirst');
        if (who.via === 'token' && access !== 'agent' && access !== 'task') throw httpError(403, 'auth.tokenScope');
        // A task key reaches only its own task's agent steps.
        if (who.taskId && (access !== 'task' || this.app.tasks.parseKey(hit.params.key) !== who.taskId)) {
          throw httpError(403, 'auth.taskKeyScope', { key: this.app.tasks.key(who.taskId) });
        }
        if (access === 'admin' && who.user.role !== 'admin') throw httpError(403, 'auth.adminOnly');
      }
      if (req.method !== 'GET' && req.method !== 'HEAD' && who.via !== 'token') this.checkWrite(req);
      let body = {};
      if (['POST', 'PUT', 'PATCH', 'DELETE'].includes(req.method)) body = await readBodyFlexible(req);
      const lang = this.language(req, who.user);
      const result = await hit.handler({ params: hit.params, query: url.searchParams, body, req, res, user: who.user, via: who.via, sid: who.sid, lang, taskKey: who.taskId ? { step: who.taskStep } : null });
      if (res.headersSent || res.writableEnded) return;
      return sendJSON(res, 200, result);
    } catch (err) {
      if (res.headersSent) return res.end();
      if (pathname.startsWith('/api/agent/')) {
        const status = err.status && err.status < 600 ? err.status : 500;
        if (status === 500) console.error(err);
        res.writeHead(status, { 'Content-Type': 'text/plain; charset=utf-8' });
        return res.end(`Hamsi: ${status === 500 ? 'Something went wrong on the server.' : err.message}\n`);
      }
      return sendError(res, err, this.language(req, who?.user));
    }
  }

  async events(req, res) {
    const who = await this.identify(req);
    if (!who.user || who.via !== 'session') return sendJSON(res, 401, { error: t(this.language(req, who.user), 'auth.signInFirst') });
    res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache, no-transform', Connection: 'keep-alive', 'X-Accel-Buffering': 'no' });
    res.write(`retry: 3000\ndata: ${JSON.stringify({ type: 'hello' })}\n\n`);
    this.clients.add(res);
    req.on('close', () => this.clients.delete(res));
  }

  serveStatic(res, pathname) {
    let rel = 'index.html';
    try {
      rel = decodeURIComponent(pathname).replace(/^\/+/, '') || 'index.html';
    } catch {
      /* broken %-encoding: serve the app, it shows its own "not found" */
    }
    let file = path.resolve(WEB_ROOT, rel);
    if (!file.startsWith(WEB_ROOT + path.sep) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) file = path.join(WEB_ROOT, 'index.html');
    const immutable = /\/vendor\//.test(file.replace(/\\/g, '/'));
    return sendFile(res, file, { cache: immutable ? 'public, max-age=604800' : 'no-cache' });
  }

  close() {
    clearInterval(this.heartbeat);
    for (const res of this.clients) res.end();
  }
}

function text(res, body) {
  res.writeHead(200, { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store' });
  res.end(body);
}

/** JSON bodies from the app; plain text bodies from curl (Claude Code reports). */
async function readBodyFlexible(req) {
  const type = String(req.headers['content-type'] ?? '');
  if (type.startsWith('text/')) {
    const chunks = [];
    let size = 0;
    for await (const c of req) {
      size += c.length;
      if (size > 1024 * 1024) throw httpError(413, 'http.tooLarge');
      chunks.push(c);
    }
    return Buffer.concat(chunks).toString('utf8');
  }
  return readBody(req);
}

function listen(server, port, host) {
  return new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(port, host, () => {
      server.off('error', reject);
      resolve(server.address().port);
    });
  });
}

/**
 * Start Hamsi. With a database (config.databaseUrl, or config.db in tests) it
 * serves the app; without one, the setup screen that connects it.
 * Returns { app, port, close, setupCode, database, imported }.
 */
export async function startServer(config) {
  config = { ...config, dataDir: path.resolve(config.dataDir) };
  let app = null;
  let boot;
  if (config.db || config.databaseUrl) {
    app = await App.open(config);
    boot = await app.bootstrap();
  } else {
    boot = { setupCode: setupCode(config.dataDir) };
  }
  const srv = new Server(config, app);
  // A request that fails in an unexpected way ends with a 500, never with the process.
  const server = http.createServer((req, res) =>
    srv.handle(req, res).catch((err) => {
      console.error(err);
      if (!res.headersSent) res.writeHead(500, { 'Content-Type': 'text/plain' });
      res.end();
    }),
  );
  server.keepAliveTimeout = 65_000;
  server.requestTimeout = 0; // SSE connections stay open
  let port;
  try {
    port = await listen(server, config.port, config.host);
  } catch (err) {
    srv.close();
    await app?.close();
    throw err;
  }
  app?.reports.start();
  return {
    get app() {
      return srv.app;
    },
    port,
    setupCode: boot.setupCode,
    createdAdmin: boot.createdAdmin,
    database: config.databaseUrl || null,
    imported: app?.imported ?? null,
    async close() {
      srv.close();
      server.close();
      // Idle keep-alive connections would otherwise hold the process open for a minute.
      server.closeAllConnections?.();
      await srv.app?.close();
    },
  };
}

export { userRef };
