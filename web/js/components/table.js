// The task list as a database table: filter row, sorting, keyboard
// navigation and inline editing like a spreadsheet. Edits are keyed by task
// id (never by row position), so a live refresh cannot redirect an edit.
import { html, useState, useRef, useMemo, useEffect } from '../lib.js';
import { Icon, Avatar, Stage, Track, Prio, RunChip, Popover, PickerList, Select, useOptions, TypeName, typeLabel, SkillName } from './ui.js';
import { useStore, openTask, patchTask, createTask, toast } from '../store.js';
import { cx, fold, timeAgo, copyText } from '../util.js';
import { t } from '../i18n.js';

// `label` is a key in web/js/i18n.js.
const COLS = [
  { key: 'key', label: 'table.id', edit: null, sort: 'id' },
  { key: 'title', label: 'table.task', edit: 'text', sort: 'title' },
  { key: 'stage', label: 'field.stage', edit: 'select', sort: 'stage' },
  { key: 'assignee', label: 'field.assignee', edit: 'select', sort: 'assignee' },
  // Claude or Codex; the priority picks the model and effort shown beside it.
  { key: 'cli', label: 'field.cli', edit: 'select', sort: 'cli' },
  // The kind of work; the task page changes it (each project has its own types).
  { key: 'type', label: 'field.type', edit: null, sort: 'type' },
  { key: 'priority', label: 'field.priority', edit: 'select', sort: 'priority' },
  // The skill the task is given to, with how many documents it picked.
  { key: 'skill', label: 'field.skill', edit: null, sort: 'skill' },
  { key: 'dueDate', label: 'field.due', edit: 'date', sort: 'dueDate' },
  { key: 'updatedAt', label: 'table.updated', edit: null, sort: 'updatedAt' },
];
const STAGE_ORDER = { todo: 0, design: 1, in_progress: 2, review: 3, test: 4, deploy: 5, done: 6, archived: 7 };
// The table moves a task only through the work; the checks open the task.
const MOVABLE = ['todo', 'in_progress', 'review'];
// The checks, and a design waiting for a person: they open the task.
const CHECKS = ['review', 'test', 'deploy', 'design'];
const PRIO_ORDER = { P0: 0, P1: 1, P2: 2, P3: 3 };

function sortValue(t, key) {
  switch (key) {
    case 'id':
      return t.id;
    case 'stage':
      return STAGE_ORDER[t.stage] ?? 9;
    case 'priority':
      return PRIO_ORDER[t.priority] ?? 9;
    case 'assignee':
      return fold(t.assignee?.name ?? '~');
    case 'skill':
      return fold(t.skill || '~');
    case 'dueDate':
      return t.dueDate ?? '9999';
    case 'updatedAt':
      return t.updatedAt;
    default:
      return fold(t[key] ?? '');
  }
}

function Cell({ task, col, showProject }) {
  switch (col.key) {
    case 'key':
      return html`<a href="#" onClick=${(e) => {
        e.preventDefault();
        openTask(task.key);
      }}>${task.key}</a>`;
    case 'title': {
      // The cell edits like a spreadsheet; the arrow opens the task.
      const open = html`<button type="button" class="row-open" title=${t('common.openTask')} onMouseDown=${(e) => e.stopPropagation()} onDblClick=${(e) => e.stopPropagation()} onClick=${(e) => (e.stopPropagation(), openTask(task.key))}><${Icon} name="arrowRight" size=${13} /></button>`;
      return showProject
        ? html`<span class="row" style="gap:6px;min-width:0"><span class="col grow" style="gap:0;line-height:1.25;min-width:0"><span class="ellipsis" title=${task.title}>${task.title}</span><span class="faint" style="font-size:11.5px">${task.project.name}</span></span>${open}</span>`
        : html`<span class="row" style="gap:6px;min-width:0"><span class="ellipsis grow" title=${task.title}>${task.title}</span>${open}</span>`;
    }
    case 'stage':
      return html`<span class="row" style="gap:8px"><${Track} stage=${task.stage} stages=${task.stages} /><${Stage} stage=${task.stage} /></span>`;
    case 'assignee':
      return task.assignee ? html`<span class="row" style="gap:8px"><${Avatar} user=${task.assignee} size="sm" />${task.assignee.name}</span>` : html`<span class="faint">—</span>`;
    case 'cli':
      return html`<${RunChip} cli=${task.cli} model=${task.model} effort=${task.effort} showCli=${true} />`;
    case 'type':
      return html`<${TypeName} id=${task.type} empty="—" />`;
    case 'priority':
      return html`<${Prio} p=${task.priority} />`;
    case 'skill': {
      const count = task.docs.length ? html`<span class="faint mono" style="font-size:12px" title=${task.docs.join('\n')}>${t('table.docCount', { n: task.docs.length })}</span>` : null;
      if (!task.skill) return count ?? html`<span class="faint">—</span>`;
      return html`<span class="row" style="gap:6px;min-width:0"><${SkillName} name=${task.skill} />${count}</span>`;
    }
    case 'dueDate': {
      if (!task.dueDate) return html`<span class="faint">—</span>`;
      const late = task.dueDate < new Date().toISOString().slice(0, 10) && task.stage !== 'done' && task.stage !== 'archived';
      return html`<span class="mono" style=${{ color: late ? 'var(--pink)' : undefined, fontSize: '12.5px' }}>${task.dueDate}</span>`;
    }
    case 'updatedAt':
      return html`<span class="faint" style="font-size:12.5px">${timeAgo(task.updatedAt)}</span>`;
    default:
      return null;
  }
}

function FilterSelect({ value, options, onChange, placeholder }) {
  const current = options.find((o) => o.value === value);
  return html`<${Select} class=${cx('filter-btn', value && 'set')} value=${value} options=${[{ value: '', label: t('common.all') }, ...options]} onChange=${onChange} width=${240}>
    <span class="ellipsis">${current && value ? current.label : placeholder}</span>
  <//>`;
}

export function TaskTable({ tasks, slug, stage, onStage, allowCreate = true, showProject = false }) {
  const options = useOptions();
  const me = useStore((s) => s.session.user);
  const openKey = useStore((s) => s.route.task);
  const [filters, setFilters] = useState({ q: '', assignee: '', cli: '', type: '', priority: '', skill: '' });
  const [sort, setSort] = useState(null);
  const [sel, setSel] = useState(null); // { id, col }
  const [editing, setEditing] = useState(null); // { id, col }
  const [draft, setDraft] = useState('');
  const [newTitle, setNewTitle] = useState('');
  const tableRef = useRef(null);
  const anchorRef = useRef(null);
  const editRef = useRef(null);

  const rows = useMemo(() => {
    const q = fold(filters.q);
    let list = tasks.filter(
      (t) =>
        (!q || fold(`${t.key} ${t.title} ${t.project?.name ?? ''}`).includes(q)) &&
        (!filters.assignee || (filters.assignee === 'none' ? !t.assignee : String(t.assignee?.id) === String(filters.assignee))) &&
        (!filters.cli || t.cli === filters.cli) &&
        (!filters.type || t.type === filters.type) &&
        (!filters.priority || t.priority === filters.priority) &&
        (!filters.skill || (filters.skill === 'none' ? !t.skill : t.skill === filters.skill)),
    );
    if (sort) {
      list = [...list].sort((a, b) => {
        const va = sortValue(a, sort.key);
        const vb = sortValue(b, sort.key);
        return (va < vb ? -1 : va > vb ? 1 : a.id - b.id) * (sort.dir === 'desc' ? -1 : 1);
      });
    }
    return list;
  }, [tasks, filters, sort]);

  const rowIndex = (id) => rows.findIndex((t) => t.id === id);
  const focusTable = () => requestAnimationFrame(() => tableRef.current?.focus({ preventScroll: true }));

  const stageOptions = options.stage.filter((o) => MOVABLE.includes(o.value));
  const typeOptions = useMemo(() => [...new Set(tasks.map((x) => x.type).filter(Boolean))].map((id) => ({ value: id, label: typeLabel(id) })), [tasks]);
  const skillOptions = useMemo(
    () => [
      { value: 'none', label: t('skill.none') },
      ...[...new Set(tasks.map((x) => x.skill).filter(Boolean))]
        .sort((a, b) => a.localeCompare(b))
        .map((name) => ({ value: name, label: name, render: () => html`<${SkillName} name=${name} />` })),
    ],
    [tasks],
  );
  const selectOptions = {
    stage: stageOptions,
    assignee: options.assignee,
    cli: options.cli,
    priority: options.priority,
  };

  const value = (t, key) => (key === 'assignee' ? t.assignee?.id ?? '' : key === 'stage' ? t.status : t[key] ?? '');

  const commit = async (v, move) => {
    const cell = editRef.current;
    editRef.current = null;
    setEditing(null);
    if (cell) {
      const task = tasks.find((t) => t.id === cell.id);
      if (task && String(v ?? '') !== String(value(task, cell.col))) {
        if (cell.col === 'title' && !String(v).trim()) toast(t('table.needsTitle'), 'warn');
        else if (cell.col === 'stage') await patchTask(task.key, { status: v });
        else if (cell.col === 'assignee') await patchTask(task.key, { assignee: v || null });
        else if (cell.col === 'dueDate') await patchTask(task.key, { dueDate: v || null });
        else await patchTask(task.key, { [cell.col]: v });
      }
    }
    if (move) setSel(move);
    focusTable();
  };

  const startEdit = (task, col, initial) => {
    const c = COLS.find((x) => x.key === col);
    if (!c?.edit || task.stage === 'archived') return;
    if (col === 'stage' && CHECKS.includes(task.status)) return openTask(task.key);
    setSel({ id: task.id, col });
    editRef.current = { id: task.id, col };
    setEditing({ id: task.id, col });
    setDraft(initial ?? String(value(task, col)));
  };

  const onKeyDown = (e) => {
    // Keys typed into the cell editor, the filter row or the new-task row
    // bubble up here too; only handle the ones aimed at the table itself.
    if (e.target !== e.currentTarget || editing || !rows.length) return;
    const r = sel ? rowIndex(sel.id) : -1;
    const ci = sel ? COLS.findIndex((c) => c.key === sel.col) : 1;
    const move = (dr, dc) => {
      e.preventDefault();
      // Nothing selected yet: the first key press selects the first row.
      const nr = r === -1 ? 0 : Math.max(0, Math.min(rows.length - 1, r + dr));
      const nc = Math.max(0, Math.min(COLS.length - 1, ci + dc));
      setSel({ id: rows[nr].id, col: COLS[nc].key });
    };
    if (e.key === 'ArrowDown') return move(1, 0);
    if (e.key === 'ArrowUp') return move(-1, 0);
    if (e.key === 'Tab') {
      // At the first or last column, Tab leaves the table like anywhere else on the page.
      const nc = ci + (e.shiftKey ? -1 : 1);
      if (nc < 0 || nc >= COLS.length) return;
      return move(0, e.shiftKey ? -1 : 1);
    }
    if (e.key === 'ArrowRight') return move(0, 1);
    if (e.key === 'ArrowLeft') return move(0, -1);
    const task = r >= 0 ? rows[r] : null;
    if (!task) return;
    if (e.key === 'Enter' || e.key === 'F2') {
      e.preventDefault();
      if (sel.col === 'key' || !COLS[ci].edit) openTask(task.key);
      else startEdit(task, sel.col);
    } else if (e.key === ' ' && sel.col === 'key') {
      e.preventDefault();
      openTask(task.key);
    } else if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'c') {
      e.preventDefault();
      const v = sel.col === 'assignee' ? task.assignee?.name ?? '' : sel.col === 'stage' ? task.stage : String(task[sel.col] ?? '');
      copyText(Array.isArray(v) ? v.join(', ') : v).then(() => toast(t('common.copied')));
    } else if ((e.key === 'Delete' || e.key === 'Backspace') && ['assignee', 'dueDate'].includes(sel.col) && task.stage !== 'archived') {
      e.preventDefault();
      patchTask(task.key, { [sel.col]: null });
    } else if (e.key.length === 1 && !e.metaKey && !e.ctrlKey && !e.altKey && sel.col === 'title') {
      e.preventDefault();
      startEdit(task, 'title', e.key);
    }
  };

  const header = (c) => {
    const on = sort?.key === c.sort;
    return html`<th key=${c.key} class="sortable" onClick=${() => setSort(on ? (sort.dir === 'asc' ? { key: c.sort, dir: 'desc' } : null) : { key: c.sort, dir: 'asc' })}>
      ${t(c.label)}${on ? (sort.dir === 'asc' ? ' ↑' : ' ↓') : ''}
    </th>`;
  };

  const set = (patch) => setFilters((f) => ({ ...f, ...patch }));
  const anyFilter = Object.values(filters).some(Boolean) || (stage && stage !== 'all');
  const editCol = editing ? COLS.find((c) => c.key === editing.col) : null;
  const editTask = editing ? tasks.find((t) => t.id === editing.id) : null;

  useEffect(() => {
    if (editing && !editTask) {
      editRef.current = null;
      setEditing(null);
    }
  }, [editTask]);

  const addRow = async () => {
    const title = newTitle.trim();
    if (!title || !slug) return;
    setNewTitle('');
    const t = await createTask({ project: slug, title, assignee: me.id });
    if (t) openTask(t.key);
  };

  return html`<div class="table-wrap">
    <div class="table-scroll">
      <table class="data" ref=${tableRef} tabindex="0" onKeyDown=${onKeyDown} style="outline:none">
        <thead>
          <tr>${COLS.map(header)}</tr>
          <tr class="filters">
            <th colspan="2"><input class="input" data-search placeholder=${t('table.search')} value=${filters.q} onInput=${(e) => set({ q: e.target.value })} /></th>
            <th>${onStage && html`<${FilterSelect} value=${stage === 'all' ? '' : stage} options=${options.stage} placeholder=${t('table.allStages')} onChange=${(v) => onStage(v || 'all')} />`}</th>
            <th><${FilterSelect} value=${filters.assignee} options=${[{ value: String(me.id), label: t('table.me') }, { value: 'none', label: t('common.unassigned') }, ...options.assignee.filter((o) => o.value !== '' && o.value !== me.id).map((o) => ({ ...o, value: String(o.value) }))]} placeholder=${t('table.anyone')} onChange=${(v) => set({ assignee: v })} /></th>
            <th><${FilterSelect} value=${filters.cli} options=${options.cli} placeholder=${t('table.anyCli')} onChange=${(v) => set({ cli: v })} /></th>
            <th><${FilterSelect} value=${filters.type} options=${typeOptions} placeholder=${t('table.anyType')} onChange=${(v) => set({ type: v })} /></th>
            <th><${FilterSelect} value=${filters.priority} options=${options.priority} placeholder=${t('table.any')} onChange=${(v) => set({ priority: v })} /></th>
            <th><${FilterSelect} value=${filters.skill} options=${skillOptions} placeholder=${t('table.anySkill')} onChange=${(v) => set({ skill: v })} /></th>
            <th colspan="2"></th>
          </tr>
        </thead>
        <tbody>
          ${rows.map(
            (t) => html`<tr key=${t.id} class=${cx(openKey === t.key && 'open')}>
              ${COLS.map((c) => {
                const isSel = sel?.id === t.id && sel?.col === c.key;
                const isEdit = editing?.id === t.id && editing?.col === c.key;
                const inline = isEdit && (c.edit === 'text' || c.edit === 'date');
                return html`<td
                  key=${c.key}
                  class=${cx(c.key === 'key' && 'key', c.key === 'title' && 'title', isSel && 'sel', inline && 'editing')}
                  ref=${isSel ? anchorRef : null}
                  onMouseDown=${() => !isEdit && setSel({ id: t.id, col: c.key })}
                  onDblClick=${() => (c.edit ? startEdit(t, c.key) : openTask(t.key))}
                  onClick=${() => isSel && c.edit === 'select' && !editing && startEdit(t, c.key)}
                >
                  ${inline
                    ? html`<input
                        type=${c.edit === 'date' ? 'date' : 'text'}
                        value=${draft}
                        ref=${(el) => el && document.activeElement !== el && el.focus()}
                        onInput=${(e) => setDraft(e.target.value)}
                        onBlur=${() => editRef.current && commit(draft)}
                        onKeyDown=${(e) => {
                          const r = rowIndex(t.id);
                          if (e.key === 'Enter') {
                            e.preventDefault();
                            commit(draft, rows[r + 1] ? { id: rows[r + 1].id, col: c.key } : null);
                          } else if (e.key === 'Escape') {
                            e.preventDefault();
                            editRef.current = null;
                            setEditing(null);
                            focusTable();
                          } else if (e.key === 'Tab') {
                            e.preventDefault();
                            const ci = COLS.indexOf(c);
                            commit(draft, { id: t.id, col: COLS[Math.min(COLS.length - 1, ci + 1)].key });
                          }
                        }}
                      />`
                    : html`<${Cell} task=${t} col=${c} showProject=${showProject} />`}
                </td>`;
              })}
            </tr>`,
          )}
          ${!rows.length && html`<tr><td colspan=${COLS.length} class="faint center" style="height:90px">${anyFilter ? t('table.noMatch') : t('table.empty')}</td></tr>`}
          ${allowCreate && slug &&
          html`<tr class="new-row">
            <td class="key"><${Icon} name="plus" size=${13} /></td>
            <td colspan=${COLS.length - 1}><input placeholder=${t('table.newRow')} value=${newTitle} onInput=${(e) => setNewTitle(e.target.value)} onKeyDown=${(e) => e.key === 'Enter' && addRow()} /></td>
          </tr>`}
        </tbody>
      </table>
    </div>
    <div class="table-foot">
      <span>${rows.length === tasks.length ? t('count.tasks', { n: tasks.length }) : t('table.some', { shown: rows.length, count: t('count.tasks', { n: tasks.length }) })}</span>
      ${anyFilter && html`<button type="button" class="btn small ghost" onClick=${() => (setFilters({ q: '', assignee: '', cli: '', type: '', priority: '', skill: '' }), onStage?.('all'))}>${t('table.clear')}</button>`}
      <span class="spacer"></span>
      <span>${t('table.help')}</span>
    </div>
    ${editing && editCol?.edit === 'select' && editTask && anchorRef.current &&
    html`<${Popover} anchor=${anchorRef.current} width=${260} onClose=${() => {
      editRef.current = null;
      setEditing(null);
      focusTable();
    }}>
      <${PickerList} options=${selectOptions[editCol.key]} value=${value(editTask, editCol.key)} filterable=${true} onPick=${(v) => commit(v)} onClose=${() => {
        editRef.current = null;
        setEditing(null);
        focusTable();
      }} />
    <//>`}
  </div>`;
}
