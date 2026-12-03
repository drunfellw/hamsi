// SF Symbols–style line icons (24×24 grid, round caps).
import { html } from './lib.js';

const r = (x, y, width, height, rx, extra = {}) => ['rect', { x, y, width, height, rx, ...extra }];
const p = (d, extra = {}) => ['path', { d, ...extra }];
const c = (cx, cy, radius, extra = {}) => ['circle', { cx, cy, r: radius, ...extra }];
const fill = { fill: 'currentColor', stroke: 'none' };

const ICONS = {
  board: [r(3.5, 4, 5, 16, 1.6), r(9.5, 4, 5, 11, 1.6), r(15.5, 4, 5, 7, 1.6)],
  sheet: [r(3.5, 4.5, 17, 15, 2.5), p('M3.5 9.5h17M3.5 14.5h17M9.5 9.5v10')],
  doc: [p('M7 3.5h6.5L18 8v11.5a1 1 0 0 1-1 1H7a1 1 0 0 1-1-1v-15a1 1 0 0 1 1-1z'), p('M13.5 3.5V8H18M9 12.5h6M9 16h4')],
  folder: [p('M3.5 7.5a2 2 0 0 1 2-2h3.6l2 2h7.4a2 2 0 0 1 2 2v7.5a2 2 0 0 1-2 2h-13a2 2 0 0 1-2-2z')],
  team: [c(9, 8.5, 3.2), p('M3.5 19c.6-3.2 3-5 5.5-5s4.9 1.8 5.5 5'), c(16.5, 9.5, 2.5), p('M15.5 14.2c2.4-.3 4.5 1.2 5 4.3')],
  sparkles: [p('M12 3.5l1.6 4.4 4.4 1.6-4.4 1.6L12 15.5l-1.6-4.4L6 9.5l4.4-1.6z'), p('M18.5 15l.7 1.8 1.8.7-1.8.7-.7 1.8-.7-1.8-1.8-.7 1.8-.7z')],
  inbox: [p('M4 13.5l2.2-7.2a1.5 1.5 0 0 1 1.4-1.1h8.8a1.5 1.5 0 0 1 1.4 1.1L20 13.5v4a1.5 1.5 0 0 1-1.5 1.5h-13A1.5 1.5 0 0 1 4 17.5z'), p('M4 13.5h4.5l1.2 2h4.6l1.2-2H20')],
  gear: [c(12, 12, 3), p('M12 3.5v2.2M12 18.3v2.2M20.5 12h-2.2M5.7 12H3.5M18 6l-1.6 1.6M7.6 16.4L6 18M18 18l-1.6-1.6M7.6 7.6L6 6')],
  plus: [p('M12 5v14M5 12h14')],
  x: [p('M6.5 6.5l11 11M17.5 6.5l-11 11')],
  check: [p('M5 12.5l4.5 4.5L19 7')],
  chevronDown: [p('M6.5 9.5l5.5 5.5 5.5-5.5')],
  chevronRight: [p('M9.5 6.5l5.5 5.5-5.5 5.5')],
  chevronLeft: [p('M14.5 6.5L9 12l5.5 5.5')],
  search: [c(11, 11, 6.5), p('M20 20l-4.2-4.2')],
  play: [p('M8 5.5v13l10-6.5z', fill)],
  stop: [r(6.5, 6.5, 11, 11, 2, fill)],
  terminal: [r(3.5, 4.5, 17, 15, 2.5), p('M7.5 9.5l3 2.5-3 2.5M12.5 15h4')],
  branch: [c(7, 6, 2), c(7, 18, 2), c(17, 8, 2), p('M7 8v8M17 10c0 3.5-4 3.5-8.5 6.5')],
  merge: [c(7, 6, 2), c(7, 18, 2), c(17, 15, 2), p('M7 8v8M7 8c0 4 4 7 8 7')],
  clock: [c(12, 12, 8.5), p('M12 7.5V12l3 2')],
  sun: [c(12, 12, 3.6), p('M12 3v1.8M12 19.2V21M3 12h1.8M19.2 12H21M5.6 5.6l1.3 1.3M17.1 17.1l1.3 1.3M5.6 18.4l1.3-1.3M17.1 6.9l1.3-1.3')],
  moon: [p('M19.5 14.5A8 8 0 0 1 9.5 4.5a8 8 0 1 0 10 10z')],
  auto: [c(12, 12, 8.5), p('M12 3.5a8.5 8.5 0 0 1 0 17z', fill)],
  ellipsis: [c(6, 12, 1.4, fill), c(12, 12, 1.4, fill), c(18, 12, 1.4, fill)],
  trash: [p('M5 7h14M10 7V5h4v2M7 7l.8 12a1.5 1.5 0 0 0 1.5 1.4h5.4a1.5 1.5 0 0 0 1.5-1.4L17 7')],
  edit: [p('M4.5 19.5l1-4L15.8 5.2a2 2 0 0 1 2.8 0l.2.2a2 2 0 0 1 0 2.8L8.5 18.5z'), p('M13.5 7.5l3 3')],
  copy: [r(8.5, 8.5, 11, 11, 2), p('M15.5 8.5V6A1.5 1.5 0 0 0 14 4.5H6A1.5 1.5 0 0 0 4.5 6v8A1.5 1.5 0 0 0 6 15.5h2.5')],
  external: [p('M14 4.5h5.5V10M19.5 4.5L11 13M17 14v4a1.5 1.5 0 0 1-1.5 1.5h-9A1.5 1.5 0 0 1 5 18V9a1.5 1.5 0 0 1 1.5-1.5h4')],
  warning: [p('M10.3 4.8a2 2 0 0 1 3.4 0l7 12.2a2 2 0 0 1-1.7 3H5a2 2 0 0 1-1.7-3z'), p('M12 10v3.5M12 16.6v.1')],
  question: [c(12, 12, 8.5), p('M9.6 9.5a2.5 2.5 0 1 1 3.6 2.3c-.8.4-1.2 1-1.2 1.9v.3M12 16.8v.1')],
  info: [c(12, 12, 8.5), p('M12 11v5.5M12 7.8v.1')],
  hourglass: [p('M7 4h10M7 20h10M8 4v3l4 5-4 5v3M16 4v3l-4 5 4 5v3')],
  refresh: [p('M19 12a7 7 0 1 1-2.1-5M19 4.5V9h-4.5')],
  split: [r(3.5, 4.5, 17, 15, 2.5), p('M12 4.5v15')],
  eye: [p('M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12z'), c(12, 12, 3)],
  code: [p('M9 7l-5 5 5 5M15 7l5 5-5 5')],
  bold: [p('M7 5h6a3.5 3.5 0 0 1 0 7H7zM7 12h7a3.5 3.5 0 0 1 0 7H7z')],
  italic: [p('M10 5h6M8 19h6M14 5l-4 14')],
  heading: [p('M6 5v14M18 5v14M6 12h12')],
  list: [p('M9 6.5h11M9 12h11M9 17.5h11'), c(4.8, 6.5, 1, fill), c(4.8, 12, 1, fill), c(4.8, 17.5, 1, fill)],
  checklist: [p('M4 7l1.8 1.8L9 5.5M4 15l1.8 1.8L9 13.5M12 7h8M12 15h8')],
  quote: [p('M7 10h3v6H5v-4a6 6 0 0 1 3-5M16 10h3v6h-5v-4a6 6 0 0 1 3-5')],
  table: [r(3.5, 4.5, 17, 15, 2), p('M3.5 10h17M3.5 15h17M9 4.5v15M15 4.5v15')],
  link: [p('M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1')],
  wand: [p('M4 20L15 9M13 7l4 4'), p('M18 3.5v3M16.5 5h3M20 10v2M19 11h2M10 3v2M9 4h2')],
  user: [c(12, 8.5, 3.5), p('M5 19.5c.8-3.6 3.6-5.5 7-5.5s6.2 1.9 7 5.5')],
  home: [r(4, 4, 7, 7, 2), r(13, 4, 7, 7, 2), r(4, 13, 7, 7, 2), r(13, 13, 7, 7, 2)],
  arrowRight: [p('M5 12h14M13 6l6 6-6 6')],
  bolt: [p('M13 3L5 13.5h6L10 21l8-10.5h-6z')],
  send: [p('M4.5 12L20 4.5 14.5 20l-2.7-6.3z'), p('M11.8 13.7L20 4.5')],
  undo: [p('M9 14L4 9l5-5M4 9h10a6 6 0 0 1 0 12h-3')],
  lock: [r(5.5, 10.5, 13, 9.5, 2), p('M8.5 10.5V8a3.5 3.5 0 0 1 7 0v2.5')],
  filter: [p('M4 6h16M7 12h10M10 18h4')],
  dot: [c(12, 12, 4, fill)],
  circle: [c(12, 12, 8.5)],
  checkCircle: [c(12, 12, 8.5), p('M8 12.3l2.8 2.7L16 9.5')],
  xCircle: [c(12, 12, 8.5), p('M9 9l6 6M15 9l-6 6')],
  download: [p('M12 4v11M7.5 10.5L12 15l4.5-4.5M5 19.5h14')],
  sidebar: [r(3.5, 4.5, 17, 15, 2.5), p('M9.5 4.5v15')],
  command: [p('M9 6.5A2.5 2.5 0 1 0 6.5 9H9zM15 6.5A2.5 2.5 0 1 1 17.5 9H15zM9 17.5A2.5 2.5 0 1 1 6.5 15H9zM15 17.5a2.5 2.5 0 1 0 2.5-2.5H15zM9 9h6v6H9z')],
};

export function Icon({ name, size = 16, stroke = 1.8, class: cls = '', style }) {
  const parts = ICONS[name] ?? ICONS.circle;
  return html`<svg
    class=${'icon ' + cls}
    width=${size}
    height=${size}
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    stroke-width=${stroke}
    stroke-linecap="round"
    stroke-linejoin="round"
    style=${style}
    aria-hidden="true"
  >
    ${parts.map(([tag, attrs]) => (tag === 'rect' ? html`<rect ...${attrs} />` : tag === 'circle' ? html`<circle ...${attrs} />` : html`<path ...${attrs} />`))}
  </svg>`;
}
