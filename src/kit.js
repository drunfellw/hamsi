// Hamsi's kit: what a project's docs folder needs so that any Claude Code or
// Codex session (the desktop app, a terminal, an IDE or the runner) can do its tasks.
//
// The core, in every project:
//   HAMSI.md        how a task is done: start, work, send the report
//   hamsi.py        the script that gets the brief and sends the report back
//   hamsi.json      Hamsi's address and the project (no secrets)
//
// Starter pages, only into a docs folder that has no pages yet (a new project):
//   README.md, overview.md, testing.md, conventions.md, governance.md
//   agents/, task-types/, skills/, decisions/, template-design/, memory/
// A project with docs of its own keeps them: Hamsi's built-in task types work
// without copies, and its skills are its own.
//
// The kit lives in kit/docs. Installing it adds the files a project lacks and
// never overwrites the team's own; hamsi.py is Hamsi's, so a newer one replaces
// it. In the code folder it also adds a short CLAUDE.md and AGENTS.md, when there
// are none, so Claude Code and Codex find the docs on their own.

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { writeText } from './lib/fsutil.js';
import { httpError } from './lib/http.js';

export const KIT_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', 'kit', 'docs');
export const SCRIPT = 'hamsi.py';
const MARKER = 'HAMSI.md';
/** What every project gets; hamsi.json is written apart. */
export const CORE = [MARKER, SCRIPT];
// Folders Hamsi writes into a docs folder itself: their pages are not the team's docs.
const HAMSI_WRITES = new Set(['memory', 'archive', 'template-design', 'attachments']);

/** Every file of the kit, as paths inside it ("agents/developer.md"). */
export function kitFiles() {
  const out = [];
  const walk = (dir, rel) => {
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      if (e.name.startsWith('.')) continue;
      const r = rel ? `${rel}/${e.name}` : e.name;
      if (e.isDirectory()) walk(path.join(dir, e.name), r);
      else out.push(r);
    }
  };
  walk(KIT_ROOT, '');
  return out.sort();
}

/** The script's version: its "VERSION = n" line. */
export function scriptVersion(text) {
  return Number(String(text ?? '').match(/^VERSION\s*=\s*(\d+)/m)?.[1] ?? 0);
}

/** hamsi.py as Hamsi ships it. */
export function clientScript() {
  return fs.readFileSync(path.join(KIT_ROOT, SCRIPT), 'utf8');
}

/** {{project}}, {{docs}}, {{prefix}}, {{example}} (a task key) and {{rounds}} in the kit's pages become this project's. */
function fill(text, vars) {
  return text.replace(/\{\{(project|docs|prefix|example|rounds)\}\}/g, (_, k) => String(vars[k] ?? ''));
}

const exists = (p) => {
  try {
    fs.statSync(p);
    return true;
  } catch {
    return false;
  }
};

/** Whether a docs folder has Markdown pages of its own (Hamsi's files and folders aside). */
export function hasOwnDocs(root) {
  const walk = (dir, depth) => {
    let entries = [];
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true });
    } catch {
      return false;
    }
    for (const e of entries) {
      if (e.name.startsWith('.')) continue;
      if (e.isDirectory()) {
        if (depth === 0 && HAMSI_WRITES.has(e.name.toLowerCase())) continue;
        if (depth < 4 && walk(path.join(dir, e.name), depth + 1)) return true;
      } else if (/\.md$/i.test(e.name) && !(depth === 0 && e.name === MARKER)) return true;
    }
    return false;
  };
  return walk(root, 0);
}

/**
 * Where the kit stands in a project's docs folder: whether it is in the code
 * folder (the kit needs that: Claude Code reads it there), installed, which
 * core files are missing, whether hamsi.py is older than Hamsi's, and whether
 * an install would add the starter pages (the docs folder has none of its own).
 */
export function kitStatus(app, project) {
  const docs = app.projects.docs(project);
  const docsInCode = app.projects.docsInCode(project);
  const missing = CORE.filter((f) => !exists(path.join(docs.root, f)));
  let script = null;
  try {
    script = fs.readFileSync(path.join(docs.root, SCRIPT), 'utf8');
  } catch {
    /* not installed */
  }
  const latest = scriptVersion(clientScript());
  return {
    inCode: Boolean(docsInCode),
    docs: docsInCode,
    installed: exists(path.join(docs.root, MARKER)) && script !== null,
    missing,
    scriptVersion: script === null ? null : scriptVersion(script),
    latestVersion: latest,
    outdated: script !== null && scriptVersion(script) < latest,
    config: exists(path.join(docs.root, 'hamsi.json')),
    starter: !hasOwnDocs(docs.root),
  };
}

/**
 * Add the kit to the project's docs folder: the core files it lacks, a newer
 * hamsi.py, hamsi.json (Hamsi's address and the project), the starter pages
 * when the folder has no pages of its own and, in the code folder, CLAUDE.md
 * and AGENTS.md when there are none. Returns what it added.
 */
export function installKit(app, project, { url }) {
  const docsInCode = app.projects.docsInCode(project);
  if (!docsInCode) throw httpError(400, 'kit.notInCode');
  const docs = app.projects.docs(project);
  const code = path.resolve(String(project.repo).trim().replace(/^(["'])(.*)\1$/, '$2'));
  const vars = { project: project.name, docs: docsInCode, prefix: app.tasks.prefix(), example: app.tasks.key(12), rounds: app.settings.get('agents.maxRounds') };
  const added = [];
  const updated = [];
  const files = hasOwnDocs(docs.root) ? CORE : kitFiles();
  for (const rel of files) {
    const target = docs.abs(rel);
    const source = path.join(KIT_ROOT, rel);
    if (rel === SCRIPT) {
      const mine = clientScript();
      let theirs = null;
      try {
        theirs = fs.readFileSync(target, 'utf8');
      } catch {
        /* not there yet */
      }
      if (theirs === null) added.push(rel);
      else if (scriptVersion(theirs) < scriptVersion(mine)) updated.push(rel);
      else continue;
      writeText(target, mine);
      continue;
    }
    if (exists(target)) continue;
    const raw = fs.readFileSync(source);
    writeText(target, /\.md$/i.test(rel) ? fill(raw.toString('utf8'), vars) : raw);
    added.push(rel);
  }
  // Hamsi's address and the project, for hamsi.py: no secrets, so it can go into git.
  const config = docs.abs('hamsi.json');
  if (!exists(config)) {
    writeText(config, `${JSON.stringify({ url, project: project.slug }, null, 2)}\n`);
    added.push('hamsi.json');
  }
  // In the code folder: a pointer Claude Code (CLAUDE.md) and Codex (AGENTS.md) read on their own.
  const pointer = `# ${project.name}\n\nThis project's docs are in ${docsInCode}/. Start with ${docsInCode}/README.md.\nTasks come from Hamsi: to do one (a key like ${vars.example}), follow ${docsInCode}/HAMSI.md.\n`;
  const outside = [];
  for (const name of ['CLAUDE.md', 'AGENTS.md']) {
    const file = path.join(code, name);
    if (exists(file)) continue;
    writeText(file, pointer);
    outside.push(name);
  }
  app.bus.emit('change', { type: 'docs', project: project.slug });
  return { added, updated, outside, status: kitStatus(app, project) };
}
