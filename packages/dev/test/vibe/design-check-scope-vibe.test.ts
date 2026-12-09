import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { HAS_VIBE, VIBE_ROOT } from './helpers.js';

// Tester design-system checks apply only when the diff touches them (vibe mk-test): content checks.
const text = async (): Promise<string> =>
  (await readFile(path.join(VIBE_ROOT, 'agents', 'tester', 'skills', 'mk-test', 'SKILL.md'), 'utf8')).replace(/\r\n/g, '\n');
const segments = (t: string): string[] => t.split('\n').flatMap((l) => l.split(' · '));
const segWith = (t: string, re: RegExp): string => segments(t).find((s) => re.test(s)) ?? '';

describe.skipIf(!HAS_VIBE)('AC1: vibe mk-test scopes the component and gallery checks', () => {
  it('AC1: the component / gallery check names the condition: the diff touches a listed component, the token file or the gallery', async () => {
    const seg = segWith(await text(), /Components:/);
    expect(seg).not.toBe('');
    expect(seg).toMatch(/gallery/);
    expect(seg).toMatch(/\bdiff\b/i);
    expect(seg).toMatch(/\bonly\b|\bwhen\b|\bif\b/i);
    expect(seg).toMatch(/theme|token file/i);
  });

  it('AC1: the check still asks for a test per variant / state', async () => {
    expect(await text()).toMatch(/variant\s*\/\s*state/);
  });
});

describe.skipIf(!HAS_VIBE)('AC2: vibe mk-test keeps the general checks unconditional', () => {
  it('AC2: "hard-coded colours or sizes where the project uses tokens" is present with no condition', async () => {
    const seg = segWith(await text(), /hard-coded colou?rs or sizes where the project uses tokens/);
    expect(seg).not.toBe('');
    expect(seg).not.toMatch(/Components:|\bdiff touches\b|gallery/i);
  });

  it('AC2: the raw colour / size / spacing COST finding is present with no condition', async () => {
    const seg = segWith(await text(), /raw colou?r \/ size \/ spacing value outside the tokens in a changed UI file/);
    expect(seg).not.toBe('');
    expect(seg).toMatch(/COST/);
    expect(seg).not.toMatch(/Components:|gallery/i);
  });
});

describe.skipIf(!HAS_VIBE)('AC3: version and wording', () => {
  it('AC3: the version is a patch bump of 1.1.0', async () => {
    expect(/^version:\s*(\S+)/m.exec(await text())?.[1]).toBe('1.1.1');
  });

  it('AC3: no internal ids', async () => {
    expect(await text()).not.toMatch(/\b[DPQ]\d{2,3}\b/);
  });
});
