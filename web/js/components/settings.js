// Settings (admins only): general, models, prompt budget, approvals, email, reports, archive.
import { html, useState, useEffect } from '../lib.js';
import { Icon, Switch, Segmented, Callout, Spinner, Select, Prio, CLI_NAME } from './ui.js';
import { useStore, useLoad, settingsApi, dashboardApi, loadMeta, act } from '../store.js';
import { timeAgo } from '../util.js';
import { t, tm, language, locale, LANGUAGES } from '../i18n.js';
import { agentOf } from './agents.js';

function Card({ title, children, help }) {
  return html`<section class="card">
    <div class="card-head"><span class="eyebrow">${title}</span></div>
    <div class="card-body col" style="gap:14px">${help && html`<p class="muted" style="margin:0;font-size:14px">${help}</p>`}${children}</div>
  </section>`;
}

function ModelsEditor({ value, onChange, defaultId, onDefault }) {
  const update = (i, patch) => onChange(value.map((m, k) => (k === i ? { ...m, ...patch } : m)));
  return html`<div class="col" style="gap:8px">
    ${value.map(
      (m, i) => html`<div class="row" key=${i}>
        <input type="radio" name="default-model" checked=${m.id === defaultId} onChange=${() => onDefault(m.id)} title=${t('settings.defaultModel')} style="accent-color:var(--orange)" />
        <select class="input" style="max-width:140px" title=${t('settings.agentTitle')} value=${agentOf(m.id, [m])} onChange=${(e) => update(i, { agent: e.target.value })}>
          <option value="claude">Claude Code</option>
          <option value="codex">Codex</option>
        </select>
        <input class="input mono" style="max-width:220px" value=${m.id} onInput=${(e) => update(i, { id: e.target.value.trim() })} placeholder=${agentOf(m.id, [m]) === 'codex' ? 'gpt-6.1-sol' : 'claude-opus-5-5'} />
        <input class="input" style="max-width:160px" value=${m.label} onInput=${(e) => update(i, { label: e.target.value })} placeholder="Opus 5.5" />
        <input class="input" value=${m.hint ?? ''} onInput=${(e) => update(i, { hint: e.target.value })} placeholder=${t('settings.modelHint')} />
        <button type="button" class="icon-btn" title=${t('settings.remove')} onClick=${() => onChange(value.filter((_, k) => k !== i))}><${Icon} name="trash" size=${14} /></button>
      </div>`,
    )}
    <div class="row"><button type="button" class="btn small" onClick=${() => onChange([...value, { id: '', label: '', hint: '' }])}><${Icon} name="plus" size=${13} />${t('settings.addModel')}</button>
    <span class="faint" style="font-size:12.5px">${tm('settings.modelsHelp')}</span></div>
  </div>`;
}

const PRIORITY_ROWS = ['P0', 'P1', 'P2', 'P3'];
const EFFORT_LIST = { claude: ['low', 'medium', 'high', 'xhigh', 'max'], codex: ['minimal', 'low', 'medium', 'high', 'xhigh'] };

/**
 * A task runs with Claude or Codex; its priority picks the model and the effort
 * (Claude Code's --effort, Codex's model_reasoning_effort). One row per priority.
 */
function ByPriorityEditor({ value, models, onChange }) {
  const efforts = useStore((s) => s.meta?.efforts) ?? EFFORT_LIST;
  const update = (cli, p, patch) => onChange({ ...value, [cli]: { ...(value?.[cli] ?? {}), [p]: { ...(value?.[cli]?.[p] ?? {}), ...patch } } });
  const modelsOf = (cli) => models.filter((m) => m.id && agentOf(m.id, [m]) === cli);
  return html`<div class="table-wrap"><table class="runs by-priority">
    <thead><tr><th>${t('field.priority')}</th>${['claude', 'codex'].map((cli) => html`<th key=${cli}>${CLI_NAME[cli]}</th>`)}</tr></thead>
    <tbody>
      ${PRIORITY_ROWS.map(
        (p) => html`<tr key=${p}>
          <td><${Prio} p=${p} long=${true} /></td>
          ${['claude', 'codex'].map((cli) => {
            const row = value?.[cli]?.[p] ?? {};
            const known = modelsOf(cli);
            return html`<td key=${cli}><div class="row" style="gap:6px">
              <select class="input" title=${t('field.model')} value=${row.model ?? ''} onChange=${(e) => update(cli, p, { model: e.target.value })}>
                ${known.map((m) => html`<option key=${m.id} value=${m.id}>${m.label}</option>`)}
                ${row.model && !known.some((m) => m.id === row.model) && html`<option value=${row.model}>${row.model}</option>`}
              </select>
              <select class="input" style="max-width:140px" title=${t('settings.effort')} value=${row.effort ?? ''} onChange=${(e) => update(cli, p, { effort: e.target.value })}>
                <option value="">${t('effort.none')}</option>
                ${(efforts[cli] ?? []).map((e) => html`<option key=${e} value=${e}>${t(`effort.${e}`)}</option>`)}
              </select>
            </div></td>`;
          })}
        </tr>`,
      )}
    </tbody>
  </table></div>`;
}

export function Settings() {
  const { data, reload } = useLoad(() => settingsApi.get(), []);
  const { data: log, reload: reloadLog } = useLoad(() => settingsApi.mailLog(), []);
  const me = useStore((s) => s.session.user);
  const envBaseUrl = useStore((s) => s.meta?.envBaseUrl);
  const mailEnabled = useStore((s) => s.meta?.mailEnabled);
  const [s, setS] = useState(null);
  const [testTo, setTestTo] = useState(me.email);
  const [busy, setBusy] = useState(false);
  useEffect(() => data && setS(data), [data]);
  if (!s) return html`<main class="page"><${Spinner} /></main>`;
  const set = (patch) => setS({ ...s, ...patch });
  const val = (k) => s[k];
  const num = (k) => (e) => set({ [k]: Number(e.target.value) });
  const text = (k) => (e) => set({ [k]: e.target.value });
  const dirty = JSON.stringify(s) !== JSON.stringify(data);
  const save = async () => {
    setBusy(true);
    const all = { ...s, 'models.list': s['models.list'].filter((m) => m.id && m.label) };
    // Only the fields changed here: a page left open must not overwrite what changed since.
    const payload = Object.fromEntries(Object.entries(all).filter(([k, v]) => JSON.stringify(v) !== JSON.stringify(data[k])));
    const r = await act(() => settingsApi.save(payload), t('settings.saved'));
    setBusy(false);
    if (r) {
      reload();
      loadMeta();
    }
  };
  const test = async () => {
    if (dirty) await save();
    const r = await act(() => settingsApi.testEmail(testTo), (r) => t('settings.testSent', { to: r.to }));
    reloadLog();
    return r;
  };
  // Monday first; 1 January 2024 was a Monday.
  const weekdays = Array.from({ length: 7 }, (_, i) => new Intl.DateTimeFormat(language(), { weekday: 'long' }).format(new Date(2024, 0, 1 + i)));

  return html`<main class="page narrow">
    <div class="page-head">
      <div class="grow">
        <h1 class="display">${t('nav.settings')}</h1>
      </div>
      <button type="button" class="btn orange" disabled=${!dirty || busy} onClick=${save}>${busy ? t('common.saving') : t('common.saveChanges')}</button>
    </div>
    <div class="col" style="gap:18px">
      <${Card} title=${t('settings.general')}>
        <div class="grid-2">
          <div class="field"><label>${t('field.name')}</label><input class="input" value=${val('site.name')} onInput=${text('site.name')} /></div>
          <div class="field"><label>${t('settings.publicUrl')}</label><input class="input mono" placeholder=${envBaseUrl || 'https://hamsi.company.com'} value=${val('site.baseUrl')} onInput=${text('site.baseUrl')} /><span class="hint">${envBaseUrl && !val('site.baseUrl') ? t('settings.urlFromEnv') : t('settings.urlHint')}</span></div>
        </div>
        <div class="field"><label>${t('field.language')}</label><${Segmented} value=${val('site.language') ?? 'en'} onChange=${(v) => set({ 'site.language': v })} options=${LANGUAGES.map((l) => ({ value: l.id, label: html`<span lang=${l.id}>${l.name}</span>` }))} /><span class="hint">${t('settings.languageHint')}</span></div>
        <div class="grid-2">
          <div class="field"><label>${t('settings.prefix')}</label><input class="input mono" maxlength="8" value=${val('tasks.prefix')} onInput=${(e) => set({ 'tasks.prefix': e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, '') })} /><span class="hint">${t('settings.prefixHint', { example: `${val('tasks.prefix') || 'TASK'}-0007` })}</span></div>
        </div>
      <//>

      <${Card} title=${t('settings.models')} help=${t('settings.modelsCard')}>
        <div class="col" style="gap:8px">
          <span class="label">${t('settings.byPriority')}</span>
          <span class="faint" style="font-size:13px">${t('settings.byPriorityHelp')}</span>
          <${ByPriorityEditor} value=${val('models.byPriority')} models=${val('models.list')} onChange=${(v) => set({ 'models.byPriority': v })} />
        </div>
        <div class="col" style="gap:8px">
          <span class="label">${t('settings.modelList')}</span>
          <${ModelsEditor} value=${val('models.list')} onChange=${(v) => set({ 'models.list': v })} defaultId=${val('models.default')} onDefault=${(id) => set({ 'models.default': id })} />
        </div>
      <//>

      <${Card} title=${t('settings.budget')}>
        <div class="grid-2">
          <div class="field"><label>${t('settings.maxPrompt')}</label><input class="input" type="number" min="2000" step="1000" value=${val('prompt.maxChars')} onInput=${num('prompt.maxChars')} /><span class="hint">${t('settings.aboutTokens', { n: Math.round(val('prompt.maxChars') / 3.6).toLocaleString(locale()) })}</span></div>
          <div class="field"><label>${t('settings.maxDoc')}</label><input class="input" type="number" min="500" step="500" value=${val('prompt.maxDocChars')} onInput=${num('prompt.maxDocChars')} /></div>
        </div>
        <div class="field"><label>${t('settings.rules')}</label><textarea class="textarea" rows="3" placeholder=${t('settings.rulesPlaceholder')} value=${val('prompt.extra')} onInput=${text('prompt.extra')}></textarea></div>
      <//>

      <${Card} title=${t('settings.approvals')} help=${t('settings.whoApproves')}>
        <${Segmented} value=${val('tasks.approval')} onChange=${(v) => set({ 'tasks.approval': v })} options=${[{ value: 'assignee_or_admin', label: t('settings.ruleAssignee') }, { value: 'admin', label: t('settings.ruleAdmin') }, { value: 'anyone', label: t('settings.ruleAnyone') }]} />
      <//>

      <${Card} title=${t('settings.email')} help=${t('settings.smtpHelp')}>
        <div class="grid-3">
          <div class="field" style="grid-column:span 2"><label>${t('settings.host')}</label><input class="input mono" placeholder="smtp.company.com" value=${val('smtp.host')} onInput=${text('smtp.host')} /></div>
          <div class="field"><label>${t('settings.port')}</label><input class="input mono" type="number" value=${val('smtp.port')} onInput=${num('smtp.port')} /></div>
        </div>
        <div class="field"><label>${t('settings.security')}</label><${Segmented} value=${val('smtp.security')} onChange=${(v) => set({ 'smtp.security': v, 'smtp.port': v === 'tls' ? 465 : v === 'starttls' ? 587 : 25 })} options=${[{ value: 'starttls', label: 'STARTTLS · 587' }, { value: 'tls', label: 'TLS · 465' }, { value: 'none', label: t('settings.securityNone') }]} /></div>
        <div class="grid-2">
          <div class="field"><label>${t('field.username')}</label><input class="input" autocomplete="off" value=${val('smtp.user')} onInput=${text('smtp.user')} /></div>
          <div class="field"><label>${t('field.password')}</label><input class="input" type="password" autocomplete="new-password" value=${val('smtp.password')} onInput=${text('smtp.password')} /><span class="hint">${t('settings.stored')}</span></div>
        </div>
        <div class="grid-2">
          <div class="field"><label>${t('settings.fromName')}</label><input class="input" value=${val('smtp.fromName')} onInput=${text('smtp.fromName')} /></div>
          <div class="field"><label>${t('settings.fromEmail')}</label><input class="input" placeholder="hamsi@company.com" value=${val('smtp.fromEmail')} onInput=${text('smtp.fromEmail')} /></div>
        </div>
        ${val('smtp.host') && !val('site.baseUrl') && !envBaseUrl && html`<${Callout} kind="warn">${tm('settings.needUrl')}<//>`}
        <label class="check"><input type="checkbox" checked=${val('smtp.allowInvalidCert')} onChange=${(e) => set({ 'smtp.allowInvalidCert': e.target.checked })} />${t('settings.selfSigned')}</label>
        <div class="row wrap"><input class="input" style="max-width:300px" value=${testTo} onInput=${(e) => setTestTo(e.target.value)} /><button type="button" class="btn" disabled=${!val('smtp.host')} onClick=${test}><${Icon} name="send" size=${14} />${t('settings.sendTest')}</button></div>
        ${log?.length > 0 &&
        html`<div class="col" style="gap:4px">
          <span class="label">${t('settings.recent')}</span>
          ${log.slice(0, 6).map((m) => html`<div key=${m.id} class="row" style="font-size:13px;gap:8px"><span class=${m.status === 'sent' ? 'stage done' : 'stage review'}>${m.status === 'sent' ? t('settings.mailSent') : t('settings.mailFailed')}</span><span class="ellipsis grow">${m.subject} → ${m.to_addr}</span><span class="faint">${timeAgo(m.created_at)}</span></div>${m.error && html`<div class="faint mono" style="font-size:11.5px;margin:-2px 0 4px">${m.error}</div>`}`)}
        </div>`}
      <//>

      <${Card} title=${t('settings.notifications')}>
        <label class="row"><${Switch} on=${val('notify.assigned')} onChange=${(v) => set({ 'notify.assigned': v })} /><span>${t('settings.notifyAssigned')}</span></label>
        <label class="row"><${Switch} on=${val('notify.changes')} onChange=${(v) => set({ 'notify.changes': v })} /><span>${t('settings.notifyChanges')}</span></label>
        <label class="row"><${Switch} on=${val('notify.submitted')} onChange=${(v) => set({ 'notify.submitted': v })} /><span>${t('settings.notifySubmitted')}</span></label>
      <//>

      <${Card} title=${t('settings.reports')} help=${t('settings.reportHelp')}>
        <div class="row wrap" style="gap:14px">
          <${Segmented} value=${val('reports.schedule')} onChange=${(v) => set({ 'reports.schedule': v })} options=${[{ value: 'off', label: t('settings.off') }, { value: 'daily', label: t('settings.daily') }, { value: 'weekly', label: t('settings.weekly') }]} />
          ${val('reports.schedule') === 'weekly' && html`<${Select} class="select-btn" value=${val('reports.weekday')} options=${weekdays.map((d, i) => ({ value: i + 1, label: d }))} onChange=${(v) => set({ 'reports.weekday': v })}><span>${weekdays[val('reports.weekday') - 1]}</span><//>`}
          ${val('reports.schedule') !== 'off' && html`<span class="faint">${t('settings.at')}</span><input class="input" type="number" min="0" max="23" style="width:84px" value=${val('reports.hour')} onInput=${num('reports.hour')} /><span class="faint">${t('settings.serverTime')}</span>`}
        </div>
        <div class="field"><label>${t('settings.sendTo')}</label><${Segmented} value=${val('reports.recipients')} onChange=${(v) => set({ 'reports.recipients': v })} options=${[{ value: 'admins', label: t('settings.admins') }, { value: 'all', label: t('settings.everyone') }]} /></div>
        <div class="row wrap">
          <span class="faint">${t('settings.sendNow')}</span>
          ${['daily', 'weekly'].map((p) => html`<button type="button" key=${p} class="btn small" disabled=${!mailEnabled} title=${mailEnabled ? '' : t('settings.setUpEmail')} onClick=${() => act(() => dashboardApi.email(p), (r) => t('settings.reportSent', { n: r.sent }))}><${Icon} name="send" size=${13} />${p === 'daily' ? t('settings.dailyReport') : t('settings.weeklyReport')}</button>`)}
        </div>
      <//>

      <${Card} title=${t('settings.archive')} help=${t('settings.cleanupHelp')}>
        <div class="row wrap">${tm('settings.purge', { days: html`<input class="input" type="number" min="0" style="width:100px" value=${val('archive.purgeDays')} onInput=${num('archive.purgeDays')} />` })}</div>
      <//>
      ${dirty && html`<div class="row"><span class="spacer"></span><button type="button" class="btn orange" disabled=${busy} onClick=${save}>${t('common.saveChanges')}</button></div>`}
    </div>
  </main>`;
}

export { Callout };
