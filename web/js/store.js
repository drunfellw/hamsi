// App state, routing, actions and live updates.

import { useReducer, useRef, useEffect, useLayoutEffect, useState } from './lib.js';
import { api, q, connectEvents, setUnauthorizedHandler } from './api.js';
import { debounce } from './util.js';
import { setLanguage, t } from './i18n.js';

// ------------------------------------------------------------------ routing

export function parseHash(hash = location.hash) {
  const [pathPart, query = ''] = hash.replace(/^#/, '').split('?');
  const parts = pathPart.split('/').filter(Boolean).map((s) => decodeURIComponent(s));
  const params = Object.fromEntries(new URLSearchParams(query));
  const r = { view: 'my', slug: null, docPath: null, key: null, tab: null, query: params, task: params.task ?? null };
  const [a, b, c, ...rest] = parts;
  if (!a) return r;
  if (a === 'p' && b) {
    r.slug = b;
    r.view = 'project';
    r.tab = c === 'docs' ? 'docs' : c === 'archive' ? 'archive' : 'tasks';
    if (c === 'docs') r.docPath = rest.join('/') || null;
    return r;
  }
  if (a === 'task' && b) return { ...r, view: 'task', key: b };
  // The admin panel: #/admin/projects, #/admin/users, #/admin/settings (old #/users and #/settings links too).
  if (a === 'admin' || a === 'users' || a === 'settings') {
    const section = a === 'admin' ? b : a;
    return { ...r, view: 'admin', tab: ['users', 'settings', 'ai'].includes(section) ? section : 'projects' };
  }
  return { ...r, view: a };
}

export function href(path, params = {}) {
  const s = new URLSearchParams(Object.entries(params).filter(([, v]) => v)).toString();
  return `#${path}${s ? `?${s}` : ''}`;
}

export function go(path, params) {
  location.hash = href(path, params);
}

export const projectPath = (slug, tab = 'tasks', docPath) =>
  `/p/${encodeURIComponent(slug)}${tab === 'tasks' ? '' : `/${tab}`}${docPath ? '/' + docPath.split('/').map(encodeURIComponent).join('/') : ''}`;

/** Open a task in the drawer on top of the current page. */
export function openTask(key) {
  const [pathPart, query = ''] = location.hash.replace(/^#/, '').split('?');
  const params = Object.fromEntries(new URLSearchParams(query));
  params.task = key;
  go(pathPart || '/', params);
}

let closing = false;

export function closeTask() {
  // Let the drawer slide out to the right first, then change the route.
  const drawer = document.querySelector('.drawer');
  if (drawer) {
    if (closing) return;
    closing = true;
    drawer.classList.add('closing');
    document.querySelector('.drawer-scrim')?.classList.add('closing');
    setTimeout(() => {
      closing = false;
      leaveTask();
    }, 230);
    return;
  }
  leaveTask();
}

function leaveTask() {
  const [pathPart, query = ''] = location.hash.replace(/^#/, '').split('?');
  const params = Object.fromEntries(new URLSearchParams(query));
  delete params.task;
  go(pathPart || '/', params);
}

// ------------------------------------------------------------------ store

// The language picked on the sign-in screen of this browser.
function savedLanguage() {
  try {
    return localStorage.getItem('hamsi.lang');
  } catch {
    return null;
  }
}

/** Signed in: your own choice in Profile, else the site's. Signed out: this browser's pick, else the site's. */
function languageOf(s) {
  const own = s.session?.user?.language;
  if (own === 'en' || own === 'tr') return own;
  if (s.session?.user) return s.meta?.language ?? s.session?.language ?? 'en';
  return s.authLang ?? s.session?.language ?? 'en';
}

let state = {
  ready: false,
  bootError: null,
  session: null,
  meta: null,
  users: [],
  projects: [],
  route: parseHash(),
  versions: { tasks: 0, docs: 0, projects: 0, users: 0 },
  toasts: [],
  modal: null,
  palette: false,
  connected: false,
  authLang: savedLanguage(),
  lang: 'en',
};
state.lang = languageOf(state);
setLanguage(state.lang);

const listeners = new Set();
export const getState = () => state;

export function setState(patch) {
  const next = typeof patch === 'function' ? patch(state) : patch;
  if (!next) return;
  state = { ...state, ...next };
  // A new language re-renders everything: App selects `lang`.
  const lang = languageOf(state);
  if (lang !== state.lang) {
    setLanguage(lang);
    state = { ...state, lang };
  }
  for (const l of [...listeners]) {
    // A selector of a component that is about to unmount (say, reading the
    // user right after sign-out) must not stop the others or the caller.
    try {
      l();
    } catch (err) {
      console.warn('Hamsi: a store listener failed', err);
    }
  }
}

function shallowEqual(a, b) {
  if (Object.is(a, b)) return true;
  if (!a || !b || typeof a !== 'object' || typeof b !== 'object') return false;
  if (Array.isArray(a) !== Array.isArray(b)) return false;
  const ka = Object.keys(a);
  if (ka.length !== Object.keys(b).length) return false;
  return ka.every((k) => Object.is(a[k], b[k]));
}

export function useStore(selector = (s) => s) {
  const [, force] = useReducer((x) => x + 1, 0);
  const sel = useRef(selector);
  sel.current = selector;
  const value = useRef();
  value.current = selector(state);
  useLayoutEffect(() => {
    const listener = () => {
      const next = sel.current(state);
      if (!shallowEqual(next, value.current)) {
        value.current = next;
        force();
      }
    };
    listeners.add(listener);
    // The state may have changed between render and subscribing.
    listener();
    return () => listeners.delete(listener);
  }, []);
  return value.current;
}

/**
 * Load data for a component and reload it when `deps` or the given version
 * counter changes. Returns { data, error, loading, reload, setData }.
 */
export function useLoad(fn, deps = [], version = null) {
  const v = useStore((s) => (version ? s.versions[version] : 0));
  const [box, setBox] = useState({ data: null, error: null, loading: true });
  const seq = useRef(0);
  const load = async () => {
    const id = ++seq.current;
    try {
      const data = await fn();
      if (id === seq.current) setBox({ data, error: null, loading: false });
    } catch (error) {
      if (id === seq.current) setBox((b) => ({ data: b.data, error, loading: false }));
    }
  };
  useEffect(() => {
    load();
  }, [...deps, v]);
  return { ...box, reload: load, setData: (data) => setBox((b) => ({ ...b, data: typeof data === 'function' ? data(b.data) : data })) };
}

export const bump = (name) => setState((s) => ({ versions: { ...s.versions, [name]: s.versions[name] + 1 } }));

// ------------------------------------------------------------------ feedback

let toastId = 0;
export function toast(message, level = 'ok', ms = 3800) {
  const id = ++toastId;
  setState((s) => ({ toasts: [...s.toasts.slice(-3), { id, message, level }] }));
  setTimeout(() => setState((s) => ({ toasts: s.toasts.filter((t) => t.id !== id) })), ms);
}
export const fail = (err) => toast(err?.message || String(err), 'error', 6500);

export const openModal = (type, props = {}) => setState({ modal: { type, props } });
export const closeModal = () => setState({ modal: null });
export function confirmDialog({ title, message = '', confirmLabel = t('common.ok'), danger = false }) {
  return new Promise((resolve) => openModal('confirm', { title, message, confirmLabel, danger, resolve }));
}

/** Run an action, toast on success, report errors; returns the result or null. */
export async function act(fn, success) {
  try {
    const result = await fn();
    if (success) toast(typeof success === 'function' ? success(result) : success);
    return result ?? true;
  } catch (err) {
    fail(err);
    return null;
  }
}

// ------------------------------------------------------------------ boot & session

let disconnect = null;

export async function boot() {
  window.addEventListener('hashchange', () => setState({ route: parseHash() }));
  setUnauthorizedHandler(() => {
    if (state.session?.user) {
      // The session ended: close the live stream and anything left open for the next person.
      disconnect?.();
      disconnect = null;
      setState((s) => ({ session: { ...s.session, user: null }, modal: null, palette: false }));
      toast(t('store.sessionEnded'), 'warn');
    }
  });
  try {
    const session = await api.get('/api/session');
    setState({ session });
    if (session.user) await afterSignIn();
  } catch (err) {
    setState({ bootError: err.message });
  }
  setState({ ready: true });
}

async function afterSignIn() {
  await Promise.all([loadMeta(), loadUsers(), loadProjects()]);
  disconnect?.();
  // Changes made while the connection was down (sleep, a restart) are not replayed: reload.
  let wasOffline = false;
  disconnect = connectEvents(onEvent, (connected) => {
    setState({ connected });
    if (connected && wasOffline) for (const refresh of Object.values(refreshSoon)) refresh();
    wasOffline = !connected;
  });
}

export async function loadMeta() {
  setState({ meta: await api.get('/api/meta') });
}
export async function loadUsers() {
  setState({ users: await api.get('/api/users') });
}
export async function loadProjects() {
  setState({ projects: await api.get('/api/projects') });
}

export async function signedIn(user) {
  setState((s) => ({ session: { ...s.session, user, setupRequired: false } }));
  await afterSignIn();
  const r = parseHash();
  if (['login', 'setup', 'welcome', 'forgot'].includes(r.view)) go('/');
}

/** The language switch on the sign-in screens, remembered in this browser. */
export function chooseLanguage(lang) {
  try {
    localStorage.setItem('hamsi.lang', lang);
  } catch {
    /* private window: only for this visit */
  }
  setState({ authLang: lang });
}

/** Sign out. With keepRoute, stay on the current link (e.g. a password link). */
export async function logout({ keepRoute = false } = {}) {
  await api.post('/api/logout').catch(() => {});
  disconnect?.();
  disconnect = null;
  setState((s) => ({ session: { ...s.session, user: null }, meta: null, modal: null, palette: false }));
  if (!keepRoute) go('/login');
}

const refreshSoon = {
  tasks: debounce(() => bump('tasks'), 250),
  docs: debounce(() => bump('docs'), 250),
  projects: debounce(() => loadProjects().then(() => bump('projects')).catch(() => {}), 300),
  meta: debounce(() => loadMeta().catch(() => {}), 300),
  users: debounce(() => loadUsers().catch(() => {}), 300),
};

function onEvent(msg) {
  if (msg.type === 'task') {
    refreshSoon.tasks();
    refreshSoon.projects();
  } else if (msg.type === 'docs') {
    // Doc counts on project cards change too.
    refreshSoon.docs();
    refreshSoon.projects();
  } else if (msg.type === 'project') refreshSoon.projects();
  else if (msg.type === 'settings') refreshSoon.meta();
  else if (msg.type === 'users') refreshSoon.users();
}

// ------------------------------------------------------------------ tasks

export const listTasks = (params) => api.get('/api/tasks' + q(params));
export const getTask = (key) => api.get(`/api/tasks/${encodeURIComponent(key)}`);
export const getRun = (key) => api.get(`/api/tasks/${encodeURIComponent(key)}/run`);

// A task's images, kept in its docs folder (attachments/<KEY>/).
const readAsDataUrl = (file) =>
  new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(String(r.result));
    r.onerror = () => reject(r.error);
    r.readAsDataURL(file);
  });

export async function addAttachment(key, file) {
  const list = await act(async () => api.post(`/api/tasks/${encodeURIComponent(key)}/attachments`, { name: file.name, data: await readAsDataUrl(file) }), t('attach.added', { name: file.name }));
  if (list) bump('tasks');
  return list;
}

export async function removeAttachment(key, name) {
  const list = await act(() => api.del(`/api/tasks/${encodeURIComponent(key)}/attachments/${encodeURIComponent(name)}`));
  if (list) bump('tasks');
  return list;
}

export async function createTask(fields) {
  const task = await act(() => api.post('/api/tasks', fields), (r) => t('store.created', { key: r.key }));
  if (task) bump('tasks');
  return task;
}

// Edits still on their way to the server: copying a prompt waits for them.
const savingTasks = new Set();
export const tasksSaved = () => Promise.allSettled([...savingTasks]);

export function patchTask(key, patch) {
  const p = (async () => {
    try {
      const d = await api.patch(`/api/tasks/${encodeURIComponent(key)}`, patch);
      bump('tasks');
      return d;
    } catch (err) {
      fail(err);
      bump('tasks');
      return null;
    }
  })();
  savingTasks.add(p);
  p.finally(() => savingTasks.delete(p));
  return p;
}

export async function taskAction(key, action, body = {}, success) {
  const d = await act(() => api.post(`/api/tasks/${encodeURIComponent(key)}/${action}`, body), success);
  if (d) bump('tasks');
  return d;
}

export async function deleteTask(key) {
  const ok = await act(() => api.del(`/api/tasks/${encodeURIComponent(key)}`), t('store.deleted', { key }));
  if (ok) {
    bump('tasks');
    if (parseHash().task === key) closeTask();
  }
  return ok;
}

// ------------------------------------------------------------------ docs

const P = (slug) => `/api/projects/${encodeURIComponent(slug)}`;
export const docsTree = (slug) => api.get(P(slug) + '/docs');
export const readDoc = (slug, path) => api.get(P(slug) + '/doc' + q({ path }));
export const saveDoc = (slug, path, content, baseMtime) => api.put(P(slug) + '/doc' + q({ path }), { content, baseMtime });
export const createDoc = (slug, path, template, title) => api.post(P(slug) + '/doc', { path, template, title });
export const deleteDoc = (slug, path) => api.del(P(slug) + '/doc' + q({ path }));
export const renameDoc = (slug, from, to) => api.post(P(slug) + '/doc/rename', { from, to });
export const assetUrl = (slug, path) => P(slug) + '/asset' + q({ path });
/** An HTML page of a project's docs (a design, a mock-up), shown in a sandbox. */
export const pageUrl = (slug, path) => P(slug) + '/page' + q({ path });

/** The project's agents (agents/*.md and profiles/*.md in its docs), kept fresh as docs change. */
export function useAgents(slug) {
  const { data } = useLoad(() => (slug ? api.get(P(slug) + '/agents') : Promise.resolve([])), [slug], 'docs');
  return data ?? [];
}

/** The project's docs folders a task can belong to, with the pages an agent reads first. */
export function useFolders(slug) {
  const { data } = useLoad(() => (slug ? api.get(P(slug) + '/folders') : Promise.resolve([])), [slug], 'docs');
  return data ?? [];
}

/** The skills a task can be given to (skills/, docs/skills/, .claude/skills/, .agents/skills/), kept fresh as docs change. */
export function useSkills(slug) {
  const { data } = useLoad(() => (slug ? api.get(P(slug) + '/skills') : Promise.resolve([])), [slug], 'docs');
  return data ?? [];
}

/** The project's task types (Hamsi's own, and its pages in task-types/). */
export function useTypes(slug) {
  const { data } = useLoad(() => (slug ? api.get(P(slug) + '/types') : Promise.resolve([])), [slug], 'docs');
  return data ?? [];
}

/** Hamsi's kit in a project's docs folder. */
export const kitApi = {
  status: (slug) => api.get(P(slug) + '/kit'),
  install: (slug) => api.post(P(slug) + '/kit', {}),
};

/** A task's design page, shown in a sandbox. */
export const designUrl = (key) => `/api/tasks/${encodeURIComponent(key)}/design`;

/** Take a task off this person's runner queue. */
export async function cancelQueue(key) {
  const d = await act(() => api.del(`/api/tasks/${encodeURIComponent(key)}/queue`));
  if (d) bump('tasks');
  return d;
}

/** AI governance: every agent run, and the last 30 days in numbers (admins). */
export const runsApi = {
  list: (params) => api.get('/api/runs' + q(params)),
  summary: () => api.get('/api/runs/summary'),
};

// ------------------------------------------------------------------ admin & profile

export const projectsApi = {
  create: (body) => api.post('/api/projects', body),
  update: (slug, body) => api.patch(P(slug), body),
  remove: (slug) => api.del(P(slug)),
};

export const usersApi = {
  create: (body) => api.post('/api/users', body),
  update: (id, body) => api.patch(`/api/users/${id}`, body),
  remove: (id) => api.del(`/api/users/${id}`),
  password: (id, body) => api.post(`/api/users/${id}/password`, body),
};

export const meApi = {
  update: (body) => api.patch('/api/me', body),
  password: (body) => api.post('/api/me/password', body),
  tokens: () => api.get('/api/me/tokens'),
  createToken: (label) => api.post('/api/me/tokens', { label }),
  revokeToken: (id) => api.del(`/api/me/tokens/${id}`),
  claudeSetup: () => api.get('/api/claude-setup'),
};

export const settingsApi = {
  get: () => api.get('/api/settings'),
  save: (body) => api.patch('/api/settings', body),
  testEmail: (to) => api.post('/api/settings/test-email', { to }),
  mailLog: () => api.get('/api/settings/mail-log'),
  purge: (body) => api.post('/api/archive/purge', body),
};

export const dashboardApi = {
  get: (period, project) => api.get('/api/dashboard' + q({ period, project })),
  email: (period) => api.post('/api/dashboard/email', { period }),
  csvUrl: (period, project) => '/api/dashboard.csv' + q({ period, project }),
};

export function me() {
  return state.session?.user ?? null;
}
