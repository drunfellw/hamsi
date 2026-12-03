// Sign in, first-run setup, invitation / password reset, forgot password.
import { html, useState, useEffect } from '../lib.js';
import { Icon, Callout, Spinner, Segmented, Switch } from './ui.js';
import { useStore, setState, signedIn, go, fail, toast, logout, chooseLanguage } from '../store.js';
import { api } from '../api.js';
import { t, tm, language, LANGUAGES } from '../i18n.js';

/** English or Türkçe before signing in. Each name carries its own lang, so CSS upper-cases it right. */
function LanguageSwitch() {
  const lang = useStore((s) => s.lang);
  return html`<${Segmented} value=${lang} onChange=${chooseLanguage} options=${LANGUAGES.map((l) => ({ value: l.id, label: html`<span lang=${l.id}>${l.name}</span>` }))} />`;
}

function Brand() {
  return html`<div class="row wrap" style="gap:10px;margin-bottom:18px"><img src="icon.svg" alt="" style="width:34px;height:34px;border-radius:9px" /><b style="font-size:17px;font-weight:600">Hamsi</b><span class="spacer"></span><${LanguageSwitch} /></div>`;
}

/** A password field you can peek into, which also says when Caps Lock is on. */
function PasswordInput({ value, onInput, autocomplete = 'current-password', autofocus = false, placeholder }) {
  const [show, setShow] = useState(false);
  const [caps, setCaps] = useState(false);
  const watch = (e) => setCaps(Boolean(e.getModifierState?.('CapsLock')));
  return html`<div class="pw">
      <input class="input" type=${show ? 'text' : 'password'} autocomplete=${autocomplete} autofocus=${autofocus} placeholder=${placeholder} value=${value} onInput=${onInput} onKeyDown=${watch} onKeyUp=${watch} />
      <button type="button" class="pw-eye" title=${show ? t('auth.hidePassword') : t('auth.showPassword')} aria-pressed=${show ? 'true' : 'false'} onClick=${() => setShow(!show)}><${Icon} name=${show ? 'xCircle' : 'eye'} size=${15} /></button>
    </div>
    ${caps && html`<span class="hint" style="color:var(--warning)">${t('auth.capsLock')}</span>`}`;
}

function Login() {
  const [login, setLogin] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const submit = async (e) => {
    e.preventDefault();
    setBusy(true);
    try {
      const r = await api.post('/api/login', { login, password });
      await signedIn(r.user);
    } catch (err) {
      fail(err);
    } finally {
      setBusy(false);
    }
  };
  return html`<form class="col" style="gap:14px" onSubmit=${submit}>
    <h1 class="auth-hero">${t('login.title')}</h1>
    <div class="field"><label>${t('login.login')}</label><input class="input" autofocus autocomplete="username" value=${login} onInput=${(e) => setLogin(e.target.value)} /></div>
    <div class="field"><label>${t('field.password')}</label><${PasswordInput} value=${password} onInput=${(e) => setPassword(e.target.value)} /></div>
    <button class="btn light large" disabled=${busy || !login || !password}>${busy ? t('login.busy') : t('login.submit')}</button>
    <a href="#/forgot" class="faint" style="font-size:13px">${t('login.forgot')}</a>
  </form>`;
}

function CodeField({ value, onInput }) {
  return html`<div class="field"><label>${t('setup.code')}</label><input class="input mono" autofocus autocomplete="off" placeholder=${t('setup.codeExample')} value=${value} onInput=${onInput} /><span class="hint">${tm('setup.codeHint')}</span></div>`;
}

/** First step on a new server: where the PostgreSQL database is. */
function DatabaseSetup({ onDone }) {
  const [f, setF] = useState({ code: '', host: 'localhost', port: '5432', database: 'hamsi', schema: '', user: '', password: '', ssl: false });
  const [busy, setBusy] = useState(false);
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });
  const submit = async (e) => {
    e.preventDefault();
    setBusy(true);
    try {
      const r = await api.post('/api/setup/database', f);
      await onDone(f.code, r);
    } catch (err) {
      fail(err);
    } finally {
      setBusy(false);
    }
  };
  return html`<form class="col" style="gap:14px" onSubmit=${submit}>
    <h1 class="auth-hero">${t('setupDb.title')}</h1>
    <${CodeField} value=${f.code} onInput=${set('code')} />
    <div class="grid-2">
      <div class="field"><label>${t('setupDb.host')}</label><input class="input mono" autocomplete="off" value=${f.host} onInput=${set('host')} /></div>
      <div class="field"><label>${t('setupDb.port')}</label><input class="input mono" inputmode="numeric" autocomplete="off" value=${f.port} onInput=${set('port')} /></div>
    </div>
    <div class="grid-2">
      <div class="field"><label>${t('setupDb.database')}</label><input class="input mono" autocomplete="off" value=${f.database} onInput=${set('database')} /></div>
      <div class="field"><label>${t('setupDb.schema')}</label><input class="input mono" autocomplete="off" placeholder="hamsi" value=${f.schema} onInput=${set('schema')} /></div>
    </div>
    <span class="hint" style="margin-top:-8px">${t('setupDb.schemaHint')}</span>
    <div class="grid-2">
      <div class="field"><label>${t('setupDb.user')}</label><input class="input mono" autocomplete="off" placeholder="postgres" value=${f.user} onInput=${set('user')} /></div>
      <div class="field"><label>${t('field.password')}</label><${PasswordInput} autocomplete="off" value=${f.password} onInput=${set('password')} /></div>
    </div>
    <div class="row" style="justify-content:space-between"><span>${t('setupDb.ssl')}</span><${Switch} on=${f.ssl} title=${t('setupDb.ssl')} onChange=${(ssl) => setF({ ...f, ssl })} /></div>
    <button class="btn orange large" disabled=${busy || !f.code || !f.host || !f.database || !f.user}>${busy ? t('setupDb.busy') : t('setupDb.submit')}</button>
  </form>`;
}

/** The database first (on a new server), then the admin account. */
function Setup() {
  const databaseRequired = useStore((s) => s.session?.databaseRequired);
  const [code, setCode] = useState('');
  const connected = async (typed, r) => {
    setCode(typed);
    toast(r.imported ? t('setupDb.imported', r.imported) : t('setupDb.connected'));
    // Data brought over from before has its admin: the next screen is sign-in.
    setState({ session: await api.get('/api/session') });
  };
  if (databaseRequired) return html`<${DatabaseSetup} onDone=${connected} />`;
  return html`<${AdminSetup} code=${code} />`;
}

function AdminSetup({ code }) {
  const [f, setF] = useState({ code, name: '', username: 'admin', email: '', password: '' });
  const [busy, setBusy] = useState(false);
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });
  const submit = async (e) => {
    e.preventDefault();
    setBusy(true);
    try {
      // The language picked on this screen becomes the site's.
      const r = await api.post('/api/setup', { ...f, language: language() });
      toast(t('setup.welcome'));
      await signedIn(r.user);
      go('/projects');
    } catch (err) {
      fail(err);
    } finally {
      setBusy(false);
    }
  };
  return html`<form class="col" style="gap:14px" onSubmit=${submit}>
    <h1 class="auth-hero">${t('setup.title')}</h1>
    ${!code && html`<${CodeField} value=${f.code} onInput=${set('code')} />`}
    <div class="grid-2">
      <div class="field"><label>${t('setup.name')}</label><input class="input" value=${f.name} onInput=${set('name')} /></div>
      <div class="field"><label>${t('field.username')}</label><input class="input mono" value=${f.username} onInput=${set('username')} /></div>
    </div>
    <div class="field"><label>${t('field.email')}</label><input class="input" type="email" value=${f.email} onInput=${set('email')} /></div>
    <div class="field"><label>${t('field.password')}</label><${PasswordInput} autocomplete="new-password" value=${f.password} onInput=${set('password')} /><span class="hint">${t('common.atLeast8')}</span></div>
    <button class="btn orange large" disabled=${busy}>${busy ? t('setup.busy') : t('setup.submit')}</button>
  </form>`;
}

function Welcome() {
  const token = useStore((s) => s.route.query.token);
  const [info, setInfo] = useState(null);
  const [password, setPassword] = useState('');
  const [again, setAgain] = useState('');
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    api.get('/api/welcome?token=' + encodeURIComponent(token ?? '')).then(setInfo, () => setInfo({ valid: false }));
  }, [token]);
  if (!info) return html`<${Spinner} />`;
  if (!info.valid) return html`<div class="col"><${Callout} kind="error">${t('welcome.invalid')}<//><a href="#/login">${t('common.backToSignIn')}</a></div>`;
  const submit = async (e) => {
    e.preventDefault();
    if (password !== again) return fail(new Error(t('welcome.different')));
    setBusy(true);
    try {
      const r = await api.post('/api/welcome', { token, password });
      toast(info.purpose === 'reset' ? t('welcome.changed') : t('welcome.hello', { name: r.user.name }));
      await signedIn(r.user);
    } catch (err) {
      fail(err);
    } finally {
      setBusy(false);
    }
  };
  return html`<form class="col" style="gap:14px" onSubmit=${submit}>
    <h1 class="auth-hero">${info.purpose === 'reset' ? t('welcome.titleReset') : t('welcome.title')}</h1>
    <p class="lede">${tm('welcome.lede', { name: info.name, username: info.username })}</p>
    <div class="field"><label>${t('welcome.new')}</label><${PasswordInput} autofocus=${true} autocomplete="new-password" value=${password} onInput=${(e) => setPassword(e.target.value)} /><span class="hint">${t('common.atLeast8')}</span></div>
    <div class="field"><label>${t('welcome.again')}</label><${PasswordInput} autocomplete="new-password" value=${again} onInput=${(e) => setAgain(e.target.value)} /></div>
    <button class="btn light large" disabled=${busy || password.length < 8}>${t('welcome.submit')}</button>
  </form>`;
}

function Forgot() {
  const [login, setLogin] = useState('');
  const [sent, setSent] = useState(null);
  const submit = async (e) => {
    e.preventDefault();
    try {
      setSent(await api.post('/api/forgot', { login }));
    } catch (err) {
      fail(err);
    }
  };
  if (sent) {
    return html`<div class="col">
      <h1 class="auth-hero">${t('forgot.title')}</h1>
      ${sent.mailEnabled
        ? html`<${Callout} kind="ok">${t('forgot.sent')}<//>`
        : html`<${Callout} kind="warn">${t('forgot.noMail')}<//>`}
      <a href="#/login">${t('common.backToSignIn')}</a>
    </div>`;
  }
  return html`<form class="col" style="gap:14px" onSubmit=${submit}>
    <h1 class="auth-hero">${t('forgot.title')}</h1>
    <div class="field"><label>${t('login.login')}</label><input class="input" autofocus value=${login} onInput=${(e) => setLogin(e.target.value)} /></div>
    <button class="btn light large" disabled=${!login}>${t('forgot.submit')}</button>
    <a href="#/login" class="faint" style="font-size:13px">${t('common.backToSignIn')}</a>
  </form>`;
}

/** A welcome or password-reset link, opened while someone is signed in. */
export function LinkWhileSignedIn() {
  const user = useStore((s) => s.session.user);
  return html`<main class="page narrow">
    <div class="card pad col" style="gap:14px;max-width:560px">
      <h3>${t('link.title')}</h3>
      <p class="lede">${tm('link.signedInAs', { name: user.name })}</p>
      <div class="row wrap">
        <button type="button" class="btn light" onClick=${() => logout({ keepRoute: true })}>${t('link.signOut')}</button>
        <button type="button" class="btn" onClick=${() => go('/')}>${t('link.stay')}</button>
      </div>
    </div>
  </main>`;
}

export function AuthScreen() {
  const session = useStore((s) => s.session);
  const route = useStore((s) => s.route);
  let body;
  if (session?.setupRequired) body = html`<${Setup} />`;
  else if (route.view === 'welcome') body = html`<${Welcome} />`;
  else if (route.view === 'forgot') body = html`<${Forgot} />`;
  else body = html`<${Login} />`;
  return html`<main class="auth">
    <div class="card auth-card">
      <${Brand} />
      ${body}
    </div>
    ${session?.version && html`<p class="faint" style="font-size:12px;margin-top:18px">Hamsi ${session.version}</p>`}
  </main>`;
}

export { Icon };
