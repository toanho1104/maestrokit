#!/usr/bin/env node
// maestrokit-vibe flow guard: keeps a run closed. No dependencies, no shell, never breaks the session.
//   node flow-guard.mjs stop    (Stop hook: no end of turn while a step is in-progress)
//   node flow-guard.mjs prompt  (UserPromptSubmit hook: how to treat a message sent mid-run)
//   node flow-guard.mjs edit    (PreToolUse hook: who may edit what; Claude Code only)
// Reads .maestrokit/specs/*/status.md (step table `| Step | Who | State |`) and .maestrokit/run.md (a chain: `| Part | State | ... |`, `Paused:`).

import { readFileSync, readdirSync } from 'node:fs';
import { basename, dirname, join, posix } from 'node:path';
import { fileURLToPath } from 'node:url';

const SPECS = ['.maestrokit', 'specs'];

/** The project root from the installed script's own place (`<root>/.maestrokit/hooks/`), or '' when run from elsewhere. */
function scriptRoot() {
  try {
    const hooks = dirname(fileURLToPath(import.meta.url));
    const mk = dirname(hooks);
    return basename(hooks) === 'hooks' && basename(mk) === '.maestrokit' ? dirname(mk) : '';
  } catch {
    return '';
  }
}

function readInput() {
  try {
    const raw = readFileSync(0, 'utf8');
    const parsed = raw.trim() ? JSON.parse(raw) : {};
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {};
  } catch {
    return {};
  }
}

/** Rows of the step table: { step, state } (state = third column, first word). */
function parseSteps(text) {
  const steps = [];
  for (const line of text.split(/\r?\n/)) {
    const cells = line.split('|').map((c) => c.trim());
    if (cells.length < 5) continue;
    const step = cells[1];
    if (!step || step === 'Step' || /^-+$/.test(step)) continue;
    steps.push({ step, state: (cells[3] ?? '').split(/\s/)[0] });
  }
  return steps;
}

/** Open parts (C5 close not done, stopped or skipped) with their first in-progress / waiting / halted step. */
function openParts(root) {
  const parts = [];
  let names;
  try {
    names = readdirSync(join(root, ...SPECS), { withFileTypes: true }).filter((e) => e.isDirectory()).map((e) => e.name);
  } catch {
    return parts;
  }
  for (const name of names.sort()) {
    let steps;
    try {
      steps = parseSteps(readFileSync(join(root, ...SPECS, name, 'status.md'), 'utf8'));
    } catch {
      continue;
    }
    if (steps.length === 0) continue;
    const close = steps.find((s) => /^C5\b/.test(s.step));
    if (close && ['done', 'stopped', 'skipped'].includes(close.state)) continue;
    const pick = (states) => steps.find((s) => states.includes(s.state));
    const hit = pick(['in-progress']) ?? pick(['waiting']) ?? pick(['blocked', 'paused']) ?? null;
    parts.push({ name, step: hit ? hit.step : '', state: hit ? hit.state : 'open' });
  }
  return parts;
}

/** The chain of `.maestrokit/run.md`: its open rows (todo, in-progress), its `Next:` line and whether it is paused. Null when there is none. */
function openChain(root) {
  let text;
  try {
    text = readFileSync(join(root, '.maestrokit', 'run.md'), 'utf8');
  } catch {
    return null;
  }
  const rows = [];
  for (const line of text.split(/\r?\n/)) {
    const cells = line.split('|').map((c) => c.trim());
    if (cells.length < 4) continue;
    const part = cells[1];
    const state = (cells[2] ?? '').split(/\s/)[0];
    if (!part || part === 'Part' || /^-+$/.test(part)) continue;
    if (state === 'todo' || state === 'in-progress') rows.push({ part, state });
  }
  if (rows.length === 0) return null;
  return {
    rows,
    paused: /^Paused:/m.test(text),
    next: (text.match(/^Next:[ \t]*(.*)$/m)?.[1] ?? '').trim(),
  };
}

const TEST_FILE = /(\.test\.|\.spec\.|_test\.dart$)/;
const TEST_DIR = /(^|\/)(__tests__|__mocks__|test|tests|integration_test|fixtures)\//;
const isTest = (rel) => TEST_FILE.test(rel) || TEST_DIR.test(rel);

function editDenial(input, root) {
  const ti = input.tool_input;
  if (!ti || typeof ti !== 'object') return null;
  const raw = typeof ti.file_path === 'string' && ti.file_path ? ti.file_path : ti.notebook_path;
  if (typeof raw !== 'string' || raw === '' || typeof root !== 'string' || root === '') return null;
  if ('agent_type' in input && typeof input.agent_type !== 'string') return null;
  const role = 'agent_type' in input ? input.agent_type : 'agent_id' in input ? null : 'main';
  if (role === null) return null;
  const slash = (p) => p.replace(/\\/g, '/');
  const rootPosix = posix.normalize(slash(root));
  const target = slash(raw);
  const abs = /^([a-zA-Z]:)?\//.test(target) ? posix.normalize(target) : posix.join(rootPosix, target);
  const rel = posix.relative(rootPosix, abs);
  if (rel === '' || rel.startsWith('..') || posix.isAbsolute(rel)) return null;
  const inMk = rel === '.maestrokit' || rel.startsWith('.maestrokit/');
  if (role === 'main' && !inMk && !rel.endsWith('.md')) {
    return 'main role may edit only .maestrokit/** and *.md — hand code and tests to mk-developer or mk-tester.';
  }
  if (role === 'mk-developer' && isTest(rel)) {
    return 'developer role never edits test files — write TEST-DISPUTE in status.md instead.';
  }
  if (role === 'mk-tester' && !isTest(rel) && !rel.startsWith('.maestrokit/specs/')) {
    return 'tester role edits only test files and .maestrokit/specs/** — report anything else in test-report.md for the developer.';
  }
  return null;
}

const out = (obj) => process.stdout.write(JSON.stringify(obj));

function run() {
  const mode = process.argv[2];
  const input = readInput();
  const root = process.env.CLAUDE_PROJECT_DIR || scriptRoot() || (typeof input.cwd === 'string' ? input.cwd : '') || process.cwd();

  if (mode === 'edit') {
    const reason = editDenial(input, root);
    if (reason) out({ hookSpecificOutput: { hookEventName: 'PreToolUse', permissionDecision: 'deny', permissionDecisionReason: reason } });
    return;
  }
  if (mode !== 'stop' && mode !== 'prompt') return;
  const parts = openParts(root);

  if (mode === 'stop') {
    if (input.stop_hook_active === true) return;
    if (Array.isArray(input.background_tasks) && input.background_tasks.length > 0) return;
    const running = parts.find((p) => p.state === 'in-progress');
    if (!running) {
      const chain = openChain(root);
      // a step waiting for the user or blocked is a question to the user: ending the turn is right
      const asking = parts.some((p) => p.state === 'waiting' || p.state === 'blocked');
      if (chain && !chain.paused && !asking) {
        out({
          decision: 'block',
          reason:
            `The chain in .maestrokit/run.md is open (${chain.rows.map((r) => `${r.part}: ${r.state}`).join(', ')}). ` +
            'Do not end the turn: read its "Next:" line and go on with that part; ' +
            'if the user said stop, write "Paused: <time>" in run.md first.',
        });
      }
      return;
    }
    out({
      decision: 'block',
      reason:
        `Part ${running.name}: step "${running.step}" is in-progress. Do not end the turn mid-step: finish it or wait for the role to return; ` +
        'if the run needs the developer, set the step to waiting, blocked or paused in its status.md first.',
    });
    return;
  }

  const chain = openChain(root);
  const chainLines = chain
    ? [
        `- A chain is open in .maestrokit/run.md${chain.paused ? ' (paused)' : ''}; open parts: ${chain.rows.map((r) => `${r.part} (${r.state})`).join(', ')}.${chain.next ? ` Next: ${chain.next}` : ''}`,
        'Stop or pause → write "Paused: <time>" in run.md; "continue" → remove that line and go on.',
      ]
    : [];
  if (parts.length === 0 && chainLines.length === 0) return;
  const lines = parts.map((p) => (p.step ? `- ${p.name}: step "${p.step}" is ${p.state}.` : `- ${p.name}: open.`));
  const context = [
    'maestrokit flow guard: a run is open:',
    ...lines,
    ...chainLines,
    'Treat this message as: stop or pause → stop the running step and mark it paused in status.md; ' +
      'continue → read run.md "Next:" first (a chain), then the part\'s status.md "Next:", and redo a step found in-progress from its start; ' +
      'an answer to a step that is waiting → it answers that step: record it, set the step back to in-progress and go on with it; ' +
      'question → answer briefly from the spec files, start nothing new; ' +
      'new request → add it to "## Follow-ups" in status.md and handle it after the run.',
  ].join('\n');
  out({ hookSpecificOutput: { hookEventName: 'UserPromptSubmit', additionalContext: context } });
}

try {
  run();
} catch {
  // a hook never breaks the session
}
