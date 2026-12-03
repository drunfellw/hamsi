// Email notifications about assigned tasks. Every send is best-effort: a
// missing or failing SMTP setup never blocks the action that triggered it.

import { layout } from './mail.js';
import { t } from './i18n.js';

export class Notify {
  /** @param {import('./app.js').App} app */
  constructor(app) {
    this.app = app;
  }

  baseUrl() {
    return (this.app.settings.get('site.baseUrl') || this.app.config.baseUrl || '').replace(/\/+$/, '');
  }

  /**
   * Invite and reset emails need a link back to Hamsi. It comes only from the
   * configured public URL, never from a request's Host header, which anyone
   * can fake to send a victim a reset link to their own site.
   */
  canSendLinks() {
    return this.app.mail.enabled() && Boolean(this.baseUrl());
  }

  taskUrl(row) {
    const base = this.baseUrl();
    return base ? `${base}/#/task/${this.app.tasks.key(row.id)}` : '';
  }

  modelLabel(id) {
    const m = (this.app.settings.get('models.list') ?? []).find((x) => x.id === id);
    return m ? m.label : id;
  }

  rows(row, lang) {
    const task = this.app.tasks.toJSON(row);
    return [
      [t(lang, 'mail.task'), `${task.key} · ${task.title}`],
      [t(lang, 'mail.project'), task.project.name],
      [t(lang, 'mail.priority'), task.priority],
      [t(lang, 'mail.model'), this.modelLabel(task.model)],
      ...(task.dueDate ? [[t(lang, 'mail.due'), task.dueDate]] : []),
    ];
  }

  // Every email is in its reader's language.

  assigned(row, actor) {
    if (!this.app.settings.get('notify.assigned') || !row.assignee_id || !row.a_notify || !row.a_email) return;
    const lang = this.app.language({ language: row.a_language });
    const key = this.app.tasks.key(row.id);
    const url = this.taskUrl(row);
    const content = layout({
      lang,
      title: t(lang, 'mail.assigned.title', { key }),
      intro: t(lang, 'mail.assigned.intro', { actor: actor?.name ?? t(lang, 'mail.someone'), project: row.p_name }),
      rows: this.rows(row, lang),
      button: url ? { label: t(lang, 'mail.openTask'), url } : null,
      footer: t(lang, 'mail.assigned.footer'),
    });
    this.app.mail.send({ email: row.a_email, name: row.a_name }, t(lang, 'mail.assigned.subject', { key, title: row.title }), content);
  }

  changesRequested(row, actor, note, stage = 'review') {
    if (!this.app.settings.get('notify.changes') || !row.assignee_id || !row.a_notify || !row.a_email || row.assignee_id === actor?.id) return;
    const lang = this.app.language({ language: row.a_language });
    const key = this.app.tasks.key(row.id);
    const url = this.taskUrl(row);
    let intro = t(lang, 'mail.changes.intro', { actor: actor?.name ?? t(lang, 'mail.reviewer'), key });
    if (stage !== 'review') intro += ` ${t(lang, 'mail.changes.from', { stage: t(lang, `stageName.${stage}`) })}`;
    // The agent's report can be long: the email carries its start, the task the rest.
    const short = note && note.length > 600 ? `${note.slice(0, 600)}…` : note;
    const content = layout({
      lang,
      title: t(lang, 'mail.changes.title', { key }),
      intro: short ? `${intro} ${t(lang, 'mail.changes.note', { note: short })}` : intro,
      rows: this.rows(row, lang),
      button: url ? { label: t(lang, 'mail.openTask'), url } : null,
    });
    this.app.mail.send({ email: row.a_email, name: row.a_name }, t(lang, 'mail.changes.subject', { key, title: row.title }), content);
  }

  /** The task reached a check (or a design is ready) with a person named for it: tell them it is their turn. */
  check(row, actor) {
    if (!this.app.settings.get('notify.assigned') || !row) return;
    const reviewer = { id: row.reviewer_id, email: row.rv_email, name: row.rv_name, notify: row.rv_notify, language: row.rv_language };
    const who =
      (row.status === 'review' || (row.status === 'design' && row.design_ready)) && !row.review_agent && row.reviewer_id
        ? reviewer
        : row.status === 'test' && !row.test_agent && row.tester_id
          ? { id: row.tester_id, email: row.ts_email, name: row.ts_name, notify: row.ts_notify, language: row.ts_language }
          : null;
    if (!who || !who.email || !who.notify || who.id === actor?.id) return;
    const lang = this.app.language({ language: who.language });
    const key = this.app.tasks.key(row.id);
    const url = this.taskUrl(row);
    const content = layout({
      lang,
      title: t(lang, `mail.check.${row.status}.title`, { key }),
      intro: t(lang, 'mail.check.intro', { key, project: row.p_name }),
      rows: this.rows(row, lang),
      button: url ? { label: t(lang, 'mail.openTask'), url } : null,
      footer: t(lang, 'mail.assigned.footer'),
    });
    this.app.mail.send({ email: who.email, name: who.name }, t(lang, `mail.check.${row.status}.subject`, { key, title: row.title }), content);
  }

  /** A person approved the design: the assignee runs the task again, and the agent builds it. */
  designApproved(row, actor, note = '') {
    if (!this.app.settings.get('notify.changes') || !row?.assignee_id || !row.a_notify || !row.a_email || row.assignee_id === actor?.id) return;
    const lang = this.app.language({ language: row.a_language });
    const key = this.app.tasks.key(row.id);
    const url = this.taskUrl(row);
    const short = note && note.length > 600 ? `${note.slice(0, 600)}…` : note;
    const intro = t(lang, 'mail.design.intro', { actor: actor?.name ?? t(lang, 'mail.someone'), key });
    const content = layout({
      lang,
      title: t(lang, 'mail.design.title', { key }),
      intro: short ? `${intro} ${t(lang, 'mail.changes.note', { note: short })}` : intro,
      rows: this.rows(row, lang),
      button: url ? { label: t(lang, 'mail.openTask'), url } : null,
    });
    this.app.mail.send({ email: row.a_email, name: row.a_name }, t(lang, 'mail.design.subject', { key, title: row.title }), content);
  }

  async submitted(row, actor) {
    const key = this.app.tasks.key(row.id);
    const recipients = new Map();
    const creator = row.created_by ? await this.app.users.get(row.created_by) : null;
    if (creator && creator.notify && creator.id !== actor?.id) recipients.set(creator.id, creator);
    if (this.app.settings.get('tasks.approval') === 'admin') {
      for (const a of await this.app.users.admins()) if (a.notify && a.id !== actor?.id) recipients.set(a.id, a);
    }
    const url = this.taskUrl(row);
    for (const u of recipients.values()) {
      const lang = this.app.language(u);
      const content = layout({
        lang,
        title: t(lang, 'mail.submitted.title', { key }),
        intro: t(lang, 'mail.submitted.intro', { assignee: row.a_name ?? t(lang, 'mail.assignee'), key, project: row.p_name }),
        rows: this.rows(row, lang),
        button: url ? { label: t(lang, 'mail.submitted.button'), url } : null,
      });
      this.app.mail.send({ email: u.email, name: u.name }, t(lang, 'mail.submitted.subject', { key, title: row.title }), content);
    }
  }

  invite(user, token) {
    const lang = this.app.language(user);
    const base = this.baseUrl();
    const url = base ? `${base}/#/welcome?token=${encodeURIComponent(token)}` : '';
    const content = layout({
      lang,
      title: t(lang, 'mail.invite.title', { name: user.name }),
      intro: t(lang, 'mail.invite.intro', { username: user.username }),
      button: url ? { label: t(lang, 'mail.invite.button'), url } : null,
      footer: t(lang, 'mail.invite.footer'),
    });
    return this.app.mail.sendNow({ email: user.email, name: user.name }, t(lang, 'mail.invite.subject'), content);
  }

  reset(user, token) {
    const lang = this.app.language(user);
    const base = this.baseUrl();
    const url = base ? `${base}/#/welcome?token=${encodeURIComponent(token)}` : '';
    const content = layout({
      lang,
      title: t(lang, 'mail.reset.title'),
      intro: t(lang, 'mail.reset.intro', { username: user.username }),
      button: url ? { label: t(lang, 'mail.reset.button'), url } : null,
      footer: t(lang, 'mail.reset.footer'),
    });
    return this.app.mail.sendNow({ email: user.email, name: user.name }, t(lang, 'mail.reset.title'), content);
  }
}
