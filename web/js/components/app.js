// App shell: top bar, routes, modal host, shortcuts.
import { html, useEffect } from '../lib.js';
import { Icon, Avatar, Toasts, MenuButton, ConfirmModal, Spinner, Empty } from './ui.js';
import { useStore, go, logout, openModal, setState, getState, closeTask, getTask, projectPath } from '../store.js';
import { cx, isTyping, modKey } from '../util.js';
import { t } from '../i18n.js';
import { AuthScreen, LinkWhileSignedIn } from './auth.js';
import { MyTasks } from './mytasks.js';
import { Dashboard } from './dashboard.js';
import { Projects, ProjectPage, ProjectModal } from './projects.js';
import { TaskDrawer, NewTaskModal } from './task.js';
import { UserModal } from './users.js';
import { AdminPanel } from './admin.js';
import { Profile } from './profile.js';
import { About } from './about.js';
import { NewDocModal, RenameModal, DocsHelpModal } from './docs.js';
import { Palette } from './palette.js';

// Everyday screens for everyone; admins switch to the admin panel and back.
function TopBar() {
  const route = useStore((s) => s.route);
  const user = useStore((s) => s.session?.user);
  const projects = useStore((s) => s.projects);
  const connected = useStore((s) => s.connected);
  const admin = user?.role === 'admin';
  const inAdmin = admin && route.view === 'admin';
  const reviewCount = projects.reduce((n, p) => n + (p.counts?.review ?? 0) + (p.counts?.test ?? 0) + (p.counts?.deploy ?? 0), 0);
  const link = (path, label, icon, on, extra) =>
    html`<a href=${'#' + path} class=${cx(on && 'on')}><${Icon} name=${icon} size=${14} /><span class="label-text">${label}</span>${extra}</a>`;
  return html`<header class=${cx('topbar', inAdmin && 'admin-mode')}>
    <a class="brand" href="#/" title="Hamsi"><img src="icon.svg" alt="" /><b>Hamsi</b></a>
    ${inAdmin
      ? html`<nav class="nav">
          <span class="mode-chip">${t('nav.adminPanel')}</span>
          ${link('/admin/projects', t('nav.projects'), 'folder', route.tab === 'projects')}
          ${link('/admin/users', t('nav.users'), 'team', route.tab === 'users')}
          ${link('/admin/settings', t('nav.settings'), 'gear', route.tab === 'settings')}
          ${link('/admin/ai', t('nav.ai'), 'sparkles', route.tab === 'ai')}
        </nav>`
      : html`<nav class="nav">
          ${link('/', t('nav.myTasks'), 'checklist', route.view === 'my')}
          ${link('/projects', t('nav.projects'), 'folder', route.view === 'projects' || route.view === 'project', reviewCount ? html`<span class="badge" title=${t('nav.waiting', { n: reviewCount })}>${reviewCount}</span>` : null)}
          ${link('/dashboard', t('nav.dashboard'), 'board', route.view === 'dashboard')}
          ${link('/about', t('nav.about'), 'info', route.view === 'about')}
        </nav>`}
    <span class="spacer"></span>
    ${!inAdmin && html`<button type="button" class="btn small ghost" onClick=${() => setState({ palette: true })} title=${t('nav.search', { key: modKey })}><${Icon} name="search" size=${14} /><kbd>${modKey === 'Ctrl' ? 'Ctrl K' : '⌘K'}</kbd></button>`}
    ${!connected && html`<span class="chip" title=${t('nav.offlineTitle')}>${t('nav.offline')}</span>`}
    ${admin &&
    (inAdmin
      ? html`<a class="btn small orange admin-switch" href="#/"><${Icon} name="chevronLeft" size=${14} /><span class="label-text">${t('nav.exitAdmin')}</span></a>`
      : html`<a class="btn small admin-switch" href="#/admin" title=${t('nav.adminTitle')}><${Icon} name="gear" size=${14} /><span class="label-text">${t('nav.adminPanel')}</span></a>`)}
    <${MenuButton}
      class="select-btn"
      title=${user?.name}
      items=${[
        { title: user?.name },
        { label: t('nav.profile'), icon: 'user', onClick: () => go('/me') },
        admin && (inAdmin ? { label: t('nav.exitAdmin'), icon: 'chevronLeft', onClick: () => go('/') } : { label: t('nav.adminPanel'), icon: 'gear', onClick: () => go('/admin') }),
        { sep: true },
        { label: t('nav.signOut'), icon: 'external', onClick: () => logout() },
      ]}
    ><${Avatar} user=${user} /><span class="faint handle ellipsis" style="font-size:13px;max-width:180px" title=${`@${user?.username}`}>${user?.name}</span><//>
  </header>`;
}

function Modals() {
  const modal = useStore((s) => s.modal);
  if (!modal) return null;
  const p = modal.props;
  switch (modal.type) {
    case 'confirm':
      return html`<${ConfirmModal} ...${p} />`;
    case 'newTask':
      return html`<${NewTaskModal} ...${p} />`;
    case 'project':
      return html`<${ProjectModal} ...${p} />`;
    case 'user':
      return html`<${UserModal} ...${p} />`;
    case 'newDoc':
      return html`<${NewDocModal} ...${p} />`;
    case 'renameDoc':
      return html`<${RenameModal} ...${p} />`;
    case 'docsHelp':
      return html`<${DocsHelpModal} />`;
    default:
      return null;
  }
}

/** #/task/KEY (links in emails) → the task's project with the task open. */
function TaskRedirect({ taskKey }) {
  useEffect(() => {
    getTask(taskKey)
      .then((d) => go(projectPath(d.task.project.slug, d.task.stage === 'archived' ? 'archive' : 'tasks'), { task: d.task.key }))
      .catch(() => go('/'));
  }, [taskKey]);
  return html`<div class="page center"><${Spinner} /></div>`;
}

function Page() {
  const route = useStore((s) => s.route);
  switch (route.view) {
    case 'my':
      return html`<${MyTasks} />`;
    case 'dashboard':
      return html`<${Dashboard} />`;
    case 'projects':
      return html`<${Projects} />`;
    case 'project':
      return html`<${ProjectPage} slug=${route.slug} tab=${route.tab} docPath=${route.docPath} />`;
    case 'task':
      return html`<${TaskRedirect} taskKey=${route.key} />`;
    case 'admin':
      return html`<${AdminPanel} tab=${route.tab} />`;
    case 'me':
      return html`<${Profile} />`;
    case 'about':
      return html`<${About} />`;
    case 'welcome':
      return route.query.token ? html`<${LinkWhileSignedIn} />` : html`<${MyTasks} />`;
    default:
      return html`<${MyTasks} />`;
  }
}

function useShortcuts() {
  useEffect(() => {
    const onKey = (e) => {
      const s = getState();
      if (!s.session?.user) return;
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setState({ palette: !s.palette });
        return;
      }
      if (e.defaultPrevented || isTyping(e) || e.metaKey || e.ctrlKey || e.altKey || s.modal || s.palette) return;
      if (e.key === 'Escape' && s.route.task) closeTask();
      else if (e.key === 'n' || e.key === 'N') {
        e.preventDefault();
        openModal('newTask', { project: s.route.slug ?? undefined });
      } else if (e.key === '/') {
        const input = document.querySelector('[data-search]');
        if (input) {
          e.preventDefault();
          input.focus();
        }
      }
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, []);
}

export function App() {
  const ready = useStore((s) => s.ready);
  const bootError = useStore((s) => s.bootError);
  const session = useStore((s) => s.session);
  const route = useStore((s) => s.route);
  const palette = useStore((s) => s.palette);
  const meta = useStore((s) => s.meta);
  // A new language re-renders every screen from here down.
  useStore((s) => s.lang);
  useShortcuts();
  useEffect(() => {
    document.title = session?.siteName ? `${session.siteName}` : 'Hamsi';
  }, [session?.siteName]);
  if (!ready) return html`<div class="auth"><${Spinner} /></div>`;
  if (bootError) return html`<div class="auth"><${Empty} icon="warning" title=${t('app.unreachable')} text=${bootError} /></div>`;
  if (!session?.user) return html`<${AuthScreen} /><${Toasts} />`;
  if (!meta) return html`<div class="auth"><${Spinner} /></div>`;
  return html`<div>
    <${TopBar} />
    <${Page} />
    ${route.task && html`<${TaskDrawer} taskKey=${route.task} />`}
    <${Modals} />
    ${palette && html`<${Palette} />`}
    <${Toasts} />
  </div>`;
}
