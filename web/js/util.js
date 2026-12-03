// Small helpers shared by every view.
import { t, locale, upper } from './i18n.js';

export const cx = (...parts) => parts.filter(Boolean).join(' ');

export function fold(str) {
  return String(str ?? '')
    .replace(/[İIı]/g, 'i')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase();
}

export function hash(str) {
  let h = 0;
  for (const ch of String(str)) h = (h * 31 + ch.codePointAt(0)) >>> 0;
  return h;
}

export function initials(name, handle) {
  const words = String(name || handle || '?')
    .replace(/[._-]+/g, ' ')
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  if (words.length >= 2) return upper(words[0][0] + words[words.length - 1][0]);
  return upper((words[0] ?? '?').slice(0, 2));
}

export function timeAgo(iso) {
  if (!iso) return '';
  const diff = Math.round((Date.now() - new Date(iso).getTime()) / 1000);
  if (diff < 45) return t('time.justNow');
  if (diff < 3600) return t('time.minutes', { n: Math.round(diff / 60) });
  if (diff < 86400) return t('time.hours', { n: Math.round(diff / 3600) });
  if (diff < 86400 * 30) return t('time.days', { n: Math.round(diff / 86400) });
  return new Date(iso).toLocaleDateString(locale());
}

export function debounce(fn, ms) {
  let t;
  return (...args) => {
    clearTimeout(t);
    t = setTimeout(() => fn(...args), ms);
  };
}

export async function copyText(text) {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    const ta = document.createElement('textarea');
    ta.value = text;
    document.body.appendChild(ta);
    ta.select();
    const ok = document.execCommand('copy');
    ta.remove();
    return ok;
  }
}

export function isTyping(e) {
  const t = e.target;
  return t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT' || t.isContentEditable);
}

const isMac = /Mac|iPhone|iPad/.test(navigator.platform);
export const modKey = isMac ? '⌘' : 'Ctrl';
