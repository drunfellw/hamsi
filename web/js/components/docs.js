// Docs: a project's documentation folder. Browse, read, edit, create.
import { html, useState, useEffect, useRef, useMemo } from '../lib.js';
import { Icon, Markdown, Segmented, MenuButton, Modal, Empty, Spinner, Select, Callout } from './ui.js';
import { useStore, useLoad, go, projectPath, assetUrl, pageUrl, docsTree, readDoc, saveDoc, createDoc, deleteDoc, renameDoc, openModal, closeModal, toast, fail, confirmDialog, openTask, bump } from '../store.js';
import { cx, fold, modKey } from '../util.js';
import { t, tm, language, templateLabel } from '../i18n.js';

function flatten(nodes, out = []) {
  for (const n of nodes ?? []) n.type === 'dir' ? flatten(n.children, out) : out.push(n);
  return out;
}

function folders(nodes, out = new Set()) {
  for (const n of nodes ?? []) if (n.type === 'dir') folders(n.children, out.add(n.path));
  return out;
}

// Text that could not be saved when leaving a page waits here (this browser only).
const draftId = (d) => `hamsi.doc.${d.slug}/${d.path}`;
const readDraft = (d) => {
  try {
    return localStorage.getItem(draftId(d));
  } catch {
    return null;
  }
};
const keepDraft = (d, text) => {
  try {
    localStorage.setItem(draftId(d), text);
  } catch {
    /* private window */
  }
};
const dropDraft = (d) => {
  try {
    if (d) localStorage.removeItem(draftId(d));
  } catch {
    /* private window */
  }
};

function TreeNode({ slug, node, active, open, toggle }) {
  if (node.type === 'dir') {
    const isOpen = open.has(node.path);
    const count = flatten(node.children).length;
    return html`<div>
      <button type="button" class="tree-item" onClick=${() => toggle(node.path)}>
        <${Icon} name=${isOpen ? 'chevronDown' : 'chevronRight'} size=${12} />
        <${Icon} name="folder" size=${15} style=${{ color: node.path === 'archive' ? 'var(--success)' : 'var(--orange)' }} />
        <span class="ellipsis">${node.name}</span>
        <span class="faint mono" style="margin-left:auto;font-size:11px">${count}</span>
      </button>
      ${isOpen && html`<div class="tree-children">${node.children.map((c) => html`<${TreeNode} key=${c.path} slug=${slug} node=${c} active=${active} open=${open} toggle=${toggle} />`)}</div>`}
    </div>`;
  }
  return html`<button type="button" class=${cx('tree-item', active === node.path && 'on')} title=${node.path} onClick=${() => go(projectPath(slug, 'docs', node.path))}>
    <span style="width:12px"></span><${Icon} name=${node.asset ? 'eye' : node.html ? 'code' : 'doc'} size=${15} />
    <span class="ellipsis">${node.html ? node.name : node.name.replace(/\.md$/i, '')}</span>
  </button>`;
}

// `title` and `insert` are keys in web/js/i18n.js.
const TOOLS = [
  { icon: 'heading', title: 'tool.heading', wrap: ['## ', ''], line: true },
  { icon: 'bold', title: 'tool.bold', wrap: ['**', '**'] },
  { icon: 'italic', title: 'tool.italic', wrap: ['_', '_'] },
  { icon: 'code', title: 'tool.code', wrap: ['`', '`'] },
  { icon: 'link', title: 'tool.link', wrap: ['[', '](url)'] },
  { icon: 'list', title: 'tool.list', wrap: ['- ', ''], line: true },
  { icon: 'checklist', title: 'tool.checklist', wrap: ['- [ ] ', ''], line: true },
  { icon: 'quote', title: 'tool.quote', wrap: ['> ', ''], line: true },
  { icon: 'table', title: 'tool.table', insert: 'tool.tableText' },
];

function applyTool(ta, tool, setText) {
  const { selectionStart: a, selectionEnd: b, value } = ta;
  let next;
  let caret;
  if (tool.insert) {
    const insert = t(tool.insert);
    next = value.slice(0, a) + insert + value.slice(b);
    caret = a + insert.length;
  } else if (tool.line) {
    const start = value.lastIndexOf('\n', a - 1) + 1;
    next = value.slice(0, start) + tool.wrap[0] + value.slice(start);
    caret = b + tool.wrap[0].length;
  } else {
    const sel = value.slice(a, b) || t('tool.text');
    next = value.slice(0, a) + tool.wrap[0] + sel + tool.wrap[1] + value.slice(b);
    caret = a + tool.wrap[0].length + sel.length;
  }
  setText(next);
  requestAnimationFrame(() => {
    ta.focus();
    ta.setSelectionRange(caret, caret);
  });
}

function editorKeys(e, setText, save) {
  const ta = e.target;
  if ((e.metaKey || e.ctrlKey) && e.key === 's') {
    e.preventDefault();
    return save();
  }
  if ((e.metaKey || e.ctrlKey) && e.key === 'b') {
    e.preventDefault();
    return applyTool(ta, TOOLS[1], setText);
  }
  if (e.key === 'Tab') {
    e.preventDefault();
    const { selectionStart: a, selectionEnd: b, value } = ta;
    setText(value.slice(0, a) + '  ' + value.slice(b));
    requestAnimationFrame(() => ta.setSelectionRange(a + 2, a + 2));
    return;
  }
  if (e.key === 'Enter' && !e.shiftKey) {
    const { selectionStart: a, value } = ta;
    const start = value.lastIndexOf('\n', a - 1) + 1;
    const m = value.slice(start, a).match(/^(\s*)([-*+] \[[ xX]\] |[-*+] |(\d+)[.)] )(.*)$/);
    if (!m) return;
    e.preventDefault();
    if (!m[4].trim()) {
      setText(value.slice(0, start) + value.slice(a));
      requestAnimationFrame(() => ta.setSelectionRange(start, start));
      return;
    }
    let marker = m[2].replace(/\[[xX]\]/, '[ ]');
    if (m[3]) marker = `${Number(m[3]) + 1}${m[2].slice(m[3].length)}`;
    const insert = '\n' + m[1] + marker;
    setText(value.slice(0, a) + insert + value.slice(ta.selectionEnd));
    requestAnimationFrame(() => ta.setSelectionRange(a + insert.length, a + insert.length));
  }
}

// A page created a moment ago opens in the editor, ready to be filled in.
let editNext = null;

/** How a project's docs should look, in the reader's language (web/help/docs-layout.<lang>.md). */
export function DocsHelpModal() {
  const lang = useStore((s) => s.lang);
  const file = `/help/docs-layout.${lang === 'tr' ? 'tr' : 'en'}.md`;
  const { data: text, error } = useLoad(() => fetch(file, { cache: 'no-cache' }).then((r) => (r.ok ? r.text() : Promise.reject(new Error(`${r.status} ${file}`)))), [file]);
  return html`<${Modal} title=${t('help.docsLayout')} subtitle=${t('help.docsLayoutSub')} size="wide">
    ${error ? html`<${Callout} kind="error">${error.message}<//>` : text === null ? html`<${Spinner} />` : html`<div class="doc-page"><${Markdown} text=${text.replace(/^# .*\n+/, '')} /></div>`}
  <//>`;
}

export function NewDocModal({ slug, folder = '', template: startWith = 'spec' }) {
  const templates = useStore((s) => s.meta?.templates);
  const root = useStore((s) => s.projects.find((p) => p.slug === slug)?.docsFolder?.name ?? 'docs');
  const [name, setName] = useState('');
  const [template, setTemplateId] = useState(startWith);
  const [dir, setDir] = useState(folder || (startWith === 'agent' ? 'agents' : 'specs'));
  // An agent belongs in agents/, where tasks find it; another page leaves it.
  const setTemplate = (id) => {
    setTemplateId(id);
    if (id === 'agent' && !/^agents(\/|$)/i.test(dir)) setDir('agents');
    else if (id !== 'agent' && /^agents$/i.test(dir)) setDir(folder && !/^agents/i.test(folder) ? folder : 'specs');
  };
  // Lower-cased in the language on screen; İ would otherwise leave a stray dot ("i̇nceleme").
  const slugName = name.trim().replace(/İ/g, 'i').toLocaleLowerCase(language()).replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^-|-$/g, '');
  const path = (dir ? dir.replace(/\/+$/, '') + '/' : '') + (slugName || 'untitled') + '.md';
  const submit = async () => {
    if (!name.trim()) return;
    try {
      const doc = await createDoc(slug, path, template, name.trim());
      bump('docs');
      closeModal();
      editNext = doc.path;
      go(projectPath(slug, 'docs', doc.path));
    } catch (err) {
      fail(err);
    }
  };
  const current = templates.find((tpl) => tpl.id === template);
  return html`<${Modal} title=${t('docs.newPage')} subtitle=${html`<span class="mono">${root}/${path}</span>`} footer=${html`<button type="button" class="btn" onClick=${closeModal}>${t('common.cancel')}</button><button type="button" class="btn light" disabled=${!name.trim()} onClick=${submit}>${t('common.create')}</button>`}>
    <div class="field"><label>${t('field.title')}</label><input class="input" autofocus placeholder=${t('newDoc.titlePlaceholder')} value=${name} onInput=${(e) => setName(e.target.value)} onKeyDown=${(e) => e.key === 'Enter' && submit()} /></div>
    <div class="grid-2">
      <div class="field"><label>${t('newDoc.template')}</label><${Select} class="boxed" value=${template} options=${templates.map((tpl) => ({ value: tpl.id, label: templateLabel(tpl) }))} onChange=${setTemplate}><span>${current && templateLabel(current)}</span><//></div>
      <div class="field"><label>${t('newDoc.folder')}</label><input class="input mono" value=${dir} onInput=${(e) => setDir(e.target.value.replace(/\\/g, '/'))} placeholder="specs" /></div>
    </div>
  <//>`;
}

export function RenameModal({ slug, path }) {
  const root = useStore((s) => s.projects.find((p) => p.slug === slug)?.docsFolder?.name ?? 'docs');
  const [to, setTo] = useState(path);
  const submit = async () => {
    if (!to.trim() || to === path) return closeModal();
    try {
      const doc = await renameDoc(slug, path, to.trim());
      bump('docs');
      closeModal();
      go(projectPath(slug, 'docs', doc.path));
    } catch (err) {
      fail(err);
    }
  };
  return html`<${Modal} title=${t('docs.renameMove')} footer=${html`<button type="button" class="btn" onClick=${closeModal}>${t('common.cancel')}</button><button type="button" class="btn light" onClick=${submit}>${t('rename.submit')}</button>`}>
    <div class="field"><label>${t('rename.path', { root })}</label><input class="input mono" autofocus value=${to} onInput=${(e) => setTo(e.target.value)} onKeyDown=${(e) => e.key === 'Enter' && submit()} /></div>
  <//>`;
}

/** The last folders of a long path: "…\acme-backend\docs". */
const tail = (p) => {
  const sep = p.includes('\\') ? '\\' : '/';
  const parts = p.split(sep).filter(Boolean);
  return parts.length > 2 ? `…${sep}${parts.slice(-2).join(sep)}` : p;
};

export function Docs({ slug, docPath }) {
  const { data: tree } = useLoad(() => docsTree(slug), [slug], 'docs');
  const docsVersion = useStore((s) => s.versions.docs);
  const folder = useStore((s) => s.projects.find((p) => p.slug === slug)?.docsFolder);
  const admin = useStore((s) => s.session?.user?.role === 'admin');
  const [open, setOpen] = useState(() => new Set(['specs']));
  const [filter, setFilter] = useState('');
  const [doc, setDoc] = useState(null);
  const [text, setText] = useState('');
  const [mode, setMode] = useState('view');
  const [external, setExternal] = useState(false);
  const taRef = useRef(null);

  const files = useMemo(() => flatten(tree ?? []), [tree]);
  const dirs = useMemo(() => folders(tree ?? []), [tree]);
  const path = docPath || (files.find((f) => f.path === 'README.md') ? 'README.md' : files[0]?.path);
  const node = files.find((f) => f.path === path);
  // A link to a folder (like "archive/") or to a page that is not there.
  const isFolder = Boolean(path && dirs.has(path));
  const notFound = Boolean(tree && path && !node && !isFolder);
  const dirty = doc && text !== doc.content;

  // Leaving a page with unsaved edits (another page, tab or project) saves them.
  const latest = useRef({});
  latest.current = { doc, text };
  const saveLeft = ({ doc: d, text: body }) => {
    if (!d || body === d.content) return;
    saveDoc(d.slug, d.path, body, d.mtime).then(
      () => (dropDraft(d), toast(t('docs.saved', { path: d.path }))),
      (err) => {
        keepDraft(d, body);
        toast(t('docs.notSaved', { path: d.path, error: err.message }), 'warn');
      },
    );
  };
  useEffect(() => {
    const warn = (e) => {
      const { doc: d, text: body } = latest.current;
      if (d && body !== d.content) {
        e.preventDefault();
        e.returnValue = '';
      }
    };
    window.addEventListener('beforeunload', warn);
    return () => {
      window.removeEventListener('beforeunload', warn);
      saveLeft(latest.current);
    };
  }, []);

  // Pages clicked quickly one after another: only the last one may fill the editor.
  const loadSeq = useRef(0);
  const load = async (p, keepMode = false) => {
    const seq = ++loadSeq.current;
    try {
      const r = { ...(await readDoc(slug, p)), slug };
      if (seq !== loadSeq.current) return;
      const kept = readDraft(r);
      if (kept === r.content) dropDraft(r);
      const draft = kept !== null && kept !== r.content ? kept : null;
      setDoc(r);
      setText(draft ?? r.content);
      setExternal(draft !== null);
      if (draft !== null) toast(t('docs.draftBack'));
      if (editNext === p || draft !== null) {
        editNext = null;
        setMode('edit');
      } else if (!keepMode) setMode('view');
    } catch (err) {
      if (seq !== loadSeq.current) return;
      setDoc(null);
      if (err.status !== 404) fail(err);
    }
  };

  useEffect(() => {
    const left = latest.current;
    if (left.doc && (left.doc.path !== path || left.doc.slug !== slug)) saveLeft(left);
    // Images and HTML pages are shown, not read into the editor.
    if (path && node && !node.asset && !node.html) load(path);
    else {
      loadSeq.current++;
      setDoc(null);
    }
    const parents = path?.includes('/') ? path.split('/').slice(0, -1).map((_, i, a) => a.slice(0, i + 1).join('/')) : [];
    if (parents.length || isFolder) setOpen((o) => new Set([...o, ...parents, ...(isFolder ? [path] : [])]));
  }, [slug, path, Boolean(node), isFolder]);

  useEffect(() => {
    if (!doc || !path) return;
    readDoc(slug, path)
      .then((r) => {
        if (r.mtime === doc.mtime) return;
        if (dirty) setExternal(true);
        else {
          setDoc({ ...r, slug });
          setText(r.content);
        }
      })
      .catch(() => {});
  }, [docsVersion]);

  const save = async () => {
    if (!doc || !dirty) return;
    if (external && !(await confirmDialog({ title: t('docs.replaceTitle'), message: t('docs.replaceMessage', { path: doc.path }), confirmLabel: t('docs.replace'), danger: true }))) return;
    const sent = text;
    try {
      const r = { ...(await saveDoc(slug, doc.path, sent, external ? undefined : doc.mtime)), slug };
      dropDraft(r);
      setDoc(r);
      // The server aligns tables on save. Show that version, unless the
      // user kept typing while it saved; keep the caret where it was.
      if (r.content !== sent) {
        const ta = taRef.current;
        // A table above the caret may have grown: follow the text after it.
        const place = (pos) => (r.content.endsWith(sent.slice(pos)) ? r.content.length - (sent.length - pos) : Math.min(pos, r.content.length));
        const caret = ta ? [place(ta.selectionStart), place(ta.selectionEnd)] : null;
        setText((cur) => (cur === sent ? r.content : cur));
        if (caret) requestAnimationFrame(() => ta.isConnected && ta.setSelectionRange(...caret));
      }
      setExternal(false);
      toast(t('docs.saved', { path: doc.path }));
    } catch (err) {
      if (err.status === 409) setExternal(true);
      fail(err);
    }
  };

  const toggle = (p) =>
    setOpen((o) => {
      const n = new Set(o);
      n.has(p) ? n.delete(p) : n.add(p);
      return n;
    });

  const q = fold(filter);
  const visible = q ? files.filter((f) => fold(f.path).includes(q)) : null;
  const archiveKey = path?.startsWith('archive/') ? path.split('/').pop().match(/^([A-Z]+-\d+)/)?.[1] : null;

  const editor = html`<div class="editor">
    <div class="editor-tools">
      ${TOOLS.map((tool, i) => html`<button type="button" key=${i} class="icon-btn" title=${t(tool.title)} onClick=${() => taRef.current && applyTool(taRef.current, tool, setText)}><${Icon} name=${tool.icon} size=${15} /></button>`)}
      <span class="spacer"></span><span class="faint mono" style="font-size:11px">${t('docs.saveKey', { key: modKey })}</span>
    </div>
    <textarea ref=${taRef} spellcheck="true" value=${text} onInput=${(e) => setText(e.target.value)} onKeyDown=${(e) => editorKeys(e, setText, save)}></textarea>
  </div>`;

  const preview = html`<div class="doc-page">
    ${archiveKey && html`<div style="margin-bottom:18px"><${Callout} kind="ok">${tm('docs.record', { open: html`<a href="#" onClick=${(e) => (e.preventDefault(), openTask(archiveKey))}>${t('docs.openTask', { key: archiveKey })}</a>` })}<//></div>`}
    <${Markdown} text=${text} slug=${slug} base=${path} />
  </div>`;

  if (folder?.missing) {
    return html`<div class="card pad"><${Callout} kind="warn">${tm('docs.folderMissing', { path: folder.path })} ${admin ? tm('docs.folderAdmin', { panel: html`<a href="#/admin/projects">${t('docs.folderAdminLink')}</a>` }) : t('docs.folderMember')}<//></div>`;
  }

  return html`<div class="docs">
    <nav class="card doc-tree">
      <div class="row" style="margin-bottom:10px">
        <input class="input" style="height:34px" placeholder=${t('docs.find')} value=${filter} onInput=${(e) => setFilter(e.target.value)} />
        <button type="button" class="btn icon small" title=${t('docs.newPage')} onClick=${() => openModal('newDoc', { slug, folder: path?.includes('/') && !path.startsWith('archive') ? path.split('/').slice(0, -1).join('/') : 'specs' })}><${Icon} name="plus" size=${14} /></button>
        <button type="button" class="btn icon small ghost" title=${t('help.docsLayout')} aria-label=${t('help.docsLayout')} onClick=${() => openModal('docsHelp')}><${Icon} name="question" size=${14} /></button>
      </div>
      ${folder && html`<div class="doc-root mono faint" title=${folder.own ? t('docs.keptInTitle', { path: folder.path }) : folder.path}><${Icon} name="folder" size=${12} /><span class="ellipsis">${folder.own ? t('docs.keptIn') : tail(folder.path)}</span></div>`}
      ${!tree && html`<${Spinner} />`}
      ${(visible ?? tree ?? []).map((n) => html`<${TreeNode} key=${n.path} slug=${slug} node=${visible ? { ...n, name: n.path } : n} active=${path} open=${open} toggle=${toggle} />`)}
    </nav>
    <section class="card doc-main">
      ${!path
        ? html`<${Empty} icon="doc" title=${t('docs.empty')} text=${t('docs.emptyText')}><button type="button" class="btn light" onClick=${() => openModal('newDoc', { slug })}>${t('docs.newPage')}</button><//>`
        : isFolder || (notFound && path === 'archive')
          ? html`<${Empty} icon="folder" title=${`${path}/`} text=${path === 'archive' ? t('docs.archiveFolder') + (isFolder ? '' : t('docs.archiveEmpty')) : t('docs.folder')} />`
          : notFound
            ? html`<${Empty} icon="question" title=${t('docs.notFound')} text=${t('docs.notFoundText', { path })}>
                <button type="button" class="btn light" onClick=${() => openModal('newDoc', { slug, folder: path.includes('/') ? path.split('/').slice(0, -1).join('/') : '' })}>${t('docs.createPage')}</button>
              <//>`
        : html`
            <div class="doc-bar">
              <div class="crumbs grow ellipsis">${folder?.name ?? 'docs'}/${path.split('/').slice(0, -1).map((s) => s + '/').join('')}<b>${path.split('/').pop()}</b>${dirty ? html` <span class="chip solid-orange" style="margin-left:6px">${t('docs.edited')}</span>` : ''}</div>
              ${external && html`<span class="chip solid-pink" title=${t('docs.changedTitle')}>${t('docs.changed')}</span><button type="button" class="btn small" onClick=${() => (dropDraft(doc), load(path, true))}>${t('docs.reload')}</button>`}
              ${node?.html && html`<a class="btn small" href=${pageUrl(slug, path)} target="_blank" rel="noopener"><${Icon} name="external" size=${13} />${t('docs.openPage')}</a>`}
              ${!node?.asset && !node?.html && html`<${Segmented} value=${mode} onChange=${setMode} options=${[{ value: 'view', label: t('docs.read'), icon: 'eye' }, { value: 'edit', label: t('common.edit'), icon: 'edit' }, { value: 'split', label: t('docs.split'), icon: 'split' }]} />`}
              ${dirty && html`<button type="button" class="btn small orange" onClick=${save}>${t('common.save')}</button>`}
              <${MenuButton}
                items=${[
                  { label: t('docs.renameMove'), icon: 'edit', onClick: () => openModal('renameDoc', { slug, path }) },
                  { label: t('docs.newPage'), icon: 'plus', onClick: () => openModal('newDoc', { slug }) },
                  { sep: true },
                  {
                    label: t('docs.deletePage'),
                    icon: 'trash',
                    danger: true,
                    onClick: async () => {
                      if (!(await confirmDialog({ title: t('docs.deleteTitle', { path }), message: t('docs.deleteMessage'), confirmLabel: t('common.delete'), danger: true }))) return;
                      try {
                        await deleteDoc(slug, path);
                        bump('docs');
                        go(projectPath(slug, 'docs'));
                      } catch (err) {
                        fail(err);
                      }
                    },
                  },
                ]}
              />
            </div>
            ${node?.asset
              ? html`<div class="doc-page"><img src=${assetUrl(slug, path)} alt=${node.name} style="max-width:100%;border-radius:10px" /></div>`
              : node?.html
                ? html`<div class="doc-html"><div class="design-frame"><iframe key=${path} src=${pageUrl(slug, path)} title=${node.name} referrerpolicy="no-referrer"></iframe></div><span class="faint" style="font-size:12.5px">${t('docs.pageSandbox')}</span></div>`
                : !doc
                ? html`<div style="padding:40px"><${Spinner} /></div>`
                : mode === 'edit'
                  ? editor
                  : mode === 'split'
                    ? html`<div class="doc-split">${editor}${preview}</div>`
                    : preview}
          `}
    </section>
  </div>`;
}
