import { afterEach, describe, expect, it } from 'vitest';
import { detectCommand } from '@maestrokit/core/commands/detect.js';
import type { Edition } from '@maestrokit/core/edition.js';
import { loadPackageInfo } from '@maestrokit/core/package.js';
import { createTestIo } from '../helpers/io.js';
import { setupProject } from '../helpers/project.js';
import { removeDir } from '../helpers/temp.js';

// The notice wording follows the edition: who writes the skills (AC1).
const SAMPLE: Edition = { name: 'mk-sample', startCommand: 'mk-go', learnCommand: 'mk-study', agents: ['claude'], flowTools: false };
const MAESTROKIT: Edition = { name: 'maestrokit', startCommand: 'mk-feat', learnCommand: 'mk-learn', agents: ['claude'], flowTools: false };
const VIBE_LIKE: Edition = { name: 'mk-sample', startCommand: 'mk-go', learnCommand: null, agents: ['claude'], flowTools: false };

const cleanup: string[] = [];
afterEach(async () => {
  for (const d of cleanup.splice(0)) await removeDir(d);
});

async function detectText(edition: Edition): Promise<string> {
  const python: Record<string, string> = {};
  for (let i = 0; i < 30; i++) python[`tools/t${String(i)}.py`] = `print(${String(i)})\n`.repeat(20);
  const s = await setupProject('bare', { files: python });
  cleanup.push(s.root);
  const base = await loadPackageInfo(import.meta.url, MAESTROKIT);
  const pkg = { ...base, edition };
  const out = createTestIo(s.projectDir);
  await detectCommand({ cwd: s.projectDir, io: out.io, json: false, contentRoot: pkg.root, pkg });
  return out.stdout();
}

describe('AC1: edition-aware notice', () => {
  it('AC1: the option 2 wording follows the edition: its learn command, or the assistant at the first request', async () => {
    const withCommand = await detectText(SAMPLE);
    expect(withCommand).toContain('No mk-sample skill for');
    expect(withCommand).toContain('1. skip (not recommended)');
    expect(withCommand).toContain('2. recommended: /mk-study-shallow writes python-core and python-testing from the official docs and your code');
    expect(withCommand).toContain('3. add an outside skill to your agent\'s skills folder (README: "Your own skills and other stacks")');
    const without = await detectText(VIBE_LIKE);
    expect(without).toContain('2. recommended: the assistant, at your first request writes python-core and python-testing from the official docs and your code');
    expect(without).not.toMatch(/\/mk-/);
  });
});
