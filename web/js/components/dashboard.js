// Dashboard: who completed which tasks, by day or by week.
import { html, useState, useEffect, useRef } from '../lib.js';
import { Icon, Avatar, Segmented, Select, Spinner, Empty } from './ui.js';
import { useStore, useLoad, dashboardApi, openTask } from '../store.js';
import { timeAgo } from '../util.js';
import { t } from '../i18n.js';

// Apple's system colors: they read on light and dark backgrounds.
const SERIES = ['#0a84ff', '#bf5af2', '#30d158', '#ff9f0a', '#64d2ff', '#ff375f', '#5e5ce6', '#ac8e68'];

/** The element's width in pixels, so the chart is drawn 1:1 instead of squeezed on phones. */
function useWidth(ref, fallback) {
  const [width, setWidth] = useState(fallback);
  useEffect(() => {
    const el = ref.current;
    if (!el || typeof ResizeObserver === 'undefined') return undefined;
    const ro = new ResizeObserver(([entry]) => setWidth(Math.max(240, Math.round(entry.contentRect.width))));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  return width;
}

function Chart({ data }) {
  const box = useRef(null);
  const people = data.people.filter((p) => p.completed > 0);
  const W = useWidth(box, 900);
  const H = 240;
  const pad = { l: 34, r: 10, t: 12, b: 28 };
  const n = data.buckets.length;
  const totals = data.buckets.map((_, i) => people.reduce((s, p) => s + p.perBucket[i], 0));
  const max = Math.max(1, ...totals);
  const step = Math.ceil(max / 4);
  const top = step * 4;
  const slot = (W - pad.l - pad.r) / n;
  const bw = Math.min(slot * 0.62, 44);
  const x = (i) => pad.l + slot * (i + 0.5);
  const y = (v) => H - pad.b - (v / top) * (H - pad.t - pad.b);
  // A label every few bars, as many as fit at about 56px each.
  const every = Math.max(1, Math.ceil(n / Math.max(1, Math.floor((W - pad.l - pad.r) / 56))));
  return html`<div class="col" style="gap:12px" ref=${box}>
    <svg class="chart" viewBox=${`0 0 ${W} ${H}`} role="img" aria-label=${t(data.period === 'weekly' ? 'dash.perWeek' : 'dash.perDay')}>
      ${[0, 1, 2, 3, 4].map((k) => html`<g key=${k}><line class="grid-line" x1=${pad.l} x2=${W - pad.r} y1=${y(step * k)} y2=${y(step * k)} stroke-dasharray=${k ? '3 4' : ''} /><text x=${pad.l - 8} y=${y(step * k) + 4} text-anchor="end">${step * k}</text></g>`)}
      ${data.buckets.map((b, i) => {
        let acc = 0;
        return html`<g key=${b.key}>
          ${people.map((p, pi) => {
            const v = p.perBucket[i];
            if (!v) return null;
            const y0 = y(acc);
            acc += v;
            return html`<rect key=${pi} x=${x(i) - bw / 2} y=${y(acc)} width=${bw} height=${Math.max(1, y0 - y(acc))} rx="3" fill=${SERIES[pi % SERIES.length]}><title>${t('dash.bar', { name: p.name, n: v, label: b.label })}</title></rect>`;
          })}
          ${i % every === 0 && html`<text x=${x(i)} y=${H - 8} text-anchor="middle">${b.label}</text>`}
        </g>`;
      })}
    </svg>
    <div class="legend">${people.length ? people.map((p, i) => html`<span key=${p.name}><i style=${{ background: SERIES[i % SERIES.length] }}></i>${p.name} · ${p.completed}</span>`) : html`<span class="faint">${t('dash.noneYet')}</span>`}</div>
  </div>`;
}

export function Dashboard() {
  const projects = useStore((s) => s.projects);
  const lang = useStore((s) => s.lang);
  const [period, setPeriod] = useState('daily');
  const [project, setProject] = useState('');
  // Day names and "Unassigned" come from the server in the reader's language.
  const { data, loading } = useLoad(() => dashboardApi.get(period, project), [period, project, lang], 'tasks');
  const label = t(period === 'weekly' ? 'dash.weeks' : 'dash.days');

  return html`<main class="page">
    <div class="page-head">
      <div class="grow">
        <h1 class="display">${t('nav.dashboard')}</h1>
      </div>
      <${Segmented} value=${period} onChange=${setPeriod} options=${[{ value: 'daily', label: t('dash.daily') }, { value: 'weekly', label: t('dash.weekly') }]} />
      <${Select} class="select-btn" value=${project} options=${[{ value: '', label: t('common.allProjects') }, ...projects.map((p) => ({ value: p.slug, label: p.name }))]} onChange=${setProject}>
        <${Icon} name="folder" size=${14} /><span>${project ? projects.find((p) => p.slug === project)?.name : t('common.allProjects')}</span>
      <//>
      <a class="btn" href=${dashboardApi.csvUrl(period, project)} download><${Icon} name="download" size=${14} />CSV</a>
    </div>

    ${loading && !data
      ? html`<${Spinner} />`
      : data &&
        html`<div class="col" style="gap:18px">
          <div class="stats">
            <div class="stat green"><b>${data.totals.completed}</b><span>${t('dash.completed', { label })}</span></div>
            <div class="stat pink"><b>${data.totals.review + (data.totals.test ?? 0) + (data.totals.deploy ?? 0)}</b><span>${t('dash.waiting')}</span></div>
            <div class="stat orange"><b>${data.totals.inProgress}</b><span>${t('dash.inProgress')}</span></div>
            <div class="stat"><b>${data.totals.todo}</b><span>${t('dash.todo')}</span></div>
            <div class="stat"><b>${data.totals.avgHours === null ? '—' : data.totals.avgHours < 1 ? t('dash.min', { n: Math.max(1, Math.round(data.totals.avgHours * 60)) }) : data.totals.avgHours < 48 ? t('dash.hours', { n: data.totals.avgHours }) : t('dash.daysShort', { n: Math.round(data.totals.avgHours / 24) })}</b><span>${t('dash.avg')}</span></div>
          </div>

          <div class="card pad"><div class="eyebrow faint" style="margin-bottom:12px">${t(period === 'weekly' ? 'dash.chartPerWeek' : 'dash.chartPerDay')}</div><${Chart} data=${data} /></div>

          <div class="grid-2" style="align-items:start">
            <div class="card">
              <div class="card-head"><span class="eyebrow">${t('dash.byPerson')}</span></div>
              <div style="overflow-x:auto">
              <table class="data">
                <thead><tr><th>${t('dash.person')}</th><th style="text-align:right">${t('dash.done')}</th><th style="text-align:right">${t('dash.review')}</th><th style="text-align:right">${t('dash.doing')}</th><th style="text-align:right">${t('dash.todo')}</th></tr></thead>
                <tbody>
                  ${data.people.map(
                    (p) => html`<tr key=${p.name}>
                      <td><span class="row" style="gap:8px"><${Avatar} user=${p.id ? { username: p.name, name: p.name } : null} size="sm" />${p.name}</span></td>
                      <td style="text-align:right"><b>${p.completed}</b></td>
                      <td style="text-align:right">${p.review + (p.test ?? 0) + (p.deploy ?? 0)}</td>
                      <td style="text-align:right">${p.inProgress}</td>
                      <td style="text-align:right" class="faint">${p.todo}</td>
                    </tr>`,
                  )}
                </tbody>
              </table>
              </div>
            </div>
            <div class="card">
              <div class="card-head"><span class="eyebrow">${t('dash.completedTasks')}</span><span class="spacer"></span><span class="faint mono" style="font-size:12px">${data.completions.length}</span></div>
              ${data.completions.length
                ? html`<div style="max-height:420px;overflow-y:auto">${data.completions.map(
                    (c) => html`<div key=${c.key + c.at} class="list-row" style="cursor:pointer" onClick=${() => openTask(c.key)}>
                      <span class="mono faint" style="font-size:12px">${c.key}</span>
                      <div class="grow" style="min-width:0"><div class="ellipsis" style="font-weight:500">${c.title}</div><div class="faint" style="font-size:12.5px">${c.assignee} · ${c.project}${c.approvedBy ? t('dash.approvedBy', { name: c.approvedBy }) : ''}</div></div>
                      <span class="faint" style="font-size:12.5px;white-space:nowrap">${timeAgo(c.at)}</span>
                    </div>`,
                  )}</div>`
                : html`<${Empty} icon="clock" title=${t('dash.nothing')} />`}
            </div>
          </div>
        </div>`}
  </main>`;
}
