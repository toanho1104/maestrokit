// Tester design-system checks apply only when the diff touches them (dev mk-test): content checks.
import { readFile } from 'node:fs/promises';
import { describe, expect, it } from 'vitest';
import { fileAt } from '../helpers/repo-root.js';

const REL = 'agents/tester/skills/mk-test/SKILL.md';
const read = async (): Promise<string> => (await readFile(fileAt(REL), 'utf8')).replace(/\r\n/g, '\n');
/** Segments of the text: split at line breaks and at the " · " separators of a check list. */
const segments = (t: string): string[] => t.split('\n').flatMap((l) => l.split(' · '));
const segWith = (t: string, re: RegExp): string => segments(t).find((s) => re.test(s)) ?? '';

describe('AC1: dev mk-test scopes the component and gallery checks', () => {
  it('AC1: the component / gallery check names the condition: the diff touches a listed component, the token file or the gallery', async () => {
    const t = await read();
    const lines = t.split('\n').filter((l) => /Components:/.test(l) && /gallery/.test(l));
    expect(lines.length).toBe(1);
    expect(lines[0]).toMatch(/\bdiff\b/i);
    expect(lines[0]).toMatch(/\bonly\b|\bwhen\b|\bif\b/i);
    expect(lines[0]).toMatch(/theme|token file/i);
    expect(lines[0]).toMatch(/gallery screen|the gallery/i);
  });

  it('AC1: the check still asks for a test per variant / state', async () => {
    expect(await read()).toMatch(/variant\s*\/\s*state/);
  });
});

describe('AC2: dev mk-test keeps the general checks unconditional', () => {
  it('AC2: "hard-coded colors or sizes where the project uses theme tokens" is present with no condition', async () => {
    const seg = segWith(await read(), /hard-coded colou?rs or sizes where the project uses (theme )?tokens/);
    expect(seg).not.toBe('');
    expect(seg).not.toMatch(/Components:|\bdiff touches\b|gallery/i);
  });

  it('AC2: the raw colour / size / spacing COST finding is present with no condition', async () => {
    const seg = segWith(await read(), /raw colou?r \/ size \/ spacing value outside the tokens in a changed UI file is a COST finding/);
    expect(seg).not.toBe('');
    expect(seg).not.toMatch(/Components:|gallery/i);
  });
});

describe('AC3: version and wording', () => {
  it('AC3: the version is a patch bump of 1.9.0', async () => {
    expect(/^version:\s*(\S+)/m.exec(await read())?.[1]).toBe('1.9.1');
  });

  it('AC3: no internal ids', async () => {
    expect(await read()).not.toMatch(/\b[DPQ]\d{2,3}\b/);
  });
});
