// About Hamsi.
import { html } from '../lib.js';
import { Icon } from './ui.js';
import { useStore, openModal } from '../store.js';
import { t } from '../i18n.js';

// Keys in web/js/i18n.js: about.flowN and about.flowNTitle, about.pN.
const FLOW = ['01', '02', '03', '04', '05'];
const PRINCIPLES = ['lock', 'checklist', 'terminal'];

export function About() {
  const version = useStore((s) => s.session.version);
  return html`<main class="page">
    <div class="page-head">
      <div class="grow">
        <h1 class="display">${t('about.title')}</h1>
      </div>
      ${version && html`<span class="chip">v${version}</span>`}
    </div>

    <div class="eyebrow" style="margin-bottom:14px">${t('about.how')}</div>
    <div class="pipeline" style="margin-bottom:38px">
      ${FLOW.map(
        (n, i) => html`${i > 0 && html`<span class="arrow">→</span>`}
          <div class=${`step ${['todo', 'design', 'in_progress', 'test', 'done'][i]}`} style="cursor:default;min-width:190px">
            <span class="label">${n} · ${t(`about.flow${i + 1}Title`)}</span>
            <span style="font-size:13.5px;color:var(--muted);line-height:1.45">${t(`about.flow${i + 1}`)}</span>
          </div>`,
      )}
    </div>

    <div class="eyebrow" style="margin-bottom:14px">${t('about.principles')}</div>
    <div class="card pad col">
      ${PRINCIPLES.map((icon, i) => html`<div class="row" key=${icon}><${Icon} name=${icon} size=${18} style="color:var(--orange)" /><span>${t(`about.p${i + 1}`)}</span></div>`)}
    </div>

    <div class="eyebrow" style="margin:38px 0 14px">${t('help.title')}</div>
    <div class="card pad row wrap" style="gap:12px">
      <span class="grow">${t('help.docsLayoutSub')}</span>
      <button type="button" class="btn small" onClick=${() => openModal('docsHelp')}><${Icon} name="question" size=${13} />${t('help.docsLayout')}</button>
    </div>
  </main>`;
}
