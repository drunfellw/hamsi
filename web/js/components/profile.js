// Profile: account details, password, and the optional Claude Code connection.
import { html, useState } from '../lib.js';
import { Icon, Avatar, Segmented, Switch, Callout, Spinner, Markdown } from './ui.js';
import { useStore, useLoad, meApi, act, setState, toast, confirmDialog } from '../store.js';
import { copyText, timeAgo } from '../util.js';
import { t, tm, LANGUAGES } from '../i18n.js';
import { AgentVersions } from './agents.js';

function CopyBlock({ label, text }) {
  return html`<div class="terminal">
    <div class="terminal-bar"><span class="lights"><i></i><i></i><i></i></span><span class="mono faint" style="font-size:12px">${label}</span><span class="spacer"></span>
      <button type="button" class="btn small" onClick=${async () => (await copyText(text)) && toast(t('common.copied'))}><${Icon} name="copy" size=${13} />${t('common.copy')}</button></div>
    <pre>${text}</pre>
  </div>`;
}

function ClaudeCode() {
  const { data: setup } = useLoad(() => meApi.claudeSetup(), []);
  const { data: tokens, reload } = useLoad(() => meApi.tokens(), []);
  const [fresh, setFresh] = useState(null);
  const [shell, setShell] = useState(/Win/.test(navigator.platform) ? 'powershell' : 'bash');
  if (!setup || !tokens) return html`<${Spinner} />`;
  const create = async () => {
    const created = await act(() => meApi.createToken('Claude Code'));
    if (created) {
      setFresh(created.token);
      reload();
    }
  };
  const revoke = async (token) => {
    if (!(await confirmDialog({ title: t('profile.revokeTitle', { prefix: token.prefix }), message: t('profile.revokeMessage'), confirmLabel: t('profile.revoke'), danger: true }))) return;
    if (await act(() => meApi.revokeToken(token.id), t('profile.revoked'))) reload();
  };
  const env = (shell === 'bash' ? setup.env.bash : setup.env.powershell).replace('<your token>', fresh ?? '<your token>');
  return html`<div class="col" style="gap:14px">
    <p class="muted" style="margin:0">${tm('profile.claudeIntro')}</p>
    <div class="steps three">
      <div>${t('profile.step1')}</div>
      <div>${t('profile.step2')}</div>
      <div>${tm('profile.step3', { file: setup.commandFile })}</div>
    </div>
    ${fresh && html`<${Callout} kind="ok">${tm('profile.newToken', { token: html`<b class="mono" style="user-select:all">${fresh}</b>` })}<//>`}
    <div class="row wrap">
      <button type="button" class="btn orange" onClick=${create}><${Icon} name="plus" size=${14} />${t('profile.createToken')}</button>
      ${tokens.map((token) => html`<span key=${token.id} class="chip mono" title=${t('profile.tokenCreated', { ago: timeAgo(token.created_at) }) + (token.last_used_at ? t('profile.tokenUsed', { ago: timeAgo(token.last_used_at) }) : t('profile.tokenUnused'))}>${token.prefix}… <button type="button" class="icon-btn small" style="width:18px;height:18px" onClick=${() => revoke(token)}><${Icon} name="x" size=${11} /></button></span>`)}
    </div>
    <div class="row"><span class="label">${t('profile.shell')}</span><${Segmented} value=${shell} onChange=${setShell} options=${[{ value: 'powershell', label: 'PowerShell' }, { value: 'bash', label: 'bash / zsh' }]} /></div>
    <${CopyBlock} label=${shell === 'bash' ? t('profile.bashrc') : t('profile.runOnce')} text=${env} />
    <${CopyBlock} label=${setup.commandFile} text=${setup.commandText} />
  </div>`;
}

export function Profile() {
  const user = useStore((s) => s.session.user);
  const siteLanguage = useStore((s) => s.meta?.language ?? 'en');
  const [f, setF] = useState({ name: user.name, email: user.email, notify: user.notify, shell: user.shell, language: user.language ?? 'auto' });
  const [pw, setPw] = useState({ current: '', next: '' });
  const saveProfile = async () => {
    const u = await act(() => meApi.update(f));
    if (!u) return;
    // A new language shows at once, and "saved" is said in it.
    setState((s) => ({ session: { ...s.session, user: u } }));
    toast(t('profile.saved'));
  };
  const savePassword = async () => {
    if (await act(() => meApi.password(pw), t('profile.passwordChanged'))) setPw({ current: '', next: '' });
  };
  return html`<main class="page narrow">
    <div class="page-head">
      <${Avatar} user=${user} size="lg" />
      <div class="grow">
        <h1 class="display">${user.name}</h1>
      </div>
    </div>
    <div class="col" style="gap:18px">
      <section class="card"><div class="card-head"><span class="eyebrow">${t('profile.account')}</span><span class="spacer"></span><span class="faint mono">@${user.username}</span></div><div class="card-body col" style="gap:14px">
        <div class="grid-2">
          <div class="field"><label>${t('field.name')}</label><input class="input" value=${f.name} onInput=${(e) => setF({ ...f, name: e.target.value })} /></div>
          <div class="field"><label>${t('field.email')}</label><input class="input" type="email" value=${f.email} onInput=${(e) => setF({ ...f, email: e.target.value })} /></div>
        </div>
        <label class="row"><${Switch} on=${f.notify} onChange=${(v) => setF({ ...f, notify: v })} /><span>${t('profile.notify')}</span></label>
        <div class="field"><label>${t('profile.commandsFor')}</label><${Segmented} value=${f.shell} onChange=${(v) => setF({ ...f, shell: v })} options=${[{ value: 'auto', label: t('profile.detect') }, { value: 'powershell', label: 'PowerShell' }, { value: 'bash', label: 'bash' }]} /></div>
        <div class="field"><label>${t('field.language')}</label><${Segmented} value=${f.language} onChange=${(v) => setF({ ...f, language: v })} options=${[{ value: 'auto', label: t('profile.languageSite') }, ...LANGUAGES.map((l) => ({ value: l.id, label: html`<span lang=${l.id}>${l.name}</span>` }))]} /><span class="hint">${t('profile.languageHint', { name: t(`lang.${siteLanguage}`) })}</span></div>
        <div class="row"><button type="button" class="btn light" onClick=${saveProfile}>${t('common.save')}</button></div>
      </div></section>

      <section class="card"><div class="card-head"><span class="eyebrow">${t('field.password')}</span></div><div class="card-body col" style="gap:14px">
        <div class="grid-2">
          <div class="field"><label>${t('profile.current')}</label><input class="input" type="password" autocomplete="current-password" value=${pw.current} onInput=${(e) => setPw({ ...pw, current: e.target.value })} /></div>
          <div class="field"><label>${t('profile.new')}</label><input class="input" type="password" autocomplete="new-password" value=${pw.next} onInput=${(e) => setPw({ ...pw, next: e.target.value })} /></div>
        </div>
        <div class="row wrap"><button type="button" class="btn" disabled=${pw.next.length < 8} onClick=${savePassword}>${t('profile.change')}</button><span class="faint" style="font-size:13px">${t('profile.signedOut')}</span></div>
      </div></section>

      <section class="card"><div class="card-head"><span class="eyebrow">${t('profile.versions')}</span></div><div class="card-body"><${AgentVersions} /></div></section>

      <section class="card"><div class="card-head"><span class="eyebrow">${t('profile.connection')}</span><span class="spacer"></span><span class="chip">${t('common.optional')}</span></div><div class="card-body"><${ClaudeCode} /></div></section>
    </div>
  </main>`;
}

export { Markdown };
