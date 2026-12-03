// Skills: procedures an agent follows. A skill is a folder with a SKILL.md, in
// the Agent Skills format that Claude Code and Codex read:
//
//   skills/ui-build/SKILL.md
//   ---
//   name: ui-build
//   description: What it does and when to use it, in one or two sentences.
//   ---
//   # Building UI
//   1. Read the design system first…
//
// or a page of its own, the way Claude Code keeps its commands:
// docs/skills/ui-build.md, with the same front matter. A skill's name is its
// folder's name, or its page's without ".md". A folder wins over a page of the
// same name beside it. README.md is not a skill.
//
// A task is given to one skill: the agent works through it, step by step, and
// the skill's text goes into the brief. A review or a test can follow a skill
// of its own. Hamsi looks where a project keeps its skills, in this order:
//
//   skills/            in the code folder: the project's own
//   docs/skills/       in the docs folder
//   .claude/skills/    where Claude Code looks
//   .agents/skills/    where Codex looks
//
// A skill found twice (through a link) is listed once, where it was found
// first. A link that leads out of the code and docs folders is not followed.

import fs from 'node:fs';
import path from 'node:path';
import { childDir, frontMatter } from './agentfiles.js';

// A bigger skill file is not one a brief can carry: leave it out.
const MAX_SKILL_BYTES = 256 * 1024;
const MAX_SKILLS = 200;

/** A skill's name: its folder's name, as Claude Code and Codex call it. */
export const isSkillName = (v) => /^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/.test(String(v ?? ''));

const real = (p) => {
  try {
    return fs.realpathSync(p);
  } catch {
    return null;
  }
};

const inside = (child, parent) => {
  const rel = path.relative(parent, child);
  return rel === '' || (!rel.startsWith('..') && !path.isAbsolute(rel));
};

/** The SKILL.md in a skill's folder, whatever its case, or null. */
function skillFile(dir) {
  try {
    const hit = fs.readdirSync(dir, { withFileTypes: true }).find((e) => e.name.toLowerCase() === 'skill.md');
    return hit ? path.join(dir, hit.name) : null;
  } catch {
    return null;
  }
}

/**
 * Where a project keeps skills: { place, abs, rel, inCode }. `rel` is the folder
 * as the agent sees it from the code folder; without a code folder on this
 * computer, as the docs folder names it (inCode: false).
 * ctx: { docs (a DocsFolder), code (the code folder on this computer, or null),
 * docsInCode (the docs folder as seen from the code folder: "docs", or null) }.
 */
function places({ docs, code, docsInCode }) {
  const out = [];
  if (code) out.push({ place: 'skills', abs: path.join(code, 'skills'), rel: 'skills', inCode: true });
  const own = docs ? childDir(docs.root, 'skills') : null;
  if (own) out.push({ place: 'docs', abs: path.join(docs.root, own), rel: docsInCode ? `${docsInCode}/${own}` : own, inCode: Boolean(docsInCode) });
  if (code) {
    out.push({ place: 'claude', abs: path.join(code, '.claude', 'skills'), rel: '.claude/skills', inCode: true });
    out.push({ place: 'agents', abs: path.join(code, '.agents', 'skills'), rel: '.agents/skills', inCode: true });
  }
  return out;
}

/**
 * The skills in one folder: { name, file, rel }, the folders with a SKILL.md
 * first, then the pages of their own (ui-build.md). `rel` is the skill's file
 * from that folder. A link to a folder or a page counts as one.
 */
function skillsIn(dir) {
  let entries = [];
  try {
    entries = fs.readdirSync(dir, { withFileTypes: true });
  } catch {
    return [];
  }
  const folders = [];
  const pages = [];
  for (const e of entries) {
    if (e.name.startsWith('.')) continue;
    const full = path.join(dir, e.name);
    let st;
    try {
      st = fs.statSync(full);
    } catch {
      continue;
    }
    if (st.isDirectory()) {
      const file = isSkillName(e.name) ? skillFile(full) : null;
      if (file) folders.push({ name: e.name, file, rel: `${e.name}/${path.basename(file)}` });
    } else if (st.isFile() && /\.md$/i.test(e.name)) {
      const name = e.name.slice(0, -3);
      if (/^(readme|skill)$/i.test(name) || !isSkillName(name)) continue;
      pages.push({ name, file: full, rel: e.name });
    }
  }
  return [...folders, ...pages];
}

/** Every skill with where it is on disk (`abs`, never sent to the app). */
function scan(ctx) {
  const roots = [ctx.code, ctx.docs?.root].filter(Boolean).map(real).filter(Boolean);
  const files = new Set();
  const names = new Set();
  const out = [];
  for (const p of places(ctx)) {
    const found = [];
    for (const s of skillsIn(p.abs)) {
      const abs = real(s.file);
      if (!abs || !roots.some((r) => inside(abs, r))) continue;
      if (files.has(abs) || names.has(s.name.toLowerCase())) continue;
      let text = '';
      try {
        if (fs.statSync(abs).size > MAX_SKILL_BYTES) continue;
        text = fs.readFileSync(abs, 'utf8');
      } catch {
        continue;
      }
      files.add(abs);
      names.add(s.name.toLowerCase());
      const { meta, body } = frontMatter(text);
      found.push({
        name: s.name,
        title: String(meta.name || s.name).trim().slice(0, 80),
        description: clip(String(meta.description ?? '').replace(/\s+/g, ' ').trim(), 300),
        path: `${p.rel}/${s.rel}`,
        place: p.place,
        inCode: p.inCode,
        abs,
        body,
      });
    }
    out.push(...found.sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true })));
    if (out.length >= MAX_SKILLS) break;
  }
  return out.slice(0, MAX_SKILLS);
}

/** A description cut to at most max characters: after its last whole sentence, or else between words with "…". */
export function clip(text, max) {
  if (text.length <= max) return text;
  let end = -1;
  for (const m of text.slice(0, max + 1).matchAll(/[.!?](?=\s)/g)) end = m.index;
  if (end >= max / 2) return text.slice(0, end + 1);
  const space = text.lastIndexOf(' ', max - 1);
  return `${text.slice(0, space > 0 ? space : max - 1).replace(/[\s,;:]+$/, '')}…`;
}

const shown = ({ name, title, description, path: rel, place, inCode }) => ({ name, title, description, path: rel, place, inCode });

/** The skills a task can follow, for the pickers: [{ name, title, description, path, place, inCode }]. */
export function listSkills(ctx) {
  return scan(ctx).map(shown);
}

/** One skill by its name, with its steps (`body`, front matter left out), or null. */
export function readSkill(ctx, name) {
  if (!isSkillName(name)) return null;
  const all = scan(ctx);
  const hit = all.find((s) => s.name === name) ?? all.find((s) => s.name.toLowerCase() === String(name).toLowerCase());
  return hit ? { ...shown(hit), body: hit.body.trim() } : null;
}

/**
 * The skills a brief lists by name (an agent profile's or a type's "skills:"),
 * where the agent finds them. Returns [{ name, path, description }]; path is
 * null for one that is not there.
 */
export function findSkills(names, ctx) {
  const all = scan(ctx);
  const out = [];
  for (const name of [...new Set(names)].slice(0, 12)) {
    if (!isSkillName(name)) continue;
    const hit = all.find((s) => s.name === name) ?? all.find((s) => s.name.toLowerCase() === name.toLowerCase());
    out.push({ name, path: hit?.path ?? null, description: clip(hit?.description ?? '', 240) });
  }
  return out;
}
