// Small filesystem helpers: atomic writes and safe path resolution.

import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { httpError } from './http.js';

export function readText(file) {
  try {
    return fs.readFileSync(file, 'utf8');
  } catch (err) {
    if (err.code === 'ENOENT') return null;
    throw err;
  }
}

/** Write via temp file + rename so readers never see a half-written file. */
export function writeText(file, content) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = `${file}.${process.pid}.${crypto.randomBytes(3).toString('hex')}.tmp`;
  fs.writeFileSync(tmp, content);
  try {
    fs.renameSync(tmp, file);
  } catch {
    // Windows refuses to replace a file that another process holds open.
    fs.writeFileSync(file, content);
    fs.rmSync(tmp, { force: true });
  }
}

/**
 * Resolve `rel` inside `base`, refusing anything that escapes it.
 * Returns the absolute path or throws a 400 error.
 */
export function resolveInside(base, rel) {
  const root = path.resolve(base);
  const clean = String(rel ?? '').replace(/\\/g, '/').replace(/^\/+/, '');
  const abs = path.resolve(root, clean);
  const inside = abs === root || abs.startsWith(root + path.sep);
  if (!inside || clean.split('/').includes('..')) throw httpError(400, 'docs.outside');
  return abs;
}

export function toPosix(p) {
  return p.split(path.sep).join('/');
}
