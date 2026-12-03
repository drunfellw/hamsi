// Shared building blocks.
import { html, render, useState, useEffect, useLayoutEffect, useRef, useMemo } from '../lib.js';
import { Icon } from '../icons.js';
import { cx, fold, initials, hash } from '../util.js';
import { renderMarkdown } from '../markdown.js';
import { useStore, openTask, go, projectPath, assetUrl, closeModal } from '../store.js';
import { t, modelHint } from '../i18n.js';

export { Icon };

const COLORS = ['var(--orange)', 'var(--pink-text)', 'var(--info)', 'var(--success)', 'var(--violet)', 'var(--warning)'];

/** Render children into document.body (escapes transformed/filtered ancestors). */
export function Portal({ children }) {
  const host = useRef(null);
  if (!host.current) host.current = document.createElement('div');
  useLayoutEffect(() => {
    document.body.appendChild(host.current);
    return () => {
      render(null, host.current);
      host.current.remove();
    };
  }, []);
  useLayoutEffect(() => {
    render(children, host.current);
  });
  return null;
}

export function Avatar({ user, size = '', title }) {
  if (!user) return html`<span class=${cx('avatar ghost', size)} title=${title ?? t('common.unassigned')}>–</span>`;
  return html`<span class=${cx('avatar', size)} style=${{ '--c': COLORS[hash(user.username ?? user.name) % COLORS.length] }} title=${title ?? `${user.name} (@${user.username})`}>${initials(user.name, user.username)}</span>`;
}

const ALL_STAGES = ['todo', 'design', 'in_progress', 'review', 'test', 'deploy', 'done'];
const DEFAULT_STAGES = ['todo', 'in_progress', 'review', 'done'];

/** An archived task shows as Done. */
export const stageLabel = (stage) => (stage === 'archived' || ALL_STAGES.includes(stage) ? t(`stage.${stage === 'archived' ? 'done' : stage}`) : stage);

export function Stage({ stage }) {
  return html`<span class=${cx('stage', stage)}>${stageLabel(stage)}</span>`;
}

/** Little bars, one per stage of this task: how far along it is. */
export function Track({ stage, stages = DEFAULT_STAGES }) {
  const at = stage === 'archived' ? stages.length - 1 : Math.max(0, stages.indexOf(stage));
  return html`<span class=${cx('track', stage)} title=${stageLabel(stage)}>${stages.map((s, i) => html`<i key=${s} class=${i <= at ? 'on' : ''}></i>`)}</span>`;
}

const fileName = (path) => String(path).split('/').pop().replace(/\.md$/i, '');

/** A task type's name: Hamsi's own in the reader's language, a project's own by its label. */
export function typeLabel(id, types = []) {
  if (!id) return '';
  const known = types.find((x) => x.id === id);
  if (known && !known.builtIn) return known.label;
  const key = `type.${id}`;
  const said = t(key);
  return said === key ? (known?.label ?? id) : said;
}

/** A task's type, as a small label. */
export function TypeName({ id, types = [], empty }) {
  if (!id) return html`<span class="faint ellipsis">${empty ?? t('type.none')}</span>`;
  return html`<span class=${cx('type-chip', `type-${id}`)} title=${types.find((x) => x.id === id)?.path ?? ''}>${typeLabel(id, types)}</span>`;
}

/** The type picker's options: none, then the project's types. A design or a lab test says so. */
export function typeChoices(types = []) {
  return [
    { value: '', label: t('type.none'), render: () => html`<span class="faint">${t('type.none')}</span>` },
    ...types.map((x) => ({
      value: x.id,
      label: typeLabel(x.id, types),
      hint: [x.design ? t('type.hintDesign') : '', x.labtest ? t('type.hintLabtest') : ''].filter(Boolean).join(' · ') || undefined,
      render: () => html`<${TypeName} id=${x.id} types=${types} />`,
    })),
  ];
}

/** An agent from the project's agents/ folder, by its path: its title, or its file name when it is gone. */
export function AgentName({ path, agents = [], empty }) {
  if (!path) return html`<span class="faint ellipsis">${empty ?? t('flow.noAgent')}</span>`;
  const agent = agents.find((a) => a.path === path);
  return html`<span class=${cx('agent-chip', !agent && 'gone')} title=${agent ? `${agent.title} · ${path}` : t('flow.agentGone', { path })}>✦ ${agent?.title ?? fileName(path)}</span>`;
}

/** A skill of the project, by name: its title, or its name struck through when it is gone. */
export function SkillName({ name, skills = [], empty }) {
  if (!name) return html`<span class="faint ellipsis">${empty ?? t('skill.none')}</span>`;
  const skill = skills.find((s) => s.name === name);
  // Before the list arrives a skill is not "gone" yet.
  const gone = skills.length > 0 && !skill;
  return html`<span class=${cx('skill-chip', gone && 'gone')} title=${gone ? t('skill.gone', { name }) : skill ? `${skill.description || skill.title} · ${skill.path}` : name}><${Icon} name="bolt" size=${11} />${skill?.title ?? name}</span>`;
}

/** Where a skill was found, as its folder reads: skills/, docs/skills/, .claude/skills/, .agents/skills/. */
const skillFolder = (s) => s.path.split('/').slice(0, -2).join('/') + '/';

/**
 * The skill picker's options: none (the task and its type say how), then the
 * project's skills, under the folder each was found in.
 */
export function skillChoices(skills = [], { none = t('skill.none'), noneHint = t('skill.noneHint') } = {}) {
  const mixed = new Set(skills.map(skillFolder)).size > 1;
  return [
    { value: '', label: none, hint: noneHint, render: () => html`<span class="faint">${none}</span>` },
    ...skills.flatMap((s, i) => [
      ...(mixed && (i === 0 || skillFolder(skills[i - 1]) !== skillFolder(s)) ? [{ section: skillFolder(s) }] : []),
      { value: s.name, label: s.title, hint: s.description || s.path, render: () => html`<${SkillName} name=${s.name} skills=${skills} />` },
    ]),
  ];
}

/** Who checks a stage: an agent, a person, nobody named (the approval rule) or, for Test, no test at all. */
export function Checker({ value, user, empty, agents = [], skills = [] }) {
  if (value === 'agent') return html`<span class="agent-chip" title=${t('flow.sameAgentHint')}>✦ ${t('flow.sameAgent')}</span>`;
  // The agent, following a skill of its own: the skill says who it is.
  if (typeof value === 'string' && value.startsWith('skill:')) return html`<${SkillName} name=${value.slice(6)} skills=${skills} />`;
  if (typeof value === 'string' && value.startsWith('agent:')) return html`<${AgentName} path=${value.slice(6)} agents=${agents} />`;
  if (user) return html`<${Avatar} user=${user} size="sm" /><span class="ellipsis">${user.name}</span>`;
  return html`<span class="faint ellipsis" title=${empty}>${empty}</span>`;
}

/**
 * The pickers that name agents, for one project: the agent that does the work
 * (none, or one of the team's), and reviewer and tester options with the team's
 * agents between "the same agent" and the people. `withNew` adds "New agent…".
 */
export function agentChoices(options, agents = [], { withNew = false, skills = [] } = {}) {
  const chip = (a) => () => html`<span class="agent-chip">✦ ${a.title}</span>`;
  // With both agents/ and profiles/ in the docs, each list starts with its folder's name.
  const mixed = new Set(agents.map((a) => a.group)).size > 1;
  const files = (prefix) =>
    agents.flatMap((a, i) => [
      ...(mixed && (i === 0 || agents[i - 1].group !== a.group) ? [{ section: `${a.group}/` }] : []),
      { value: prefix + a.path, label: a.title, hint: a.description || a.path, render: chip(a) },
    ]);
  // A check can follow a skill of its own: the agent, with that skill (skill:<name>).
  const checks = skills.map((s) => ({
    value: `skill:${s.name}`,
    label: s.title,
    hint: s.description || s.path,
    render: () => html`<${SkillName} name=${s.name} skills=${skills} />`,
  }));
  const people = (list) => list.slice(2);
  const splice = (list) =>
    list.length
      ? [
          list[0],
          list[1],
          ...(checks.length ? [{ section: t('skill.checkSection') }, ...checks] : []),
          ...(agents.length ? [{ section: t('flow.agentSection') }, ...files('agent:')] : []),
          ...(checks.length || agents.length ? [{ section: t('flow.peopleSection') }] : []),
          ...people(list),
        ]
      : list;
  return {
    agent: [
      { value: '', label: t('flow.noAgent'), hint: t('flow.noAgentHint'), render: () => html`<span class="faint">${t('flow.noAgent')}</span>` },
      ...files(''),
      ...(withNew ? [{ value: '__new', label: t('flow.newAgent'), render: () => html`<span style="color:var(--orange)">+ ${t('flow.newAgent')}</span>` }] : []),
    ],
    reviewer: splice(options.reviewer),
    tester: splice(options.tester),
  };
}

export function Prio({ p, long }) {
  if (!p) return null;
  const name = /^P[0-3]$/.test(p) ? t(`priority.${p}`) : p;
  return html`<span class=${cx('prio', p)} title=${name}>${long ? `${p} · ${name}` : p}</span>`;
}

export function ModelChip({ id }) {
  const models = useStore((s) => s.meta?.models ?? []);
  const m = models.find((x) => x.id === id);
  return html`<span class="model" title=${id}>◆ ${m ? m.label : id}</span>`;
}

export const CLI_NAME = { claude: 'Claude', codex: 'Codex' };

/** How hard the model thinks, in the reader's language ("max", "medium"…). */
export const effortLabel = (effort) => (effort ? t(`effort.${effort}`) : '');

/** What a task runs with: the model and its effort ("◆ Opus 5.5 · max"), with Claude or Codex in the title. */
export function RunChip({ cli, model, effort, showCli = false }) {
  const models = useStore((s) => s.meta?.models ?? []);
  const m = models.find((x) => x.id === model);
  const title = [CLI_NAME[cli] ?? cli, model, effort && t('effort.title', { effort })].filter(Boolean).join(' · ');
  return html`<span class="model run-chip" title=${title}>${showCli && cli ? html`<b>${CLI_NAME[cli] ?? cli}</b>` : ''}◆ ${m ? m.label : model}${effort ? html`<span class="effort">${effortLabel(effort)}</span>` : ''}</span>`;
}

/** The model and effort a priority picks for Claude or Codex (Settings → Models): { model, effort }. */
export function pickRun(meta, cli, priority) {
  const table = meta?.byPriority?.[cli] ?? meta?.byPriority?.claude ?? {};
  const row = table[priority] ?? table.P2 ?? {};
  return { model: row.model || meta?.defaultModel || '', effort: row.effort ?? '' };
}

/**
 * The team's agent for a docs folder, or null: one that lists the folder (or its
 * top folder) under `folders:`, else one in agents/ named like the top folder
 * (dq-check/templates → agents/dq-check.md).
 */
export function agentForFolder(agents = [], folder = '') {
  if (!folder) return null;
  const lower = folder.toLowerCase();
  const top = lower.split('/')[0];
  const base = (p) => p.split('/').pop().replace(/\.md$/i, '').toLowerCase();
  return (
    agents.find((a) => (a.folders ?? []).some((f) => f.toLowerCase() === lower)) ??
    agents.find((a) => (a.folders ?? []).some((f) => f.toLowerCase() === top)) ??
    agents.find((a) => a.group === 'agents' && (a.name.toLowerCase() === top || base(a.path) === top)) ??
    null
  );
}

/** A task's docs folder ("dq-check/"), or "none". `known: false`: an older free-text area, or a folder that is gone. */
export const Folder = ({ area, known = true }) => {
  if (!area) return html`<span class="faint">${t('folder.none')}</span>`;
  if (!known) return html`<span class="area faint" title=${t('folder.gone')}>${area}</span>`;
  return html`<span class="area" title=${area}><${Icon} name="folder" size=${12} />${area}/</span>`;
};

/** The docs folder picker: none, then the project's docs folders, a nested one under its parent. */
export function folderChoices(folders = [], current = '') {
  const known = folders.some((f) => f.path === current);
  return [
    { value: '', label: t('folder.none'), hint: t('folder.noneHint'), render: () => html`<span class="faint">${t('folder.none')}</span>` },
    // An older free-text area (or a folder that is gone) stays listed, so it can be seen.
    ...(current && !known ? [{ value: current, label: current, render: () => html`<${Folder} area=${current} known=${false} />` }] : []),
    ...folders.map((f) => ({
      value: f.path,
      label: `${f.path}/`,
      hint: t('count.pages', { n: f.pages }),
      render: () => html`<span class="area" style=${{ marginLeft: `${(f.path.split('/').length - 1) * 14}px` }}><${Icon} name="folder" size=${12} />${f.path.split('/').pop()}/</span>`,
    })),
  ];
}

export function Switch({ on, onChange, title, disabled = false }) {
  return html`<button type="button" class=${cx('switch', on && 'on')} role="switch" aria-checked=${on ? 'true' : 'false'} title=${title} disabled=${disabled} onClick=${(e) => {
    e.stopPropagation();
    onChange(!on);
  }}></button>`;
}

export function Segmented({ value, options, onChange }) {
  return html`<div class="segmented">${options.map((o) => html`<button type="button" key=${o.value} class=${cx(o.value === value && 'on')} onClick=${() => onChange(o.value)}>${o.icon && html`<${Icon} name=${o.icon} size=${13} />`}${o.label}</button>`)}</div>`;
}

export const Spinner = () => html`<span class="spinner"></span>`;

export function Empty({ icon = 'sparkles', title, text, children }) {
  return html`<div class="empty">
    <${Icon} name=${icon} size=${36} stroke=${1.5} />
    ${title && html`<h3>${title}</h3>`}
    ${text && html`<p>${text}</p>`}
    ${children && html`<div class="row wrap" style="justify-content:center;margin-top:8px">${children}</div>`}
  </div>`;
}

export function Callout({ kind = 'info', icon, children }) {
  const name = icon ?? (kind === 'warn' ? 'warning' : kind === 'error' ? 'xCircle' : kind === 'ok' ? 'checkCircle' : 'info');
  return html`<div class=${cx('callout', kind)}><${Icon} name=${name} size=${16} /><div class="grow">${children}</div></div>`;
}

// ------------------------------------------------------------------ popovers

export function Popover({ anchor, onClose, children, width, align = 'start' }) {
  const ref = useRef(null);
  const [pos, setPos] = useState(null);
  useLayoutEffect(() => {
    if (!anchor) return;
    const place = () => {
      const r = anchor.getBoundingClientRect();
      const el = ref.current;
      const h = el?.offsetHeight ?? 200;
      const w = el?.offsetWidth ?? width ?? 220;
      let top = r.bottom + 6;
      if (top + h > window.innerHeight - 8) top = Math.max(8, r.top - h - 6);
      let left = align === 'end' ? r.right - w : r.left;
      left = Math.min(Math.max(8, left), window.innerWidth - w - 8);
      setPos({ top, left });
    };
    place();
    const raf = requestAnimationFrame(place);
    window.addEventListener('resize', place);
    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener('resize', place);
    };
  }, [anchor]);
  useEffect(() => {
    const onDown = (e) => {
      if (ref.current?.contains(e.target) || anchor?.contains(e.target)) return;
      onClose();
    };
    const onKey = (e) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        onClose();
      }
    };
    document.addEventListener('mousedown', onDown, true);
    document.addEventListener('keydown', onKey, true);
    return () => {
      document.removeEventListener('mousedown', onDown, true);
      document.removeEventListener('keydown', onKey, true);
    };
  }, [anchor, onClose]);
  return html`<${Portal}>
    <div class="popover" ref=${ref} style=${{ top: (pos?.top ?? -9999) + 'px', left: (pos?.left ?? -9999) + 'px', width: width ? width + 'px' : undefined }}>${children}</div>
  <//>`;
}

/** options: [{ value, label, hint?, render? }] */
export function PickerList({ options, value, onPick, onClose, filterable = true, multi = false }) {
  const [query, setQuery] = useState('');
  const [hover, setHover] = useState(0);
  const inputRef = useRef(null);
  // { section: 'profiles/' } is a heading between options; a search leaves headings out.
  const shown = useMemo(() => {
    const f = fold(query);
    return f ? options.filter((o) => !o.section && fold(`${o.label} ${o.hint ?? ''} ${o.value}`).includes(f)) : options;
  }, [options, query]);
  const list = useMemo(() => shown.filter((o) => !o.section), [shown]);
  useEffect(() => inputRef.current?.focus(), []);
  useEffect(() => setHover(0), [query]);
  const pick = (o) => {
    onPick(o.value);
    if (!multi) onClose();
  };
  const onKey = (e) => {
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setHover((h) => Math.min(list.length - 1, h + 1));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setHover((h) => Math.max(0, h - 1));
    } else if (e.key === 'Enter') {
      e.preventDefault();
      if (list[hover]) pick(list[hover]);
    } else if (e.key === 'Escape') {
      e.preventDefault();
      onClose();
    }
  };
  const selected = (v) => (multi ? (value ?? []).includes(v) : v === value);
  return html`<div onKeyDown=${onKey}>
    ${filterable
      ? html`<div class="menu-filter"><input ref=${inputRef} class="input" placeholder=${t('common.filter')} value=${query} onInput=${(e) => setQuery(e.target.value)} /></div>`
      : html`<input ref=${inputRef} style="position:absolute;opacity:0;width:0;height:0;pointer-events:none" />`}
    ${shown.map((o) => {
      if (o.section) return html`<div key=${'section:' + o.section} class="menu-title">${o.section}</div>`;
      const i = list.indexOf(o);
      return html`<button type="button" key=${String(o.value)} class=${cx('menu-item', i === hover && 'hover')} onMouseEnter=${() => setHover(i)} onClick=${() => pick(o)}>
        ${o.render ? o.render() : html`<span class="ellipsis">${o.label}</span>`}
        ${o.hint && html`<span class="faint ellipsis" style="margin-left:auto;font-size:12px;max-width:50%">${o.hint}</span>`}
        ${selected(o.value) && html`<${Icon} name="check" size=${14} class="check-mark" />`}
      </button>`;
    })}
    ${!list.length && html`<div class="menu-item faint">${t('common.noMatches')}</div>`}
  </div>`;
}

export function Select({ value, options, onChange, children, filterable, width = 240, title, class: cls, disabled, multi }) {
  const [anchor, setAnchor] = useState(null);
  return html`<button type="button" class=${cx('select-btn', cls)} title=${title} disabled=${disabled} onClick=${(e) => {
    e.stopPropagation();
    setAnchor(anchor ? null : e.currentTarget);
  }}>
    ${children}
    ${!disabled && html`<${Icon} name="chevronDown" size=${12} class="chev" />`}
    ${anchor &&
    html`<${Popover} anchor=${anchor} width=${width} onClose=${() => setAnchor(null)}>
      <${PickerList} options=${options} value=${value} multi=${multi} filterable=${filterable ?? options.length > 7} onPick=${onChange} onClose=${() => setAnchor(null)} />
    <//>`}
  </button>`;
}

export function MenuButton({ items, icon = 'ellipsis', class: cls, title = t('common.more'), align = 'end', children }) {
  const [anchor, setAnchor] = useState(null);
  return html`<button type="button" class=${cx(!children && 'icon-btn', cls)} title=${title} onClick=${(e) => {
    e.stopPropagation();
    setAnchor(anchor ? null : e.currentTarget);
  }}>
    ${children ?? html`<${Icon} name=${icon} size=${16} />`}
    ${anchor &&
    html`<${Popover} anchor=${anchor} align=${align} width=${240} onClose=${() => setAnchor(null)}>
      ${items.filter(Boolean).map((it, i) =>
        it.sep
          ? html`<div key=${'s' + i} class="menu-sep"></div>`
          : it.title
            ? html`<div key=${'t' + i} class="menu-title">${it.title}</div>`
            : html`<button type="button" key=${i} class=${cx('menu-item', it.danger && 'danger')} disabled=${it.disabled} onClick=${(e) => {
                e.stopPropagation();
                setAnchor(null);
                it.onClick();
              }}>${it.icon && html`<${Icon} name=${it.icon} size=${15} />`}<span class="ellipsis">${it.label}</span></button>`,
      )}
    <//>`}
  </button>`;
}

// ------------------------------------------------------------------ modal

/** keep: something was typed, so Esc and clicks outside do not throw it away (Cancel and ✕ still close). */
export function Modal({ title, subtitle, onClose = closeModal, children, footer, size, keep = false }) {
  useEffect(() => {
    const onKey = (e) => {
      if (e.key === 'Escape' && !keep) {
        e.stopPropagation();
        onClose();
      }
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [onClose, keep]);
  return html`<${Portal}>
    <div class="backdrop" onMouseDown=${(e) => !keep && e.target === e.currentTarget && onClose()}>
      <div class=${cx('modal', size)} role="dialog" aria-modal="true">
        <div class="modal-head">
          <div class="grow">
            <h2>${title}</h2>
            ${subtitle && html`<p>${subtitle}</p>`}
          </div>
          <button type="button" class="icon-btn" onClick=${onClose} title=${t('common.close')}><${Icon} name="x" /></button>
        </div>
        <div class="modal-body">${children}</div>
        ${footer && html`<div class="modal-foot">${footer}</div>`}
      </div>
    </div>
  <//>`;
}

export function ConfirmModal({ title, message, confirmLabel, danger, resolve }) {
  const done = (v) => {
    closeModal();
    resolve(v);
  };
  return html`<${Modal}
    title=${title}
    onClose=${() => done(false)}
    footer=${html`<button type="button" class="btn" onClick=${() => done(false)}>${t('common.cancel')}</button>
      <button type="button" class=${cx('btn', danger ? 'pink' : 'light')} onClick=${() => done(true)}>${confirmLabel}</button>`}
  >${message && html`<div class="muted">${message}</div>`}<//>`;
}

// ------------------------------------------------------------------ markdown

export function Markdown({ text, slug, base = '', compact = false, class: cls }) {
  const users = useStore((s) => s.users);
  const prefix = useStore((s) => s.meta?.prefix ?? 'TASK');
  const ref = useRef(null);
  const out = useMemo(() => {
    const handles = new Set(users.map((u) => u.username.toLowerCase()));
    return renderMarkdown(text ?? '', { base, asset: slug ? (p) => assetUrl(slug, p) : null, taskPattern: prefix, handles });
  }, [text, base, slug, users, prefix]);
  const onClick = (e) => {
    const a = e.target.closest('a');
    if (!a) return;
    if (a.dataset.task) {
      e.preventDefault();
      openTask(a.dataset.task);
    } else if (a.dataset.doc !== undefined && slug) {
      e.preventDefault();
      go(projectPath(slug, 'docs', a.dataset.doc));
    } else if (a.dataset.anchor) {
      e.preventDefault();
      ref.current?.querySelector(`#${CSS.escape(a.dataset.anchor)}`)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  };
  return html`<div ref=${ref} class=${cx('md', compact && 'compact', cls)} onClick=${onClick} dangerouslySetInnerHTML=${{ __html: out }}></div>`;
}

export function Toasts() {
  const toasts = useStore((s) => s.toasts);
  return html`<div class="toasts">${toasts.map((t) => html`<div key=${t.id} class=${cx('toast', t.level)}><${Icon} name=${t.level === 'error' ? 'xCircle' : t.level === 'warn' ? 'warning' : 'checkCircle'} size=${16} /><span>${t.message}</span></div>`)}</div>`;
}

// ------------------------------------------------------------------ pickers from meta

export function useOptions() {
  const meta = useStore((s) => s.meta);
  const users = useStore((s) => s.users);
  const me = useStore((s) => s.session?.user);
  const lang = useStore((s) => s.lang);
  return useMemo(() => {
    if (!meta) return { stage: [], priority: [], model: [], cli: [], assignee: [], reviewer: [], tester: [], deploy: [], design: [], ruleLabel: '' };
    const people = users
      .filter((u) => u.active !== false)
      .map((u) => ({ value: u.id, label: u.name, hint: '@' + u.username, render: () => html`<${Avatar} user=${u} size="sm" /><span class="ellipsis">${u.name}${u.id === me?.id ? t('common.you') : ''}</span>` }));
    // The agent that did the work checks it too (plain Claude Code when the task names no agent).
    const agent = { value: 'agent', label: t('flow.sameAgent'), hint: t('flow.sameAgentHint'), render: () => html`<span class="agent-chip">✦ ${t('flow.sameAgent')}</span>` };
    // With nobody named, the approval rule decides who checks: say who that is.
    const ruleLabel = t(`flow.rule.${meta.approval ?? 'assignee_or_admin'}`);
    return {
      ruleLabel,
      reviewer: [{ value: '', label: ruleLabel, render: () => html`<span class="faint">${ruleLabel}</span>` }, agent, ...people],
      tester: [{ value: '', label: t('flow.noTest'), render: () => html`<span class="faint">${t('flow.noTest')}</span>` }, agent, ...people],
      deploy: [
        { value: false, label: t('flow.deployOff') },
        { value: true, label: t('flow.deployOn') },
      ],
      design: [
        { value: false, label: t('flow.designOff') },
        { value: true, label: t('flow.designOn'), hint: t('flow.designHint') },
      ],
      stage: meta.stages.map((s) => ({ value: s.id, label: stageLabel(s.id), render: () => html`<${Stage} stage=${s.id} />` })),
      // Claude Code or Codex: the priority picks the model and effort for it.
      cli: (meta.clis ?? ['claude', 'codex']).map((c) => ({ value: c, label: CLI_NAME[c] ?? c })),
      priority: meta.priorities.map((p) => ({ value: p.id, label: `${p.id} ${t(`priority.${p.id}`)}`, render: () => html`<${Prio} p=${p.id} long=${true} />` })),
      // The hint says which agent runs the model (the same rule as agentOf in agents.js).
      model: meta.models.map((m) => {
        const agent = m.agent === 'codex' || (!m.agent && /^(gpt|o\d|codex)/i.test(m.id)) ? 'Codex' : 'Claude Code';
        return { value: m.id, label: m.label, hint: m.hint ? `${agent} · ${modelHint(m.hint)}` : agent, render: () => html`<span class="model">◆ ${m.label}</span><span class="faint" style="font-size:11.5px;margin-left:6px">${agent}</span>` };
      }),
      assignee: [
        { value: '', label: t('common.unassigned'), render: () => html`<${Avatar} size="sm" /><span>${t('common.unassigned')}</span>` },
        ...users.filter((u) => u.active !== false).map((u) => ({ value: u.id, label: u.name, hint: '@' + u.username, render: () => html`<${Avatar} user=${u} size="sm" /><span class="ellipsis">${u.name}${u.id === me?.id ? t('common.you') : ''}</span>` })),
      ],
    };
  }, [meta, users, me, lang]);
}
