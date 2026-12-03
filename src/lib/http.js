// Minimal HTTP plumbing: routing, JSON bodies, static files, errors.

import fs from 'node:fs';
import path from 'node:path';
import { pipeline } from 'node:stream';
import { t } from '../i18n.js';

export const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.webp': 'image/webp',
  '.avif': 'image/avif',
  '.ico': 'image/x-icon',
  '.md': 'text/markdown; charset=utf-8',
  '.txt': 'text/plain; charset=utf-8',
  '.woff2': 'font/woff2',
};

export class Router {
  constructor() {
    this.routes = [];
  }

  add(method, pattern, handler) {
    const keys = [];
    const re = new RegExp(
      '^' +
        pattern.replace(/\/:([a-zA-Z]+)/g, (_, k) => {
          keys.push(k);
          return '/([^/]+)';
        }) +
        '/?$',
    );
    this.routes.push({ method, re, keys, handler });
    return this;
  }

  get(p, h) {
    return this.add('GET', p, h);
  }
  post(p, h) {
    return this.add('POST', p, h);
  }
  put(p, h) {
    return this.add('PUT', p, h);
  }
  patch(p, h) {
    return this.add('PATCH', p, h);
  }
  delete(p, h) {
    return this.add('DELETE', p, h);
  }

  match(method, pathname) {
    for (const r of this.routes) {
      if (r.method !== method) continue;
      const m = pathname.match(r.re);
      if (m) {
        const params = {};
        r.keys.forEach((k, i) => (params[k] = decodeURIComponent(m[i + 1])));
        return { handler: r.handler, params };
      }
    }
    return null;
  }
}

export function sendJSON(res, status, data) {
  const body = JSON.stringify(data ?? null);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
  });
  res.end(body);
}

/** Send an error as JSON, in the reader's language when the error has a message key. */
export function sendError(res, err, lang = 'en') {
  const status = err.status && err.status >= 400 && err.status < 600 ? err.status : 500;
  if (status === 500) console.error(err);
  // An unexpected error's own message can name files and internals: people get the plain one.
  sendJSON(res, status, { error: err.key ? t(lang, err.key, err.vars) : status === 500 ? t(lang, 'http.failed') : err.message || t(lang, 'http.failed') });
}

export function readBody(req, limit = 8 * 1024 * 1024) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    req.on('data', (c) => {
      size += c.length;
      if (size > limit) {
        reject(httpError(413, 'http.tooLarge'));
        req.destroy();
        return;
      }
      chunks.push(c);
    });
    req.on('end', () => {
      if (!chunks.length) return resolve({});
      let data;
      try {
        data = JSON.parse(Buffer.concat(chunks).toString('utf8'));
      } catch {
        return reject(httpError(400, 'http.json'));
      }
      // Every route reads fields from an object: `null` or a bare number is a bad request.
      if (data === null || typeof data !== 'object') return reject(httpError(400, 'http.json'));
      resolve(data);
    });
    req.on('error', reject);
  });
}

export function sendFile(res, file, { cache = 'no-cache' } = {}) {
  fs.stat(file, (err, st) => {
    if (err || !st.isFile()) {
      res.writeHead(404, { 'Content-Type': 'text/plain' });
      res.end('Not found');
      return;
    }
    // Open first, so a locked or vanished file becomes a clean error instead of a crash.
    const stream = fs.createReadStream(file);
    stream.once('error', () => {
      if (!res.headersSent) {
        res.writeHead(503, { 'Content-Type': 'text/plain' });
        res.end('File is busy, try again.');
      } else res.destroy();
    });
    stream.once('open', () => {
      res.writeHead(200, {
        'Content-Type': MIME[path.extname(file).toLowerCase()] ?? 'application/octet-stream',
        'Content-Length': st.size,
        'Cache-Control': cache,
        'X-Content-Type-Options': 'nosniff',
      });
      pipeline(stream, res, () => {});
    });
  });
}

/**
 * An error with an HTTP status. `key` names a message in src/i18n.js: the
 * error's own message is English (logs, tests, the CLI), and sendError gives
 * each reader their language. Text that is not a key is sent as written.
 */
export function httpError(status, key, vars = {}) {
  return Object.assign(new Error(t('en', key, vars)), { status, key, vars });
}
