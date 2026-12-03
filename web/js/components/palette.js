// ⌘K command palette: jump to tasks, projects and pages.
import { html, useState, useEffect, useMemo, useRef } from '../lib.js';
import { Icon, Portal, Stage } from './ui.js';
import { useStore, setState, openTask, openModal, go, projectPath, listTasks } from '../store.js';
import { cx, fold } from '../util.js';
import { t } from '../i18n.js';

// Group ids, with their names in web/js/i18n.js.
const GROUPS = { goTo: 'palette.goTo', actions: 'palette.actions', admin: 'nav.adminPanel', projects: 'nav.projects', docs: 'tab.docs', tasks: 'palette.tasks' };

export function Palette() {
  const projects = useStore((s) => s.projects);
  const admin = useStore((s) => s.session.user?.role === 'admin');
  const lang = useStore((s) => s.lang);
  const [query, setQuery] = useState('');
  const [hover, setHover] = useState(0);
  const [tasks, setTasks] = useState([]);
  const inputRef = useRef(null);
  const close = () => setState({ palette: false });
  useEffect(() => {
    inputRef.current?.focus();
    listTasks({}).then(setTasks, () => {});
  }, []);

  const items = useMemo(() => {
    const out = [
      { group: 'goTo', icon: 'checklist', label: t('nav.myTasks'), run: () => go('/') },
      { group: 'goTo', icon: 'folder', label: t('nav.projects'), run: () => go('/projects') },
      { group: 'goTo', icon: 'board', label: t('nav.dashboard'), run: () => go('/dashboard') },
      { group: 'goTo', icon: 'user', label: t('nav.profile'), run: () => go('/me') },
      { group: 'goTo', icon: 'info', label: t('about.title'), run: () => go('/about') },
      { group: 'actions', icon: 'plus', label: t('common.newTask'), hint: 'N', run: () => openModal('newTask') },
      ...(admin ? [
        { group: 'admin', icon: 'folder', label: t('palette.adminProjects'), run: () => go('/admin/projects') },
        { group: 'admin', icon: 'team', label: t('palette.adminUsers'), run: () => go('/admin/users') },
        { group: 'admin', icon: 'gear', label: t('palette.adminSettings'), run: () => go('/admin/settings') },
      ] : []),
    ];
    for (const p of projects) {
      out.push({ group: 'projects', icon: 'folder', label: p.name, hint: p.slug, run: () => go(projectPath(p.slug)) });
      out.push({ group: 'docs', icon: 'doc', label: t('palette.docsOf', { name: p.name }), run: () => go(projectPath(p.slug, 'docs')) });
    }
    for (const task of tasks) out.push({ group: 'tasks', icon: 'sheet', label: task.title, hint: task.key, key: `${task.key} ${task.title} ${task.project.name} ${task.assignee?.name ?? ''}`, stage: task.stage, run: () => openTask(task.key) });
    return out;
  }, [projects, tasks, admin, lang]);

  const list = useMemo(() => {
    const qy = fold(query.trim());
    if (!qy) return items.filter((i) => i.group !== 'tasks' && i.group !== 'docs').concat(items.filter((i) => i.group === 'tasks').slice(0, 6));
    const terms = qy.split(/\s+/);
    return items
      .filter((i) => terms.every((term) => fold(`${i.key ?? i.label} ${i.hint ?? ''} ${t(GROUPS[i.group])}`).includes(term)))
      .sort((a, b) => (fold(a.hint ?? '') === qy ? -1 : 0) - (fold(b.hint ?? '') === qy ? -1 : 0))
      .slice(0, 40);
  }, [items, query]);

  useEffect(() => setHover(0), [query]);
  const pick = (i) => {
    close();
    i.run();
  };
  const onKey = (e) => {
    if (e.key === 'Escape') close();
    else if (e.key === 'ArrowDown') {
      e.preventDefault();
      setHover((h) => Math.min(list.length - 1, h + 1));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setHover((h) => Math.max(0, h - 1));
    } else if (e.key === 'Enter' && list[hover]) {
      e.preventDefault();
      pick(list[hover]);
    }
  };
  let last = null;
  return html`<${Portal}>
    <div class="backdrop" style="padding-top:13vh" onMouseDown=${(e) => e.target === e.currentTarget && close()}>
      <div class="palette" onKeyDown=${onKey}>
        <div class="palette-input"><${Icon} name="search" size=${18} /><input ref=${inputRef} placeholder=${t('palette.search')} value=${query} onInput=${(e) => setQuery(e.target.value)} /><kbd>esc</kbd></div>
        <div class="palette-list">
          ${list.map((i, idx) => {
            const head = i.group !== last ? html`<div class="menu-title" key=${'g' + idx}>${t(GROUPS[i.group])}</div>` : null;
            last = i.group;
            return html`${head}<button type="button" key=${idx} class=${cx('menu-item', idx === hover && 'hover')} onMouseEnter=${() => setHover(idx)} onClick=${() => pick(i)}>
              <${Icon} name=${i.icon} size=${15} /><span class="grow ellipsis">${i.label}</span>${i.stage && html`<${Stage} stage=${i.stage} />`}${i.hint && html`<span class="mono faint" style="font-size:12px">${i.hint}</span>`}
            </button>`;
          })}
          ${!list.length && html`<div class="faint center" style="padding:18px">${t('palette.none')}</div>`}
        </div>
      </div>
    </div>
  <//>`;
}
