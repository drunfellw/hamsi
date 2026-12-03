// A task as a pipeline: Design → Development → Review → Test → Deploy → Done.
// Each step says who does it. A step the task skips (no design, no test, no
// deploy) shows switched off and can be switched on. In the task page the step
// the task is in is lit, with who it waits for: a person approving the design,
// the agent, the runner on someone's computer.
import { html } from '../lib.js';
import { Icon, Select, Switch, Checker, SkillName, RunChip } from './ui.js';
import { cx } from '../util.js';
import { t } from '../i18n.js';

const ORDER = ['design', 'in_progress', 'review', 'test', 'deploy', 'done'];

/** Where the task stands: the step it is in, and who it waits for ({ kind, text }), or nothing yet. */
function standing(task) {
  if (!task) return { at: -1, badge: null };
  if (task.stage === 'archived' || task.status === 'done') return { at: ORDER.indexOf('done'), badge: { kind: 'ok', text: t('pipe.finished') } };
  // Not started yet: the first step is the agent's to take (the design, or the work).
  const at = task.status === 'todo' ? (task.design ? 0 : 1) : ORDER.indexOf(task.status);
  const turn = task.turn ?? {};
  let badge = null;
  if (turn.reason === 'rounds') badge = { kind: 'wait', text: t('pipe.waitRounds') };
  else if (turn.who === 'agent') badge = task.runRequested ? { kind: 'agent', text: t('pipe.queued') } : { kind: 'agent', text: t('pipe.agentTurn') };
  else if (turn.who === 'person') {
    if (task.status === 'design') badge = { kind: 'wait', text: t('pipe.waitDesign') };
    else if (task.status === 'deploy') badge = { kind: 'wait', text: t('pipe.waitDeploy') };
    else if (task.agentPassed) badge = { kind: 'wait', text: t('pipe.waitFinish') };
    else {
      const who = task.status === 'test' ? task.testerUser : task.reviewerUser;
      badge = { kind: 'wait', text: who ? t('pipe.waitPerson', { name: who.name }) : t('pipe.waitApproval') };
    }
  }
  return { at, badge };
}

/**
 * value: { design, skill, cli, model, effort, reviewer, tester, deploy,
 * reviewerUser, testerUser } — what the task will do. task: the task itself
 * on its page (where it stands), or null in the New Task sheet. choices: the
 * reviewer and tester options. onChange(patch) changes design, reviewer, tester
 * or deploy; without it the pipeline only shows. locked: { design, reviewer,
 * tester, deploy } that may not change now, and why (lockedTitle).
 */
export function Pipeline({ value, task = null, choices, ruleLabel, skills = [], agents = [], onChange = null, locked = {}, lockedTitle = '' }) {
  const { at, badge } = standing(task);
  const can = (k) => Boolean(onChange) && !locked[k];
  const userOf = (k) => value[`${k}User`] ?? null;
  const steps = [
    {
      id: 'design',
      on: Boolean(value.design),
      label: t('pipe.design'),
      toggle: { on: Boolean(value.design), key: 'design', title: t('pipe.designToggle') },
      text: value.design ? t('pipe.designWho') : t('pipe.designOff'),
    },
    {
      id: 'in_progress',
      on: true,
      label: t('pipe.build'),
      body: html`<${SkillName} name=${value.skill} skills=${skills} empty=${t('pipe.noSkill')} />
        ${value.model && html`<${RunChip} cli=${value.cli} model=${value.model} effort=${value.effort} showCli=${true} />`}`,
    },
    {
      id: 'review',
      on: true,
      label: t('pipe.review'),
      body: html`<${Select} value=${value.reviewer ?? ''} options=${choices.reviewer} disabled=${!can('reviewer')} title=${locked.reviewer ? lockedTitle : ''} onChange=${(v) => onChange({ reviewer: v === '' ? null : v })} width=${300}>
        <${Checker} value=${value.reviewer} user=${userOf('reviewer')} empty=${ruleLabel} agents=${agents} skills=${skills} />
      <//>`,
    },
    {
      id: 'test',
      on: Boolean(value.tester),
      label: t('pipe.test'),
      body: html`<${Select} value=${value.tester ?? ''} options=${choices.tester} disabled=${!can('tester')} title=${locked.tester ? lockedTitle : ''} onChange=${(v) => onChange({ tester: v === '' ? null : v })} width=${300}>
        <${Checker} value=${value.tester} user=${userOf('tester')} empty=${t('flow.noTest')} agents=${agents} skills=${skills} />
      <//>`,
    },
    {
      id: 'deploy',
      on: Boolean(value.deploy),
      label: t('pipe.deploy'),
      toggle: { on: Boolean(value.deploy), key: 'deploy', title: t('pipe.deployToggle') },
      text: value.deploy ? t('pipe.deployWho') : t('pipe.deployOff'),
    },
    { id: 'done', on: true, label: t('pipe.done'), body: html`<span class="faint">${t('pipe.doneWho')}</span>` },
  ];
  return html`<ol class="flow" aria-label=${t('pipe.title')}>
    ${steps.map((s, i) => {
      const state = !task ? (s.on ? 'next' : 'off') : i < at ? (s.on ? 'past' : 'off') : i === at ? 'now' : s.on ? 'next' : 'off';
      return html`<li key=${s.id} class=${cx('flow-step', s.id, state)}>
        <div class="flow-head">
          <span class="flow-dot">${state === 'past' || (state === 'now' && s.id === 'done') ? html`<${Icon} name="check" size=${11} stroke=${3} />` : i + 1}</span>
          <span class="flow-label" title=${s.label}>${s.label}</span>
        </div>
        <div class="flow-body">
          ${s.toggle
            ? html`<span class=${cx('flow-toggle', !s.on && 'faint')} title=${locked[s.toggle.key] ? lockedTitle : s.toggle.title}>
                ${onChange && html`<${Switch} on=${s.toggle.on} disabled=${!can(s.toggle.key)} onChange=${(v) => can(s.toggle.key) && onChange({ [s.toggle.key]: v })} />`}
                <span>${s.text}</span>
              </span>`
            : s.body}
        </div>
        ${state === 'now' && badge && html`<span class=${cx('flow-badge', badge.kind)}>${badge.text}</span>`}
      </li>`;
    })}
  </ol>`;
}
