// The two coding agents a task can run in, and the update check for them.
import { html, useState } from '../lib.js';
import { Icon, Callout, Spinner } from './ui.js';
import { toast, fail } from '../store.js';
import { api } from '../api.js';
import { copyText, timeAgo } from '../util.js';
import { t, tm } from '../i18n.js';

export const AGENT_NAME = { claude: 'Claude Code', codex: 'Codex' };

/** Same rule as the server: the models list says, else the ID does (gpt-… is Codex). */
export function agentOf(model, models = []) {
  const known = models.find((m) => m.id === model);
  if (known && AGENT_NAME[known.agent]) return known.agent;
  return /^(gpt|o\d|codex)/i.test(String(model ?? '').trim()) ? 'codex' : 'claude';
}

function Command({ text }) {
  return html`<span class="row" style="gap:6px;min-width:0">
    <code class="mono ellipsis" style="font-size:12.5px">${text}</code>
    <button type="button" class="icon-btn small" title=${t('common.copy')} onClick=${async () => (await copyText(text)) && toast(t('common.copied'))}><${Icon} name="copy" size=${13} /></button>
  </span>`;
}

/** Latest releases from npm, next to what the Hamsi computer has, with how to update. */
export function AgentVersions() {
  const [data, setData] = useState(null);
  const [busy, setBusy] = useState(false);
  const check = async () => {
    setBusy(true);
    try {
      setData(await api.get('/api/agents?refresh=1'));
    } catch (err) {
      fail(err);
    } finally {
      setBusy(false);
    }
  };
  return html`<div class="col" style="gap:14px">
    <p class="muted" style="margin:0">${tm('agents.intro')}</p>
    <div class="row"><button type="button" class="btn" disabled=${busy} onClick=${check}><${Icon} name="refresh" size=${14} />${busy ? t('agents.checking') : t('agents.check')}</button>
      ${data && html`<span class="faint" style="font-size:12.5px">${t('agents.checked', { ago: timeAgo(data.checkedAt) })}</span>`}</div>
    ${busy && !data && html`<${Spinner} />`}
    ${data &&
    html`<div class="table-wrap"><div class="table-scroll" style="max-height:none">
      <table class="data">
        <thead><tr><th>${t('agents.tool')}</th><th>${t('agents.latest')}</th><th>${t('agents.here')}</th><th>${t('agents.update')}</th></tr></thead>
        <tbody>
          ${data.tools.map(
            (tool) => html`<tr key=${tool.id}>
              <td><b>${tool.name}</b></td>
              <td class="mono">${tool.latest ?? '—'}</td>
              <td>${tool.here
                ? html`<span class="mono">${tool.here}</span> ${tool.upToDate ? html`<span class="chip solid-green">${t('agents.upToDate')}</span>` : html`<span class="chip solid-orange">${t('agents.available')}</span>`}`
                : html`<span class="faint">${t('agents.notInstalled')}</span>`}</td>
              <td><${Command} text=${tool.update} /></td>
            </tr>`,
          )}
        </tbody>
      </table>
    </div></div>`}
    ${data?.tools.some((tool) => tool.error) && html`<${Callout} kind="warn">${t('agents.unreachable', { cause: data.tools.find((tool) => tool.error).cause ?? '' })}<//>`}
  </div>`;
}
