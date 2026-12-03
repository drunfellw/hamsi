// A task's attachments: images a person adds in Hamsi (a sample design, a
// screenshot of the bug). They live in the project's docs folder, next to the
// code, at attachments/<KEY>/<name>: the agent opens them like any file, the
// brief lists them, and they go into git with the docs. Only PNG, JPEG, GIF
// and WebP, checked by their first bytes, so no page or script gets in.

import fs from 'node:fs';
import path from 'node:path';
import { childDir } from './agentfiles.js';
import { writeText } from './lib/fsutil.js';
import { httpError } from './users.js';

export const ATTACHMENTS_DIR = 'attachments';
export const MAX_ATTACHMENT_MB = 5;
export const MAX_ATTACHMENTS = 20;
const IMAGE = /\.(png|jpe?g|gif|webp)$/i;

// What each kind of image starts with: the name has to match the bytes.
const looksLike = {
  png: (b) => b.length > 8 && b[0] === 0x89 && b.toString('latin1', 1, 4) === 'PNG',
  jpg: (b) => b.length > 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff,
  gif: (b) => b.toString('latin1', 0, 4) === 'GIF8',
  webp: (b) => b.toString('latin1', 0, 4) === 'RIFF' && b.toString('latin1', 8, 12) === 'WEBP',
};

/** A file name safe in any folder and any shell: letters, digits, dots, dashes, underscores. */
export function safeName(name) {
  const base = path.posix.basename(String(name ?? '').replace(/\\/g, '/'));
  const ext = (base.match(/\.[a-z0-9]+$/i)?.[0] ?? '').toLowerCase();
  const stem = base
    .slice(0, base.length - ext.length)
    .replace(/ı/g, 'i')
    .replace(/İ/g, 'I')
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[^a-zA-Z0-9._-]+/g, '-')
    .replace(/^[-.]+|[-.]+$/g, '')
    .slice(0, 60);
  return `${stem || 'image'}${ext === '.jpeg' ? '.jpg' : ext}`;
}

export class Attachments {
  /** @param {import('./app.js').App} app */
  constructor(app) {
    this.app = app;
  }

  /** A task's attachment folder in its docs folder: attachments/<KEY>. */
  dir(docs, key) {
    return `${childDir(docs.root, ATTACHMENTS_DIR) ?? ATTACHMENTS_DIR}/${key}`;
  }

  /** A task's attachments, by name: { name, path, size }, path inside the docs folder. */
  list(docs, key) {
    const rel = this.dir(docs, key);
    let entries = [];
    try {
      entries = fs.readdirSync(docs.abs(rel), { withFileTypes: true });
    } catch {
      return [];
    }
    return entries
      .filter((e) => e.isFile() && !e.name.startsWith('.') && IMAGE.test(e.name))
      .map((e) => ({ name: e.name, path: `${rel}/${e.name}`, size: fs.statSync(docs.abs(`${rel}/${e.name}`)).size }))
      .sort((a, b) => a.name.localeCompare(b.name));
  }

  async where(row) {
    const project = await this.app.projects.require(row.project_id);
    return { project, docs: this.app.projects.docs(project), key: this.app.tasks.key(row.id) };
  }

  async forTask(row) {
    const { docs, key } = await this.where(row);
    return this.list(docs, key);
  }

  /** Add an image ({ name, data }: data in base64, a data: URL is fine). Returns the list. */
  async add(row, { name, data } = {}, actor) {
    const { project, docs, key } = await this.where(row);
    if (row.archived_at) throw httpError(409, 'tasks.archivedEdit', { key });
    // A docs folder that is not on this computer is not created here.
    if (!fs.existsSync(docs.root)) throw httpError(409, 'attachments.noDocs');
    const clean = safeName(name);
    const kind = clean.match(IMAGE)?.[1]?.toLowerCase().replace('jpeg', 'jpg');
    if (!kind) throw httpError(400, 'attachments.type');
    const bytes = Buffer.from(String(data ?? '').replace(/^data:[^,]*,/, ''), 'base64');
    if (!bytes.length) throw httpError(400, 'attachments.type');
    if (bytes.length > MAX_ATTACHMENT_MB * 1024 * 1024) throw httpError(413, 'attachments.tooBig', { n: MAX_ATTACHMENT_MB });
    if (!looksLike[kind](bytes)) throw httpError(400, 'attachments.type');
    const have = this.list(docs, key);
    if (have.length >= MAX_ATTACHMENTS) throw httpError(400, 'attachments.tooMany', { n: MAX_ATTACHMENTS });
    // A name already there gets a number: shot.png, shot-2.png…
    let final = clean;
    for (let i = 2; have.some((a) => a.name.toLowerCase() === final.toLowerCase()); i++) final = clean.replace(/(\.[a-z0-9]+)$/i, `-${i}$1`);
    const rel = `${this.dir(docs, key)}/${final}`;
    writeText(docs.abs(rel), bytes);
    await this.app.tasks.logEvent(row, actor, 'attached', { name: final });
    this.app.bus.emit('change', { type: 'docs', project: project.slug, path: rel });
    this.app.tasks.changed(row);
    return this.list(docs, key);
  }

  /** Move one attachment to the trash. Returns the list. */
  async remove(row, name, actor) {
    const { project, docs, key } = await this.where(row);
    if (row.archived_at) throw httpError(409, 'tasks.archivedEdit', { key });
    const found = this.list(docs, key).find((a) => a.name === String(name ?? ''));
    if (!found) throw httpError(404, 'docs.notFound', { path: `${this.dir(docs, key)}/${name}` });
    docs.toTrash(docs.abs(found.path));
    await this.app.tasks.logEvent(row, actor, 'detached', { name: found.name });
    this.app.bus.emit('change', { type: 'docs', project: project.slug });
    this.app.tasks.changed(row);
    return this.list(docs, key);
  }

  /** A deleted task's attachments move to the trash, folder and all. */
  async removeAll(row) {
    const project = await this.app.projects.get(row.project_id);
    if (!project) return;
    const docs = this.app.projects.docs(project);
    const abs = docs.abs(this.dir(docs, this.app.tasks.key(row.id)));
    if (fs.existsSync(abs)) {
      docs.toTrash(abs);
      this.app.bus.emit('change', { type: 'docs', project: project.slug });
    }
  }
}
