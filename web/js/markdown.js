// A compact, safe Markdown renderer (GFM subset): headings, paragraphs,
// lists (nested, task lists), blockquotes, fenced code, tables, rules,
// emphasis, code, links, images. All text is escaped; only our own tags are
// emitted. Task IDs and @mentions become interactive.

const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

export function slug(text) {
  return String(text)
    .toLowerCase()
    .replace(/<[^>]+>/g, '')
    .replace(/[^\p{L}\p{N}\s-]/gu, '')
    .trim()
    .replace(/\s+/g, '-');
}

/** Resolve a relative link against the current doc path (both relative to docs/). */
export function resolveRel(base, href) {
  const parts = (base || '').split('/').slice(0, -1);
  for (const seg of href.split('/')) {
    if (seg === '' || seg === '.') continue;
    if (seg === '..') {
      if (!parts.length) return null;
      parts.pop();
    } else parts.push(seg);
  }
  return parts.join('/');
}

function splitCells(line) {
  let s = line.trim();
  if (s.startsWith('|')) s = s.slice(1);
  if (s.endsWith('|') && !s.endsWith('\\|')) s = s.slice(0, -1);
  const cells = [];
  let cur = '';
  for (let i = 0; i < s.length; i++) {
    if (s[i] === '\\' && s[i + 1] === '|') {
      cur += '|';
      i++;
    } else if (s[i] === '|') {
      cells.push(cur.trim());
      cur = '';
    } else cur += s[i];
  }
  cells.push(cur.trim());
  return cells;
}

const isDelim = (line) => line.includes('|') && line.includes('-') && splitCells(line).every((c) => /^:?-+:?$/.test(c.replace(/\s+/g, '')));
const LIST_RE = /^(\s*)([-*+]|\d{1,9}[.)])\s+(.*)$/;
const FENCE_RE = /^\s{0,3}(`{3,}|~{3,})\s*([\w+-]*)/;

// A link label is rendered with the same store, so code spans and images in it show.
function inline(text, ctx, store = []) {
  const keep = (html) => `\u0000${store.push(html) - 1}\u0000`;
  let s = String(text);

  s = s.replace(/(`+)([\s\S]*?[^`])\1(?!`)/g, (_, _t, code) => keep(`<code>${esc(code.replace(/^ ([\s\S]*) $/, '$1'))}</code>`));
  s = s.replace(/!\[([^\]]*)\]\(\s*([^)\s]+)(?:\s+"[^"]*")?\s*\)/g, (_, alt, src) => keep(image(alt, src, ctx)));
  s = s.replace(/\[([^\]]+)\]\(\s*([^)\s]+)(?:\s+"[^"]*")?\s*\)/g, (_, label, href) => keep(link(label, href, ctx, store)));
  s = s.replace(/<(https?:\/\/[^\s>]+)>/g, (_, url) => keep(`<a href="${esc(url)}" target="_blank" rel="noopener noreferrer">${esc(url)}</a>`));
  s = s.replace(/(^|[\s(])(https?:\/\/[^\s<>()]+[^\s<>().,;:!?'"])/g, (_, pre, url) => pre + keep(`<a href="${esc(url)}" target="_blank" rel="noopener noreferrer">${esc(url)}</a>`));
  s = s.replace(/<!--[\s\S]*?-->/g, '');

  s = esc(s);
  s = s.replace(/\*\*([^*\n]+?)\*\*/g, '<strong>$1</strong>').replace(/__([^_\n]+?)__/g, '<strong>$1</strong>');
  s = s.replace(/(^|[^*\w])\*([^*\s](?:[^*\n]*?[^*\s])?)\*(?!\*)/g, '$1<em>$2</em>');
  s = s.replace(/(^|[^\w])_([^_\s](?:[^_\n]*?[^_\s])?)_(?!\w)/g, '$1<em>$2</em>');
  s = s.replace(/~~([^~\n]+)~~/g, '<del>$1</del>');
  if (ctx.taskPattern) {
    const re = new RegExp(`\\b(${String(ctx.taskPattern).replace(/[^A-Za-z0-9]/g, '')}-\\d{1,6})\\b`, 'gi');
    s = s.replace(re, (m) => `<a class="task-ref" href="#" data-task="${m.toUpperCase()}">${m}</a>`);
  }
  if (ctx.handles?.size) {
    s = s.replace(/(^|[\s(])@([A-Za-z0-9._-]*[A-Za-z0-9])/g, (m, pre, h) => (ctx.handles.has(h.toLowerCase()) ? `${pre}<span class="mention">@${h}</span>` : m));
  }
  s = s.replace(/ {2,}\n|\\\n/g, '<br>').replace(/\n/g, ' ');
  return s.replace(/\u0000(\d+)\u0000/g, (_, i) => store[Number(i)]);
}

// A stray % in a file name must not stop the page from rendering.
const safeDecode = (s) => {
  try {
    return decodeURI(s);
  } catch {
    return s;
  }
};

function link(label, href, ctx, store) {
  // No task links inside a link: an <a> in an <a> would break both.
  const inner = inline(label, { ...ctx, taskPattern: null }, store);
  if (/^(https?:|mailto:)/i.test(href)) return `<a href="${esc(href)}" target="_blank" rel="noopener noreferrer">${inner}</a>`;
  if (href === '#') return inner;
  if (href.startsWith('#')) return `<a href="#" data-anchor="${esc(href.slice(1))}">${inner}</a>`;
  if (/^[a-z][a-z0-9+.-]*:/i.test(href)) return inner; // javascript: and friends
  const [pathPart, frag] = href.split('#');
  const target = resolveRel(ctx.base, safeDecode(pathPart));
  if (target === null) return inner;
  // Pages open in Docs: text in the reader, an HTML page in its sandbox.
  if (/\.(md|markdown|txt|html?)$/i.test(target) || target.endsWith('/') || !/\.[a-z0-9]+$/i.test(target)) {
    return `<a href="#" data-doc="${esc(target.replace(/\/$/, ''))}"${frag ? ` data-anchor="${esc(frag)}"` : ''}>${inner}</a>`;
  }
  return `<a href="${esc(ctx.asset ? ctx.asset(target) : target)}" target="_blank" rel="noopener">${inner}</a>`;
}

function image(alt, src, ctx) {
  let url = src;
  if (!/^https?:/i.test(src)) {
    if (/^[a-z][a-z0-9+.-]*:/i.test(src)) return esc(alt);
    const target = resolveRel(ctx.base, safeDecode(src));
    if (target === null) return esc(alt);
    url = ctx.asset ? ctx.asset(target) : target;
  }
  return `<img src="${esc(url)}" alt="${esc(alt)}" loading="lazy">`;
}

function renderList(lines, start, ctx) {
  // Collect the list block.
  const items = [];
  let i = start;
  while (i < lines.length) {
    const line = lines[i];
    const m = line.match(LIST_RE);
    if (m) {
      items.push({ indent: m[1].replace(/\t/g, '    ').length, ordered: /\d/.test(m[2]), start: parseInt(m[2], 10), text: m[3] });
      i++;
      continue;
    }
    if (line.trim() === '') {
      const next = lines[i + 1];
      if (next !== undefined && (LIST_RE.test(next) || /^\s{2,}\S/.test(next))) {
        i++;
        continue;
      }
      break;
    }
    if (/^\s{2,}\S/.test(line) && items.length) {
      items[items.length - 1].text += '\n' + line.trim();
      i++;
      continue;
    }
    break;
  }
  // Build nested HTML from indentation.
  let html = '';
  const stack = [];
  const open = (item) => {
    stack.push({ indent: item.indent, ordered: item.ordered });
    html += item.ordered ? `<ol${item.start > 1 ? ` start="${item.start}"` : ''}>` : '<ul>';
  };
  const close = () => {
    const top = stack.pop();
    html += '</li>' + (top.ordered ? '</ol>' : '</ul>');
  };
  for (const item of items) {
    if (!stack.length) open(item);
    else if (item.indent > stack[stack.length - 1].indent + 1) open(item);
    else {
      while (stack.length > 1 && item.indent < stack[stack.length - 1].indent) close();
      html += '</li>';
    }
    const task = item.text.match(/^\[([ xX])\]\s+(.*)$/s);
    if (task) {
      html += `<li class="task${task[1] !== ' ' ? ' checked' : ''}"><i class="box"></i><span>${inline(task[2], ctx)}</span>`;
    } else html += `<li>${inline(item.text, ctx)}`;
  }
  while (stack.length) close();
  return { html: html.replace(/^<\/li>/, ''), next: i };
}

function renderBlocks(src, ctx) {
  const lines = String(src ?? '').replace(/\r\n?/g, '\n').split('\n');
  let out = '';
  let para = [];
  const flush = () => {
    if (para.length) out += `<p>${inline(para.join('\n'), ctx)}</p>`;
    para = [];
  };
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const fence = line.match(FENCE_RE);
    if (fence) {
      flush();
      const marker = fence[1];
      const body = [];
      i++;
      while (i < lines.length && !lines[i].trim().startsWith(marker)) body.push(lines[i++]);
      out += `<pre><code${fence[2] ? ` class="lang-${esc(fence[2])}"` : ''}>${esc(body.join('\n'))}</code></pre>`;
      continue;
    }
    if (/^\s*<!--/.test(line)) {
      // Only a closed comment is hidden: an unclosed <!-- would hide the rest of the page.
      let end = i;
      while (end < lines.length && !lines[end].includes('-->')) end++;
      if (end < lines.length) {
        flush();
        i = end;
        continue;
      }
    }
    // Two steps instead of one pattern with lazy parts, which slows down badly on long lines.
    const h = line.match(/^\s{0,3}(#{1,6})\s+(.*)$/);
    if (h) {
      flush();
      const level = h[1].length;
      let text = h[2].trimEnd();
      const closing = text.match(/(^|\s)#+$/);
      if (closing) text = text.slice(0, closing.index).trimEnd();
      out += `<h${level} id="${esc(slug(text))}">${inline(text, ctx)}</h${level}>`;
      continue;
    }
    if (/^\s{0,3}([-*_])(\s*\1){2,}\s*$/.test(line)) {
      flush();
      out += '<hr>';
      continue;
    }
    if (line.includes('|') && i + 1 < lines.length && isDelim(lines[i + 1])) {
      flush();
      const head = splitCells(line);
      const align = splitCells(lines[i + 1]).map((c) => {
        const t = c.replace(/\s+/g, '');
        return t.startsWith(':') && t.endsWith(':') ? 'center' : t.endsWith(':') ? 'right' : t.startsWith(':') ? 'left' : '';
      });
      i += 2;
      const rows = [];
      while (i < lines.length && lines[i].trim() && lines[i].includes('|')) rows.push(splitCells(lines[i++]));
      i--;
      const cell = (tag, text, k) => `<${tag}${align[k] ? ` style="text-align:${align[k]}"` : ''}>${inline(text ?? '', ctx)}</${tag}>`;
      out += `<table><thead><tr>${head.map((c, k) => cell('th', c, k)).join('')}</tr></thead><tbody>${rows
        .map((r) => `<tr>${head.map((_, k) => cell('td', r[k], k)).join('')}</tr>`)
        .join('')}</tbody></table>`;
      continue;
    }
    if (/^\s{0,3}>/.test(line)) {
      flush();
      const body = [];
      while (i < lines.length && /^\s{0,3}>/.test(lines[i])) body.push(lines[i++].replace(/^\s{0,3}>\s?/, ''));
      i--;
      out += `<blockquote>${renderBlocks(body.join('\n'), ctx)}</blockquote>`;
      continue;
    }
    if (LIST_RE.test(line) && !(para.length && /^\s/.test(line))) {
      flush();
      const { html, next } = renderList(lines, i, ctx);
      out += html;
      i = next - 1;
      continue;
    }
    if (!line.trim()) {
      flush();
      continue;
    }
    para.push(line);
  }
  flush();
  return out;
}

/**
 * @param {string} src
 * @param {{ base?: string, asset?: (path: string) => string, taskIds?: Set<string>, handles?: Set<string> }} ctx
 */
export function renderMarkdown(src, ctx = {}) {
  // Front matter ("---", key: value lines, "---" at the very top, as agent files have)
  // shows as a small table instead of two rules around a paragraph.
  const text = String(src ?? '').replace(/\r\n?/g, '\n');
  const fm = text.match(/^---\n([\s\S]*?)\n---[ \t]*(?:\n|$)/);
  const lines = fm ? fm[1].split('\n').filter((l) => l.trim()) : [];
  if (fm && lines.length && lines.every((l) => /^[A-Za-z][\w-]*[ \t]*:/.test(l) || /^[ \t]/.test(l))) {
    const rows = lines
      .filter((l) => /^[A-Za-z]/.test(l))
      .map((l) => {
        const i = l.indexOf(':');
        return `<tr><th>${esc(l.slice(0, i).trim())}</th><td>${inline(l.slice(i + 1).trim().replace(/^(["'])(.*)\1$/, '$2'), ctx)}</td></tr>`;
      });
    return `<table class="front-matter"><tbody>${rows.join('')}</tbody></table>${renderBlocks(text.slice(fm[0].length), ctx)}`;
  }
  return renderBlocks(text, ctx);
}
