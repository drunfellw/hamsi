// A small SMTP client (no dependencies): implicit TLS (465), STARTTLS (587)
// or plain (25, for internal relays), AUTH PLAIN/LOGIN, UTF-8 multipart mail.

import net from 'node:net';
import tls from 'node:tls';
import os from 'node:os';
import crypto from 'node:crypto';
import { now } from './db.js';
import { t } from './i18n.js';

/** `key` names the message in src/i18n.js; a raw reply from the mail server passes through as written. */
class SmtpError extends Error {
  constructor(key, vars = {}) {
    super(t('en', key, vars));
    this.key = key;
    this.vars = vars;
  }
}

class Connection {
  constructor(socket, timeout) {
    this.timeout = timeout;
    this.attach(socket);
  }

  attach(socket) {
    this.socket = socket;
    this.buffer = '';
    this.lines = [];
    this.replies = [];
    this.waiting = null;
    socket.setTimeout(this.timeout, () => this.fail(new SmtpError('smtp.timeout')));
    socket.on('data', (d) => this.onData(d));
    socket.on('error', (e) => this.fail(e));
    socket.on('close', () => this.fail(new SmtpError('smtp.closed')));
  }

  detach() {
    this.socket.removeAllListeners('data');
    this.socket.removeAllListeners('error');
    this.socket.removeAllListeners('close');
    this.socket.setTimeout(0);
  }

  onData(chunk) {
    this.buffer += chunk.toString('utf8');
    const parts = this.buffer.split(/\r?\n/);
    this.buffer = parts.pop();
    for (const line of parts) {
      this.lines.push(line);
      if (/^\d{3}(?: |$)/.test(line)) {
        const reply = { code: Number(line.slice(0, 3)), text: this.lines.map((l) => l.slice(4)).join('\n') };
        this.lines = [];
        if (this.waiting) {
          const w = this.waiting;
          this.waiting = null;
          w.resolve(reply);
        } else this.replies.push(reply);
      }
    }
  }

  fail(err) {
    this.error = this.error ?? err;
    if (this.waiting) {
      const w = this.waiting;
      this.waiting = null;
      w.reject(this.error);
    }
  }

  read() {
    if (this.replies.length) return Promise.resolve(this.replies.shift());
    if (this.error) return Promise.reject(this.error);
    return new Promise((resolve, reject) => (this.waiting = { resolve, reject }));
  }

  async send(line, expect, { hide = false } = {}) {
    this.socket.write(line + '\r\n');
    const reply = await this.read();
    if (!expect.includes(reply.code)) {
      throw new SmtpError(`${hide ? line.split(' ')[0] : line.slice(0, 40)} → ${reply.code} ${reply.text}`.trim());
    }
    return reply;
  }
}

function connect({ host, port, secure, servername, rejectUnauthorized, timeout }) {
  return new Promise((resolve, reject) => {
    const socket = secure
      ? tls.connect({ host, port, servername, rejectUnauthorized })
      : net.connect({ host, port });
    const onError = (e) => reject(e);
    socket.once('error', onError);
    socket.once(secure ? 'secureConnect' : 'connect', () => {
      socket.off('error', onError);
      resolve(new Connection(socket, timeout));
    });
    socket.setTimeout(timeout, () => {
      socket.destroy();
      reject(new SmtpError('smtp.unreachable', { address: `${host}:${port}` }));
    });
  });
}

function upgrade(conn, { host, rejectUnauthorized }) {
  return new Promise((resolve, reject) => {
    conn.detach();
    const secured = tls.connect({ socket: conn.socket, servername: host, rejectUnauthorized });
    secured.once('secureConnect', () => {
      conn.attach(secured);
      resolve();
    });
    secured.once('error', reject);
  });
}

// ------------------------------------------------------------------ message

const b64 = (s) => Buffer.from(s, 'utf8').toString('base64');
const isAscii = (s) => /^[\x20-\x7e]*$/.test(s);

function encodeHeader(value) {
  const v = String(value ?? '').replace(/[\r\n]+/g, ' ');
  if (isAscii(v)) return v;
  // RFC 2047 encoded-words, each under 75 characters.
  const words = [];
  let chunk = '';
  for (const ch of v) {
    if (Buffer.byteLength(chunk + ch) > 42) {
      words.push(`=?UTF-8?B?${b64(chunk)}?=`);
      chunk = '';
    }
    chunk += ch;
  }
  if (chunk) words.push(`=?UTF-8?B?${b64(chunk)}?=`);
  return words.join('\r\n ');
}

function address(name, email) {
  const e = String(email).replace(/[<>\r\n]/g, '');
  if (!name) return `<${e}>`;
  const n = String(name).replace(/[\r\n"]/g, '');
  return `${isAscii(n) ? `"${n}"` : encodeHeader(n)} <${e}>`;
}

const wrap76 = (s) => s.replace(/.{1,76}/g, '$&\r\n').trimEnd();

export function buildMessage({ from, fromName, to, subject, text, html }) {
  const recipients = (Array.isArray(to) ? to : [to]).map((t) => (typeof t === 'string' ? { email: t } : t));
  const boundary = `hamsi-${crypto.randomBytes(9).toString('hex')}`;
  const domain = String(from).split('@')[1] || 'hamsi.local';
  const part = (type, body) =>
    [`--${boundary}`, `Content-Type: ${type}; charset=utf-8`, 'Content-Transfer-Encoding: base64', '', wrap76(b64(body))].join('\r\n');
  const headers = [
    `From: ${address(fromName, from)}`,
    `To: ${recipients.map((r) => address(r.name, r.email)).join(', ')}`,
    `Subject: ${encodeHeader(subject)}`,
    `Date: ${new Date().toUTCString().replace('GMT', '+0000')}`,
    `Message-ID: <${crypto.randomUUID()}@${domain}>`,
    'MIME-Version: 1.0',
    `Content-Type: multipart/alternative; boundary="${boundary}"`,
  ];
  const body = [part('text/plain', text), part('text/html', html ?? `<pre>${escapeHtml(text)}</pre>`), `--${boundary}--`].join('\r\n');
  return { data: `${headers.join('\r\n')}\r\n\r\n${body}\r\n`, recipients: recipients.map((r) => r.email) };
}

export function escapeHtml(s) {
  return String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

/** Send one message. `smtp` = { host, port, security, user, password, fromEmail, fromName, allowInvalidCert }. */
export async function sendMail(smtp, message, { timeout = 20_000 } = {}) {
  if (!smtp.host) throw new SmtpError('smtp.off');
  if (!smtp.fromEmail) throw new SmtpError('smtp.sender');
  const port = Number(smtp.port) || (smtp.security === 'tls' ? 465 : 587);
  const rejectUnauthorized = !smtp.allowInvalidCert;
  const conn = await connect({ host: smtp.host, port, secure: smtp.security === 'tls', servername: smtp.host, rejectUnauthorized, timeout });
  const { data, recipients } = buildMessage({ ...message, from: smtp.fromEmail, fromName: smtp.fromName });
  try {
    const greeting = await conn.read();
    if (greeting.code !== 220) throw new SmtpError('smtp.greeting', { reply: `${greeting.code} ${greeting.text}` });
    const hello = `EHLO ${os.hostname().replace(/[^A-Za-z0-9.-]/g, '') || 'hamsi'}`;
    let ehlo = await conn.send(hello, [250]);
    if (smtp.security === 'starttls') {
      if (!/\bSTARTTLS\b/i.test(ehlo.text)) throw new SmtpError('smtp.starttls');
      await conn.send('STARTTLS', [220]);
      await upgrade(conn, { host: smtp.host, rejectUnauthorized });
      ehlo = await conn.send(hello, [250]);
    }
    if (smtp.user) {
      const methods = (ehlo.text.match(/AUTH[ =]([^\n]*)/i)?.[1] ?? '').toUpperCase();
      if (methods.includes('PLAIN') || !methods.includes('LOGIN')) {
        await conn.send(`AUTH PLAIN ${b64(`\0${smtp.user}\0${smtp.password ?? ''}`)}`, [235], { hide: true });
      } else {
        await conn.send('AUTH LOGIN', [334]);
        await conn.send(b64(smtp.user), [334], { hide: true });
        await conn.send(b64(smtp.password ?? ''), [235], { hide: true });
      }
    }
    await conn.send(`MAIL FROM:<${smtp.fromEmail}>`, [250]);
    for (const r of recipients) await conn.send(`RCPT TO:<${r}>`, [250, 251]);
    await conn.send('DATA', [354]);
    // Dot-stuffing (RFC 5321 §4.5.2); `data` already ends with CRLF.
    const stuffed = data.replace(/\r\n\./g, '\r\n..');
    await conn.send(`${stuffed}.`, [250]);
    await conn.send('QUIT', [221, 250]).catch(() => {});
  } finally {
    conn.socket.destroy();
  }
}

// ------------------------------------------------------------------ templates

/** A plain, readable HTML email in `lang`, with the same quiet look as the app. */
export function layout({ title, intro, rows = [], button, footer, extra = '', lang = 'en' }) {
  const font = "-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif";
  const rowHtml = rows
    .map(([k, v]) => `<tr><td style="padding:5px 16px 5px 0;color:#6e6e73;font:14px/1.4 ${font};white-space:nowrap">${escapeHtml(k)}</td><td style="padding:5px 0;color:#1d1d1f;font:15px/1.4 ${font}">${escapeHtml(v)}</td></tr>`)
    .join('');
  const html = `<!doctype html><html lang="${escapeHtml(lang)}"><body style="margin:0;background:#f5f5f7;padding:24px 12px">
  <table role="presentation" width="100%" style="max-width:560px;margin:0 auto;background:#ffffff;border-radius:14px">
    <tr><td style="padding:28px 28px 8px;color:#1d1d1f;font:600 15px/1 ${font}">Hamsi</td></tr>
    <tr><td style="padding:12px 28px 28px">
      <h1 style="margin:0 0 10px;font:700 22px/1.25 ${font};color:#1d1d1f">${escapeHtml(title)}</h1>
      <p style="margin:0 0 16px;font:15px/1.5 ${font};color:#424245">${escapeHtml(intro)}</p>
      ${rows.length ? `<table role="presentation" style="margin:0 0 20px">${rowHtml}</table>` : ''}
      ${extra}
      ${button ? `<a href="${escapeHtml(button.url)}" style="display:inline-block;background:#0071e3;color:#ffffff;font:500 15px/1 ${font};padding:12px 22px;border-radius:999px;text-decoration:none">${escapeHtml(button.label)}</a>` : ''}
      ${footer ? `<p style="margin:22px 0 0;font:13px/1.5 ${font};color:#86868b">${escapeHtml(footer)}</p>` : ''}
    </td></tr>
  </table></body></html>`;
  const text = [title, '', intro, '', ...rows.map(([k, v]) => `${k}: ${v}`), button ? `\n${button.label}: ${button.url}` : '', footer ? `\n${footer}` : ''].join('\n');
  return { html, text };
}

export class Mailer {
  /** @param {import('./app.js').App} app */
  constructor(app) {
    this.app = app;
    this.queue = Promise.resolve();
  }

  config() {
    const s = this.app.settings;
    return {
      host: s.get('smtp.host'),
      port: s.get('smtp.port'),
      security: s.get('smtp.security'),
      user: s.get('smtp.user'),
      password: s.get('smtp.password'),
      fromName: s.get('smtp.fromName'),
      fromEmail: s.get('smtp.fromEmail'),
      allowInvalidCert: s.get('smtp.allowInvalidCert'),
    };
  }

  enabled() {
    const c = this.config();
    return Boolean(c.host && c.fromEmail);
  }

  /** One line in the mail log. Never fails the send it records. */
  async log(to, subject, status, error = null) {
    try {
      await this.app.db.run('INSERT INTO mail_log (to_addr, subject, status, error, created_at) VALUES (?, ?, ?, ?, ?)', String(to), subject, status, error, now());
    } catch {
      /* the database is closing or away: the email itself went out or failed as it did */
    }
  }

  /** Send now and report errors to the caller (used by "Send test email"). */
  async sendNow(to, subject, content) {
    const who = Array.isArray(to) ? to.map((t) => t.email ?? t).join(', ') : to.email ?? to;
    try {
      await sendMail(this.config(), { to, subject, ...content });
    } catch (err) {
      await this.log(who, subject, 'failed', err.message);
      throw err;
    }
    await this.log(who, subject, 'sent');
  }

  /** Fire-and-forget, one at a time, never throws (notifications must not break requests). */
  send(to, subject, content) {
    if (!this.enabled()) return Promise.resolve(false);
    this.queue = this.queue.then(() => this.sendNow(to, subject, content).then(() => true, () => false));
    return this.queue;
  }

  recent(limit = 30) {
    return this.app.db.all('SELECT * FROM mail_log ORDER BY id DESC LIMIT ?', limit);
  }
}

export { SmtpError };
