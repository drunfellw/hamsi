// My tasks: the landing page. What is assigned to me, what waits for me, and the next thing to do.
import { html, useMemo, useState } from '../lib.js';
import { Icon, Avatar, Stage, Prio, RunChip, SkillName, Empty, Spinner } from './ui.js';
import { TaskTable } from './table.js';
import { useStore, useLoad, listTasks, openTask, openModal } from '../store.js';
import { cx, timeAgo } from '../util.js';
import { t } from '../i18n.js';

const PRIO = { P0: 0, P1: 1, P2: 2, P3: 3 };
// Design, Test and Deploy show only when some of my tasks are there.
const STEPS = ['todo', 'design', 'in_progress', 'review', 'test', 'deploy'];

export function MyTasks() {
  const user = useStore((s) => s.session.user);
  const projects = useStore((s) => s.projects);
  const { data: tasks, loading } = useLoad(() => listTasks({ assignee: 'me' }), [], 'tasks');
  // Checks I may decide, or run the agent for: Review, Test and Deploy.
  const { data: waiting } = useLoad(() => listTasks({ waiting: 'me' }), [], 'tasks');
  const [stage, setStage] = useState('all');
  const list = tasks ?? [];
  const counts = Object.fromEntries(STEPS.map((s) => [s, 0]));
  for (const t of list) if (t.status in counts) counts[t.status]++;
  const next = useMemo(
    () => [...list].filter((t) => t.status === 'in_progress' || t.status === 'todo' || (t.status === 'design' && !t.designReady)).sort((a, b) => (a.status === 'in_progress' ? -1 : 0) - (b.status === 'in_progress' ? -1 : 0) || PRIO[a.priority] - PRIO[b.priority] || a.id - b.id)[0],
    [list],
  );
  const queue = waiting ?? [];
  const shown = list.filter((t) => stage === 'all' || t.status === stage);
  const steps = STEPS.filter((s) => !['design', 'test', 'deploy'].includes(s) || counts[s] > 0);

  return html`<main class="page">
    <div class="page-head">
      <div class="grow">
        <h1 class="display">${t('nav.myTasks')}</h1>
      </div>
      <button type="button" class="btn light" disabled=${!projects.length} onClick=${() => openModal('newTask')}><${Icon} name="plus" size=${14} />${t('common.newTask')}</button>
    </div>

    ${loading && !tasks
      ? html`<${Spinner} />`
      : html`
          ${next &&
          html`<button type="button" class="card pad row wrap next-up" style="width:100%;text-align:left;margin-bottom:18px;border-color:var(--orange);gap:16px" onClick=${() => openTask(next.key)}>
            <span class="tag-rot">${t('my.nextUp')}</span>
            <div class="grow">
              <div class="row wrap" style="gap:6px 10px"><span class="mono faint" style="font-size:12.5px">${next.key}</span><${Stage} stage=${next.stage} /><${Prio} p=${next.priority} />${next.skill && html`<${SkillName} name=${next.skill} />`}<${RunChip} cli=${next.cli} model=${next.model} effort=${next.effort} showCli=${true} /></div>
              <div style="font:700 20px/1.3 var(--font);letter-spacing:-.02em;margin-top:6px" class="ellipsis">${next.title}</div>
              <div class="faint" style="font-size:13px">${next.project.name}${next.docs.length ? ` · ${t('count.docs', { n: next.docs.length })}` : ''}</div>
            </div>
            <span class="btn orange"><${Icon} name="terminal" size=${14} />${t('common.openTask')}</span>
          </button>`}

          ${queue.length > 0 &&
          html`<section class="card" style="margin-bottom:18px">
            <div class="card-head"><span class="eyebrow">${t('my.waiting')}</span><span class="spacer"></span><span class="chip">${queue.length}</span></div>
            <div class="queue">
              ${queue.map(
                (task) => html`<button type="button" key=${task.id} onClick=${() => openTask(task.key)}>
                  <span class="mono faint" style="font-size:12.5px">${task.key}</span>
                  <span class="grow ellipsis" style="font-weight:500">${task.title}</span>
                  <span class="faint ellipsis where" style="font-size:13px;max-width:160px">${task.project.name}</span>
                  ${task.checkBy === 'agent' && !task.agentPassed ? html`<span class="agent-chip">✦ ${t('my.runAgent')}</span>` : html`<${Stage} stage=${task.stage} />`}
                  ${task.assignee?.id === user.id ? html`<span class="chip">${t('my.yours')}</span>` : task.assignee && html`<${Avatar} user=${task.assignee} size="sm" />`}
                  <span class="faint" style="font-size:12.5px;min-width:64px;text-align:right">${timeAgo(task.updatedAt)}</span>
                </button>`,
              )}
            </div>
          </section>`}

          <div class="pipeline" style="margin-bottom:16px">
            ${[['all', t('my.allMine'), list.length], ...steps.map((s) => [s, t(`stage.${s}`), counts[s]])].map(
              ([id, label, n], i) => html`${i > 0 && html`<span class="arrow">${i === 1 ? '·' : '→'}</span>`}
                <button type="button" class=${cx('step', id, stage === id && 'on')} onClick=${() => setStage(id)}><span class="label">${label}</span><span class="n">${n}</span></button>`,
            )}
          </div>

          ${list.length
            ? html`<${TaskTable} tasks=${shown} allowCreate=${false} stage=${stage} onStage=${setStage} showProject=${true} />`
            : html`<div class="card">
                <${Empty} icon="checkCircle" title=${t('my.empty')}>
                  <a class="btn" href="#/projects">${t('my.browse')}</a>
                  <a class="btn ghost" href="#/about">${t('my.how')}</a>
                <//>
              </div>`}
        `}
  </main>`;
}
