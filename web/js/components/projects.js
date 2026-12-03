// Projects: the list, one project's pipeline + task table, its archive, and the project form.
import { html, useState, useMemo } from '../lib.js';
import { Icon, Avatar, Stage, Empty, Spinner, Modal, Callout, Select, Segmented, Markdown, Checker, AgentName, agentChoices, useOptions, SkillName, skillChoices, CLI_NAME } from './ui.js';
import { TaskTable } from './table.js';
import { Docs } from './docs.js';
import {
  useStore,
  useLoad,
  listTasks,
  go,
  projectPath,
  openModal,
  closeModal,
  projectsApi,
  loadProjects,
  act,
  confirmDialog,
  openTask,
  useAgents,
  useSkills,
  kitApi,
  bump,
} from '../store.js';
import { api } from '../api.js';
import { agentOf } from './agents.js';
import { cx, timeAgo, debounce } from '../util.js';
import { t, tm, locale } from '../i18n.js';

/** The project's stages: Design, Test and Deploy when its tasks use them. */
function stepsOf(project) {
  const c = project.counts ?? {};
  const flow = project.flow ?? {};
  return ['todo', ...(c.design ? ['design'] : []), 'in_progress', 'review', ...(flow.tester || c.test ? ['test'] : []), ...(flow.deploy || c.deploy ? ['deploy'] : []), 'done'];
}

/**
 * Hamsi's kit in the project's docs folder: HAMSI.md and hamsi.py, and starter
 * pages when the folder is empty. With it, a few words start a task in Claude Code or Codex.
 */
function KitSection({ project }) {
  const { data: kit } = useLoad(() => kitApi.status(project.slug), [project.slug], 'docs');
  const [busy, setBusy] = useState(false);
  if (!kit) return null;
  const install = async () => {
    setBusy(true);
    const r = await act(() => kitApi.install(project.slug), (x) => t('kit.installed', { n: x.added.length + x.updated.length + x.outside.length }));
    setBusy(false);
    if (r) bump('docs');
  };
  const ready = kit.installed && !kit.outdated && !kit.missing.length;
  return html`<div class="field"><label>${t('kit.title')}</label>
    <div class="row wrap" style="gap:8px">
      ${!kit.inCode
        ? html`<span class="faint" style="font-size:13px">${t('kit.notInCode')}</span>`
        : ready
          ? html`<span class="chip solid-green">✓ ${t('kit.ready')}</span><span class="faint" style="font-size:13px">${t('kit.readyHint', { docs: kit.docs })}</span>`
          : html`<button type="button" class="btn small" disabled=${busy} onClick=${install}><${Icon} name="plus" size=${13} />${kit.installed ? t('kit.update') : t('kit.install')}</button>
              <span class="faint" style="font-size:13px">${kit.installed ? t('kit.missing', { n: kit.missing.length + (kit.outdated ? 1 : 0) }) : t(kit.starter ? 'kit.installHintStarter' : 'kit.installHint', { docs: kit.docs })}</span>`}
    </div>
  </div>`;
}

/** Tasks waiting in a check: Review, Test or Deploy. */
export const inChecks = (counts) => (counts?.review ?? 0) + (counts?.test ?? 0) + (counts?.deploy ?? 0);

function MiniPipeline({ project }) {
  const counts = project.counts;
  return html`<div class="pipeline compact">
    ${stepsOf(project).map((id, i) => html`${i > 0 && html`<span class="arrow">→</span>`}<div class=${cx('step', id)} style="cursor:default"><span class="label">${t(`stage.${id}`)}</span><span class="n">${id === 'done' ? counts.archived : counts[id] ?? 0}</span></div>`)}
  </div>`;
}

export function Projects() {
  const projects = useStore((s) => s.projects);
  const admin = useStore((s) => s.session.user?.role === 'admin');
  return html`<main class="page">
    <div class="page-head">
      <div class="grow">
        <h1 class="display">${t('nav.projects')}</h1>
      </div>
    </div>
    ${!projects.length
      ? html`<div class="card"><${Empty} icon="folder" title=${t('common.noProjects')} text=${admin ? null : t('projects.emptyMember')}>
          ${admin && html`<button type="button" class="btn orange" onClick=${() => (go('/admin/projects'), openModal('project'))}>${t('common.createProject')}</button>`}
        <//></div>`
      : html`<div class="cards">
          ${projects.map(
            (p) => html`<a key=${p.id} class="project-card" href=${'#' + projectPath(p.slug)}>
              <div>
                <div class="row"><h3 class="grow">${p.name}</h3><span class="chip">${t('count.docs', { n: p.docs })}</span></div>
                ${p.description && html`<p class="muted" style="margin:6px 0 0;font-size:14px">${p.description}</p>`}
              </div>
              <${MiniPipeline} project=${p} />
            </a>`,
          )}
        </div>`}
  </main>`;
}

function Pipeline({ project, tasks, stage, onStage, onDone }) {
  const counts = project.counts;
  const by = (id) => tasks.filter((t) => t.status === id);
  return html`<div class="pipeline" style="margin-bottom:16px">
    ${stepsOf(project).map((id, i) => {
      const list = id === 'done' ? [] : by(id);
      const who = [...new Map(list.filter((t) => t.assignee).map((t) => [t.assignee.id, t.assignee])).values()].slice(0, 5);
      const n = id === 'done' ? counts.archived : list.length;
      return html`${i > 0 && html`<span class="arrow">→</span>`}
        <button type="button" key=${id} class=${cx('step', id, stage === id && 'on')} onClick=${() => (id === 'done' ? onDone() : onStage(stage === id ? 'all' : id))}>
          <span class="label">${t(`stage.${id}`)}</span>
          <span class="n">${n}</span>
          <span class="who">${id === 'done' ? html`<span class="faint" style="font-size:12px">${t('pipeline.archived')}</span>` : who.map((u) => html`<${Avatar} key=${u.id} user=${u} size="sm" />`)}</span>
        </button>`;
    })}
  </div>`;
}

function TasksTab({ project }) {
  const { data: tasks, loading } = useLoad(() => listTasks({ project: project.slug }), [project.slug], 'tasks');
  const [stage, setStage] = useState('all');
  const shown = useMemo(() => (tasks ?? []).filter((t) => stage === 'all' || t.status === stage), [tasks, stage]);
  if (loading && !tasks) return html`<${Spinner} />`;
  return html`<div>
    <${Pipeline} project=${project} tasks=${tasks ?? []} stage=${stage} onStage=${setStage} onDone=${() => go(projectPath(project.slug, 'archive'))} />
    <${TaskTable} tasks=${shown} slug=${project.slug} stage=${stage} onStage=${setStage} />
  </div>`;
}

function ArchiveTab({ project }) {
  const { data: tasks, loading } = useLoad(() => listTasks({ project: project.slug, archived: 'only', sort: 'archived', dir: 'desc' }), [project.slug], 'tasks');
  if (loading && !tasks) return html`<${Spinner} />`;
  return html`<div class="col" style="gap:16px">
    <${Callout} icon="folder">${tm('archive.callout', { folder: html`<a href=${'#' + projectPath(project.slug, 'docs', 'archive')}><span class="mono">${project.docsFolder?.name ?? 'docs'}/archive/</span></a>` })}<//>
    <div class="table-wrap">
      <div class="table-scroll" style="max-height:none">
        <table class="data">
          <thead><tr><th>${t('table.id')}</th><th>${t('table.task')}</th><th>${t('archive.doneBy')}</th><th>${t('archive.approvedBy')}</th><th>${t('archive.approved')}</th><th>${t('archive.record')}</th></tr></thead>
          <tbody>
            ${(tasks ?? []).map(
              (task) => html`<tr key=${task.id}>
                <td class="key"><a href="#" onClick=${(e) => (e.preventDefault(), openTask(task.key))}>${task.key}</a></td>
                <td class="title"><span class="ellipsis">${task.title}</span></td>
                <td>${task.assignee ? html`<span class="row" style="gap:8px"><${Avatar} user=${task.assignee} size="sm" />${task.assignee.name}</span>` : html`<span class="faint">—</span>`}</td>
                <td>${task.approvedBy?.name ?? '—'}</td>
                <td class="faint">${task.approvedAt ? new Date(task.approvedAt).toLocaleDateString(locale()) : '—'}</td>
                <td>${task.archivePath ? html`<a class="mono" style="font-size:12px" href=${'#' + projectPath(project.slug, 'docs', task.archivePath)}>${task.archivePath.split('/').pop()}</a>` : '—'}</td>
              </tr>`,
            )}
            ${!(tasks ?? []).length && html`<tr><td colspan="6" class="center faint" style="height:90px">${t('archive.empty')}</td></tr>`}
          </tbody>
        </table>
      </div>
    </div>
  </div>`;
}

export function ProjectPage({ slug, tab, docPath }) {
  const project = useStore((s) => s.projects.find((p) => p.slug === slug));
  if (!project) return html`<main class="page"><${Empty} icon="question" title=${t('project.notFound')} text=${t('project.notFoundText')}><a class="btn" href="#/projects">${t('common.allProjects')}</a><//></main>`;
  const tabLink = (id, label, icon, extra) => html`<a href=${'#' + projectPath(slug, id)} class=${cx(tab === id && 'on')}><${Icon} name=${icon} size=${14} />${label}${extra}</a>`;
  return html`<main class="page">
    <div class="page-head">
      <div class="grow">
        <h1 class="display">${project.name}</h1>
        <div class="row wrap" style="gap:14px">
          ${project.description && html`<span class="lede">${project.description}</span>`}
          ${project.repo && html`<span class="chip path" title=${t('project.codeTitle', { repo: project.repo })}><${Icon} name="branch" size=${12} /><span class="ellipsis">${project.repo}</span></span>`}
          ${project.flow?.cli && html`<span class="chip" title=${t('projectForm.cli')}>${CLI_NAME[project.flow.cli]}</span>`}
          ${project.flow?.skill && html`<${SkillName} name=${project.flow.skill} />`}
        </div>
      </div>
      <button type="button" class="btn light" onClick=${() => openModal('newTask', { project: slug })}><${Icon} name="plus" size=${14} />${t('common.newTask')}</button>
    </div>
    <nav class="tabs">
      ${tabLink('tasks', t('tab.tasks'), 'sheet', inChecks(project.counts) ? html`<span class="badge">${inChecks(project.counts)}</span>` : null)}
      ${tabLink('docs', t('tab.docs'), 'doc', html`<span class="faint">${project.docs}</span>`)}
      ${tabLink('archive', t('tab.archive'), 'folder', html`<span class="faint">${project.counts.archived}</span>`)}
    </nav>
    ${tab === 'docs' ? html`<${Docs} slug=${slug} docPath=${docPath} />` : tab === 'archive' ? html`<${ArchiveTab} project=${project} />` : html`<${TasksTab} project=${project} />`}
  </main>`;
}

export function ProjectModal({ project }) {
  const meta = useStore((s) => s.meta);
  const options = useOptions();
  const editing = Boolean(project);
  const users = useStore((s) => s.users);
  // Claude or Codex: the project's choice, else what its (older) default model says.
  const startCli = project?.flow?.cli || agentOf(project?.defaultModel || meta.defaultModel, meta.models);
  const startFlow = { skill: project?.flow?.skill ?? '', agent: project?.flow?.agent ?? '', reviewer: project?.flow?.reviewer ?? '', tester: project?.flow?.tester ?? '', deploy: project?.flow?.deploy === true, cli: startCli };
  // A new project has no skills or agents yet: they come from its folders once it has them.
  const skills = useSkills(project?.slug);
  const agents = useAgents(project?.slug);
  const choices = agentChoices(options, agents, { skills });
  const [f, setF] = useState({ name: project?.name ?? '', description: project?.description ?? '', repo: project?.repo ?? '', docsDir: project?.docsDir ?? '', defaultModel: project?.defaultModel || '', ...startFlow });
  const userOf = (v) => (typeof v === 'number' ? users.find((u) => u.id === v) : null);
  // The docs folder Hamsi found in the code folder, to fill in and explain.
  const [found, setFound] = useState(editing && project.docsDir ? project.docsDir : null);
  const [busy, setBusy] = useState(false);
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });
  const detect = useMemo(
    () =>
      debounce(async (code) => {
        const r = await api.get('/api/docs-folder?code=' + encodeURIComponent(code)).catch(() => null);
        setFound(r?.path ?? null);
        // Follow the code folder: its docs folder, or Hamsi's own when it has none.
        setF((cur) => (cur.repo === code ? { ...cur, docsDir: r?.path ?? '' } : cur));
      }, 350),
    [],
  );
  const onCode = (e) => {
    setF({ ...f, repo: e.target.value });
    detect(e.target.value);
  };
  const save = async () => {
    setBusy(true);
    const { skill, agent, reviewer, tester, deploy, cli, ...fields } = f;
    const body = { ...fields, flow: { skill: skill || null, agent: agent || null, reviewer: reviewer || null, tester: tester || null, deploy, cli } };
    const r = await act(() => (editing ? projectsApi.update(project.slug, body) : projectsApi.create(body)), editing ? t('projectForm.saved') : (p) => t('projectForm.created', { name: p.name }));
    setBusy(false);
    if (r) {
      await loadProjects();
      closeModal();
      if (!editing) go(projectPath(r.slug));
    }
  };
  const remove = async () => {
    const own = project.docsFolder?.own !== false;
    const message = own ? t('projectForm.deleteOwn') : t('projectForm.deleteKeep', { path: project.docsDir });
    if (!(await confirmDialog({ title: t('projectForm.deleteTitle', { name: project.name }), message, confirmLabel: t('projectForm.deleteButton'), danger: true }))) return;
    if (await act(() => projectsApi.remove(project.slug), t('projectForm.deleted'))) {
      await loadProjects();
      closeModal();
      go('/admin/projects');
    }
  };
  const docsHint = !f.docsDir.trim() ? t('projectForm.docsEmpty') : f.docsDir === found ? t('projectForm.docsFound') : null;
  const flowChanged = ['skill', 'agent', 'reviewer', 'tester', 'deploy', 'cli'].some((k) => f[k] !== startFlow[k]);
  const changed = editing ? f.name !== project.name || f.repo !== project.repo || f.docsDir !== (project.docsDir ?? '') || f.description !== project.description || flowChanged : Boolean(f.name.trim() || f.repo.trim());
  return html`<${Modal}
    keep=${changed}
    title=${editing ? t('projectForm.edit') : t('projectForm.new')}
    footer=${html`${editing && html`<button type="button" class="btn danger" style="margin-right:auto" onClick=${remove}>${t('common.delete')}</button>`}
      <button type="button" class="btn" onClick=${closeModal}>${t('common.cancel')}</button>
      <button type="button" class="btn light" disabled=${busy || !f.name.trim()} onClick=${save}>${editing ? t('common.save') : t('projectForm.create')}</button>`}
  >
    <div class="field"><label>${t('field.name')}</label><input class="input" autofocus value=${f.name} onInput=${set('name')} placeholder="Acme Shop" /></div>
    <div class="field"><label>${t('projectForm.code')}</label><input class="input mono" value=${f.repo} onInput=${onCode} placeholder=${t('projectForm.codePlaceholder')} /><span class="hint">${t('projectForm.codeHint')}</span></div>
    <div class="field"><label>${t('projectForm.docs')}</label><input class="input mono" value=${f.docsDir} onInput=${set('docsDir')} placeholder=${t('projectForm.docsPlaceholder')} />${docsHint && html`<span class="hint">${docsHint}</span>`}</div>
    <div class="field"><label>${t('field.description')} <span class="faint">(${t('common.optional')})</span></label><input class="input" value=${f.description} onInput=${set('description')} placeholder=${t('projectForm.descPlaceholder')} /></div>
    <div class="field"><label>${t('projectForm.cli')}</label>
      <${Segmented} value=${f.cli} options=${options.cli} onChange=${(v) => setF({ ...f, cli: v })} />
      <span class="hint">${t('projectForm.cliHint')}</span>
    </div>
    <div class="field"><label>${t('projectForm.flow')}</label>
      <div class="flow-rows">
        ${(skills.length > 0 || f.skill) && html`<div><span>${t('field.skill')}</span>
          <${Select} class="boxed" value=${f.skill} options=${skillChoices(skills)} onChange=${(v) => setF({ ...f, skill: v })} width=${360}>
            <${SkillName} name=${f.skill} skills=${skills} />
          <//>
        </div>`}
        ${(agents.length > 0 || f.agent) && html`<div><span>${t('field.agent')}</span>
          <${Select} class="boxed" value=${f.agent} options=${choices.agent} onChange=${(v) => setF({ ...f, agent: v })} width=${300}>
            <${AgentName} path=${f.agent} agents=${agents} />
          <//>
        </div>`}
        <div><span>${t('field.reviewer')}</span>
          <${Select} class="boxed" value=${f.reviewer} options=${choices.reviewer} onChange=${(v) => setF({ ...f, reviewer: v })} width=${300}>
            <${Checker} value=${f.reviewer} user=${userOf(f.reviewer)} empty=${options.ruleLabel} agents=${agents} skills=${skills} />
          <//>
        </div>
        <div><span>${t('field.tester')}</span>
          <${Select} class="boxed" value=${f.tester} options=${choices.tester} onChange=${(v) => setF({ ...f, tester: v })} width=${300}>
            <${Checker} value=${f.tester} user=${userOf(f.tester)} empty=${t('flow.noTest')} agents=${agents} skills=${skills} />
          <//>
        </div>
        <div><span>${t('field.deploy')}</span>
          <${Select} class="boxed" value=${f.deploy} options=${options.deploy} onChange=${(v) => setF({ ...f, deploy: v })}>
            <span class=${f.deploy ? '' : 'faint'}>${f.deploy ? t('flow.deployOn') : t('flow.deployOff')}</span>
          <//>
        </div>
      </div>
      <span class="hint">${t('projectForm.flowHint')}</span>
    </div>
    ${editing && html`<${KitSection} project=${project} />`}
  <//>`;
}

export { Stage, Markdown, timeAgo };
