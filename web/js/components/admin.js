// The admin panel: projects, users and settings, kept apart from the everyday
// screens so an admin uses Hamsi like everyone else and switches here when needed.
import { html, useState } from '../lib.js';
import { Icon, Empty, Select, CLI_NAME } from './ui.js';
import { useStore, openModal, projectPath, settingsApi, act, confirmDialog, loadProjects, bump } from '../store.js';
import { t } from '../i18n.js';
import { Users } from './users.js';
import { Settings } from './settings.js';
import { Governance } from './governance.js';

export function AdminPanel({ tab }) {
  const admin = useStore((s) => s.session?.user?.role === 'admin');
  if (!admin) return html`<main class="page"><${Empty} icon="lock" title=${t('admin.only')} text=${t('admin.onlyText')} /></main>`;
  if (tab === 'users') return html`<${Users} />`;
  if (tab === 'settings') return html`<${Settings} />`;
  if (tab === 'ai') return html`<${Governance} />`;
  return html`<${AdminProjects} />`;
}

function DocsWhere({ project }) {
  const f = project.docsFolder;
  if (!f) return html`<span class="faint">—</span>`;
  if (f.missing) return html`<span class="chip solid-pink" title=${f.path}>${t('admin.folderMissing')}</span>`;
  if (f.own) return html`<span class="chip" title=${f.path}>${t('admin.keptIn')}</span>`;
  return html`<span class="mono ellipsis" style="font-size:12px;display:block;max-width:340px" title=${f.path}>${f.path}</span>`;
}

function AdminProjects() {
  const projects = useStore((s) => s.projects);
  return html`<main class="page">
    <div class="page-head">
      <div class="grow">
        <h1 class="display">${t('nav.projects')}</h1>
      </div>
      <button type="button" class="btn light" onClick=${() => openModal('project')}><${Icon} name="plus" size=${14} />${t('projectForm.new')}</button>
    </div>
    ${!projects.length
      ? html`<div class="card"><${Empty} icon="folder" title=${t('common.noProjects')}>
          <button type="button" class="btn orange" onClick=${() => openModal('project')}>${t('common.createProject')}</button>
        <//></div>`
      : html`<div class="table-wrap"><div class="table-scroll" style="max-height:none">
          <table class="data">
            <thead><tr><th>${t('field.project')}</th><th>${t('projectForm.code')}</th><th>${t('projectForm.docs')}</th><th>${t('admin.openTasks')}</th><th>${t('field.cli')}</th><th></th></tr></thead>
            <tbody>
              ${projects.map(
                (p) => html`<tr key=${p.id}>
                  <td><a href=${'#' + projectPath(p.slug)}><b>${p.name}</b></a><div class="faint" style="font-size:12px">${t('count.docs', { n: p.docs })}</div></td>
                  <td>${p.repo ? html`<span class="mono ellipsis" style="font-size:12px;display:block;max-width:300px" title=${p.repo}>${p.repo}</span>` : html`<span class="faint">${t('admin.notSet')}</span>`}</td>
                  <td><${DocsWhere} project=${p} /></td>
                  <td class="mono">${p.counts.todo + (p.counts.design ?? 0) + p.counts.in_progress + p.counts.review + (p.counts.test ?? 0) + (p.counts.deploy ?? 0)}</td>
                  <td>${p.flow?.cli ? CLI_NAME[p.flow.cli] : html`<span class="faint">${t('admin.default')}</span>`}</td>
                  <td style="text-align:right"><button type="button" class="btn small" onClick=${() => openModal('project', { project: p })}><${Icon} name="edit" size=${13} />${t('common.edit')}</button></td>
                </tr>`,
              )}
            </tbody>
          </table>
        </div></div>`}
    ${projects.length > 0 && html`<${ArchiveCleanup} projects=${projects} />`}
  </main>`;
}

/** Clear out old archive entries by hand (Settings → Archive does it on a schedule). */
function ArchiveCleanup({ projects }) {
  const [project, setProject] = useState('');
  const [days, setDays] = useState(90);
  const [keep, setKeep] = useState(true);
  const name = projects.find((p) => p.slug === project)?.name;
  const purge = async () => {
    const title = name ? t('cleanup.titleIn', { n: days, name }) : t('cleanup.titleAll', { n: days });
    if (!(await confirmDialog({ title, message: t(keep ? 'cleanup.keep' : 'cleanup.drop'), confirmLabel: t('cleanup.clear'), danger: true }))) return;
    const r = await act(() => settingsApi.purge({ days, project: project || null, keepInReports: keep }), (r) => (r.removed ? t('cleanup.cleared', { count: t('count.tasks', { n: r.removed }) }) : t('cleanup.nothing', { n: days })));
    if (r) {
      loadProjects();
      bump('docs');
      bump('tasks');
    }
  };
  return html`<div class="card pad row wrap" style="gap:14px;margin-top:22px">
    <div class="grow"><b>${t('cleanup.title')}</b></div>
    <${Select} class="boxed" value=${project} options=${[{ value: '', label: t('common.allProjects') }, ...projects.map((p) => ({ value: p.slug, label: p.name }))]} onChange=${setProject}>${name ?? t('common.allProjects')}<//>
    <input class="input" type="number" min="1" style="width:96px" value=${days} onInput=${(e) => setDays(Number(e.target.value) || 0)} />
    <span class="faint">${t('cleanup.days')}</span>
    <label class="check"><input type="checkbox" checked=${keep} onChange=${(e) => setKeep(e.target.checked)} />${t('cleanup.keepReports')}</label>
    <button type="button" class="btn danger" disabled=${days < 1} title=${days < 1 ? t('cleanup.minDay') : ''} onClick=${purge}><${Icon} name="trash" size=${14} />${t('cleanup.clear')}</button>
  </div>`;
}
