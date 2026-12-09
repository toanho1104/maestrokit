// `/mk-learn-shallow` (and so `/mk-learn-deep`) seeds `design-system.md` (AC1–AC10). Content checks by key phrases, not whole sentences.
import { readdir, readFile } from 'node:fs/promises';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { changesetPath, fileAt, PACKAGE_ROOT } from '../helpers/repo-root.js';

const read = async (rel: string): Promise<string> =>
  (await readFile(fileAt(rel), 'utf8')).replace(/\r\n/g, '\n');
const lines = (text: string): string[] => text.split('\n');
const DS = /design-system\.md/;

interface Row {
  readonly step: string;
  readonly does: string;
  readonly writes: string;
}
/** Rows of the `| # | Who | Does | Writes |` steps table. */
function stepRows(text: string): Row[] {
  const all = lines(text);
  const head = all.findIndex((l) => /^\|\s*#\s*\|\s*Who\s*\|/.test(l));
  if (head === -1) return [];
  const rows: Row[] = [];
  for (const l of all.slice(head + 2)) {
    if (!l.startsWith('|')) break;
    const c = l.split('|').slice(1, -1).map((x) => x.trim());
    rows.push({ step: c[0] ?? '', does: c[2] ?? '', writes: c[3] ?? '' });
  }
  return rows;
}
const row = (text: string, step: string): Row | undefined => stepRows(text).find((r) => r.step === step);
const semver = (text: string): number[] => {
  const m = /^version:\s*(\d+)\.(\d+)\.(\d+)/m.exec(text);
  return m ? [Number(m[1]), Number(m[2]), Number(m[3])] : [0, 0, 0];
};

const SHALLOW = 'commands/mk-learn-shallow.md';
const DEEP = 'commands/mk-learn-deep.md';

describe('AC1: shallow step 1 proposes a design-system draft', () => {
  it('AC1: step 1 names design-system.md, its parts and its sources', async () => {
    const r = row(await read(SHALLOW), '1');
    expect(r?.does).toMatch(DS);
    expect(r?.does).toMatch(/token/i);
    expect(r?.does).toMatch(/component/i);
    expect(r?.does).toMatch(/pattern/i);
    expect(r?.does).toMatch(/theme/i);
    expect(r?.does).toMatch(/code map/i);
  });
  it('AC1: only when the project has screens and the file does not exist', async () => {
    const does = row(await read(SHALLOW), '1')?.does ?? '';
    expect(does).toMatch(/screens?/i);
    expect(does).toMatch(/(does not exist|missing|no .*design-system|not yet)/i);
  });
  it('AC1: reads only theme / token files, never every component file', async () => {
    const text = await read(SHALLOW);
    const l = lines(text).find((x) => /theme/i.test(x) && /token/i.test(x) && /(never|only)/i.test(x) && /component/i.test(x));
    expect(l).toBeDefined();
  });
});

describe('AC2: gate lists the draft; step 2 writes it when approved', () => {
  it('AC2: the gate row lists the design system', async () => {
    const gate = row(await read(SHALLOW), '◆');
    expect(gate?.does).toMatch(/design[- ]system/i);
  });
  it('AC2: step 2 writes design-system.md only when approved, and the Writes column names it', async () => {
    const r = row(await read(SHALLOW), '2');
    expect(r?.writes).toMatch(DS);
    expect(r?.does).toMatch(DS);
    expect(r?.does).toMatch(/approved/i);
  });
});

describe('AC3: existing file kept; no screens gets none', () => {
  it('AC3: an existing design-system.md is "already known" and never overwritten', async () => {
    const text = await read(SHALLOW);
    const l = lines(text).find((x) => /already known/i.test(x) && /overwritten/i.test(x));
    expect(l).toMatch(DS);
  });
  it('AC3: a project without screens gets none and the report says so', async () => {
    const text = await read(SHALLOW);
    expect(text).toMatch(/no screens/i);
    const report = text.split('## Report')[1]?.split('## status.md template')[0] ?? '';
    expect(report).toMatch(/no screens/i);
  });
});

describe('AC4: report line lists the design system states', () => {
  it('AC4: written · kept (already known) · none (no screens) · declined', async () => {
    const text = await read(SHALLOW);
    const report = text.split('## Report')[1]?.split('## status.md template')[0] ?? '';
    expect(report).toMatch(/design[- ]system/i);
    expect(report).toMatch(/written/i);
    expect(report).toMatch(/kept/i);
    expect(report).toMatch(/none/i);
    expect(report).toMatch(/declined/i);
  });
});

describe('AC1–AC4: shallow wiring', () => {
  it('AC1: the cost line names the theme / token exception', async () => {
    const cost = lines(await read(SHALLOW)).find((l) => l.startsWith('- **Cost:**')) ?? '';
    expect(cost).toMatch(/theme|token/i);
  });
  it('AC1: step 0 reads mk-knowledge §Files (already) and status template has ## Design system', async () => {
    const text = await read(SHALLOW);
    expect(text).toMatch(/## status\.md template\n```\n[\s\S]*## Design system[\s\S]*?```/);
  });
  it('AC1: description mentions the design system', async () => {
    const d = /^description:.*$/m.exec(await read(SHALLOW))?.[0] ?? '';
    expect(d).toMatch(/design[- ]system/i);
  });
});

describe('AC5: deep gets it through shallow', () => {
  it('AC5: deep step 2 row names design-system.md in Writes and defers to shallow step 1 / gate / step 2', async () => {
    const text = await read(DEEP);
    const r = row(text, '2');
    expect(r?.writes).toMatch(DS);
    expect(r?.does).toMatch(/design[- ]system/i);
  });
  it('AC5: no separate design-system step in deep', async () => {
    const steps = stepRows(await read(DEEP));
    expect(steps.filter((s) => /design[- ]system/i.test(s.does) && !/^2$/.test(s.step))).toEqual([]);
  });
});

describe('AC6: mk-knowledge §Files line', () => {
  it('AC6: design-system.md line says written by /mk-learn-* or on the first UI flow, ≤ 40 lines', async () => {
    const text = await read('shared/mk-knowledge/SKILL.md');
    const l = lines(text).find((x) => x.startsWith('- `design-system.md`')) ?? '';
    expect(l).toMatch(/mk-learn/);
    expect(l).toMatch(/first UI/i);
    expect(l).toMatch(/40 lines/);
    expect(l).toMatch(/Tokens:/);
  });
  it('AC6: version bumped (minor) from 1.9.0', async () => {
    const [maj, min] = semver(await read('shared/mk-knowledge/SKILL.md'));
    expect(maj).toBe(1);
    expect(min).toBeGreaterThanOrEqual(10);
  });
});

describe('AC7: ui-design reference', () => {
  it('AC7: the missing path stays and one line says /mk-learn-shallow can build it up front', async () => {
    const text = await read('shared/mk-plan/references/ui-design.md');
    expect(text).toMatch(/## Design-system item/);
    expect(text).toMatch(/missing/);
    const l = lines(text).find((x) => /mk-learn-shallow/.test(x));
    expect(l).toBeDefined();
    expect(l).toMatch(/design-system|up front|ahead/i);
  });
  it('AC7: mk-plan version bumped (minor) from 1.7.0', async () => {
    const [maj, min] = semver(await read('shared/mk-plan/SKILL.md'));
    expect(maj).toBe(1);
    expect(min).toBeGreaterThanOrEqual(8);
  });
});

describe('AC8: README', () => {
  it('AC8: the design-system sentence says /mk-learn-* or the first UI feature writes it', async () => {
    const text = await read('README.md');
    const l = lines(text).find((x) => DS.test(x) && /first UI feature/i.test(x));
    expect(l).toMatch(/mk-learn/);
  });
  it('AC8: the /mk-learn-shallow table row mentions the design system', async () => {
    const l = lines(await read('README.md')).find((x) => x.startsWith('| `/mk-learn-shallow'));
    expect(l).toMatch(/design[- ]system/i);
  });
});

describe('AC9: other tools install the same command files', () => {
  it('AC9: mk-learn-shallow.md has a single source under packages/dev (no per-tool copy)', async () => {
    const found: string[] = [];
    const walk = async (dir: string): Promise<void> => {
      for (const e of await readdir(dir, { withFileTypes: true })) {
        if (e.name === 'node_modules' || e.name === 'dist') continue;
        const p = path.join(dir, e.name);
        if (e.isDirectory()) await walk(p);
        else if (e.name === 'mk-learn-shallow.md') found.push(path.relative(PACKAGE_ROOT, p).replace(/\\/g, '/'));
      }
    };
    await walk(PACKAGE_ROOT);
    expect(found).toEqual([SHALLOW]);
    expect(await read(SHALLOW)).toMatch(DS);
  });
});

describe('AC10: changeset', () => {
  it('AC10: .changeset/learn-design-system.md is minor for maestrokit, names design-system.md, no internal IDs', async () => {
    const text = await readFile(changesetPath('learn-design-system.md'), 'utf8').catch(() => '');
    expect(text).toMatch(/^---\n"?maestrokit"?: minor\n---/);
    expect(text).toMatch(/design-system\.md/);
    expect(text).toMatch(/mk-learn/);
    expect(text).not.toMatch(/\b[DPQ]\d{2,3}\b/);
  });
});
