// GitHub-flavoured Markdown table reader/writer.
//
// Reading is tolerant (missing outer pipes, ragged rows, escaped pipes, tables
// inside fenced code are ignored). Writing is canonical: every column padded
// to the same width so the raw file reads like a spreadsheet.

import { displayWidth, padEnd, padStart } from './text.js';

const FENCE = /^\s{0,3}(`{3,}|~{3,})/;
const HEADING = /^\s{0,3}(#{1,6})\s+(.*?)\s*#*\s*$/;
const DELIM_CELL = /^:?-+:?$/;

/** Split one table row into trimmed cells. `\|` is an escaped pipe. */
export function splitRow(line) {
  let s = line.trim();
  if (s.startsWith('|')) s = s.slice(1);
  if (s.endsWith('|') && !s.endsWith('\\|')) s = s.slice(0, -1);
  const cells = [];
  let cur = '';
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (c === '\\' && s[i + 1] === '|') {
      cur += '|';
      i++;
      continue;
    }
    if (c === '|') {
      cells.push(cur.trim());
      cur = '';
      continue;
    }
    cur += c;
  }
  cells.push(cur.trim());
  return cells;
}

export function isDelimiterRow(line) {
  const t = line.trim();
  if (!t.includes('-') || !t.includes('|')) return false;
  const cells = splitRow(t);
  return cells.length > 0 && cells.every((c) => DELIM_CELL.test(c.replace(/\s+/g, '')));
}

function parseAlign(cell) {
  const c = cell.replace(/\s+/g, '');
  const left = c.startsWith(':');
  const right = c.endsWith(':');
  if (left && right) return 'center';
  if (right) return 'right';
  if (left) return 'left';
  return null;
}

/**
 * Find every table in a list of lines.
 * Returns [{ start, end, header, align, rows, heading }] where `end` is
 * exclusive and `heading` is the nearest heading above the table.
 */
export function findTables(lines) {
  const tables = [];
  let fence = null;
  let heading = null;
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const f = line.match(FENCE);
    if (f) {
      const marker = f[1];
      if (!fence) fence = marker;
      else if (marker[0] === fence[0] && marker.length >= fence.length) fence = null;
      continue;
    }
    if (fence) continue;
    const h = line.match(HEADING);
    if (h) {
      heading = { level: h[1].length, text: h[2].trim() };
      continue;
    }
    if (i + 1 < lines.length && line.includes('|') && isDelimiterRow(lines[i + 1])) {
      const header = splitRow(line);
      const delim = splitRow(lines[i + 1]);
      if (header.length !== delim.length) continue;
      const rows = [];
      let j = i + 2;
      while (j < lines.length && lines[j].trim() !== '' && lines[j].includes('|') && !FENCE.test(lines[j])) {
        rows.push(splitRow(lines[j]));
        j++;
      }
      tables.push({ start: i, end: j, header, align: delim.map(parseAlign), rows, heading });
      i = j - 1;
    }
  }
  return tables;
}

function escapeCell(value) {
  return String(value ?? '')
    .replace(/\r?\n+/g, ' ')
    .replace(/\|/g, '\\|')
    .trim();
}

function delimCell(width, align) {
  if (align === 'center') return ':' + '-'.repeat(Math.max(1, width - 2)) + ':';
  if (align === 'right') return '-'.repeat(Math.max(2, width - 1)) + ':';
  if (align === 'left') return ':' + '-'.repeat(Math.max(2, width - 1));
  return '-'.repeat(width);
}

function padCell(text, width, align) {
  if (align === 'right') return padStart(text, width);
  if (align === 'center') {
    const gap = width - displayWidth(text);
    const left = Math.floor(gap / 2);
    return ' '.repeat(Math.max(0, left)) + padEnd(text, width - Math.max(0, left));
  }
  return padEnd(text, width);
}

/**
 * Render a table as aligned Markdown lines.
 * @param {string[]} header
 * @param {string[][]} rows
 * @param {Array<'left'|'right'|'center'|null>} align
 * @param {{ minWidths?: number[] }} options
 */
export function formatTable(header, rows, align = [], { minWidths = [] } = {}) {
  const n = header.length;
  const head = header.map(escapeCell);
  const body = rows.map((r) => Array.from({ length: n }, (_, k) => escapeCell(r[k])));
  const widths = head.map((h, k) =>
    Math.max(3, minWidths[k] || 0, displayWidth(h), ...body.map((r) => displayWidth(r[k]))),
  );
  const line = (cells) => '| ' + cells.map((c, k) => padCell(c, widths[k], align[k])).join(' | ') + ' |';
  const delim = '| ' + widths.map((w, k) => delimCell(w, align[k])).join(' | ') + ' |';
  return [line(head), delim, ...body.map(line)];
}

/**
 * Re-format every table in a Markdown document (done when a doc is saved).
 * A table with a row wider than its header is left as typed: re-formatting
 * would drop the extra cells.
 */
export function formatAllTables(text) {
  const eol = text.includes('\r\n') ? '\r\n' : '\n';
  const lines = text.split(/\r?\n/);
  const tables = findTables(lines).filter((t) => t.rows.every((r) => r.length <= t.header.length));
  if (!tables.length) return text;
  const out = [];
  let cursor = 0;
  for (const t of tables) {
    out.push(...lines.slice(cursor, t.start));
    out.push(...formatTable(t.header, t.rows, t.align));
    cursor = t.end;
  }
  out.push(...lines.slice(cursor));
  return out.join(eol);
}
