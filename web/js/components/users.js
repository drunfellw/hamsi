// Users (admins only): register people with their email, roles, access.
import { html, useState } from '../lib.js';
import { Icon, Avatar, Modal, Callout, MenuButton, Segmented, Switch, Spinner } from './ui.js';
import { useStore, useLoad, usersApi, loadUsers, openModal, closeModal, act, confirmDialog, toast, bump } from '../store.js';
import { cx, timeAgo, copyText } from '../util.js';
import { api } from '../api.js';
import { t } from '../i18n.js';

export function Users() {
  const me = useStore((s) => s.session.user);
  const usersVersion = useStore((s) => s.versions.users);
  const { data: users, reload } = useLoad(() => api.get('/api/users'), [usersVersion]);
  const refresh = () => {
    reload();
    loadUsers();
  };
  const toggle = async (u, patch, msg) => {
    if (await act(() => usersApi.update(u.id, patch), msg)) refresh();
  };
  const reset = async (u) => {
    const r = await act(() => usersApi.password(u.id, {}));
    if (r) openModal('user', { linkFor: u, link: r.link, emailed: r.emailed });
  };
  const remove = async (u) => {
    if (!(await confirmDialog({ title: t('users.deleteTitle', { name: u.name }), message: t('users.deleteMessage'), confirmLabel: t('users.deleteButton'), danger: true }))) return;
    if (await act(() => usersApi.remove(u.id), t('users.deleted', { name: u.name }))) refresh();
  };
  return html`<main class="page">
    <div class="page-head">
      <div class="grow">
        <h1 class="display">${t('nav.users')}</h1>
      </div>
      <button type="button" class="btn light" onClick=${() => openModal('user', { onDone: refresh })}><${Icon} name="plus" size=${14} />${t('users.register')}</button>
    </div>
    ${!users
      ? html`<${Spinner} />`
      : html`<div class="table-wrap"><div class="table-scroll" style="max-height:none">
          <table class="data">
            <thead><tr><th>${t('field.name')}</th><th>${t('field.username')}</th><th>${t('field.email')}</th><th>${t('users.role')}</th><th>${t('users.openTasks')}</th><th>${t('users.lastSignIn')}</th><th>${t('users.alerts')}</th><th></th></tr></thead>
            <tbody>
              ${users.map(
                (u) => html`<tr key=${u.id} style=${{ opacity: u.active ? 1 : 0.5 }}>
                  <td><span class="row" style="gap:10px"><${Avatar} user=${u} />${u.name}${u.id === me.id ? html` <span class="chip">${t('users.you')}</span>` : ''}${!u.active ? html` <span class="chip">${t('users.inactive')}</span>` : ''}</span></td>
                  <td class="mono" style="font-size:13px">@${u.username}</td>
                  <td>${u.email}</td>
                  <td>${u.role === 'admin' ? html`<span class="chip solid-orange">${t('users.admin')}</span>` : html`<span class="chip">${t('users.member')}</span>`}</td>
                  <td class="mono">${u.openTasks}</td>
                  <td class="faint">${u.lastLoginAt ? timeAgo(u.lastLoginAt) : u.hasPassword ? t('users.never') : t('users.invited')}</td>
                  <td><${Switch} on=${u.notify} onChange=${(v) => toggle(u, { notify: v }, v ? t('users.alertsOn') : t('users.alertsOff'))} /></td>
                  <td style="text-align:right">
                    <${MenuButton}
                      items=${[
                        { label: t('common.edit'), icon: 'edit', onClick: () => openModal('user', { user: u, onDone: refresh }) },
                        { label: u.hasPassword ? t('users.resetLink') : t('users.signInLink'), icon: 'lock', onClick: () => reset(u) },
                        u.id !== me.id && { label: u.role === 'admin' ? t('users.makeMember') : t('users.makeAdmin'), icon: 'user', onClick: () => toggle(u, { role: u.role === 'admin' ? 'member' : 'admin' }, t('users.roleChanged')) },
                        u.id !== me.id && { label: u.active ? t('users.deactivate') : t('users.activate'), icon: 'xCircle', onClick: () => toggle(u, { active: !u.active }, u.active ? t('users.deactivated') : t('users.activated')) },
                        u.id !== me.id && { sep: true },
                        u.id !== me.id && { label: t('common.delete'), icon: 'trash', danger: true, onClick: () => remove(u) },
                      ]}
                    />
                  </td>
                </tr>`,
              )}
            </tbody>
          </table>
        </div></div>`}
  </main>`;
}

function LinkResult({ who, link, emailed }) {
  return html`<div class="col">
    ${emailed
      ? html`<${Callout} kind="ok">${t('users.emailed', { name: who.name })}<//>`
      : html`<${Callout} kind="warn">${t('users.notEmailed', { name: who.name })}<//>`}
    <div class="row"><input class="input mono" readonly value=${link} onFocus=${(e) => e.target.select()} /><button type="button" class="btn" onClick=${async () => (await copyText(link)) && toast(t('common.linkCopied'))}><${Icon} name="copy" size=${14} />${t('common.copy')}</button></div>
  </div>`;
}

export function UserModal({ user, onDone, linkFor, link, emailed }) {
  // Invite emails need both SMTP and the public URL (for the link in them).
  const mailEnabled = useStore((s) => s.meta?.mailLinks);
  const editing = Boolean(user);
  const [f, setF] = useState({ name: user?.name ?? '', username: user?.username ?? '', email: user?.email ?? '', role: user?.role ?? 'member', notify: user?.notify ?? true });
  const [how, setHow] = useState(mailEnabled ? 'invite' : 'link');
  const [password, setPassword] = useState('');
  const [result, setResult] = useState(linkFor ? { user: linkFor, link, emailed } : null);
  const [busy, setBusy] = useState(false);
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });
  const suggested = f.name.trim().split(/\s+/)[0]?.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/ı/g, 'i').replace(/[^a-z0-9]/g, '') ?? '';

  if (result) {
    return html`<${Modal} title=${t('users.accessLink')} footer=${html`<button type="button" class="btn light" onClick=${closeModal}>${t('common.done')}</button>`}>
      <${LinkResult} who=${result.user} link=${result.link} emailed=${result.emailed} />
    <//>`;
  }

  const save = async () => {
    setBusy(true);
    const body = { ...f, username: f.username || suggested };
    if (editing) {
      const r = await act(() => usersApi.update(user.id, body), t('common.saved'));
      setBusy(false);
      if (r) {
        onDone?.();
        closeModal();
      }
      return;
    }
    const r = await act(() => usersApi.create({ ...body, password: how === 'password' ? password : undefined, sendInvite: how === 'invite' }), (r) => t('users.registered', { name: r.user.name }));
    setBusy(false);
    if (!r) return;
    onDone?.();
    bump('users');
    if (r.invite) setResult({ user: r.user, link: r.invite.link, emailed: r.invite.emailed });
    else closeModal();
  };

  return html`<${Modal}
    title=${editing ? t('users.editUser') : t('users.register')}
    footer=${html`<button type="button" class="btn" onClick=${closeModal}>${t('common.cancel')}</button><button type="button" class="btn light" disabled=${busy || !f.name.trim() || !f.email.trim() || (how === 'password' && !editing && password.length < 8)} onClick=${save}>${editing ? t('common.save') : t('users.registerButton')}</button>`}
  >
    <div class="grid-2">
      <div class="field"><label>${t('users.fullName')}</label><input class="input" autofocus value=${f.name} onInput=${set('name')} placeholder="Ayşe Yılmaz" /></div>
      <div class="field"><label>${t('field.username')}</label><input class="input mono" value=${f.username} onInput=${set('username')} placeholder=${suggested || 'ayse'} /></div>
    </div>
    <div class="field"><label>${t('field.email')}</label><input class="input" type="email" value=${f.email} onInput=${set('email')} placeholder=${t('users.emailPlaceholder')} /></div>
    <div class="row wrap" style="gap:18px">
      <div class="field"><label>${t('users.role')}</label><${Segmented} value=${f.role} onChange=${(v) => setF({ ...f, role: v })} options=${[{ value: 'member', label: t('users.memberOption') }, { value: 'admin', label: t('users.adminOption') }]} /></div>
      <label class="check" style="margin-top:18px"><input type="checkbox" checked=${f.notify} onChange=${(e) => setF({ ...f, notify: e.target.checked })} />${t('users.notifyThem')}</label>
    </div>
    ${!editing &&
    html`<div class="field"><label>${t('users.how')}</label>
      <${Segmented} value=${how} onChange=${setHow} options=${[...(mailEnabled ? [{ value: 'invite', label: t('users.howInvite') }] : []), { value: 'link', label: t('users.howLink') }, { value: 'password', label: t('users.howPassword') }]} />
      ${how === 'password' && html`<input class="input" type="password" autocomplete="new-password" placeholder=${t('users.passwordPlaceholder')} value=${password} onInput=${(e) => setPassword(e.target.value)} style="margin-top:8px" />`}
    </div>`}
  <//>`;
}

export { cx };
