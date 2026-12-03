// Turns a task into something a person can paste into Claude Code or Codex:
// a focused prompt (the task, its acceptance criteria and only the documents
// marked as relevant, within a size budget) and ready-to-run terminal commands.
// Hamsi never calls an AI itself.

const PRIORITY = { P0: 'Urgent', P1: 'High', P2: 'Normal', P3: 'Low' };
// An agent's instructions get this much of the prompt; a longer file is cut with a note.
const MAX_AGENT_CHARS = 8000;
// The skill the task follows: the steps of the work, so it gets the most.
const MAX_SKILL_CHARS = 12000;
// A task type's playbook gets this much.
const MAX_PLAYBOOK_CHARS = 4000;
// The effort words each agent takes on its command line (settings.js has the same lists).
const EFFORT_WORDS = { claude: ['low', 'medium', 'high', 'xhigh', 'max'], codex: ['minimal', 'low', 'medium', 'high', 'xhigh'] };

export const estimateTokens = (text) => Math.ceil(String(text ?? '').length / 3.6);

function cut(text, allowance) {
  if (text.length <= allowance) return { text, trimmed: 0 };
  let end = text.lastIndexOf('\n', allowance);
  if (end < allowance * 0.6) end = allowance;
  return { text: text.slice(0, end).trimEnd(), trimmed: text.length - end };
}

/** Share the docs budget fairly: small docs take what they need, the rest is split. */
function allocate(docs, budget, perDoc) {
  const order = docs.map((d, i) => ({ i, need: Math.min(d.content.length, perDoc) })).sort((a, b) => a.need - b.need);
  const allowance = new Array(docs.length).fill(0);
  let left = Math.max(0, budget);
  order.forEach((d, k) => {
    const share = Math.floor(left / (order.length - k));
    allowance[d.i] = Math.min(d.need, share);
    left -= allowance[d.i];
  });
  return allowance;
}

function safeModel(model) {
  const m = String(model ?? '').trim();
  return /^[A-Za-z0-9._:[\]-]+$/.test(m) ? m : '';
}

/** Which prompt a task needs now: the design, the work, its review or its test. Deploy and Done need none. */
export function promptStage(status, { designFirst = false } = {}) {
  if (status === 'design') return 'design';
  if (status === 'todo') return designFirst ? 'design' : 'work';
  if (status === 'in_progress') return 'work';
  if (status === 'review' || status === 'test') return status;
  return null;
}

/** Quote a note as a Markdown block. */
const quote = (text) => text.split('\n').map((l) => `> ${l}`);

/** A heredoc that sends a report to Hamsi with the kit's script. */
const kitSend = (script, key, body) => ['```bash', `python ${script} done ${key} <<'EOF'`, ...body, 'EOF', '```'];

/**
 * Where the copied command's agent sends its report: { url, token }, or null
 * when either could do more than name Hamsi and the key on a command line.
 */
function reportAddress(reportTo) {
  const url = String(reportTo?.url ?? '').replace(/\/+$/, '');
  const token = String(reportTo?.token ?? '');
  const host = /^https?:\/\/([A-Za-z0-9.-]+|\[[0-9A-Fa-f:.]+\])(:\d{1,5})?(\/[A-Za-z0-9._~/-]*)?$/;
  return host.test(url) && /^htk_[0-9a-z_]+$/.test(token) ? { url, token } : null;
}

/**
 * curl's part of sending a report with a task key; the body comes on stdin. No
 * --fail: Hamsi's answer says what went wrong, and older curl.exe lacks --fail-with-body.
 */
const curlArgs = ({ url, token }, key, stdin) =>
  `-sS -X POST -H "Authorization: Bearer ${token}" -H "Content-Type: text/plain; charset=utf-8" --data-binary ${stdin} "${url}/api/agent/tasks/${key}/report"`;

/**
 * stage: 'design' (make the design a person approves), 'work' (do the task),
 * 'review' or 'test' (check the work).
 * connected: Claude Code sends its report to Hamsi itself (the /hamsi command).
 * reportTo: { url, token } — the copied command: the agent sends its report
 * with curl and a key for this task, and the report moves the task on.
 * decides: in a check, the agent's verdict moves the task. Without it the
 * agent only advises the person who checks.
 * kit: { script: 'docs/hamsi.py' } when the project's docs folder has Hamsi's
 * kit and sits in the code folder. The brief then names the documents instead
 * of copying them in (Claude reads them there), and the report goes back with
 * the script.
 * type: { label, text, design } — the task type, its playbook, and whether
 * it starts with a design (New design, UI change).
 * design: for 'design', { path }; for the work after a person approved it,
 * { path, note, approval, by }.
 * labTest: a bug fix's lab test, for the checks. labTestPath: where the fix writes it.
 * skill: { name, title, path, inCode, text } — the skill this stage follows
 * (skills/<name>/SKILL.md): its steps go into the prompt. skillMissing: the
 * name of one that was picked but is gone.
 * skills: [{ name, path, description }] the agent and the type name.
 * folder: the task's docs folder ("dq-check"), or null. Its first pages are among `docs`.
 * @returns {{ text: string, reports: boolean, size: { chars, tokens, budget, over, trimmed: string[], missing: string[] } }}
 * reports: the agent sends its report to Hamsi by itself (the kit, the runner, /hamsi or reportTo).
 */
export function buildPrompt({
  task,
  project,
  docs,
  docsInCode = null,
  assignee,
  settings,
  connected = false,
  reportTo = null,
  stage = 'work',
  decides = true,
  agent = null,
  agentMissing = null,
  memory = null,
  kit = null,
  type = null,
  design = null,
  labTest = '',
  labTestPath = null,
  skill = null,
  skillMissing = null,
  skills = [],
  folder = null,
  attachments = [],
}) {
  const key = task.key;
  const maxChars = Number(settings.get('prompt.maxChars')) || 24000;
  const perDoc = Number(settings.get('prompt.maxDocChars')) || 8000;
  const extra = String(settings.get('prompt.extra') ?? '').trim();
  const check = stage === 'review' || stage === 'test';
  // Docs that live in the code folder are named as Claude sees them there ("docs/spec.md").
  const where = (p) => (docsInCode ? `${docsInCode}/${p}` : p);
  // With the kit, Claude reads the documents in the code folder itself.
  const named = Boolean(kit && docsInCode);
  // The copied command: the agent sends its report itself, unless it only advises the person who checks.
  const sends = !kit && (decides || !check) ? reportAddress(reportTo) : null;
  // What the agent sends at the end, in words.
  const what = check ? (stage === 'test' ? 'test report' : 'review') : stage === 'design' ? 'design' : 'report';

  const meta = [];
  if (type) meta.push(`Type: ${type.label}`);
  meta.push(`Project: ${project.name}`, `Priority: ${task.priority} (${PRIORITY[task.priority] ?? task.priority})`);
  if (folder) meta.push(`Docs folder: ${where(folder)}/`);
  else if (task.area) meta.push(`Area: ${task.area}`);
  if (assignee) meta.push(`Assigned to: ${assignee.name}`);
  if (task.dueDate) meta.push(`Due: ${task.dueDate}`);

  // Plain and short: the agent, the task, its criteria, the docs and a few rules. Whatever
  // the description asks for (subagents, a plan first, a style) reaches the agent unchanged.
  const head = [`# ${key} · ${task.title}`, '', meta.join(' · '), project.repo && !named ? `Code: ${project.repo}` : null, ''].filter((l) => l !== null);
  // Said first as well as last: the task moves on only once the report reaches Hamsi.
  if (sends) head.push(`When you finish, send your ${what} to Hamsi with the command under "Finish" at the end. Only that moves ${key} on to its next step.`, '');
  // The team's agent for this stage (docs/agents/…): who to be, before what to do.
  if (agent) {
    const { text, trimmed } = cut(String(agent.text ?? '').trim(), MAX_AGENT_CHARS);
    head.push(`## Agent: ${agent.title}`, '', text || '(No instructions yet.)');
    if (trimmed > 0) head.push(`[… ${trimmed.toLocaleString('en-US')} more characters trimmed. The full agent is "${where(agent.path)}".]`);
    head.push('');
  } else if (agentMissing) head.push(`(The agent "${where(agentMissing)}" was picked for this task but no longer exists.)`, '');
  // The skill the task is given to: how this work is done, step by step. Its own
  // words, so the agent works through the skill rather than around it.
  if (skill) {
    const { text, trimmed } = cut(String(skill.text ?? '').trim(), MAX_SKILL_CHARS);
    const job = stage === 'review' ? 'review the work' : stage === 'test' ? 'test the work' : stage === 'design' ? 'make the design' : 'do this task';
    const file = skill.inCode && skill.path ? ` The skill is ${skill.path}; open the files it links when you need them.` : '';
    head.push(`## Skill: ${skill.title || skill.name}`, '', `Follow this skill to ${job}, step by step.${file}`, '', text || '(The skill has no steps yet.)');
    if (trimmed > 0) head.push(`[… ${trimmed.toLocaleString('en-US')} more characters trimmed.${skill.inCode && skill.path ? ` The full skill is "${skill.path}".` : ''}]`);
    head.push('');
  } else if (skillMissing) head.push(`(The skill "${skillMissing}" was picked for this task but no longer exists.)`, '');
  if (stage === 'design') {
    head.push(
      '## Your job now: the design',
      '',
      `Make the design only. Do not build it yet. Save it as one self-contained HTML file: ${design?.path ?? `template-design/${key}.html`}`,
      'Then open it, check it against the task yourself and fix what is off. A person approves it in Hamsi; after that you build it.',
      '',
    );
  }
  if (stage === 'review') head.push('## Your job', '', `Review the work done for ${key}. Do not change any code.`, '');
  if (stage === 'test') head.push('## Your job', '', `Test the work done for ${key}. Do not change any code: report what fails.`, '');
  head.push('## Task', '', task.description.trim() || (check ? 'No description. Use the title and the documents.' : 'No description. Use the title, the documents and the code, and tell me your assumptions first.'), '');
  if (task.acceptance.length) head.push('## Done when', '', ...task.acceptance.map((a) => `- ${a}`), '');
  // Images a person added to the task: named, never copied in.
  if (attachments.length) {
    const why = check ? 'Open each one and compare the work with it.' : 'Open each one before you start.';
    head.push('## Attachments', '', `Images a person added to this task (sample designs, screenshots). ${why}`, '', ...attachments.map((a) => `- ${a}`), '');
  }
  // How this kind of task is done here: the type's playbook (task-types/<id>.md).
  // A skill already says how the work is done in this project, so Hamsi's generic page
  // stays out of the brief then; a page the project wrote itself still goes in.
  if (type?.text && !check && (type.own || !skill)) {
    const { text, trimmed } = cut(type.text.trim(), MAX_PLAYBOOK_CHARS);
    head.push(`## How to do a ${type.label.toLowerCase()}`, '', text);
    if (trimmed > 0) head.push(`[… ${trimmed.toLocaleString('en-US')} more characters trimmed.]`);
    head.push('');
  }
  // A type that starts with a design, on a task whose design step a person switched off:
  // its playbook still tells of two steps, so the brief says which one is left.
  if (stage === 'work' && type?.design && !task.design && !design?.approved) {
    head.push('## No design step', '', 'A person switched off the design step for this task. Do not make a sample design: build the change directly.', '');
  }
  // The work after a person approved the design: build exactly that.
  if (stage === 'work' && design?.approved) {
    head.push('## The approved design', '', `${design.by ? `${design.by} approved` : 'A person approved'} ${design.path}. Build exactly that.`);
    if (design.approval) head.push('', 'Their note:', '', ...quote(cut(design.approval, 1500).text));
    if (design.note) head.push('', 'The designer said:', '', ...quote(cut(design.note, 1500).text));
    head.push('');
  }

  if (check) {
    const report = String(task.report ?? '').trim();
    head.push('## Report from the work', '', report ? cut(report, 4000).text : 'No report was sent.', '');
    const lab = String(labTest ?? '').trim();
    if (lab) head.push('## Lab test from the fix', '', cut(lab, 3000).text, '');
    // The tester sees what the review said.
    const review = String(task.reviewNote ?? '').trim();
    if (stage === 'test' && review) head.push('## Review note', '', ...quote(cut(review, 1500).text), '');
  } else {
    // Sent back from a check (or a design sent back): the next session starts from its feedback.
    const feedback = String(task.feedback ?? '').trim();
    if (feedback && ['todo', 'design', 'in_progress'].includes(task.status)) {
      head.push('## Changes requested', '', `The last ${stage === 'design' ? 'design' : 'attempt'} was sent back. Start with this:`, '', ...quote(cut(feedback, 4000).text), '');
      const last = String((stage === 'design' ? task.designNote : task.report) ?? '').trim();
      if (last) head.push('The report from that attempt:', '', '<previous-report>', cut(last, 1500).text, '</previous-report>', '');
    }
  }
  // Other skills the agent profile or the type name; the one the task follows is above.
  const more = skills.filter((s) => s.name !== skill?.name);
  if (more.length) {
    head.push(skill ? '## Other skills' : '## Skills', '', ...more.map((s) => `- ${s.name}${s.path ? ` (${s.path})` : ''}${s.description ? `: ${s.description}` : ''}`), '');
  }

  const rules = ['## Rules', ''];
  if (stage === 'review') {
    rules.push(
      '- Look at the change itself: git status, git diff, or the branch the report names.',
      '- Check it against the task and every "Done when" line. Look for bugs, missing tests and security problems.',
      '- Reply with a short review: what is good, and what must change.',
    );
  } else if (stage === 'test') {
    rules.push(
      "- Run the project's tests and build.",
      '- Try every "Done when" line yourself, one by one.',
      '- Reply with a short test report: what you ran, what passed, what failed.',
    );
  } else {
    rules.push(`- Work only on ${key}. List other work under "Follow-ups".`, '- Ask before you guess, and before large refactors, new dependencies or deleting files.');
    // Hamsi's notes on earlier tasks, when they sit in the code folder where the agent works.
    if (memory) rules.push(`- Notes on earlier tasks are in ${memory}/. Read the ones about the same code.`);
    if (stage === 'work' && labTestPath) rules.push(`- Before you report, write the lab test to ${labTestPath}: Hamsi does not take the report without it.`);
    // The summary opens the task's memory note: the first thing the next person or agent reads.
    if (stage === 'work') rules.push('- Start your report with "## Summary": two or three plain sentences on what you did and why. Hamsi keeps it in the task\'s memory note.');
  }
  if (folder) rules.push(`- This task's part of the docs is ${where(folder)}/. Look there first when you need more.`);
  if (kit?.runner) {
    // The runner (hamsi.py run) sends Claude's last message to Hamsi itself: no command to run.
    const body = check
      ? [`<your ${stage === 'test' ? 'test report: what you ran, what passed, what failed' : 'review: what is good, what must change'}>`, 'VERDICT: PASS   (or VERDICT: CHANGES)']
      : stage === 'design'
        ? ['## The design', '<what you designed, the choices you made, open questions>']
        : ['## Summary', '## What changed', '## How I checked it', '## Follow-ups'];
    rules.push(
      '',
      '## Finish',
      '',
      `${stage === 'design' ? 'When the HTML file is saved, reply' : 'When you are done, reply'} with your ${check ? (stage === 'test' ? 'test report' : 'review') : 'report'} and nothing else. The runner sends it to Hamsi. Do not run hamsi.py yourself.`,
      '',
      ...body,
    );
  } else if (kit) {
    // The kit: the script sends the report, and says what happens next.
    const script = kit.script;
    if (check) {
      rules.push('', '## Finish', '', `Send your ${stage === 'test' ? 'test report' : 'review'}. Its last line is the verdict${decides ? '' : '; a person decides in Hamsi'}:`, '');
      rules.push(...kitSend(script, key, [`<your ${stage === 'test' ? 'test report: what you ran, what passed, what failed' : 'review: what is good, what must change'}>`, 'VERDICT: PASS   (or VERDICT: CHANGES)']));
    } else if (stage === 'design') {
      rules.push('', '## Finish', '', 'When the HTML file is saved, send it for approval:', '');
      rules.push(...kitSend(script, key, ['## The design', '<what you designed, the choices you made, open questions>']));
    } else {
      rules.push('', '## Finish', '', 'Send your report. Name the commands you ran to check the work, and their result:', '');
      rules.push(...kitSend(script, key, ['## Summary', '## What changed', '## How I checked it', '## Follow-ups']));
    }
    rules.push('', `In PowerShell, pipe a here-string instead: $OutputEncoding = [Text.Encoding]::UTF8; @'…'@ | python ${script} done ${key}`, '', 'Then stop: the command says what happens next.');
  } else if (sends) {
    // The copied command carries a key for this task: curl sends the report, and Hamsi moves the task on.
    const body = check
      ? [`<your ${stage === 'test' ? 'test report: what you ran, what passed, what failed' : 'review: what is good, what must change'}>`, 'VERDICT: PASS   (or VERDICT: CHANGES)']
      : stage === 'design'
        ? ['## The design', '<what you designed, the choices you made, open questions>']
        : ['## Summary', '## What changed', '## How I checked it', '## Follow-ups'];
    const why = check
      ? `Send your ${what} to Hamsi with this command. Its last line is the verdict: VERDICT: PASS moves ${key} on, VERDICT: CHANGES sends it back to the work.`
      : stage === 'design'
        ? `When the HTML file is saved, send it for approval with this command. Until you send it, ${key} waits in Design and nobody can approve it.`
        : `When the work is done, send your report to Hamsi with this command. It moves ${key} on to Review; until you send it, the task stays In Progress. Write the report under the headings, and name the commands you ran to check the work.`;
    rules.push(
      '',
      '## Finish',
      '',
      why,
      '',
      '```bash',
      `curl ${curlArgs(sends, key, '@-')} <<'HAMSI_REPORT'`,
      ...body,
      'HAMSI_REPORT',
      '```',
      '',
      `In PowerShell, pipe a here-string to curl.exe instead: $OutputEncoding = [Text.Encoding]::UTF8; @'…'@ | curl.exe ${curlArgs(sends, key, '"@-"')}`,
      '',
      `Hamsi answers with what happens next, or with what to fix (then fix it and send again). Then stop. If it cannot be sent, show me the error and your whole ${what}, so I can paste it into Hamsi.`,
    );
  } else {
    // How the result reaches Hamsi: Claude Code sends it, a person pastes it, or the agent only advises.
    const said = check ? 'review' : 'report';
    if (check) rules.push(`- End with one line: VERDICT: PASS or VERDICT: CHANGES.${decides ? '' : ' I decide in Hamsi.'}`);
    else rules.push(`- When you are done, reply with a short report: Summary, What changed, How to check it, Follow-ups.${connected ? '' : ' Then tell me to type /copy and paste it into Hamsi.'}`);
    if (check && decides && !connected) rules.push(`- Then tell me to type /copy and paste the ${said} into Hamsi.`);
    if (connected && (decides || !check)) {
      rules.push(
        `- Then send that ${said} to Hamsi:`,
        '',
        '```bash',
        `curl -fsS -X POST -H "Authorization: Bearer $HAMSI_TOKEN" -H "Content-Type: text/plain; charset=utf-8" --data-binary @- "$HAMSI_URL/api/agent/tasks/${key}/report" <<'HAMSI_REPORT'`,
        `<your ${said}>`,
        'HAMSI_REPORT',
        '```',
      );
    }
  }
  if (extra) rules.push('', '## Team rules', '', extra);
  // Whether the report reaches Hamsi without a person pasting it.
  const reports = Boolean(sends || (kit && decides) || (connected && decides));
  // What was picked for the task but is gone: documents, the agent file, the skill.
  const gone = [...docs.missing, ...(agentMissing ? [agentMissing] : []), ...(skillMissing ? [`skill ${skillMissing}`] : [])];

  // With the kit, the documents are named: Claude opens them in the code folder when it needs them.
  if (named) {
    const list = [...docs.found.map((d) => `- ${where(d.path)}`), ...docs.missing.map((m) => `- ${where(m)} (picked for this task, but no longer there)`)];
    const parts = [head.join('\n')];
    if (list.length) parts.push(['## Read first', '', ...list, ''].join('\n'));
    parts.push(rules.join('\n'));
    const text = parts.join('\n').replace(/\n{3,}/g, '\n\n').trim() + '\n';
    return { text, reports, size: { chars: text.length, tokens: estimateTokens(text), budget: maxChars, over: text.length > maxChars * 1.05, trimmed: [], missing: gone } };
  }

  const whereFull = docsInCode ? 'in the code folder' : "in the project's Docs in Hamsi";
  const fixed = head.join('\n') + '\n' + rules.join('\n');
  const intro = ['## Documents', ''];
  const wrapperCost = intro.join('\n').length + docs.found.reduce((n, d) => n + where(d.path).length + 40, 0);
  const allowance = allocate(docs.found, maxChars - fixed.length - wrapperCost, perDoc);

  const trimmed = [];
  const docLines = [];
  docs.found.forEach((d, i) => {
    const { text, trimmed: lost } = cut(d.content.trim(), allowance[i]);
    if (lost > 0) trimmed.push(d.path);
    docLines.push(`<document path="${where(d.path)}">`, text);
    if (lost > 0) docLines.push(`[… ${lost.toLocaleString('en-US')} more characters trimmed. Full document: "${where(d.path)}" ${whereFull}.]`);
    docLines.push('</document>', '');
  });
  for (const m of docs.missing) docLines.push(`(The document "${where(m)}" was marked as relevant but no longer exists.)`, '');

  const parts = [head.join('\n')];
  if (docs.found.length || docs.missing.length) parts.push([...intro, ...docLines].join('\n'));
  parts.push(rules.join('\n'));
  const text = parts.join('\n').replace(/\n{3,}/g, '\n\n').trim() + '\n';
  return {
    text,
    reports,
    size: { chars: text.length, tokens: estimateTokens(text), budget: maxChars, over: text.length > maxChars * 1.05, trimmed, missing: gone },
  };
}

/**
 * The few words a person gives Claude Code when the project has Hamsi's kit:
 * the task's key and where to start. Claude reads HAMSI.md, which runs the
 * script, which brings the rest.
 */
export function bootPrompt(key, docsInCode = 'docs') {
  return `Do Hamsi task ${key}. Start with ${docsInCode}/HAMSI.md.`;
}

/**
 * Copy-paste commands that open Claude Code or Codex on the task with the chosen model.
 * - bash: macOS, Linux, WSL and Git Bash (also zsh and sh). The prompt is
 *   saved to a temp file and passed to the agent as the first message.
 * - powershell: Windows. Windows PowerShell mangles quotes in arguments to
 *   native programs, so the agent is pointed at the temp file instead.
 * Both agents take the first message as an argument and the model as --model.
 * effort: how hard the model thinks. Claude Code takes --effort <word>, Codex
 * -c model_reasoning_effort=<word>. A word the agent does not know is left out.
 */
export function buildCommands({ key, model, prompt, agent = 'claude', effort = '' }) {
  const m = safeModel(model);
  const codex = agent === 'codex';
  const bin = codex ? 'codex' : 'claude';
  const e = EFFORT_WORDS[codex ? 'codex' : 'claude'].includes(effort) ? effort : '';
  // IDs like claude-sonnet-5-5[1m] are quoted, or bash and zsh would read [1m] as a file pattern.
  const flag = (m ? ` --model ${/[[\]]/.test(m) ? `'${m}'` : m}` : '') + (e ? (codex ? ` -c model_reasoning_effort=${e}` : ` --effort ${e}`) : '');
  // Only plain line breaks: a carriage return would let a line in the task end the heredoc
  // early in bash (and in a terminal paste), and run what follows it as commands.
  const body = prompt
    .replace(/\r\n?/g, '\n')
    .replace(/[\u0000-\u0008\u000b-\u001f\u007f\u0085\u2028\u2029]/g, '')
    .replace(/\n+$/, '');
  const file = `hamsi-${key.replace(/[^A-Za-z0-9-]/g, '')}.md`;
  // bash/zsh: write the prompt to a temp file with a quoted heredoc (no
  // expansion at all), then pass it as one argument. A heredoc nested inside
  // "$(...)" breaks on apostrophes in macOS's bash 3.2, so it is avoided.
  let tag = `HAMSI_${key.replace(/[^A-Za-z0-9]/g, '_').toUpperCase()}`;
  while (body.split('\n').includes(tag)) tag += '_';
  const bash = [`hamsi="\${TMPDIR:-/tmp}/${file}"`, `cat > "$hamsi" <<'${tag}'`, body, tag, `${bin}${flag} "$(cat "$hamsi")"`].join('\n');
  // PowerShell: a single-quoted here-string ends only at a line starting with '@.
  const psBody = body.replace(/^'@/gm, "' @");
  // Claude Code attaches an @-mentioned file to the first message, even from outside the code
  // folder. --add-dir would not do: it takes several folders, so it takes the message as one
  // more, and Claude Code opens with nothing to do. Codex's sandbox lets it read the file.
  const ask = codex ? 'Read $hamsi and do the task it describes.' : '@$hamsi Do the task this file describes.';
  const powershell = [
    `$hamsi = Join-Path $env:TEMP '${file}'`,
    "@'",
    psBody,
    "'@ | Set-Content -Encoding utf8 $hamsi",
    `${bin}${flag} "${ask}"`,
  ].join('\n');
  // /hamsi is a Claude Code command; Codex gets the command and the prompt.
  return { bash, powershell, slash: codex ? null : `/hamsi ${key}`, model: m, effort: e, agent: codex ? 'codex' : 'claude' };
}

/** The one-time Claude Code setup for the /hamsi command and the report-back step. */
export function claudeCodeSetup(baseUrl) {
  const url = baseUrl || 'https://hamsi.example.com';
  const command = [
    '---',
    'description: Work on a task from Hamsi, e.g. /hamsi TASK-0007',
    'argument-hint: TASK-0007',
    'allowed-tools: Bash(curl:*)',
    '---',
    '',
    '!`curl -fsS -H "Authorization: Bearer $HAMSI_TOKEN" "$HAMSI_URL/api/agent/tasks/$ARGUMENTS/prompt"`',
    '',
  ].join('\n');
  return {
    commandFile: '.claude/commands/hamsi.md',
    commandText: command,
    env: {
      bash: `export HAMSI_URL="${url}"\nexport HAMSI_TOKEN="<your token>"`,
      powershell: `setx HAMSI_URL "${url}"\nsetx HAMSI_TOKEN "<your token>"`,
    },
  };
}
