// AI governance (admins): the rules Hamsi holds every agent to, the switch that
// stops them, the limits of the runner, and the record of every agent run.
import { html, useState, useEffect } from '../lib.js';
import { Icon, Switch, Spinner, Callout, SkillName } from './ui.js';
import { useLoad, settingsApi, runsApi, act, openTask } from '../store.js';
import { timeAgo } from '../util.js';
import { t, locale } from '../i18n.js';

const KEYS = ['agents.paused', 'agents.maxRounds', 'agents.maxTurns', 'agents.allow'];

function Card({ title, help, children }) {
  return html`<section class="card">
    <div class="card-head"><span class="eyebrow">${title}</span></div>
    <div class="card-body col" style="gap:14px">${help && html`<p class="muted" style="margin:0;font-size:14px">${help}</p>`}${children}</div>
  </section>`;
}

const minutes = (s) => (s === null || s === undefined ? '—' : s < 60 ? t('ai.seconds', { n: s }) : t('ai.minutes', { n: Math.round(s / 60) }));
const money = (v) => (typeof v === 'number' ? `$${v.toLocaleString(locale(), { minimumFractionDigits: 2, maximumFractionDigits: 2 })}` : '—');

export function Governance() {
  const { data, reload } = useLoad(() => settingsApi.get(), []);
  const { data: runs } = useLoad(() => runsApi.list({ limit: 100 }), [], 'tasks');
  const { data: sum } = useLoad(() => runsApi.summary(), [], 'tasks');
  const [s, setS] = useState(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => data && setS({ ...Object.fromEntries(KEYS.map((k) => [k, data[k]])), 'agents.allow': (data['agents.allow'] ?? []).join('\n') }), [data]);
  if (!s) return html`<main class="page narrow"><${Spinner} /></main>`;
  const original = data && { ...Object.fromEntries(KEYS.map((k) => [k, data[k]])), 'agents.allow': (data['agents.allow'] ?? []).join('\n') };
  const dirty = JSON.stringify(s) !== JSON.stringify(original);
  const save = async (patch = s) => {
    setBusy(true);
    const body = { ...patch, 'agents.allow': String(patch['agents.allow'] ?? '').split('\n') };
    const r = await act(() => settingsApi.save(body), t('settings.saved'));
    setBusy(false);
    if (r) reload();
  };
  // The switch takes effect at once: no Save needed to stop the agents.
  const pause = (on) => save({ ...original, 'agents.paused': on });

  return html`<main class="page narrow">
    <div class="page-head">
      <div class="grow"><h1 class="display">${t('ai.title')}</h1></div>
      <button type="button" class="btn orange" disabled=${!dirty || busy} onClick=${() => save()}>${busy ? t('common.saving') : t('common.saveChanges')}</button>
    </div>
    <div class="col" style="gap:18px">
      ${s['agents.paused'] && html`<${Callout} kind="warn">${t('ai.pausedNow')}<//>`}
      <${Card} title=${t('ai.rules')}>
        <ul class="rule-list">
          ${['design', 'finish', 'deploy', 'token', 'record'].map((k) => html`<li key=${k}><${Icon} name="check" size=${14} /><span>${t(`ai.rule.${k}`)}</span></li>`)}
        </ul>
      <//>
      <${Card} title=${t('ai.agents')}>
        <label class="row"><${Switch} on=${s['agents.paused']} onChange=${pause} /><span>${t('ai.pause')}</span></label>
        <div class="grid-2">
          <div class="field"><label>${t('ai.maxRounds')}</label><input class="input" type="number" min="1" max="20" value=${s['agents.maxRounds']} onInput=${(e) => setS({ ...s, 'agents.maxRounds': Number(e.target.value) })} /><span class="hint">${t('ai.maxRoundsHint')}</span></div>
          <div class="field"><label>${t('ai.maxTurns')}</label><input class="input" type="number" min="5" max="500" value=${s['agents.maxTurns']} onInput=${(e) => setS({ ...s, 'agents.maxTurns': Number(e.target.value) })} /><span class="hint">${t('ai.maxTurnsHint')}</span></div>
        </div>
        <div class="field"><label>${t('ai.allow')}</label>
          <textarea class="textarea mono" rows="8" value=${s['agents.allow']} onInput=${(e) => setS({ ...s, 'agents.allow': e.target.value })}></textarea>
          <span class="hint">${t('ai.allowHint')}</span>
        </div>
      <//>
      <${Card} title=${t('ai.last30')}>
        ${sum
          ? html`<div class="stat-row">
              <div><b>${sum.runs}</b><span>${t('ai.runs')}</span></div>
              <div><b>${sum.sentBack}</b><span>${t('ai.sentBack')}</span></div>
              <div><b>${sum.stopped}</b><span>${t('ai.stopped')}</span></div>
              <div><b>${money(sum.cost)}</b><span>${t('ai.cost')}</span></div>
            </div>`
          : html`<${Spinner} />`}
      <//>
      <${Card} title=${t('ai.record')} help=${t('ai.recordHelp')}>
        ${!runs
          ? html`<${Spinner} />`
          : !runs.length
            ? html`<span class="faint">${t('ai.none')}</span>`
            : html`<div class="table-wrap"><table class="runs">
                <thead><tr><th>${t('ai.when')}</th><th>${t('ai.task')}</th><th>${t('ai.step')}</th><th>${t('ai.skillOrAgent')}</th><th>${t('field.model')}</th><th>${t('ai.where')}</th><th>${t('ai.result')}</th><th>${t('ai.time')}</th><th>${t('ai.cost')}</th></tr></thead>
                <tbody>
                  ${runs.map(
                    (r) => html`<tr key=${r.id}>
                      <td title=${new Date(r.startedAt).toLocaleString(locale())}>${timeAgo(r.startedAt)}</td>
                      <td>${r.key ? html`<a href=${'#/task/' + r.key} onClick=${(e) => (e.preventDefault(), openTask(r.key))} class="mono">${r.key}</a>` : '—'}</td>
                      <td>${t(`ai.stage.${r.stage}`)}</td>
                      <td class="ellipsis" title=${r.skill ?? r.agent ?? ''}>${r.skill ? html`<${SkillName} name=${r.skill} />` : r.agent ? r.agent.split('/').pop().replace(/\.md$/i, '') : '—'}</td>
                      <td class="mono" style="font-size:12px">${r.model ?? '—'}${r.effort ? html` <span class="faint">· ${r.effort}</span>` : ''}</td>
                      <td>${r.by ? `@${r.by.username}` : '?'}${r.host ? html` <span class="faint">· ${r.host}</span>` : ''}${r.via === 'runner' ? html` <span class="chip">${t('ai.runner')}</span>` : ''}</td>
                      <td><span class=${`outcome ${r.outcome}`}>${t(`ai.outcome.${r.outcome}`)}</span></td>
                      <td>${minutes(r.seconds)}</td>
                      <td>${money(r.cost)}</td>
                    </tr>`,
                  )}
                </tbody>
              </table></div>`}
      <//>
    </div>
  </main>`;
}
