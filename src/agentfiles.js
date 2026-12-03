// The team's agents: Markdown files in a project's docs folder, under agents/
// (docs/agents/backend-developer.md). Each one says how an agent works on the
// project, in the format Claude Code uses for its own agents:
//
//   ---
//   name: backend-developer
//   description: Builds and changes the API.
//   model: sonnet                       (optional)
//   ---
//   You are the backend developer of this project…
//
// A task picks one to do its work. Its review and test use the same one or
// another. Hamsi puts the agent's text into the prompt; it never runs it.
// Most tasks follow a skill instead (skills/<name>/SKILL.md, see skills.js):
// an agent file stays for the teams that describe their agents this way.
// Role profiles in profiles/ (docs/profiles/dq-manual-agent.md) are agents
// too: a task can pick one, front matter or not.
// Next to agents/, Hamsi keeps memory/: one note per task, rewritten after
// every run, so the next person or agent knows what happened.

import fs from 'node:fs';
import path from 'node:path';

export const AGENTS_DIR = 'agents';
export const PROFILES_DIR = 'profiles';
export const MEMORY_DIR = 'memory';
// A bigger file is not an agent's description: leave it out of the list.
const MAX_AGENT_BYTES = 64 * 1024;

/**
 * A file the agent picker may offer: a Markdown page under agents/ or
 * profiles/, in any case. A README there is about the folder, not an agent.
 */
export const isAgentPath = (rel) => {
  const s = String(rel ?? '');
  return /^(agents|profiles)\/(?:[^/]+\/)*[^/]+\.md$/i.test(s) && !/(^|\/)readme\.md$/i.test(s) && !s.split('/').some((p) => p === '.' || p === '..');
};

/** The folder `name` directly in `root`, whatever its case (agents, Agents), or null. */
export function childDir(root, name) {
  try {
    const hit = fs.readdirSync(root, { withFileTypes: true }).find((e) => e.isDirectory() && e.name.toLowerCase() === name);
    return hit ? hit.name : null;
  } catch {
    return null;
  }
}

/**
 * Split a page into its front matter ("---", key: value lines, "---") and the
 * rest. A list (skills: [a, b], or "- a" lines under "skills:") is kept as
 * text, comma-separated; listOf() reads it back.
 */
export function frontMatter(text) {
  const src = String(text ?? '')
    .replace(/^﻿/, '')
    .replace(/\r\n?/g, '\n');
  const m = src.match(/^---\n([\s\S]*?)\n---[ \t]*(?:\n|$)/);
  if (!m) return { meta: {}, body: src };
  const meta = {};
  let last = null;
  for (const line of m[1].split('\n')) {
    const item = line.match(/^[ \t]+-[ \t]+(.+)$/);
    if (item && last && meta[last] === '') {
      meta[`${last}[]`] = [...(meta[`${last}[]`] ?? []), item[1].trim().replace(/^(["'])(.*)\1$/, '$2')];
      continue;
    }
    const kv = line.match(/^([A-Za-z][\w-]*)[ \t]*:[ \t]*(.*)$/);
    if (!kv) continue;
    last = kv[1].toLowerCase();
    meta[last] = kv[2].trim().replace(/^(["'])(.*)\1$/, '$2');
  }
  for (const k of Object.keys(meta).filter((k) => k.endsWith('[]'))) {
    meta[k.slice(0, -2)] = meta[k].join(', ');
    delete meta[k];
  }
  return { meta, body: src.slice(m[0].length) };
}

/** A front matter list ("a, b", "[a, b]") as names. */
export const listOf = (value) =>
  String(value ?? '')
    .replace(/^\[|\]$/g, '')
    .split(',')
    .map((s) => s.trim().replace(/^(["'])(.*)\1$/, '$2'))
    .filter(Boolean);

/** One agent: what to call it, what it does, the model it asks for, and its instructions. */
export function parseAgent(rel, text) {
  const { meta, body } = frontMatter(text);
  const file = path.posix.basename(rel).replace(/\.md$/i, '');
  // "# Profile: Reconciliation Agent" is listed as "Reconciliation Agent".
  const heading = body
    .match(/^#[ \t]+(.+?)[ \t#]*$/m)?.[1]
    ?.replace(/^(profile|agent)[ \t]*:[ \t]*/i, '')
    .trim();
  // Without front matter, a "**Scope:** …" line near the top says what it does.
  const scope = body
    .split('\n')
    .slice(0, 30)
    .map((l) => l.match(/^\*\*(?:scope|role)\s*:?\*\*\s*:?\s*(.+?)\s*$/i)?.[1])
    .find(Boolean);
  return {
    path: rel,
    name: meta.name || file,
    title: heading || meta.name || file,
    description: meta.description || (scope ? scope.replace(/`/g, '') : ''),
    model: meta.model || '',
    // Skills the agent uses, by name (Claude Code's "skills:" field).
    skills: listOf(meta.skills),
    // The docs folders it owns ("folders: ai, ai/design"): a new task there starts with it.
    // Without the field, an agent named like a top folder (dq-check) owns that folder.
    folders: listOf(meta.folders).map((f) => f.replace(/\\/g, '/').replace(/^\/+|\/+$/g, '')),
    body: body.trim(),
  };
}

/**
 * An agent's instructions for a prompt section titled with its name: its own
 * title heading is dropped and the other headings move one level down, so
 * they nest under the section. Code blocks are left alone.
 */
export function instructions(agent) {
  let fence = null;
  let titleDropped = false;
  const lines = [];
  for (const line of String(agent?.body ?? '').split('\n')) {
    const f = line.match(/^\s{0,3}(`{3,}|~{3,})/);
    if (f) fence = fence ? (f[1][0] === fence ? null : fence) : f[1][0];
    if (fence || f) {
      lines.push(line);
      continue;
    }
    if (!titleDropped && /^#[ \t]/.test(line) && !lines.some((l) => l.trim())) {
      titleDropped = true;
      continue;
    }
    lines.push(line.replace(/^(#{1,5})(?=[ \t])/, '#$1'));
  }
  return lines.join('\n').trim();
}

/** Every agent in a docs folder (a DocsFolder): agents/ first, then profiles/, each by title. */
export function listAgents(docs) {
  const out = [];
  for (const name of [AGENTS_DIR, PROFILES_DIR]) {
    const dir = childDir(docs.root, name);
    if (!dir) continue;
    const found = [];
    const walk = (abs, depth) => {
      let entries = [];
      try {
        entries = fs.readdirSync(abs, { withFileTypes: true });
      } catch {
        return;
      }
      for (const e of entries) {
        if (e.name.startsWith('.')) continue;
        const full = path.join(abs, e.name);
        if (e.isDirectory()) {
          if (depth < 3) walk(full, depth + 1);
        } else if (/\.md$/i.test(e.name) && !/^readme\.md$/i.test(e.name)) {
          try {
            if (fs.statSync(full).size > MAX_AGENT_BYTES) continue;
            found.push({ ...parseAgent(docs.rel(full), fs.readFileSync(full, 'utf8')), group: name });
          } catch {
            /* gone or unreadable: not offered */
          }
        }
      }
    };
    walk(path.join(docs.root, dir), 0);
    out.push(...found.sort((a, b) => a.title.localeCompare(b.title, undefined, { numeric: true }) || a.path.localeCompare(b.path)));
  }
  return out;
}

/** One agent by its path, or null when it is not an agent file or no longer there. */
export function readAgent(docs, rel) {
  if (!isAgentPath(rel)) return null;
  try {
    const doc = docs.read(rel);
    return parseAgent(doc.path, doc.content);
  } catch {
    return null;
  }
}

/**
 * The model an agent asks for, as one of Hamsi's models: its exact ID, or a
 * Claude Code alias ("sonnet", "opus") matched to the first model that has it.
 * Null when it names none (or "inherit").
 */
export function agentModel(agent, models = []) {
  const want = String(agent?.model ?? '').trim().toLowerCase();
  if (!want || want === 'inherit') return null;
  const list = Array.isArray(models) ? models : [];
  return (list.find((m) => m.id.toLowerCase() === want) ?? list.find((m) => m.id.toLowerCase().split(/[-.]/).includes(want)) ?? list.find((m) => m.label.toLowerCase().split(/\s+/).includes(want)))?.id ?? null;
}
