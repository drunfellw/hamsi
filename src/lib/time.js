// Timestamps for people: the server's local time zone (set TZ on the server),
// as "YYYY-MM-DD HH:MM", which spreadsheets also read as a date.

const pad = (n) => String(n).padStart(2, '0');

export function localStamp(iso) {
  if (!iso) return '';
  const d = new Date(iso);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

/** The zone of a moment, like "UTC" or "UTC+3". */
export function zoneName(iso) {
  const off = -new Date(iso).getTimezoneOffset();
  if (!off) return 'UTC';
  const abs = Math.abs(off);
  return `UTC${off > 0 ? '+' : '-'}${Math.floor(abs / 60)}${abs % 60 ? `:${pad(abs % 60)}` : ''}`;
}
