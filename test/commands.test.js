// The copy-paste commands, run for real in the shells they are made for,
// with a stub `claude` or `codex` that records what it was given. Shells that
// are not installed are skipped.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';

import { buildCommands } from '../src/prompts.js';

const PROMPT = [
  '# TASK-0042 · A tricky prompt',
  "It's the team's \"main\" task: keep `code`, $HOME, ${PATH}, $(whoami) and %TEMP% as typed.",
  'Türkçe: ğüşıöç ĞÜŞİÖÇ · emoji ✅',
  "'@",
  "'@ | Out-Host",
  'HAMSI_TASK_0042',
  'EOF',
  'C:\\path\\to\\file and \\\\server\\share',
  ')" ; echo injected',
].join('\n');

// Claude Code and Codex: the same shape, a different program and model.
const AGENTS = [
  { agent: 'claude', model: 'claude-opus-5-5' },
  { agent: 'codex', model: 'gpt-6.1-sol' },
];

function tempDir() {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'hamsi-cmd-'));
}

function works(cmd, args) {
  try {
    return spawnSync(cmd, args, { stdio: 'ignore', timeout: 20_000 }).status === 0;
  } catch {
    return false;
  }
}

// The installed Claude Code or Codex, when there is one, has the last word on how
// it reads a command. An option that takes several values (`--add-dir
// <directories...>`) takes the prompt after it too, and the session opens idle.
const helps = new Map();
function assertAgentReads(agent, args) {
  if (!helps.has(agent)) {
    // A shell, because npm installs the agents as .cmd and .ps1 files on Windows.
    const r = spawnSync(`${agent} --help`, { shell: true, encoding: 'utf8', timeout: 30_000 });
    helps.set(agent, r.status === 0 ? r.stdout : null);
  }
  const help = helps.get(agent);
  if (!help) return; // not installed here
  assert.equal(args.length % 2, 1, 'options with their values, then the prompt');
  for (let i = 0; i < args.length - 1; i += 2) {
    assert.match(args[i], /^--?[\w-]+$/);
    // "--model <model>" (Claude Code) or "-m, --model <MODEL>" (Codex).
    const value = help.match(new RegExp(`^\\s+(?:-\\w, )?(?:--[\\w-]+, )*${args[i]}(?![\\w-])\\s*(<[^>\\n]*>(?:\\.\\.\\.)?)?`, 'm'))?.[1];
    assert.ok(value, `${agent} --help lists ${args[i]} with a value`);
    assert.ok(!value.includes('...'), `${agent} ${args[i]} ${value} takes several values, the prompt too`);
  }
  assert.ok(!args.at(-1).startsWith('-'), 'the prompt is not read as an option');
}

// On Windows `bash` on the PATH may be the WSL launcher, so look for Git Bash.
const posixShells =
  process.platform === 'win32'
    ? [process.env.HAMSI_TEST_BASH, 'C:\\Program Files\\Git\\bin\\bash.exe'].filter((p) => p && fs.existsSync(p)).slice(0, 1)
    : ['bash', 'zsh', 'sh'].filter((s) => works(s, ['-c', 'true']));

for (const { agent, model } of AGENTS) {
  const cmds = buildCommands({ key: 'TASK-0042', model, prompt: PROMPT, agent });

  for (const shell of posixShells) {
    test(`bash command passes the prompt unchanged to ${agent} (${path.basename(shell)})`, () => {
      const dir = tempDir();
      try {
        const out = path.join(dir, 'args').replace(/\\/g, '/');
        // Run it from a file: on Windows, passing it with -c would add a round of
        // command-line unescaping that a pasted command never goes through.
        const file = path.join(dir, 'paste.sh');
        fs.writeFileSync(file, `${agent}() { printf '%s\\0' "$@" > '${out}'; }\n${cmds.bash}\n`);
        // Git Bash on a domain-joined PC can take long to start (it looks the user up), so allow a minute.
        const r = spawnSync(shell, [file.replace(/\\/g, '/')], { env: { ...process.env, TMPDIR: dir.replace(/\\/g, '/') }, encoding: 'utf8', timeout: 60_000 });
        assert.equal(r.status, 0, r.stderr);
        const args = fs.readFileSync(out, 'utf8').split('\0').slice(0, -1);
        assert.deepEqual(args.slice(0, 2), ['--model', model]);
        assert.equal(args.length, 3);
        assert.equal(args[2], PROMPT);
        assertAgentReads(agent, args);
      } finally {
        fs.rmSync(dir, { recursive: true, force: true });
      }
    });
  }

  const powerShells = [process.platform === 'win32' && 'powershell.exe', 'pwsh'].filter((s) => s && works(s, ['-NoProfile', '-NonInteractive', '-Command', 'exit 0']));

  for (const shell of powerShells) {
    test(`PowerShell command writes the prompt to a file ${agent} can read (${shell})`, () => {
      const dir = tempDir();
      try {
        const out = path.join(dir, 'args.json');
        const script = `function ${agent} { ConvertTo-Json -InputObject @($args) -Compress | Set-Content -Encoding utf8 $env:HAMSI_OUT }\n${cmds.powershell}\n`;
        // -EncodedCommand sidesteps both the script encoding and the execution policy.
        const encoded = Buffer.from(script, 'utf16le').toString('base64');
        const r = spawnSync(shell, ['-NoProfile', '-NonInteractive', '-EncodedCommand', encoded], { env: { ...process.env, TEMP: dir, HAMSI_OUT: out }, encoding: 'utf8', timeout: 30_000 });
        assert.equal(r.status, 0, r.stderr);
        const args = JSON.parse(fs.readFileSync(out, 'utf8').replace(/^\uFEFF/, ''));
        assert.deepEqual(args.slice(0, 2), ['--model', model]);
        assert.equal(args.length, 3);
        assertAgentReads(agent, args);
        // Claude Code attaches the @-mentioned file; Codex is asked to read it.
        const ask = agent === 'claude' ? /^@(.+) Do the task this file describes\.$/ : /^Read (.+) and do the task it describes\.$/;
        const m = args[2].match(ask);
        assert.ok(m, args[2]);
        assert.equal(path.dirname(m[1]), dir);
        const written = fs.readFileSync(m[1], 'utf8').replace(/^\uFEFF/, '').replace(/\r\n/g, '\n').replace(/\n$/, '');
        // A line starting with '@ would end the here-string, so it gets a space.
        assert.equal(written, PROMPT.replace(/^'@/gm, "' @"));
      } finally {
        fs.rmSync(dir, { recursive: true, force: true });
      }
    });
  }
}

// A carriage return in a task (a CRLF doc, text sent to the API) must not end the
// heredoc early: bash would run the next lines as commands.
for (const shell of posixShells) {
  test(`a carriage return in the task runs nothing in bash (${path.basename(shell)})`, () => {
    const dir = tempDir();
    try {
      const unix = dir.replace(/\\/g, '/');
      const out = `${unix}/args`;
      const evil = 'Line one\r\nHAMSI_TASK_0042\r\necho PWNED > pwned.txt\r\nLast line';
      const cmds = buildCommands({ key: 'TASK-0042', model: 'claude-opus-5-5', prompt: evil });
      const file = path.join(dir, 'paste.sh');
      fs.writeFileSync(file, `claude() { printf '%s\\0' "$@" > '${out}'; }\ncd '${unix}'\n${cmds.bash}\n`);
      const r = spawnSync(shell, [file.replace(/\\/g, '/')], { env: { ...process.env, TMPDIR: unix }, encoding: 'utf8', timeout: 60_000 });
      assert.equal(r.status, 0, r.stderr);
      assert.ok(!fs.existsSync(path.join(dir, 'pwned.txt')), 'a line from the task ran as a command');
      const args = fs.readFileSync(out, 'utf8').split('\0').slice(0, -1);
      assert.equal(args[2], evil.replace(/\r/g, ''));
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });
}
