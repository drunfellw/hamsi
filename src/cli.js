// hamsi serve | admin create | admin reset-password | demo | backup | restore | agents | help

import fs from 'node:fs';
import path from 'node:path';
import readline from 'node:readline';
import { App } from './app.js';
import { startServer } from './server.js';
import { checkAgents } from './agents.js';
import { loadEnv, describeUrl, connectionError } from './setup.js';
import { writeBackup, restoreBackup } from './transfer.js';

/** "1 person, 2 projects and 5 tasks" */
const countOf = (c) => `${c.users} ${c.users === 1 ? 'person' : 'people'}, ${c.projects} ${c.projects === 1 ? 'project' : 'projects'} and ${c.tasks} ${c.tasks === 1 ? 'task' : 'tasks'}`;
const pkg = JSON.parse(fs.readFileSync(new URL('../package.json', import.meta.url), 'utf8'));

function parseArgs(argv) {
  const out = { _: [], flags: {} };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a.startsWith('--')) {
      const eq = a.indexOf('=');
      if (eq !== -1) out.flags[a.slice(2, eq)] = a.slice(eq + 1);
      else if (i + 1 < argv.length && !argv[i + 1].startsWith('--')) out.flags[a.slice(2)] = argv[++i];
      else out.flags[a.slice(2)] = true;
    } else out._.push(a);
  }
  return out;
}

export function loadConfig(flags = {}) {
  const env = process.env;
  const bool = (v) => (v === undefined || v === '' ? null : /^(1|true|yes|on)$/i.test(String(v)));
  return {
    dataDir: path.resolve(String(flags.data ?? env.HAMSI_DATA_DIR ?? path.join(process.cwd(), 'hamsi-data'))),
    // PostgreSQL. Empty until the setup screen (or you) writes it into .env.
    databaseUrl: String(env.DATABASE_URL ?? '').trim(),
    dbPoolMax: Number(env.HAMSI_DB_POOL) || 10,
    envFile: path.resolve(String(flags.env ?? env.HAMSI_ENV_FILE ?? path.join(process.cwd(), '.env'))),
    port: Number(flags.port ?? env.HAMSI_PORT ?? env.PORT ?? 4747),
    host: String(flags.host ?? env.HAMSI_HOST ?? '0.0.0.0'),
    baseUrl: String(flags['base-url'] ?? env.HAMSI_BASE_URL ?? '').replace(/\/+$/, ''),
    trustProxy: bool(flags['trust-proxy'] ?? env.HAMSI_TRUST_PROXY) ?? false,
    secureCookies: bool(env.HAMSI_SECURE_COOKIES),
    admin: {
      username: env.HAMSI_ADMIN_USERNAME,
      password: env.HAMSI_ADMIN_PASSWORD,
      email: env.HAMSI_ADMIN_EMAIL,
      name: env.HAMSI_ADMIN_NAME,
    },
  };
}

/** Ask in the terminal. A hidden answer shows one * per character, also after a backspace. */
export function ask(question, { hidden = false, input = process.stdin, output = process.stdout } = {}) {
  return new Promise((resolve) => {
    const rl = readline.createInterface({ input, output, terminal: true });
    if (hidden) {
      rl._writeToOutput = (s) => {
        // readline redraws the whole line (question + answer) after edits.
        if (s.includes(question)) rl.output.write(question + '*'.repeat([...rl.line].length));
        else if (/^[\r\n]+$/.test(s)) rl.output.write(s);
        else rl.output.write('*'.repeat([...s].length));
      };
    }
    rl.question(question, (answer) => {
      rl.close();
      resolve(answer.trim());
    });
  });
}

/** The address people open, as `serve` prints it. */
function siteUrl(config, port = config.port) {
  const shown = config.host === '0.0.0.0' || config.host === '::' ? 'localhost' : config.host;
  return config.baseUrl || `http://${shown}:${port}`;
}

/** The app with its database, for the commands that need one. */
async function openApp(config) {
  if (!config.databaseUrl) {
    throw new Error(`Hamsi has no database yet. Start it with "hamsi serve" and finish the setup screen, or put DATABASE_URL in ${config.envFile}.`);
  }
  try {
    return await App.open(config);
  } catch (err) {
    throw new Error(`Could not open the database at ${describeUrl(config.databaseUrl)}: ${connectionError(err, config.databaseUrl).message}`);
  }
}

async function serve(args) {
  const config = loadConfig(args.flags);
  const s = await startServer(config).catch((err) => {
    if (err.code === 'EADDRINUSE') {
      throw new Error(`Port ${config.port} is already in use. Hamsi may already be running: open ${siteUrl(config)}. Otherwise stop the other program, or start Hamsi on another port with --port ${config.port + 1}.`);
    }
    if (err.code === 'EACCES') throw new Error(`Not allowed to listen on port ${config.port}. Ports below 1024 need extra rights; use a port like 4747 behind nginx.`);
    if (config.databaseUrl && !err.status) {
      throw new Error(`Could not open the database at ${describeUrl(config.databaseUrl)}: ${connectionError(err, config.databaseUrl).message} Check DATABASE_URL in ${config.envFile}.`);
    }
    throw err;
  });
  const url = siteUrl(config, s.port);
  console.log(`\n  HAMSI  v${pkg.version}`);
  console.log(`  ▸ ${url}${config.host === '0.0.0.0' ? `   (listening on all interfaces, port ${s.port})` : ''}`);
  console.log(`  ▸ data      ${config.dataDir}`);
  console.log(`  ▸ database  ${s.database ? describeUrl(s.database) : 'not set up yet'}`);
  if (s.imported) console.log(`  ▸ brought over ${countOf(s.imported)} from ${s.imported.file} (now hamsi.db.imported)`);
  if (s.createdAdmin) console.log(`  ▸ created admin "${s.createdAdmin}" from HAMSI_ADMIN_* variables`);
  if (s.setupCode) {
    const what = s.database ? 'create the admin account' : 'connect the PostgreSQL database';
    console.log(`\n  First run. Open ${url} and ${what} with this setup code:`);
    console.log(`\n      ${s.setupCode}\n`);
    console.log(`  (also saved in ${path.join(config.dataDir, 'setup-code.txt')})`);
  }
  console.log('');
  const stop = async () => {
    await s.close();
    process.exit(0);
  };
  process.on('SIGINT', stop);
  process.on('SIGTERM', stop);
}

/** Say exactly what to type on the sign-in page: the username, or the email as stored. */
function signInHint(config, user) {
  if (user) console.log(`    Sign in at ${siteUrl(config)} with the username "${user.username}" or the email ${user.email}.`);
}

async function admin(args) {
  const [sub, username] = args._;
  const config = loadConfig(args.flags);
  if (sub !== 'create' && sub !== 'reset-password') throw new Error('Usage: hamsi admin create <username> | hamsi admin reset-password <username>');
  if (sub === 'create' && !username) throw new Error('Usage: hamsi admin create <username> --email you@company.com [--name "Full Name"] [--password …]');
  const app = await openApp(config);
  try {
    if (sub === 'create') {
      const email = args.flags.email || (process.stdin.isTTY ? await ask('  Email: ') : '');
      const password = args.flags.password || (process.stdin.isTTY ? await ask('  Password (8+ characters): ', { hidden: true }) : '');
      const existing = await app.users.byUsername(username);
      if (existing) {
        const name = typeof args.flags.name === 'string' ? args.flags.name : '';
        await app.users.update(existing.id, { role: 'admin', active: true, ...(email ? { email } : {}), ...(name ? { name } : {}) });
        if (password) await app.users.setPassword(existing.id, password);
        const changes = [name && `the name ${name}`, email && `the email ${email}`, password && 'a new password'].filter(Boolean);
        console.log(`  ✓ ${username} is an admin${changes.length ? `, with ${changes.join(' and ')}` : ''}.`);
      } else {
        await app.users.create({ username, email, name: args.flags.name || username, password, role: 'admin' });
        console.log(`  ✓ Created admin ${username}.`);
      }
      await app.bootstrap();
      signInHint(config, await app.users.byUsername(username));
    } else {
      const user = await app.users.byUsername(username ?? '');
      if (!user) throw new Error(`No user called "${username}".`);
      const password = args.flags.password || (process.stdin.isTTY ? await ask('  New password: ', { hidden: true }) : '');
      await app.users.setPassword(user.id, password);
      await app.auth.destroyUserSessions(user.id);
      console.log(`  ✓ Password changed for ${username}. Their sessions were signed out.`);
      signInHint(config, user);
    }
  } finally {
    await app.close();
  }
}

async function demo(args) {
  const { seedDemo } = await import('./demo.js');
  const app = await openApp(loadConfig(args.flags));
  try {
    const result = await seedDemo(app);
    console.log(`  ✓ Created the demo project "${result.project}" with ${result.tasks} tasks and ${result.users} demo users (no passwords).`);
    console.log('    Start the server with `node bin/hamsi.js serve` and sign in as your admin.');
  } finally {
    await app.close();
  }
}

/**
 * Are Claude Code and Codex up to date? Asks npm for the latest releases and
 * reads the versions installed here. Neither has to be installed (on a server
 * they usually are not): people run them on their own computers.
 */
async function agents() {
  const { tools } = await checkAgents({ refresh: true });
  const pad = (s, n) => String(s).padEnd(n);
  console.log('');
  for (const t of tools) {
    const here = t.here ? `here ${t.here}` : 'not installed here';
    const newest = t.latest ? `latest ${t.latest}` : 'latest: unknown';
    const state = t.error ? `✗ ${t.error}` : !t.here ? `install: ${t.install}` : t.upToDate ? '✓ up to date' : `↑ update: ${t.update}`;
    console.log(`  ${pad(t.name, 12)} ${pad(here, 22)} ${pad(newest, 16)} ${state}`);
  }
  console.log(`\n  To update on each person's computer: ${tools.map((t) => t.update).join('  ·  ')}`);
}

/** The database as JSON (read at one moment, safe while Hamsi runs), the docs and the key. */
async function backup(args) {
  const app = await openApp(loadConfig(args.flags));
  try {
    const dest = await writeBackup(app, args._[0] ?? '.');
    console.log(`  ✓ Backed up Hamsi to ${dest}`);
    console.log('    To restore it into an empty database: hamsi restore <that folder>');
  } finally {
    await app.close();
  }
}

async function restore(args) {
  if (!args._[0]) throw new Error('Usage: hamsi restore <backup folder>');
  const app = await openApp(loadConfig(args.flags));
  try {
    const { counts, copied } = await restoreBackup(app, args._[0]);
    console.log(`  ✓ Restored ${counts.users} people, ${counts.projects} projects and ${counts.tasks} tasks.`);
    if (copied.length) console.log(`    Copied ${copied.join(' and ')} into ${app.dataDir}.`);
  } finally {
    await app.close();
  }
}

function help() {
  console.log(`
  HAMSI v${pkg.version}: assign tasks, generate Claude Code prompts, approve the work.

  Usage
    hamsi serve [--port 4747] [--host 0.0.0.0] [--data ./hamsi-data] [--base-url https://hamsi.example.com]
    hamsi admin create <username> --email <email> [--name "Full Name"] [--password …]
    hamsi admin reset-password <username> [--password …]
    hamsi demo                       add a sample project with tasks and history
    hamsi backup [folder]            copy the database, docs and key (safe while running)
    hamsi restore <folder>           load a backup into an empty database
    hamsi agents                     are Claude Code and Codex up to date? (neither has to be installed)

  Settings come from .env in this folder (the setup screen writes it) or the environment:
    DATABASE_URL (postgres://user:password@host:5432/hamsi), HAMSI_DATA_DIR, HAMSI_PORT, HAMSI_HOST,
    HAMSI_BASE_URL, HAMSI_TRUST_PROXY=1 (behind nginx), HAMSI_SECURE_COOKIES, HAMSI_DB_POOL,
    HAMSI_ADMIN_USERNAME / HAMSI_ADMIN_PASSWORD / HAMSI_ADMIN_EMAIL (first run)
`);
}

export async function main(argv) {
  const [cmd = 'serve', ...rest] = argv;
  const args = parseArgs(cmd.startsWith('--') ? argv : rest);
  try {
    // .env next to Hamsi (or --env <file>); variables already set win.
    loadEnv(path.resolve(String(args.flags.env ?? process.env.HAMSI_ENV_FILE ?? '.env')));
    if (cmd === 'serve' || cmd.startsWith('--')) {
      if (args.flags.version) return console.log(pkg.version);
      if (args.flags.help) return help();
      return await serve(args);
    }
    if (cmd === 'admin') return await admin(args);
    if (cmd === 'demo') return await demo(args);
    if (cmd === 'backup') return await backup(args);
    if (cmd === 'restore') return await restore(args);
    if (cmd === 'agents') return await agents();
    if (cmd === 'version' || cmd === '-v') return console.log(pkg.version);
    return help();
  } catch (err) {
    console.error(`  ✗ ${err.message}`);
    process.exitCode = 1;
  }
}
