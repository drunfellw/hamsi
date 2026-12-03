// The coding agents Hamsi writes commands for (Claude Code and Codex), and
// their versions. Hamsi never runs an agent: it only asks npm for the latest
// release and, when one is installed on this computer, reads its version.
// On a server neither is usually installed, and that is fine: people run them
// on their own computers.

import { exec } from 'node:child_process';

export const AGENTS = {
  claude: {
    id: 'claude',
    name: 'Claude Code',
    bin: 'claude',
    npm: '@anthropic-ai/claude-code',
    update: 'claude update',
    install: 'npm install -g @anthropic-ai/claude-code',
    docs: 'https://docs.anthropic.com/en/docs/claude-code',
  },
  codex: {
    id: 'codex',
    name: 'Codex',
    bin: 'codex',
    npm: '@openai/codex',
    // Older releases have no `codex update`: there it would start a session with the prompt "update".
    update: 'npm install -g @openai/codex@latest',
    install: 'npm install -g @openai/codex',
    docs: 'https://github.com/openai/codex',
  },
};

/** Which agent runs a model: the models list says so, else its ID does (gpt-… is Codex). */
export function agentOf(model, list = []) {
  const known = (Array.isArray(list) ? list : []).find((m) => m.id === model);
  if (known && AGENTS[known.agent]) return known.agent;
  return /^(gpt|o\d|codex)/i.test(String(model ?? '').trim()) ? 'codex' : 'claude';
}

const version = (text) => String(text ?? '').match(/\d+\.\d+\.\d+/)?.[0] ?? null;

/** a.b.c against x.y.z: negative, 0 or positive. */
export function compareVersions(a, b) {
  const pa = String(a).split('.').map(Number);
  const pb = String(b).split('.').map(Number);
  for (let i = 0; i < 3; i++) if ((pa[i] || 0) !== (pb[i] || 0)) return (pa[i] || 0) - (pb[i] || 0);
  return 0;
}

/** The version installed on this computer, or null. A fixed command, no input from anyone. */
function installed(agent, run) {
  return new Promise((resolve) => {
    run(`${agent.bin} --version`, { timeout: 10_000, windowsHide: true }, (err, stdout) => resolve(err ? null : version(stdout)));
  });
}

async function latest(agent, fetchFn) {
  const res = await fetchFn(`https://registry.npmjs.org/${agent.npm}/latest`, { headers: { accept: 'application/json' }, signal: AbortSignal.timeout(8000) });
  if (!res.ok) throw new Error(`npm answered ${res.status}`);
  return version((await res.json()).version);
}

let cached = null;

/**
 * Latest and installed versions of both agents. Kept for 30 minutes unless
 * refresh is set; `fetchFn` and `run` stand in for the network and the shell in tests.
 */
export async function checkAgents({ refresh = false, fetchFn = fetch, run = exec, now = Date.now } = {}) {
  if (!refresh && cached && now() - cached.at < 30 * 60_000) return cached.result;
  const tools = await Promise.all(
    Object.values(AGENTS).map(async (a) => {
      const [newest, here] = await Promise.all([latest(a, fetchFn).then((v) => ({ v }), (err) => ({ error: err.message })), installed(a, run)]);
      return {
        id: a.id,
        name: a.name,
        package: a.npm,
        latest: newest.v ?? null,
        here,
        upToDate: here && newest.v ? compareVersions(here, newest.v) >= 0 : null,
        update: a.update,
        install: a.install,
        docs: a.docs,
        error: newest.error ? `Could not reach the npm registry (${newest.error}).` : null,
        // The bare reason, so the app can say the rest in the reader's language.
        cause: newest.error ?? null,
      };
    }),
  );
  const result = { checkedAt: new Date(now()).toISOString(), tools };
  cached = { at: now(), result };
  return result;
}
