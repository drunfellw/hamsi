// Task types: what kind of work a task is (a bug fix, a new design…). Each type
// has a short playbook, how an agent does that kind of work, and may name the
// skill that does it and who checks it. Two kinds of type add a step:
//
//   design: yes    the agent first makes an HTML design (template-design/<KEY>.html)
//                  and a person approves it in Hamsi before the agent builds it
//                  (New design and UI change)
//   labtest: yes   the fix leaves its lab test in memory/bugfix-lab-test-<KEY>.md
//
// Hamsi has six built in, in kit/docs/task-types/. A project changes one, or
// adds its own, with a page in its docs folder (task-types/<id>.md):
//
//   ---
//   label: Bug fix
//   skill: bug-fix              (a skill of the project: skills/bug-fix/SKILL.md)
//   reviewer: same              (same | none | skill:<name> | agents/….md)
//   tester: skill:qa
//   labtest: yes
//   ---
//   # Bug fix
//   1. Reproduce the bug with a test that fails…

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { childDir, frontMatter, instructions, isAgentPath, listOf } from './agentfiles.js';
import { isSkillName } from './skills.js';

export const TYPES_DIR = 'task-types';
export const DESIGN_DIR = 'template-design';
/** The built-in types, in the order the pickers show them. */
export const BUILT_IN = ['feature', 'bug', 'design', 'ui', 'backend', 'chore'];
const KIT_TYPES = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', 'kit', 'docs', TYPES_DIR);
const MAX_TYPE_BYTES = 32 * 1024;
// The playbook's share of a prompt.
export const MAX_PLAYBOOK_CHARS = 4000;

const yes = (v) => /^(yes|true|on|1|evet)$/i.test(String(v ?? '').trim());

/** A type's id: its file name, in lower case, letters, digits and dashes. */
export const typeId = (name) =>
  String(name ?? '')
    .replace(/\.md$/i, '')
    .toLowerCase()
    .replace(/[^a-z0-9-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 40);

/**
 * Who checks, as a type page says it: same → 'agent', none → 'none',
 * skill:qa → 'skill:qa', agents/x.md → 'agent:agents/x.md'. Unset → null.
 */
function who(value) {
  const v = String(value ?? '').trim().replace(/\\/g, '/');
  if (!v) return null;
  if (/^(same|agent|same agent)$/i.test(v)) return 'agent';
  if (/^(none|nobody|no|-)$/i.test(v)) return 'none';
  if (/^skill:/i.test(v)) return isSkillName(v.slice(6).trim()) ? `skill:${v.slice(6).trim()}` : null;
  return isAgentPath(v) ? `agent:${v}` : null;
}

/** One type page: its id (the file name), label, defaults and playbook. */
export function parseType(rel, text) {
  const { meta, body } = frontMatter(text);
  const id = typeId(path.posix.basename(rel));
  const heading = body.match(/^#[ \t]+(.+?)[ \t#]*$/m)?.[1];
  const agent = String(meta.agent ?? '').trim().replace(/\\/g, '/');
  const skill = String(meta.skill ?? '').trim();
  return {
    id,
    path: rel,
    label: meta.label || heading || id,
    description: meta.description || '',
    skill: isSkillName(skill) ? skill : null,
    agent: isAgentPath(agent) ? agent : null,
    reviewer: who(meta.reviewer),
    tester: who(meta.tester),
    design: yes(meta.design),
    // Whether the page says design: at all (an older kit copy of ui.md does not).
    designSet: String(meta.design ?? '').trim() !== '',
    labtest: yes(meta.labtest),
    skills: listOf(meta.skills),
    body: body.trim(),
  };
}

let builtIns = null;

/** Hamsi's own types, from kit/docs/task-types (read once). */
export function builtInTypes() {
  if (builtIns) return builtIns;
  builtIns = BUILT_IN.map((id) => {
    let text = '';
    try {
      text = fs.readFileSync(path.join(KIT_TYPES, `${id}.md`), 'utf8');
    } catch {
      /* a broken install: the type still exists, with no playbook */
    }
    return { ...parseType(`${TYPES_DIR}/${id}.md`, text || `# ${id}\n`), builtIn: true, own: false, path: null };
  });
  return builtIns;
}

/** The type pages a docs folder (a DocsFolder) has, by id. README.md is not a type. */
function ownTypes(docs) {
  const dir = childDir(docs.root, TYPES_DIR);
  const out = new Map();
  if (!dir) return out;
  let entries = [];
  try {
    entries = fs.readdirSync(path.join(docs.root, dir), { withFileTypes: true });
  } catch {
    return out;
  }
  for (const e of entries) {
    if (!e.isFile() || !/\.md$/i.test(e.name) || /^readme\.md$/i.test(e.name) || e.name.startsWith('.')) continue;
    const full = path.join(docs.root, dir, e.name);
    try {
      if (fs.statSync(full).size > MAX_TYPE_BYTES) continue;
      const t = parseType(`${dir}/${e.name}`, fs.readFileSync(full, 'utf8'));
      if (t.id && !out.has(t.id)) out.set(t.id, { ...t, own: true });
    } catch {
      /* gone or unreadable */
    }
  }
  return out;
}

/**
 * The types a project offers: the built-in ones (its own page replaces Hamsi's)
 * and then the ones only it has, by label. A page that does not say design:
 * keeps Hamsi's (New design and UI change start with a design).
 */
export function listTypes(docs) {
  const own = ownTypes(docs);
  const out = builtInTypes().map((b) => {
    const page = own.get(b.id);
    // A kit copy whose steps nobody changed is still Hamsi's page (own: false).
    return page ? { ...page, builtIn: true, own: page.body !== b.body, design: page.designSet ? page.design : b.design } : b;
  });
  const extra = [...own.values()].filter((t) => !BUILT_IN.includes(t.id)).map((t) => ({ ...t, builtIn: false }));
  return [...out, ...extra.sort((a, b) => a.label.localeCompare(b.label))];
}

/** One type of a project, or null. */
export function typeOf(docs, id) {
  if (!id) return null;
  return listTypes(docs).find((t) => t.id === id) ?? null;
}

/** A type's playbook for a prompt section: its title dropped, its headings nested. */
export function playbook(type) {
  return instructions(type);
}

/**
 * The task fields a type fills in: its skill (or agent), who reviews and tests
 * it (when the type says), and whether a design comes first. Skills and agent
 * files that are not there are left out. has: { agent(rel), skill(name) } say
 * whether one is there.
 */
export function typeDefaults(type, has) {
  if (!type) return {};
  const out = { design: type.design };
  if (type.skill && has.skill(type.skill)) out.skill = type.skill;
  if (type.agent && has.agent(type.agent)) out.agent = type.agent;
  for (const k of ['reviewer', 'tester']) {
    const v = type[k];
    if (v === 'agent') out[k] = 'agent';
    else if (v === 'none') out[k] = null;
    else if (v?.startsWith('skill:') && has.skill(v.slice(6))) out[k] = v;
    else if (v?.startsWith('agent:') && has.agent(v.slice(6))) out[k] = v;
  }
  return out;
}

/** For the app: what the pickers need. */
export function typeJSON(t) {
  return {
    id: t.id,
    label: t.label,
    description: t.description,
    builtIn: Boolean(t.builtIn),
    own: Boolean(t.own),
    path: t.path,
    skill: t.skill,
    agent: t.agent,
    reviewer: t.reviewer,
    tester: t.tester,
    design: t.design,
    labtest: t.labtest,
  };
}

/** Where a task's files live in its docs folder. */
export const designPath = (key) => `${DESIGN_DIR}/${key}.html`;
export const labTestPath = (key) => `memory/bugfix-lab-test-${key}.md`;
