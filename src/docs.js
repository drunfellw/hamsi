// A project's documentation folder: the docs folder in its code, or Hamsi's
// own <data>/projects/<slug>/docs. Plain Markdown files, browsable and
// editable from the Docs section. Completed tasks are archived into
// archive/<YYYY-MM>/ inside it.

import fs from 'node:fs';
import path from 'node:path';
import { readText, writeText, resolveInside, toPosix } from './lib/fsutil.js';
import { formatAllTables } from './lib/mdtable.js';
import { httpError } from './users.js';
import { DOC_TEMPLATES } from './templates.js';

const DOC_EXT = /\.(md|markdown|txt)$/i;
// HTML pages (designs, mock-ups) are shown in a sandbox, never edited here.
const PAGE_EXT = /\.html?$/i;
const ASSET_EXT = /\.(png|jpe?g|gif|svg|webp|avif)$/i;
// A docs folder in a code folder can be big: list a sensible part of it.
const SKIP_DIRS = new Set(['node_modules']);
const MAX_DEPTH = 8;
const MAX_ENTRIES = 3000;
// Folders Hamsi writes itself: finished tasks and the notes kept after every run.
const GENERATED = new Set(['archive', 'memory']);
// Hamsi's own folders: who does the work and how, not a part of the app a task is about.
const HAMSI_DIRS = new Set([...GENERATED, 'agents', 'profiles', 'task-types', 'template-design', 'attachments']);
// The pages a folder starts with, in the order an agent reads them.
const ENTRY_PAGES = ['readme.md', 'index.md', 'summary.md', 'overview.md', 'details.md', 'skill.md'];

/** A docs folder as typed: forward slashes, no slashes at the ends. */
export const cleanFolder = (v) =>
  String(v ?? '')
    .trim()
    .replace(/\\/g, '/')
    .replace(/^\/+|\/+$/g, '');

/** Move a file or folder to the trash folder instead of deleting it outright. */
export function moveToTrash(abs, trashDir) {
  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  const dest = path.join(trashDir, `${stamp}-${path.basename(abs)}`);
  fs.mkdirSync(trashDir, { recursive: true });
  try {
    fs.renameSync(abs, dest);
  } catch (err) {
    // A docs folder on another drive cannot be renamed into the trash: copy, then remove.
    if (err.code !== 'EXDEV') throw err;
    fs.cpSync(abs, dest, { recursive: true });
    fs.rmSync(abs, { recursive: true, force: true });
  }
  return dest;
}

export class DocsFolder {
  constructor(root, trashDir) {
    this.root = path.resolve(root);
    this.trashDir = trashDir;
  }

  ensure() {
    fs.mkdirSync(path.join(this.root, 'archive'), { recursive: true });
  }

  abs(rel) {
    return resolveInside(this.root, rel);
  }

  rel(abs) {
    return toPosix(path.relative(this.root, abs));
  }

  /** Nested tree of folders and files (Markdown + images). */
  tree() {
    let seen = 0;
    const walk = (dir, depth) => {
      let entries = [];
      try {
        entries = fs.readdirSync(dir, { withFileTypes: true });
      } catch {
        return [];
      }
      const out = [];
      for (const e of entries) {
        if (e.name.startsWith('.') || ++seen > MAX_ENTRIES) continue;
        const abs = path.join(dir, e.name);
        if (e.isDirectory()) {
          if (depth < MAX_DEPTH && !SKIP_DIRS.has(e.name)) out.push({ type: 'dir', name: e.name, path: this.rel(abs), children: walk(abs, depth + 1) });
        } else if (DOC_EXT.test(e.name) || PAGE_EXT.test(e.name) || ASSET_EXT.test(e.name)) {
          // A file can vanish between listing and reading (a git checkout) or be a broken link.
          let size;
          try {
            size = fs.statSync(abs).size;
          } catch {
            continue;
          }
          const file = { type: 'file', name: e.name, path: this.rel(abs), size, asset: ASSET_EXT.test(e.name) };
          if (PAGE_EXT.test(e.name)) file.html = true;
          out.push(file);
        }
      }
      // README first, then the folders, then the pages. What Hamsi writes (archive/, memory/)
      // and folders set aside (_archive/) come last.
      const last = (n) => n.type === 'dir' && (GENERATED.has(n.path.toLowerCase()) || n.name.startsWith('_'));
      const rank = (n) => (n.path === 'README.md' ? 0 : last(n) ? 9 : n.type === 'dir' ? 1 : 2);
      return out.sort((a, b) => rank(a) - rank(b) || a.name.localeCompare(b.name, undefined, { numeric: true }));
    };
    return walk(this.root, 0);
  }

  /**
   * The folders a task can belong to (its "Docs folder"): every folder with
   * pages in it, except Hamsi's own (agents/, memory/…) and the ones set aside
   * (_archive/). Each comes with the pages an agent reads first:
   * [{ path, pages, entry: [paths] }], in the order of the tree.
   */
  folders() {
    const out = [];
    const isPage = (n) => n.type === 'file' && !n.asset;
    const count = (nodes) => nodes.reduce((n, c) => n + (c.type === 'dir' ? count(c.children) : isPage(c) ? 1 : 0), 0);
    const walk = (nodes, depth) => {
      for (const n of nodes) {
        if (n.type !== 'dir' || n.name.startsWith('_') || (depth === 0 && HAMSI_DIRS.has(n.name.toLowerCase()))) continue;
        const pages = count(n.children);
        if (!pages) continue;
        const own = n.children.filter(isPage);
        // Its README, summary or the like; a folder of one or two pages starts with them.
        let entry = own.filter((c) => ENTRY_PAGES.includes(c.name.toLowerCase())).sort((a, b) => ENTRY_PAGES.indexOf(a.name.toLowerCase()) - ENTRY_PAGES.indexOf(b.name.toLowerCase()));
        if (!entry.length && own.length <= 2) entry = own;
        out.push({ path: n.path, pages, entry: entry.slice(0, 3).map((c) => c.path) });
        if (depth < 2) walk(n.children, depth + 1);
      }
    };
    walk(this.tree(), 0);
    return out;
  }

  /** One of folders() by its path, in any case ("DQ-Check/"), or null. */
  folder(rel) {
    const want = cleanFolder(rel).toLowerCase();
    return want ? (this.folders().find((f) => f.path.toLowerCase() === want) ?? null) : null;
  }

  /** Flat list of documents, without what Hamsi writes itself (archive/, memory/) unless asked for. */
  files({ includeArchive = false } = {}) {
    const out = [];
    const walk = (nodes) => {
      for (const n of nodes) {
        if (n.type === 'dir') {
          if (includeArchive || !GENERATED.has(n.path.toLowerCase())) walk(n.children);
        } else if (!n.asset) out.push({ path: n.path, size: n.size });
      }
    };
    walk(this.tree());
    return out;
  }

  read(rel) {
    const abs = this.abs(rel);
    const content = readText(abs);
    if (content === null) throw httpError(404, 'docs.notFound', { path: rel });
    return { path: this.rel(abs), content, mtime: fs.statSync(abs).mtimeMs };
  }

  write(rel, content, { baseMtime } = {}) {
    const abs = this.abs(rel);
    if (!DOC_EXT.test(abs)) throw httpError(400, 'docs.onlyText');
    if (baseMtime && fs.existsSync(abs) && Math.abs(fs.statSync(abs).mtimeMs - baseMtime) > 1) {
      throw httpError(409, 'docs.conflict', { path: rel });
    }
    // Tables are aligned on save, so the raw files stay easy to read.
    const text = String(content ?? '');
    writeText(abs, /\.(md|markdown)$/i.test(abs) ? formatAllTables(text) : text);
    return this.read(rel);
  }

  create(rel, { template = 'blank', title, owner } = {}) {
    let clean = String(rel || '').trim().replace(/\\/g, '/');
    if (!clean) throw httpError(400, 'docs.fileName');
    if (!DOC_EXT.test(clean)) clean += '.md';
    const abs = this.abs(clean);
    if (fs.existsSync(abs)) throw httpError(409, 'docs.exists', { path: clean });
    const name = title || path.basename(clean).replace(DOC_EXT, '').replace(/[-_]+/g, ' ').replace(/^\w/, (c) => c.toUpperCase());
    writeText(abs, (Object.hasOwn(DOC_TEMPLATES, template) ? DOC_TEMPLATES[template] : DOC_TEMPLATES.blank).body(name, owner));
    return this.read(clean);
  }

  /** Only pages and images: folders, and above all archive/, stay put. */
  page(rel) {
    const abs = this.abs(rel);
    if (!fs.existsSync(abs)) throw httpError(404, 'docs.notFound', { path: rel });
    if (fs.statSync(abs).isDirectory()) throw this.rel(abs) ? httpError(400, 'docs.isFolder', { path: this.rel(abs) }) : httpError(400, 'docs.isRoot');
    return abs;
  }

  remove(rel) {
    this.toTrash(this.page(rel));
  }

  rename(from, to) {
    const src = this.page(from);
    let target = String(to || '').trim().replace(/\\/g, '/');
    if (!DOC_EXT.test(target) && DOC_EXT.test(src)) target += '.md';
    const dst = this.abs(target);
    if (fs.existsSync(dst)) throw httpError(409, 'docs.exists', { path: target });
    fs.mkdirSync(path.dirname(dst), { recursive: true });
    fs.renameSync(src, dst);
    return this.read(target);
  }

  toTrash(abs) {
    return moveToTrash(abs, this.trashDir);
  }

  /** Read several docs for a prompt; missing ones are reported, not thrown. */
  collect(paths) {
    const found = [];
    const missing = [];
    for (const p of paths) {
      try {
        const doc = this.read(p);
        found.push({ path: doc.path, content: doc.content });
      } catch {
        missing.push(p);
      }
    }
    return { found, missing };
  }
}
