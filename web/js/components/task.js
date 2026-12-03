// The task drawer (details, docs, the Claude Code command, review) and the New Task sheet.
import { html, useState, useEffect, useRef, useMemo } from '../lib.js';
import { Icon, Avatar, Prio, Folder, folderChoices, Select, MenuButton, Modal, Markdown, Spinner, Callout, Segmented, Checker, AgentName, agentChoices, useOptions, Portal, TypeName, typeChoices, SkillName, skillChoices, RunChip, pickRun, CLI_NAME } from './ui.js';
import { Pipeline } from './pipeline.js';
import {
  useStore,
  useLoad,
  closeTask,
  getTask,
  getRun,
  patchTask,
  taskAction,
  deleteTask,
  createTask,
  docsTree,
  openTask,
  closeModal,
  confirmDialog,
  toast,
  go,
  projectPath,
  tasksSaved,
  useAgents,
  useSkills,
  useTypes,
  useFolders,
  designUrl,
  cancelQueue,
  assetUrl,
  addAttachment,
  removeAttachment,
} from '../store.js';
import { cx, copyText, timeAgo, fold } from '../util.js';
import { t, tm, locale } from '../i18n.js';
import { AGENT_NAME, agentOf } from './agents.js';

const CHECKS = ['review', 'test', 'deploy'];

/**
 * The pages a task can pick as documents. The archive and the agents and
 * profiles (picked as the task's agent) are left out; memory notes come apart,
 * for searching.
 */
function flattenDocs(nodes, out = { files: [], memory: [] }, into = 'files') {
  for (const n of nodes ?? []) {
    if (n.type === 'dir') {
      const top = n.path.toLowerCase();
      if (!['archive', 'agents', 'profiles', 'task-types', 'template-design'].includes(top)) flattenDocs(n.children, out, top === 'memory' ? 'memory' : into);
    } else if (!n.asset && n.path !== 'HAMSI.md') out[into].push(n);
  }
  return out;
}

const MAX_DOCS = 12; // the server enforces the same limit

/** `folder`: the task's docs folder. Its pages come first: they are what the task is most likely about. */
export function DocsPicker({ slug, value, onChange, folder = '' }) {
  const { data: tree, loading } = useLoad(() => docsTree(slug), [slug], 'docs');
  const [filter, setFilter] = useState('');
  // Docs picked before the picker opened stay on top. Ticking more does not
  // reorder the list, so the row under the pointer never jumps away.
  const [pinned] = useState(() => new Set(value));
  const { files, memory } = useMemo(() => flattenDocs(tree), [tree]);
  if (loading && !tree) return html`<${Spinner} />`;
  const all = [...files, ...memory];
  // Picked docs that were deleted stay listed, so they can be unticked.
  const missing = value.filter((p) => !all.some((f) => f.path === p));
  if (!files.length && !missing.length && !memory.length) {
    return html`<${Callout}>${tm('docsPick.none', { docs: html`<a href=${'#' + projectPath(slug, 'docs')}>${t('tab.docs')}</a>` })}<//>`;
  }
  const chosen = new Set(value);
  const full = value.length >= MAX_DOCS;
  // Memory notes (one per task) show when picked or searched for; the list stays short.
  const shown = (filter ? all : [...files, ...memory.filter((f) => chosen.has(f.path))]).filter((f) => !filter || fold(f.path).includes(fold(filter)));
  const inFolder = (f) => Boolean(folder) && f.path.startsWith(`${folder}/`);
  // In the folder: its own pages (summary, details…) before the ones in its subfolders.
  const depth = (f) => f.path.split('/').length;
  const ownFirst = shown.filter((f) => !pinned.has(f.path) && inFolder(f)).sort((a, b) => depth(a) - depth(b));
  const sorted = [...shown.filter((f) => pinned.has(f.path)), ...ownFirst, ...shown.filter((f) => !pinned.has(f.path) && !inFolder(f))];
  const totalKb = all.filter((f) => chosen.has(f.path)).reduce((n, f) => n + f.size, 0) / 1024;
  const toggle = (p) => onChange(chosen.has(p) ? value.filter((x) => x !== p) : [...value, p]);
  return html`<div class="col" style="gap:8px">
    ${(files.length > 8 || memory.length > 0) && html`<input class="input" placeholder=${memory.length ? t('docsPick.filterMemory') : t('docsPick.filter')} value=${filter} onInput=${(e) => setFilter(e.target.value)} />`}
    <div class="doc-pick">
      ${missing.map(
        (p) => html`<label key=${'missing:' + p} title=${t('docsPick.gone')}>
          <input type="checkbox" checked=${true} onChange=${() => toggle(p)} />
          <span class="mono ellipsis" style="font-size:13px;text-decoration:line-through">${p}</span>
          <span class="chip solid-pink">${t('docsPick.missing')}</span>
        </label>`,
      )}
      ${sorted.map(
        (f) => html`<label key=${f.path} class=${cx(full && !chosen.has(f.path) && 'disabled')}>
          <input type="checkbox" checked=${chosen.has(f.path)} disabled=${full && !chosen.has(f.path)} onChange=${() => toggle(f.path)} />
          <span class="mono ellipsis" style="font-size:13px">${f.path}</span>
          <span class="size">${f.size < 1024 ? `${f.size} B` : `${(f.size / 1024).toFixed(1)} KB`}</span>
        </label>`,
      )}
    </div>
    ${value.length > 0 && html`<span class="faint" style="font-size:12.5px">${t('docsPick.selected', { count: t('count.documents', { n: value.length }), kb: totalKb.toLocaleString(locale(), { minimumFractionDigits: 1, maximumFractionDigits: 1 }) })}${full ? ` ${t('docsPick.limit', { n: MAX_DOCS })}` : ''}</span>`}
  </div>`;
}

function TitleEditor({ task }) {
  const [value, setValue] = useState(task.title);
  const ref = useRef(null);
  useEffect(() => setValue(task.title), [task.key, task.title]);
  useEffect(() => {
    const el = ref.current;
    if (el) {
      el.style.height = 'auto';
      el.style.height = el.scrollHeight + 'px';
    }
  }, [value]);
  const commit = () => {
    const v = value.replace(/\s+/g, ' ').trim();
    if (v && v !== task.title) patchTask(task.key, { title: v });
    else setValue(task.title);
  };
  return html`<textarea ref=${ref} class="title-input" rows="1" value=${value} disabled=${task.stage === 'archived'} onInput=${(e) => setValue(e.target.value)} onBlur=${commit}
    onKeyDown=${(e) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        e.target.blur();
      }
      if (e.key === 'Escape') {
        setValue(task.title);
        e.target.blur();
      }
    }}></textarea>`;
}

/** A text area that saves on blur. */
function AutoSave({ value, onSave, placeholder, rows = 4, mono = false, disabled }) {
  const [draft, setDraft] = useState(value);
  useEffect(() => setDraft(value), [value]);
  return html`<textarea class=${cx('textarea', mono && 'mono')} rows=${rows} placeholder=${placeholder} value=${draft} disabled=${disabled}
    onInput=${(e) => setDraft(e.target.value)} onBlur=${() => draft !== value && onSave(draft)}></textarea>`;
}

function defaultShell(user) {
  if (user?.shell === 'bash' || user?.shell === 'powershell') return user.shell;
  return /Win/.test(navigator.platform) ? 'powershell' : 'bash';
}

const pick = (run, tab, shell) => (tab === 'prompt' ? run.prompt : tab === 'hamsi' ? run.commands.slash : shell === 'bash' ? run.commands.bash : run.commands.powershell);
// A code folder on disk, as opposed to a git address.
const isFolder = (repo) => /^([A-Za-z]:[\\/]|\\\\|\/|~)/.test(repo ?? '');

function RunPanel({ task }) {
  const { data: run } = useLoad(() => getRun(task.key), [task.key, task.updatedAt], 'tasks');
  if (!run) return html`<div class="start-card"><${Spinner} /></div>`;
  // Deploy and Done have nothing to run.
  if (!run.stage) return null;
  return run.kit ? html`<${KitRun} task=${task} run=${run} />` : html`<${StartCard} task=${task} run=${run} />`;
}

/**
 * One button starts the step: the command for this computer's terminal. The
 * agent sends its report back to Hamsi by itself (the command carries a key
 * for this task), and the task moves on. The prompt alone, the whole command
 * and /hamsi are one click away.
 */
function StartCard({ task, run }) {
  const user = useStore((s) => s.session.user);
  const shell = defaultShell(user);
  const check = run.stage === 'review' || run.stage === 'test';
  const name = AGENT_NAME[run.agent] ?? AGENT_NAME.claude;
  const copy = async (mode) => {
    // An edit made just before (saved on blur) must be in the prompt: wait for it, then fetch it fresh.
    await tasksSaved();
    const fresh = await getRun(task.key).catch(() => run);
    if (!(await copyText(pick(fresh, mode, shell)))) return toast(t('common.copyFailed'), 'warn');
    if (task.status === 'todo') await taskAction(task.key, 'start', {});
    toast(mode === 'prompt' ? t('run.copiedPrompt', { agent: name }) : t('run.copiedCommand'));
  };
  const repo = task.project.repo;
  const where = repo ? tm(isFolder(repo) ? 'run.whereFolder' : 'run.whereRepo', { repo }) : '';
  // What happens once the agent is done: it sends the report itself, or a person pastes it.
  const after = check && !run.decides ? t('run.stepAdvise') : !run.reports ? t('start.manual') : check ? t('start.reportsCheck', { agent: name }) : run.stage === 'design' ? t('start.reportsDesign', { agent: name }) : t('start.reports', { agent: name });
  return html`<div class="start-card">
    <div class="row wrap" style="gap:8px">
      <button type="button" class="btn orange" onClick=${() => copy('command')}><${Icon} name="copy" size=${14} />${task.status === 'todo' ? t('run.copyStart') : t('start.copyCommand')}</button>
      <button type="button" class="btn ghost small" title=${t('start.copyPromptHint', { agent: name })} onClick=${() => copy('prompt')}>${t('start.copyPrompt')}</button>
      <span class="spacer"></span>
      ${run.skill && html`<span class="skill-chip" title=${run.skill.path}><${Icon} name="bolt" size=${11} />${run.skill.title}</span>`}
      <${RunChip} cli=${run.agent} model=${run.model} effort=${run.effort} />
    </div>
    <ol class="start-steps">
      <li>${tm(shell === 'powershell' ? 'start.powershell' : 'start.terminal', { where })}</li>
      <li class=${cx(run.reports && 'auto')}>${run.reports && html`<${Icon} name="bolt" size=${12} />`}${after}</li>
    </ol>
    ${run.size.trimmed.length > 0 && html`<${Callout} kind="warn">${tm('run.trimmed', { files: run.size.trimmed.join(', ') })}<//>`}
    ${run.size.missing.length > 0 && html`<${Callout} kind="warn">${tm('run.missing', { files: run.size.missing.join(', ') })}<//>`}
    <details class="help">
      <summary>${t('start.more')}</summary>
      <div style="margin-top:12px"><${ClassicRun} task=${task} run=${run} embedded /></div>
    </details>
  </div>`;
}

/**
 * The project has Hamsi's kit in its code folder: a few words start any Claude
 * Code session (the app, a terminal, an IDE), and the runner can take the steps
 * on this person's computer. The whole prompt stays one click away.
 */
function KitRun({ task, run }) {
  const [busy, setBusy] = useState(false);
  const online = run.runners.length > 0;
  const queued = task.runRequested;
  const copy = async (text, done) => {
    await tasksSaved();
    if (!(await copyText(text))) return toast(t('common.copyFailed'), 'warn');
    toast(done);
  };
  const queue = async () => {
    setBusy(true);
    await taskAction(task.key, 'queue', {}, t('run.queuedToast', { host: run.runners[0]?.host ?? '' }));
    setBusy(false);
  };
  const owner = task.assignee?.name ?? t('next.theAssignee');
  return html`<div class="col" style="gap:12px">
    ${run.paused && html`<${Callout} kind="warn">${t('run.paused')}<//>`}
    <div class="kit-box">
      <div class="kit-line">
        <span class="mono">${run.kit.boot}</span>
        <button type="button" class="btn orange small" onClick=${() => copy(run.kit.boot, t('run.bootCopied'))}><${Icon} name="copy" size=${13} />${t('common.copy')}</button>
      </div>
      <div class="faint" style="font-size:13px">${run.canRun ? t('run.bootHint') : t('run.bootOther', { name: owner })}</div>
    </div>
    ${run.canRun &&
    html`<div class="row wrap" style="gap:8px">
      ${queued
        ? html`<span class="chip">${t('run.queued')}</span><button type="button" class="btn small ghost" onClick=${() => cancelQueue(task.key)}>${t('common.cancel')}</button>`
        : html`<button type="button" class="btn small" disabled=${!online || busy || run.paused} title=${online ? '' : t('run.noRunner')} onClick=${queue}><${Icon} name="bolt" size=${13} />${t('run.onMyComputer')}</button>`}
      <span class="faint" style="font-size:12.5px">${online ? t('run.runnerOn', { host: run.runners.map((r) => r.host).join(', ') }) : tm('run.runnerOff', { cmd: html`<code>${run.kit.watch}</code>` })}</span>
    </div>`}
    <details class="help">
      <summary>${t('run.inTerminal')}</summary>
      <div class="kit-line" style="margin-top:10px">
        <span class="mono">${run.kit.run}</span>
        <button type="button" class="btn small" onClick=${() => copy(run.kit.run, t('run.copiedCommand'))}><${Icon} name="copy" size=${13} />${t('common.copy')}</button>
      </div>
      <div class="faint" style="font-size:12.5px;margin-top:6px">${t('run.inTerminalHint')}</div>
    </details>
    <details class="help">
      <summary>${t('run.fullPrompt')}</summary>
      <div style="margin-top:12px"><${ClassicRun} task=${task} run=${run} /></div>
    </details>
  </div>`;
}

/**
 * The whole command for either shell, the prompt alone, or /hamsi. `embedded`: inside the start card,
 * which already says what the prompt left out and where to paste the command.
 */
function ClassicRun({ task, run, embedded = false }) {
  const user = useStore((s) => s.session.user);
  const [tab, setTab] = useState('command');
  const [shell, setShell] = useState(defaultShell(user));
  // In a check the agent either decides it (its report moves the task) or helps the person who decides.
  const check = run.stage === 'review' || run.stage === 'test';
  const advise = check && !run.decides;
  // The model decides the agent. /hamsi exists only in Claude Code.
  const codex = run.agent === 'codex';
  const name = AGENT_NAME[run.agent] ?? AGENT_NAME.claude;
  const mode = codex && tab === 'hamsi' ? 'command' : tab;
  const text = pick(run, mode, shell);
  const size = mode === 'hamsi' ? run.connectedSize : run.size;
  const ratio = Math.min(1, size.chars / size.budget);
  const copy = async () => {
    // An edit made just before (saved on blur) must be in the prompt: wait for it, then fetch it fresh.
    await tasksSaved();
    const fresh = await getRun(task.key).catch(() => run);
    if (!(await copyText(pick(fresh, mode, shell)))) return toast(t('common.copyFailed'), 'warn');
    if (task.status === 'todo') await taskAction(task.key, 'start', {});
    toast(mode === 'prompt' ? t('run.copiedPrompt', { agent: name }) : mode === 'hamsi' ? t('run.copiedHamsi') : t('run.copiedCommand'));
  };
  const repo = task.project.repo;
  const where = repo ? tm(isFolder(repo) ? 'run.whereFolder' : 'run.whereRepo', { repo }) : '';
  return html`<div class="col" style="gap:12px">
    <div class="row wrap">
      <${Segmented}
        value=${mode}
        onChange=${setTab}
        options=${[
          { value: 'command', label: t('run.command'), icon: 'terminal' },
          { value: 'prompt', label: t('run.prompt'), icon: 'doc' },
          ...(codex ? [] : [{ value: 'hamsi', label: '/hamsi', icon: 'bolt' }]),
        ]}
      />
      <span class="spacer"></span>
      ${mode === 'command' && html`<${Segmented} value=${shell} onChange=${setShell} options=${[{ value: 'powershell', label: 'PowerShell' }, { value: 'bash', label: 'bash' }]} />`}
    </div>
    <div class="terminal">
      <div class="terminal-bar">
        <span class="lights"><i></i><i></i><i></i></span>
        <span class="mono faint" style="font-size:12px">${mode === 'command' ? (shell === 'bash' ? 'macOS · Linux · Git Bash' : 'Windows PowerShell') : mode === 'prompt' ? t('run.forPrompt', { agent: name }) : t('run.forHamsi')}</span>
        <span class="spacer"></span>
        ${run.skill && html`<span class="skill-chip" title=${run.skill.path}><${Icon} name="bolt" size=${11} />${run.skill.title}</span>`}
        ${run.agentFile && html`<span class="agent-chip" title=${run.agentFile.path}>✦ ${run.agentFile.title}</span>`}
        <${RunChip} cli=${run.agent} model=${run.model} effort=${run.effort} />
      </div>
      <pre>${text}</pre>
      <div class="terminal-foot">
        <button type="button" class="btn orange" onClick=${copy}><${Icon} name="copy" size=${14} />${task.status === 'todo' ? t('run.copyStart') : t('common.copy')}</button>
        <div class=${cx('meter', ratio > 1 || size.over ? 'over' : ratio > 0.75 && 'warn')}>
          <div class="bar"><span style=${{ width: `${Math.max(4, ratio * 100)}%` }}></span></div>
          <small title=${t('run.sizeTitle', { tokens: size.tokens.toLocaleString(locale()), chars: size.chars.toLocaleString(locale()), budget: size.budget.toLocaleString(locale()) })}>${t('run.size', { pct: Math.round((size.chars / size.budget) * 100) })}</small>
        </div>
      </div>
    </div>
    ${!embedded && size.trimmed.length > 0 && html`<${Callout} kind="warn">${tm('run.trimmed', { files: size.trimmed.join(', ') })}<//>`}
    ${!embedded && size.missing.length > 0 && html`<${Callout} kind="warn">${tm('run.missing', { files: size.missing.join(', ') })}<//>`}
    ${mode === 'prompt' && html`<div class="faint" style="font-size:13px">${tm(codex ? 'run.modelTipPick' : 'run.modelTip', { agent: name, model: run.model })}</div>`}
    ${mode === 'hamsi' &&
    html`<div class="steps three">
      <div>${tm('run.hamsiSetup', { profile: html`<a href="#/me">${t('run.profileLink')}</a>` })}</div>
      <div>${tm('run.hamsiType', { key: task.key })}</div>
      <div>${advise ? t('run.hamsiAdvise') : check ? t('run.hamsiVerdict') : t('run.hamsiReport')}</div>
    </div>`}
    ${mode === 'command' &&
    !embedded &&
    html`<div class="faint" style="font-size:13px">${tm(shell === 'powershell' ? 'start.powershell' : 'start.terminal', { where })}</div>`}
  </div>`;
}

// A pasted report survives closing the panel until it is submitted (this browser only).
const draftKey = (key) => `hamsi.report.${key}`;
const readDraft = (key) => {
  try {
    return localStorage.getItem(draftKey(key));
  } catch {
    return null;
  }
};
const writeDraft = (key, text) => {
  try {
    if (text.trim()) localStorage.setItem(draftKey(key), text);
    else localStorage.removeItem(draftKey(key));
  } catch {
    /* private window: no draft */
  }
};

/** Who approves under the approval rule, in words. */
function ruleStep(task, user, rule) {
  if (rule === 'anyone') return t('next.anyone');
  if (rule === 'admin') return t('next.admin');
  if (task.assignee?.id === user.id) return t('next.you');
  return t('next.assignee', { name: task.assignee?.name ?? t('next.theAssignee') });
}

/** Who reviews the work once it is submitted (or, in Design, who approves the design). */
function nextStep(task, user, rule) {
  if (task.status === 'design' || (task.status === 'todo' && task.design && !task.designApprovedAt)) {
    const owner = task.reviewerUser && typeof task.reviewer === 'number' ? task.reviewerUser : null;
    if (owner) return owner.id === user.id ? t('next.designYou') : t('next.designPerson', { name: owner.name });
    return t('next.designRule');
  }
  // The agent reviews: the one that did the work, one with a skill of its own, or another agent.
  if (typeof task.reviewer === 'string') return t('next.agent');
  if (task.reviewerUser) return task.reviewerUser.id === user.id ? t('next.you') : t('next.person', { name: task.reviewerUser.name });
  return ruleStep(task, user, rule);
}

function useBusy() {
  const [busy, setBusy] = useState(false);
  const run = async (fn) => {
    setBusy(true);
    const ok = await fn();
    setBusy(false);
    return ok;
  };
  return [busy, run];
}

const Note = ({ title, text, slug }) =>
  html`<div class="card pad"><div class="eyebrow faint" style="margin-bottom:8px">${title}</div>${text ? html`<${Markdown} text=${text} slug=${slug} compact=${true} />` : html`<span class="faint">${t('review.noReport')}</span>`}</div>`;

/** Done (and archived): who finished it, the record, and reopening. */
function DonePanel({ task, detail }) {
  const reopen = async () => {
    const ok = await confirmDialog({ title: t('review.reopenTitle', { key: task.key }), message: t('review.reopenMessage'), confirmLabel: t('review.reopen') });
    if (ok) taskAction(task.key, 'reopen', {}, t('review.reopened', { key: task.key }));
  };
  const record = task.archivePath && html`<a href=${'#' + projectPath(task.project.slug, 'docs', task.archivePath)}><span class="mono">${task.archivePath}</span></a>`;
  return html`<div class="col">
    <${Callout} kind="ok">${task.approvedBy ? t('review.approvedBy', { name: task.approvedBy.name, ago: timeAgo(task.approvedAt) }) : t('review.approved', { ago: timeAgo(task.approvedAt) })}${record ? html` ${tm('review.archivedTo', { path: record })}` : ''}<//>
    ${task.hasDesign && html`<div class="row"><a class="btn small ghost" href=${designUrl(task.key)} target="_blank" rel="noopener"><${Icon} name="eye" size=${13} />${t('design.open')}</a></div>`}
    ${task.report && html`<${Note} title=${t('review.report')} text=${task.report} slug=${task.project.slug} />`}
    ${task.labTest && html`<${Note} title=${t('labTest.title')} text=${task.labTest} slug=${task.project.slug} />`}
    ${task.reviewNote && html`<${Note} title=${t('check.noteReview')} text=${task.reviewNote} slug=${task.project.slug} />`}
    ${task.testNote && html`<${Note} title=${t('check.noteTest')} text=${task.testNote} slug=${task.project.slug} />`}
    ${task.deployNote && html`<${Note} title=${t('check.noteDeploy')} text=${task.deployNote} slug=${task.project.slug} />`}
    ${detail.canApprove && html`<div class="row"><button type="button" class="btn small" onClick=${reopen}><${Icon} name="undo" size=${13} />${t('review.reopen')}</button></div>`}
  </div>`;
}

/**
 * To Do, In Progress, or a design being made: the command that starts the
 * agent (it sends its report back by itself), the feedback from the last
 * check, and, folded away, the report box for a report pasted by hand.
 */
function WorkPanel({ task }) {
  const user = useStore((s) => s.session.user);
  const rule = useStore((s) => s.meta?.approval);
  const [report, setReport] = useState(() => task.report || readDraft(task.key) || '');
  const [busy, run] = useBusy();
  useEffect(() => setReport(task.report || readDraft(task.key) || ''), [task.key, task.status]);
  // The design comes first: in Design, or still in To Do with a design to make.
  const designing = task.status === 'design' || (task.status === 'todo' && task.design && !task.designApprovedAt);
  return html`<div class="col" style="gap:12px">
    ${task.turn?.reason === 'rounds' &&
    html`<${Callout} kind="warn"><span class="row wrap" style="gap:8px">${t('work.rounds', { n: task.agentRounds })}
      <button type="button" class="btn small" onClick=${() => taskAction(task.key, 'continue', {}, t('work.continued'))}>${t('work.continue')}</button></span><//>`}
    ${designing && html`<${Callout} icon="sparkles">${tm('design.making', { path: html`<span class="mono">template-design/${task.key}.html</span>` })}<//>`}
    ${!designing && task.designApprovedAt &&
    html`<${Callout} kind="ok">${t('design.approvedBy', { name: task.designApprovedBy?.name ?? '?', ago: timeAgo(task.designApprovedAt) })} <a href=${designUrl(task.key)} target="_blank" rel="noopener">${t('design.open')}</a><//>`}
    ${task.feedback && html`<${Callout} kind="warn">${tm('review.changesRequested', { note: task.feedback })}<//>`}
    <${RunPanel} task=${task} />
    <details class="help" open=${Boolean(readDraft(task.key))}>
      <summary>${designing ? t('work.pasteDesign') : t('work.pasteYourself')}</summary>
      <div class="col" style="gap:10px;margin-top:10px">
        <textarea class="textarea" rows="6" placeholder=${t('review.reportPlaceholder')} value=${report}
          onInput=${(e) => {
            setReport(e.target.value);
            writeDraft(task.key, e.target.value);
          }}></textarea>
        <div class="row wrap">
          <button type="button" class="btn light" disabled=${busy}
            onClick=${async () => (await run(() => taskAction(task.key, 'submit', { report }, designing ? t('design.sentToast', { key: task.key }) : t('review.readyToast', { key: task.key })))) && writeDraft(task.key, '')}><${Icon} name="send" size=${14} />${designing ? t('design.submit') : t('review.submit')}</button>
          <span class="faint" style="font-size:13px">${nextStep(task, user, rule)}</span>
        </div>
      </div>
    </details>
  </div>`;
}

/**
 * Review, Test or Deploy. The agent's check: run it, paste its report (its
 * verdict decides). A person's check: tick the criteria, approve or send back.
 * Deploy is always a person's, and so is the step that finishes the task.
 */
function CheckPanel({ task, detail, agents, skills }) {
  const user = useStore((s) => s.session.user);
  const rule = useStore((s) => s.meta?.approval);
  const [note, setNote] = useState('');
  const [paste, setPaste] = useState('');
  const [checks, setChecks] = useState([]);
  const [busy, run] = useBusy();
  useEffect(() => {
    setNote('');
    setPaste('');
    setChecks([]);
  }, [task.key, task.status]);
  const stage = task.status;
  const slug = task.project.slug;
  const finishes = task.next === 'done';
  const byAgent = task.checkBy === 'agent';
  const waitingForAgent = byAgent && !task.agentPassed;
  const owner = stage === 'test' ? task.testerUser : task.reviewerUser;
  const agentName = AGENT_NAME[task.cli] ?? AGENT_NAME.claude;
  const who = byAgent ? t('check.byAgent') : task.checkBy === 'person' && owner ? (owner.id === user.id ? t('next.you') : t('check.byPerson', { name: owner.name })) : ruleStep(task, user, rule);

  // What was said before this check: the work report (and a bug fix's lab test), then the review, then the test.
  const before = html`
    <${Note} title=${task.submittedAt ? t('review.reportSubmitted', { ago: timeAgo(task.submittedAt) }) : t('review.report')} text=${task.report} slug=${slug} />
    ${task.labTest && html`<${Note} title=${t('labTest.title')} text=${task.labTest} slug=${slug} />`}
    ${task.hasDesign && html`<div class="row"><a class="btn small ghost" href=${designUrl(task.key)} target="_blank" rel="noopener"><${Icon} name="eye" size=${13} />${t('design.open')}</a></div>`}
    ${stage !== 'review' && task.reviewNote && html`<${Note} title=${t('check.noteReview')} text=${task.reviewNote} slug=${slug} />`}
    ${stage === 'deploy' && task.testNote && html`<${Note} title=${t('check.noteTest')} text=${task.testNote} slug=${slug} />`}
  `;

  if (waitingForAgent) {
    const send = () => run(async () => (await taskAction(task.key, 'agent-report', { report: paste, stage }, t('check.sentToast'))) && setPaste(''));
    return html`<div class="col" style="gap:14px">
      ${before}
      <${Callout} icon="sparkles"><span class="row wrap" style="gap:6px">${t('check.byAgent')} <${Checker} value=${stage === 'test' ? task.tester : task.reviewer} agents=${agents} skills=${skills} /> ${detail.canRunAgent ? '' : t('check.agentWho')}</span><//>
      ${detail.canRunAgent &&
      html`<${RunPanel} task=${task} />
        <details class="help">
          <summary>${t('work.pasteYourself')}</summary>
          <div class="col" style="gap:10px;margin-top:10px">
            <textarea class="textarea mono" rows="5" placeholder=${t('check.agentPaste')} value=${paste} onInput=${(e) => setPaste(e.target.value)}></textarea>
            <div class="row"><button type="button" class="btn light" disabled=${busy || !paste.trim()} onClick=${send}><${Icon} name="send" size=${14} />${t('check.agentSend')}</button></div>
          </div>
        </details>`}
    </div>`;
  }

  const allChecked = !task.acceptance.length || checks.length === task.acceptance.length;
  const done = (d) => (finishes ? t(stage === 'deploy' ? 'check.deployedToast' : 'review.approvedToast', { key: task.key }) : t('check.movedToast', { key: task.key, stage: t(`stage.${d?.task?.status ?? task.next}`) }));
  // The stage this page shows goes along: if the task moved on meanwhile, Hamsi asks to look again.
  const approve = () => run(() => taskAction(task.key, 'approve', stage === 'deploy' ? { note, stage } : { note, checks, stage }, done));
  const sendBack = () => run(() => taskAction(task.key, 'changes', { note, stage }, t('review.sentBack', { key: task.key })));
  const mine = owner && owner.id === user.id && task.checkBy === 'person';
  return html`<div class="col" style="gap:14px">
    ${before}
    ${byAgent && task.agentPassed && html`<${Note} title=${t('check.agentPassed')} text=${stage === 'test' ? task.testNote : task.reviewNote} slug=${slug} />`}
    ${mine &&
    stage !== 'deploy' &&
    html`<details class="help">
      <summary>${t('check.help', { agent: agentName })}</summary>
      <div style="margin-top:12px"><${RunPanel} task=${task} /></div>
    </details>`}
    ${stage !== 'deploy' &&
    task.acceptance.length > 0 &&
    html`<div class="col" style="gap:6px">
      <span class="label">${t('review.check')}</span>
      ${task.acceptance.map(
        (a, i) => html`<label key=${i} class="check"><input type="checkbox" checked=${checks.includes(i)} onChange=${(e) => {
          const on = e.target.checked;
          setChecks((c) => (on ? [...c.filter((x) => x !== i), i] : c.filter((x) => x !== i)));
        }} />${a}</label>`,
      )}
    </div>`}
    <textarea class="textarea" rows="3" placeholder=${stage === 'deploy' ? t('check.deployNote') : t('review.note')} value=${note} onInput=${(e) => setNote(e.target.value)}></textarea>
    <div class="row wrap">
      <button type="button" class="btn green" disabled=${busy || !detail.canApprove} title=${detail.canApprove ? (allChecked ? '' : t('review.tickAll')) : who}
        onClick=${approve}><${Icon} name="check" size=${14} />${stage === 'deploy' ? t('check.deployed') : task.acceptance.length ? t('review.approveChecked', { checked: checks.length, total: task.acceptance.length }) : t('review.approve')}</button>
      <button type="button" class="btn" disabled=${busy || !note.trim()} title=${note.trim() ? '' : t('review.writeFirst')} onClick=${sendBack}><${Icon} name="undo" size=${14} />${t('check.sendBack')}</button>
      <span class="faint" style="font-size:13px">${detail.canApprove ? (finishes ? t('check.finishes') : t('check.next', { stage: t(`stage.${task.next}`) })) : who}</span>
    </div>
  </div>`;
}

/**
 * Design, once the agent sent it: the page itself (in a sandbox), the
 * designer's notes, and a person's decision. An agent never approves a design.
 */
function DesignPanel({ task, detail }) {
  const user = useStore((s) => s.session.user);
  const rule = useStore((s) => s.meta?.approval);
  const [note, setNote] = useState('');
  const [busy, run] = useBusy();
  useEffect(() => setNote(''), [task.key, task.status, task.designReady]);
  const url = designUrl(task.key);
  const owner = task.reviewerUser && typeof task.reviewer === 'number' ? task.reviewerUser : null;
  const who = owner ? (owner.id === user.id ? t('next.you') : t('check.byPerson', { name: owner.name })) : ruleStep(task, user, rule);
  const approve = () => run(() => taskAction(task.key, 'approve', { note, stage: 'design' }, t('design.approvedToast', { key: task.key })));
  const sendBack = () => run(() => taskAction(task.key, 'changes', { note, stage: 'design' }, t('review.sentBack', { key: task.key })));
  // Hamsi serves the design with "Content-Security-Policy: sandbox", so the page runs apart
  // from Hamsi (no cookies, no API), framed here or opened on its own.
  return html`<div class="col" style="gap:14px">
    <div class="design-frame">
      <iframe src=${`${url}?v=${encodeURIComponent(task.updatedAt)}`} title=${t('design.preview')} loading="lazy" referrerpolicy="no-referrer"></iframe>
    </div>
    <div class="row wrap">
      <a class="btn small ghost" href=${url} target="_blank" rel="noopener"><${Icon} name="eye" size=${13} />${t('design.openTab')}</a>
      <span class="faint mono" style="font-size:12px">template-design/${task.key}.html</span>
    </div>
    ${task.designNote && html`<${Note} title=${t('design.notes')} text=${task.designNote} slug=${task.project.slug} />`}
    <textarea class="textarea" rows="3" placeholder=${t('design.notePlaceholder')} value=${note} onInput=${(e) => setNote(e.target.value)}></textarea>
    <div class="row wrap">
      <button type="button" class="btn green" disabled=${busy || !detail.canApprove} title=${detail.canApprove ? '' : who} onClick=${approve}><${Icon} name="check" size=${14} />${t('design.approve')}</button>
      <button type="button" class="btn" disabled=${busy || !note.trim()} title=${note.trim() ? '' : t('review.writeFirst')} onClick=${sendBack}><${Icon} name="undo" size=${14} />${t('check.sendBack')}</button>
      <span class="faint" style="font-size:13px">${detail.canApprove ? t('design.approveHint') : who}</span>
    </div>
  </div>`;
}

function StagePanel({ task, detail, agents, skills }) {
  if (task.stage === 'archived' || task.status === 'done') return html`<${DonePanel} task=${task} detail=${detail} />`;
  if (CHECKS.includes(task.status)) return html`<${CheckPanel} task=${task} detail=${detail} agents=${agents} skills=${skills} />`;
  if (task.status === 'design' && task.designReady) return html`<${DesignPanel} task=${task} detail=${detail} />`;
  return html`<${WorkPanel} task=${task} />`;
}

/**
 * Images a person adds to a task (a sample design, a screenshot): kept in the
 * project's docs folder at attachments/<KEY>/, and named in the brief.
 * Pick files, drop them here or paste one.
 */
function Attachments({ task, items, archived }) {
  const [busy, setBusy] = useState(false);
  const input = useRef(null);
  const add = async (files) => {
    const images = files.filter((f) => /^image\//.test(f.type));
    if (!images.length || archived) return;
    setBusy(true);
    for (const f of images) await addAttachment(task.key, f);
    setBusy(false);
    if (input.current) input.current.value = '';
  };
  const onDrop = (e) => {
    e.preventDefault();
    add([...(e.dataTransfer?.files ?? [])]);
  };
  const onPaste = (e) => {
    const files = [...(e.clipboardData?.files ?? [])];
    if (files.length) {
      e.preventDefault();
      add(files);
    }
  };
  if (archived && !items.length) return html`<span class="faint" style="font-size:13px">${t('attach.none')}</span>`;
  return html`<div class="attach col" style="gap:10px" onDragOver=${(e) => e.preventDefault()} onDrop=${onDrop} onPaste=${onPaste}>
    ${items.length > 0 &&
    html`<div class="attach-grid">
      ${items.map(
        (a) => html`<figure key=${a.name} class="attach-item">
          <a href=${assetUrl(task.project.slug, a.path)} target="_blank" rel="noopener" title=${a.path}><img src=${assetUrl(task.project.slug, a.path)} alt=${a.name} loading="lazy" /></a>
          <figcaption class="row">
            <span class="ellipsis mono faint">${a.name}</span><span class="spacer"></span>
            ${!archived && html`<button type="button" class="icon-btn small" title=${t('attach.remove')} aria-label=${`${t('attach.remove')}: ${a.name}`} onClick=${() => removeAttachment(task.key, a.name)}><${Icon} name="trash" size=${13} /></button>`}
          </figcaption>
        </figure>`,
      )}
    </div>`}
    ${!archived &&
    html`<div class="row wrap" style="gap:8px">
      <button type="button" class="btn small ghost" disabled=${busy} title=${t('attach.hint')} onClick=${() => input.current?.click()}>${busy ? html`<${Spinner} />` : html`<${Icon} name="plus" size=${13} />`}${t('attach.add')}</button>
      <input ref=${input} type="file" accept="image/png,image/jpeg,image/gif,image/webp" multiple hidden onChange=${(e) => add([...e.target.files])} />
    </div>`}
  </div>`;
}

function Section({ eyebrow, children, right }) {
  return html`<section class="col" style="gap:10px"><div class="row"><span class="eyebrow">${eyebrow}</span><span class="spacer"></span>${right}</div>${children}</section>`;
}

// A click on the dimmed page closes the task, unless it lands on a task's open arrow:
// then that task opens in the drawer instead.
function scrimClick(e) {
  const scrim = e.currentTarget;
  scrim.style.pointerEvents = 'none';
  const under = document.elementFromPoint(e.clientX, e.clientY);
  scrim.style.pointerEvents = '';
  const arrow = under?.closest('.row-open');
  if (arrow) arrow.click();
  else closeTask();
}

export function TaskDrawer({ taskKey }) {
  const options = useOptions();
  const approval = useStore((s) => s.meta?.approval);
  const me = useStore((s) => s.session.user);
  // The history comes from the server in the reader's language.
  const lang = useStore((s) => s.lang);
  const { data: detail, error } = useLoad(() => getTask(taskKey), [taskKey, lang], 'tasks');
  // The project's skills, agents (docs/agents) and task types, for the pickers.
  const skills = useSkills(detail?.task?.project?.slug);
  const agents = useAgents(detail?.task?.project?.slug);
  const types = useTypes(detail?.task?.project?.slug);
  const folders = useFolders(detail?.task?.project?.slug);
  const [descPreview, setDescPreview] = useState(true);
  useEffect(() => setDescPreview(true), [taskKey]);
  // The page takes the keyboard once when it opens (the table behind it must not
  // react to arrows and Enter), and gives it back where it was when it closes.
  const aside = useRef(null);
  const focused = useRef(false);
  useEffect(() => {
    if (!focused.current && aside.current) {
      focused.current = true;
      aside.current.focus({ preventScroll: true });
    }
  });
  useEffect(() => {
    const before = document.activeElement;
    return () => before?.isConnected && before.focus?.({ preventScroll: true });
  }, []);
  if (error && !detail) {
    return html`<${Portal}><div class="drawer-scrim" onClick=${scrimClick}></div><aside class="drawer" tabindex="-1" ref=${aside}><div class="drawer-head row"><span class="spacer"></span><button type="button" class="icon-btn" onClick=${closeTask}><${Icon} name="x" /></button></div><div class="drawer-body"><${Callout} kind="error">${error.message}<//></div></aside><//>`;
  }
  if (!detail) return html`<${Portal}><div class="drawer-scrim" onClick=${scrimClick}></div><aside class="drawer" tabindex="-1" ref=${aside}><div class="drawer-body"><${Spinner} /></div></aside><//>`;
  const { task, events } = detail;
  const archived = task.stage === 'archived';
  // Work still to do (the design too): how to start the agent comes right after the pipeline.
  const working = !archived && (task.status === 'todo' || task.status === 'in_progress' || (task.status === 'design' && !task.designReady));
  const agentName = AGENT_NAME[task.cli] ?? AGENT_NAME.claude;
  const set = (patch) => patchTask(task.key, patch);
  // Who checks the task. Where only admins approve, only admins choose; and the
  // one checking the stage the task is in stays, unless an admin changes it.
  const admin = me.role === 'admin';
  const flowLocked = archived || (approval === 'admin' && !admin);
  const lockedTitle = approval === 'admin' && !admin ? t('flow.adminOnly') : '';
  // The step the task is in, and what to do there: run the agent, check, approve the design, or the result.
  const nowTitle = working ? t('drawer.run', { agent: agentName }) : ({ review: t('drawer.review'), test: t('drawer.test'), deploy: t('drawer.deploy'), design: t('drawer.designApprove') }[task.status] ?? t('drawer.result'));
  const choices = agentChoices(options, agents, { skills });
  // The pipeline: what may change now. A design step is added before the work starts;
  // the one checking the stage the task is in stays, unless an admin changes it.
  const locked = {
    // Once the work started, the design step is history: it can no longer be added or taken away.
    design: archived || (flowLocked && task.design) || !['todo', 'design'].includes(task.status),
    reviewer: flowLocked || (task.status === 'review' && !admin),
    tester: flowLocked || (task.status === 'test' && !admin),
    deploy: flowLocked,
  };
  const del = async () => {
    if (await confirmDialog({ title: t('drawer.deleteTitle', { key: task.key }), message: t('drawer.deleteMessage', { title: task.title }), confirmLabel: t('common.delete'), danger: true })) {
      if (await deleteTask(task.key)) closeTask();
    }
  };
  return html`<${Portal}>
    <div class="drawer-scrim" onClick=${scrimClick}></div>
    <aside class="drawer" role="dialog" aria-label=${task.key} tabindex="-1" ref=${aside}>
      <div class="drawer-head">
        <div class="row">
          <span class="eyebrow">${task.key}</span>
          <a class="eyebrow faint" href=${'#' + projectPath(task.project.slug)} onClick=${closeTask}>· ${task.project.name}</a>
          <span class="spacer"></span>
          <button type="button" class="icon-btn" title=${t('drawer.copyLink')} onClick=${async () => (await copyText(`${location.origin}/#/task/${task.key}`)) && toast(t('common.linkCopied'))}><${Icon} name="link" size=${15} /></button>
          ${detail.canDelete && html`<${MenuButton} items=${[{ label: t('drawer.delete'), icon: 'trash', danger: true, onClick: del }]} />`}
          <button type="button" class="icon-btn" title=${t('common.closeEsc')} onClick=${closeTask}><${Icon} name="x" /></button>
        </div>
        <${TitleEditor} task=${task} />
      </div>
      <div class="drawer-body">
        <${Section} eyebrow=${t('pipe.title')}>
          <${Pipeline}
            value=${task}
            task=${task}
            choices=${choices}
            ruleLabel=${options.ruleLabel}
            skills=${skills}
            agents=${agents}
            onChange=${archived ? null : set}
            locked=${locked}
            lockedTitle=${lockedTitle}
          />
        <//>

        <${Section} eyebrow=${nowTitle}><${StagePanel} task=${task} detail=${detail} agents=${agents} skills=${skills} /><//>

        <${Section} eyebrow=${t('drawer.task')} right=${!archived && html`<button type="button" class="btn small ghost" onClick=${() => setDescPreview(!descPreview)}>${descPreview ? t('common.edit') : t('common.preview')}</button>`}>
          ${descPreview
            ? task.description
              ? html`<div class="card pad" onDblClick=${() => !archived && setDescPreview(false)}><${Markdown} text=${task.description} slug=${task.project.slug} compact=${true} /></div>`
              : html`<button type="button" class="btn small" disabled=${archived} onClick=${() => setDescPreview(false)}><${Icon} name="edit" size=${13} />${t('drawer.describe')}</button>`
            : html`<${AutoSave} value=${task.description} rows=${8} placeholder=${t('drawer.descPlaceholder')} onSave=${(v) => set({ description: v })} />`}
          <div class="field">
            <label>${t('drawer.doneWhen')} <span class="faint">${t('drawer.perLine')}</span></label>
            <${AutoSave} value=${task.acceptance.join('\n')} rows=${3} disabled=${archived} placeholder=${t('drawer.acceptancePlaceholder')} onSave=${(v) => set({ acceptance: v })} />
          </div>
          <${Attachments} task=${task} items=${detail.attachments ?? []} archived=${archived} />
        <//>

        <${Section} eyebrow=${t('drawer.details')}>
          <div class="props">
            <div class="prop wide"><span class="label">${t('field.skill')}</span>
              <${Select} value=${task.skill ?? ''} options=${skillChoices(skills)} disabled=${archived} onChange=${(v) => set({ skill: v || null })} width=${360}>
                <${SkillName} name=${task.skill} skills=${skills} />
              <//>
            </div>
            <div class="prop"><span class="label">${t('field.assignee')}</span>
              <${Select} value=${task.assignee?.id ?? ''} options=${options.assignee} disabled=${archived} onChange=${(v) => set({ assignee: v || null })} width=${260}>
                <${Avatar} user=${task.assignee} size="sm" /><span class="ellipsis">${task.assignee?.name ?? t('common.unassigned')}</span>
              <//>
            </div>
            <div class="prop"><span class="label">${t('field.priority')}</span>
              <${Select} value=${task.priority} options=${options.priority} disabled=${archived} onChange=${(v) => set({ priority: v })}><${Prio} p=${task.priority} long=${true} /><//>
            </div>
            <div class="prop"><span class="label">${t('field.cli')}</span>
              <${Segmented} value=${task.cli} options=${options.cli} onChange=${(v) => !archived && (v !== task.cli || task.modelSet) && set({ cli: v })} />
            </div>
          </div>
          <details class="help">
            <summary>${t('drawer.more')}${task.docs.length ? ` · ${t('count.documents', { n: task.docs.length })}` : ''}</summary>
            <div class="col" style="gap:12px;margin-top:12px">
              <div class="props">
                <div class="prop"><span class="label">${t('field.type')}</span>
                  <${Select} value=${task.type ?? ''} options=${typeChoices(types)} disabled=${archived} onChange=${(v) => set({ type: v })} width=${280}>
                    <${TypeName} id=${task.type} types=${types} />
                  <//>
                </div>
                <div class="prop"><span class="label">${task.modelSet ? t('field.modelSet') : t('field.modelAuto')}</span>
                  <span class="row" style="gap:6px;min-height:24px">
                    <${RunChip} cli=${task.cli} model=${task.model} effort=${task.effort} />
                    ${task.modelSet && !archived && html`<button type="button" class="btn small ghost" title=${t('model.resetHint')} onClick=${() => set({ model: '' })}>${t('model.reset')}</button>`}
                  </span>
                </div>
                <div class="prop"><span class="label">${t('field.due')}</span>
                  <input class="input bare" type="date" value=${task.dueDate ?? ''} disabled=${archived} onChange=${(e) => set({ dueDate: e.target.value || null })} />
                </div>
                ${task.agent &&
                html`<div class="prop"><span class="label">${t('field.agent')}</span>
                  <${Select} value=${task.agent ?? ''} options=${agentChoices(options, agents).agent} disabled=${archived} onChange=${(v) => set({ agent: v || null })} width=${300}>
                    <${AgentName} path=${task.agent} agents=${agents} />
                  <//>
                </div>`}
                ${task.area &&
                html`<div class="prop"><span class="label">${t('field.area')}</span>
                  <${Select} value=${task.area} options=${folderChoices(folders, task.area)} disabled=${archived} onChange=${(v) => set({ area: v })} width=${320}><${Folder} area=${task.area} known=${!folders.length || folders.some((x) => x.path === task.area)} /><//>
                </div>`}
              </div>
              <div class="col" style="gap:8px">
                <span class="label">${t('field.relevantDocs')}</span>
                ${archived
                  ? html`<span class="mono faint">${task.docs.length ? task.docs.join(', ') : '—'}</span>`
                  : html`<${DocsPicker} slug=${task.project.slug} value=${task.docs} folder=${task.area} onChange=${(docs) => set({ docs })} />`}
              </div>
            </div>
          </details>
        <//>

        <details class="help">
          <summary>${t('drawer.historyCount', { n: events.length })}</summary>
          <ul class="timeline" style="margin-top:12px">
            ${[...events].reverse().map((e) => {
              const color = { approved: 'var(--success)', submitted: 'var(--pink-text)', changes_requested: 'var(--warning)', started: 'var(--orange)', archived: 'var(--success)' }[e.type];
              return html`<li key=${e.id}><span class="node" style=${{ '--c': color }}></span><div><div class="when">${new Date(e.at).toLocaleString(locale())}</div><div class="what">${e.text}</div></div></li>`;
            })}
          </ul>
        </details>
      </div>
    </aside>
  <//>`;
}

// ------------------------------------------------------------------ new task

export function NewTaskModal({ project }) {
  const projects = useStore((s) => s.projects);
  const meta = useStore((s) => s.meta);
  const me = useStore((s) => s.session.user);
  const people = useStore((s) => s.users);
  const options = useOptions();
  const first = project ?? projects[0]?.slug;
  const proj = (slug) => projects.find((p) => p.slug === slug);
  // The skill, Claude or Codex, and who checks a new task: what the project says, until someone picks otherwise.
  const flowOf = (slug) => {
    const flow = proj(slug)?.flow ?? {};
    const cli = flow.cli || agentOf(proj(slug)?.defaultModel || meta.defaultModel, meta.models);
    return { skill: flow.skill ?? '', cli, reviewer: flow.reviewer ?? '', tester: flow.tester ?? '', deploy: flow.deploy === true };
  };
  const [f, setF] = useState({
    project: first,
    type: '',
    design: false,
    title: '',
    description: '',
    acceptance: '',
    // Yours unless you pick someone else, so it shows up in My tasks.
    assignee: me.id,
    priority: 'P2',
    docs: [],
    ...flowOf(first),
  });
  const [busy, setBusy] = useState(false);
  // The person chose the skill themselves: a type picked later leaves it alone.
  const [skillChosen, setSkillChosen] = useState(false);
  const skills = useSkills(f.project);
  const agents = useAgents(f.project);
  const types = useTypes(f.project);
  const set = (patch) => setF((x) => ({ ...x, ...patch }));
  if (!projects.length) {
    return html`<${Modal} title=${t('common.newTask')} footer=${html`<button type="button" class="btn" onClick=${closeModal}>${t('common.close')}</button>`}>
      <${Callout}>${t('newTask.noProjects')}<//>
    <//>`;
  }
  // The priority picks the model and effort for Claude or Codex (Settings → Models).
  const run = pickRun(meta, f.cli, f.priority);
  const submit = async () => {
    if (!f.title.trim() || busy) return;
    setBusy(true);
    const task = await createTask({
      project: f.project,
      type: f.type,
      design: f.design,
      title: f.title,
      description: f.description,
      acceptance: f.acceptance,
      assignee: f.assignee || null,
      priority: f.priority,
      docs: f.docs,
      skill: f.skill || '',
      // A task given to a skill follows the skill, not an agent profile the project or type names.
      ...(f.skill ? { agent: null } : {}),
      cli: f.cli,
      reviewer: f.reviewer || null,
      tester: f.tester || null,
      deploy: f.deploy,
    });
    setBusy(false);
    if (task) {
      closeModal();
      openTask(task.key);
    }
  };
  const user = options.assignee.find((o) => o.value === f.assignee);
  const typed = Boolean(f.title.trim() || f.description.trim() || f.acceptance.trim());
  const userOf = (v) => (typeof v === 'number' ? people.find((u) => u.id === v) : null);
  const choices = agentChoices(options, agents, { skills });
  // Where only admins approve, only admins choose who checks: others keep the project's choice.
  const flowLocked = meta.approval === 'admin' && me.role !== 'admin';
  const typeNow = types.find((x) => x.id === f.type);
  const locked = { design: flowLocked && f.design && Boolean(typeNow?.design), reviewer: flowLocked, tester: flowLocked, deploy: flowLocked };
  // A type brings what its page says: its skill, who checks it, and a design first (New design, UI change).
  const pickType = (id) => {
    const type = types.find((x) => x.id === id);
    const patch = { type: id, design: Boolean(type?.design) };
    const hasSkill = (name) => skills.some((x) => x.name === name);
    if (!skillChosen && type?.skill && hasSkill(type.skill)) patch.skill = type.skill;
    if (!flowLocked) {
      for (const k of ['reviewer', 'tester']) {
        const v = type?.[k];
        if (v === 'agent') patch[k] = 'agent';
        else if (v === 'none') patch[k] = '';
        else if (v?.startsWith('skill:') && hasSkill(v.slice(6))) patch[k] = v;
        else if (v?.startsWith('agent:') && agents.some((a) => a.path === v.slice(6))) patch[k] = v;
      }
    }
    set(patch);
  };
  return html`<${Modal}
    size="wide"
    keep=${typed}
    title=${t('common.newTask')}
    subtitle=${t('newTask.subtitle')}
    footer=${html`<button type="button" class="btn" onClick=${closeModal}>${t('common.cancel')}</button><button type="button" class="btn light" disabled=${!f.title.trim() || busy} onClick=${submit}>${t('newTask.create')}</button>`}
  >
    <div class="field"><label>${t('field.title')}</label><input class="input" autofocus style="font-size:16px;font-weight:500" placeholder=${t('newTask.titlePlaceholder')} value=${f.title} onInput=${(e) => set({ title: e.target.value })} onKeyDown=${(e) => e.key === 'Enter' && submit()} /></div>
    <div class="field"><label>${t('field.description')}</label><textarea class="textarea" rows="5" placeholder=${t('newTask.descPlaceholder')} value=${f.description} onInput=${(e) => set({ description: e.target.value })}></textarea></div>
    <div class="grid-4">
      <div class="field"><label>${t('field.project')}</label>
        <${Select} class="boxed" value=${f.project} options=${projects.map((p) => ({ value: p.slug, label: p.name }))} onChange=${(v) => (setSkillChosen(false), set({ project: v, type: '', design: false, docs: [], ...flowOf(v) }))}><span>${proj(f.project)?.name}</span><//>
      </div>
      <div class="field"><label>${t('field.skill')}</label>
        <${Select} class="boxed" value=${f.skill} options=${skillChoices(skills)} onChange=${(v) => (setSkillChosen(true), set({ skill: v }))} width=${420}><${SkillName} name=${f.skill} skills=${skills} /><//>
      </div>
      <div class="field"><label>${t('field.priority')}</label><${Select} class="boxed" value=${f.priority} options=${options.priority} onChange=${(v) => set({ priority: v })}><${Prio} p=${f.priority} long=${true} /><//></div>
      <div class="field"><label>${t('field.cli')}</label>
        <span class="row wrap" style="gap:8px">
          <${Segmented} value=${f.cli} options=${options.cli} onChange=${(v) => set({ cli: v })} />
          <span class="run-auto" title=${t('model.autoHint')}><${RunChip} cli=${f.cli} model=${run.model} effort=${run.effort} /></span>
        </span>
      </div>
    </div>
    ${!skills.length && html`<span class="faint" style="font-size:12.5px;margin-top:-6px">${t('skill.noneFound')}</span>`}
    <details class="help">
      <summary>${t('newTask.moreAll')}</summary>
      <div class="col" style="gap:14px;margin-top:12px">
        <div class="grid-2">
          <div class="field"><label>${t('field.assignee')}</label>
            <${Select} class="boxed" value=${f.assignee} options=${options.assignee} onChange=${(v) => set({ assignee: v })} width=${280}>${user ? user.render() : html`<span class="faint">${t('common.unassigned')}</span>`}<//>
          </div>
          <div class="field"><label>${t('field.type')}</label>
            <${Select} class="boxed" value=${f.type} options=${typeChoices(types)} onChange=${pickType} width=${300}><${TypeName} id=${f.type} types=${types} /><//>
          </div>
        </div>
        <div class="field"><label>${t('pipe.title')}</label>
          <${Pipeline}
            value=${{ ...f, model: run.model, effort: run.effort, reviewerUser: userOf(f.reviewer), testerUser: userOf(f.tester) }}
            choices=${choices}
            ruleLabel=${options.ruleLabel}
            skills=${skills}
            agents=${agents}
            onChange=${(patch) => set(Object.fromEntries(Object.entries(patch).map(([k, v]) => [k, v ?? ''])))}
            locked=${locked}
            lockedTitle=${t('flow.adminOnly')}
          />
        </div>
        <div class="field"><label>${t('newTask.doneWhen')}</label><textarea class="textarea" rows="3" placeholder=${t('drawer.acceptancePlaceholder')} value=${f.acceptance} onInput=${(e) => set({ acceptance: e.target.value })}></textarea></div>
        <div class="field"><label>${t('field.relevantDocs')}</label><${DocsPicker} slug=${f.project} value=${f.docs} onChange=${(docs) => set({ docs })} /></div>
      </div>
    </details>
  <//>`;
}

export { go };
