// Wires the services together around one PostgreSQL database and one data folder.
//
//   PostgreSQL (DATABASE_URL)       users, projects, tasks, history, settings
//   <data>/secret.key               encrypts stored secrets (SMTP password)
//   <data>/projects/<slug>/docs/    a project's documentation (+ archive/), unless
//                                   it uses the docs folder in its code folder
//   <data>/trash/                   deleted docs and projects, recoverable by hand

import fs from 'node:fs';
import path from 'node:path';
import { EventEmitter } from 'node:events';
import { connect, migrate } from './db.js';
import { Settings } from './settings.js';
import { Auth } from './auth.js';
import { Users } from './users.js';
import { Projects } from './projects.js';
import { Tasks } from './tasks.js';
import { Archive } from './archive.js';
import { Attachments } from './attachments.js';
import { Mailer } from './mail.js';
import { Notify } from './notify.js';
import { Reports } from './reports.js';
import { Runs } from './runs.js';
import { importOldData } from './transfer.js';
import { setupCode, checkSetupCode, clearSetupCode } from './setup.js';
import { LANGUAGES } from './i18n.js';

export class App {
  /**
   * Connect, bring the schema up to date and load the settings. `config.db`
   * is an open database (tests); otherwise `config.databaseUrl` names one.
   */
  static async open(config) {
    const app = new App(config);
    try {
      await app.init();
    } catch (err) {
      await app.close().catch(() => {});
      throw err;
    }
    return app;
  }

  constructor(config) {
    this.config = config;
    this.dataDir = path.resolve(config.dataDir);
    fs.mkdirSync(path.join(this.dataDir, 'projects'), { recursive: true });
    this.bus = new EventEmitter();
    this.bus.setMaxListeners(1000);
  }

  async init() {
    if (!this.config.db && !this.config.databaseUrl) throw new Error('No database: set DATABASE_URL.');
    this.db = this.config.db ?? connect(this.config.databaseUrl, { max: this.config.dbPoolMax || 10 });
    this.schema = await migrate(this.db);
    this.settings = new Settings(this.db, this.dataDir);
    this.auth = new Auth(this.db, () => this.settings.key());
    this.users = new Users(this.db);
    this.projects = new Projects(this.db, this.dataDir);
    this.tasks = new Tasks(this);
    this.archive = new Archive(this);
    this.attachments = new Attachments(this);
    this.mail = new Mailer(this);
    this.notify = new Notify(this);
    this.reports = new Reports(this);
    this.runs = new Runs(this);
    await this.settings.load();
    // Hamsi's SQLite data from before PostgreSQL comes over once, into an empty database.
    this.imported = await importOldData(this);
  }

  /** First run: create the admin from env vars, or issue a setup code. */
  async bootstrap() {
    if (await this.users.hasAdmin()) {
      clearSetupCode(this.dataDir);
      return { setupCode: null };
    }
    const a = this.config.admin ?? {};
    if (a.username && a.password) {
      await this.users.create({ username: a.username, password: a.password, email: a.email || `${a.username}@localhost`, name: a.name || a.username, role: 'admin' });
      clearSetupCode(this.dataDir);
      return { setupCode: null, createdAdmin: a.username };
    }
    return { setupCode: setupCode(this.dataDir) };
  }

  checkSetupCode(code) {
    return checkSetupCode(this.dataDir, code);
  }

  /** The language someone reads Hamsi in: their own choice in Profile, else the site's. */
  language(user) {
    return LANGUAGES.includes(user?.language) ? user.language : this.settings.get('site.language');
  }

  async close() {
    this.reports?.stop();
    await this.db?.close();
    this.db = null;
  }
}
