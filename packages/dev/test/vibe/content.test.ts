import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { execa } from 'execa';
import { describe, expect, it } from 'vitest';
import { repoPath } from '../helpers/repo-root.js';
import { assistAll, assistRefs, assistSkill } from './assist-text.js';
import { DEV_ROOT, HAS_VIBE, packList, VIBE_ROOT } from './helpers.js';

// AC1, AC4, AC5, AC6: the content files of packages/vibe (text and structure checks, no CLI).
const at = (rel: string): string => path.join(VIBE_ROOT, ...rel.split('/'));
const text = (rel: string): string => (existsSync(at(rel)) ? readFileSync(at(rel), 'utf8').replace(/\r\n/g, '\n') : '');
const lines = (rel: string): number => text(rel).replace(/\n$/, '').split('\n').length;
const frontmatter = (rel: string): string => /^---\n([\s\S]*?)\n---/.exec(text(rel))?.[1] ?? '';

const RULES = ['rules/mk-assistant.md', 'rules/mk-rules.md'];
const SKILLS = [
  'shared/mk-assist/SKILL.md', 'shared/mk-notes/SKILL.md', 'shared/mk-learn/SKILL.md', 'shared/mk-knowledge/SKILL.md',
  'agents/developer/skills/mk-implement/SKILL.md', 'agents/tester/skills/mk-test/SKILL.md',
];
const AGENTS = ['agents/developer/mk-developer.md', 'agents/tester/mk-tester.md'];
const OWN = [...RULES, ...SKILLS, ...AGENTS];
const SHIPPED = [...OWN, 'rules/mk-ask.md'];

describe.skipIf(!HAS_VIBE)('AC1: vibe holds its own content', () => {
  it('AC1: every content file exists and is tracked, not a git-ignored copy', async () => {
    for (const f of OWN) expect(existsSync(at(f)), f).toBe(true);
    const r = await execa('git', ['check-ignore', ...OWN.map((f) => `packages/vibe/${f}`)], { cwd: repoPath('.'), reject: false });
    expect(r.stdout.trim()).toBe('');
  });

  it('AC1: mk-assistant.md has no `paths:` and is at most 30 lines (the 2100-byte cap carries the size limit); mk-rules.md is scoped to the specs folder', () => {
    expect(text('rules/mk-assistant.md')).not.toMatch(/^paths:/m);
    expect(lines('rules/mk-assistant.md')).toBeLessThanOrEqual(30);
    expect(frontmatter('rules/mk-rules.md')).toMatch(/paths:[\s\S]*\.maestrokit\/specs\/\*\*/);
  });

  it('AC1: each SKILL.md has `version:` and at most 80 lines', () => {
    for (const f of SKILLS) {
      expect(frontmatter(f), f).toMatch(/^version:\s*\d+\.\d+\.\d+/m);
      // mk-assist is capped by size since the split into references (assist split AC6; was 85 lines)
      if (f === 'shared/mk-assist/SKILL.md') expect(Buffer.byteLength(text(f), 'utf8'), f).toBeLessThanOrEqual(5200);
      else expect(lines(f), f).toBeLessThanOrEqual(80);
    }
  });

  it('AC1: shared-content.json copies only mk-ask.md, mk-design-system, mk-doc, mk-stack-skill, tech, THIRD_PARTY.md and LICENSE', () => {
    const list = JSON.parse(text('shared-content.json')) as string[];
    expect(list.map((p) => p.replace(/\/+$/, '')).sort()).toEqual(['LICENSE', 'THIRD_PARTY.md', 'rules/mk-ask.md', 'shared/mk-design-system', 'shared/mk-doc', 'shared/mk-stack-skill', 'tech']);
  });

  it('AC1: the content is not a copy of packages/dev (own tester, developer step skill and knowledge skill)', () => {
    const same = (a: string, b: string): boolean => existsSync(path.join(DEV_ROOT, b)) && readFileSync(path.join(DEV_ROOT, b), 'utf8') === text(a);
    expect(same('agents/tester/mk-tester.md', 'agents/tester/mk-tester.md')).toBe(false);
    expect(same('shared/mk-knowledge/SKILL.md', 'shared/mk-knowledge/SKILL.md')).toBe(false);
    expect(same('agents/tester/skills/mk-test/SKILL.md', 'agents/tester/skills/mk-test/SKILL.md')).toBe(false);
  });

  it('AC1: npm pack lists the content files and not the old copies (mk-plan, mk-implement under shared/)', async () => {
    const files = await packList(VIBE_ROOT);
    for (const f of [...OWN, 'rules/mk-ask.md']) expect(files, f).toContain(f);
    expect(files.some((f) => f.startsWith('shared/mk-plan/') || f.startsWith('shared/mk-implement/'))).toBe(false);
  });

  it('AC1: `npm run check:skills` in packages/vibe covers the vibe skills and passes', async () => {
    const pkg = JSON.parse(text('package.json')) as { scripts?: Record<string, string> };
    expect(pkg.scripts?.['check:skills']).toBeTruthy();
    const r = await execa('npm', ['run', 'check:skills', '--silent'], { cwd: VIBE_ROOT, reject: false, shell: process.platform === 'win32' });
    expect(r.exitCode, `${String(r.stdout)}${String(r.stderr)}`).toBe(0);
    const n = Number(/(\d+) skills checked/.exec(String(r.stdout))?.[1] ?? 0);
    expect(n).toBeGreaterThanOrEqual(SKILLS.length);
  });
});

describe.skipIf(!HAS_VIBE)('AC4: assistant rule, assist and notes steps', () => {
  it('AC4: mk-assistant.md names the lookup command, the assist step, the chat language and never writing app code or tests', () => {
    const t = text('rules/mk-assistant.md');
    expect(t).toContain('npx maestrokit-vibe lookup');
    expect(t).toContain('.maestrokit/steps/mk-assist/SKILL.md');
    expect(t).toMatch(/language/i);
    expect(t).toMatch(/never[^.\n]*(writ|edit)[^.\n]*code/i);
    expect(t).toMatch(/\btests?\b/i);
  });

  it('AC4: mk-assist names intake, the ready test, the go and the fast path for small UI / text changes', () => {
    const t = assistAll(); // the skill and its references
    expect(t).toMatch(/intake/i);
    expect(t).toMatch(/ready/i);
    expect(t).toMatch(/\bgo\b/i);
    expect(t).toMatch(/any clear approval/i);
    expect(t).toMatch(/fast path/i);
    expect(t).toContain('quick fix, no new tests');
  });

  it('AC4: mk-assist runs learn-shallow by itself at the first code request when the knowledge index is missing', () => {
    const t = assistAll(); // the skill and its references
    expect(t).toContain('.maestrokit/knowledge/index.md');
    expect(t).toMatch(/learn-shallow/i);
  });

  it('AC4: mk-assist defines the spec folder, status.md header lines, close-check and the plain-words report', () => {
    const t = assistAll(); // the skill and its references
    expect(t).toContain('.maestrokit/specs/<date>-<slug>/');
    expect(t).toContain('spec.md');
    expect(t).toContain('status.md');
    // The status.md header is defined in one file (references/run.md after the split): check the order inside that file,
    // not across all files (chain.md has its own run.md header with a Started: line).
    const header = Object.values({ skill: assistSkill(), ...assistRefs() }).find((x) => x.includes('Base: <sha>')) ?? '';
    const base = header.indexOf('Base: <sha>');
    const started = header.indexOf('Started: <ISO 8601>');
    const decisions = header.indexOf('Decisions at start: <IDs>');
    expect(base).toBeGreaterThanOrEqual(0);
    expect(started).toBeGreaterThan(base);
    expect(decisions).toBeGreaterThan(started);
    expect(t).toContain('npx maestrokit-vibe close-check');
    expect(t).toMatch(/plain words/i);
    expect(t).toMatch(/how to try/i);
  });

  it('AC4: mk-notes names the notes index, the plan table header and the decisions file', () => {
    const t = text('shared/mk-notes/SKILL.md');
    expect(t).toContain('.maestrokit/notes/index.md');
    expect(t).toContain('.maestrokit/plan.md');
    expect(t).toContain('| ID | Item |');
    expect(t).toContain('.maestrokit/decisions.md');
  });
});

describe.skipIf(!HAS_VIBE)('AC5: developer and tester agents', () => {
  it('AC5: both agents have `model: sonnet` in their frontmatter', () => {
    for (const f of AGENTS) expect(frontmatter(f), f).toMatch(/^model:\s*sonnet\s*$/m);
  });

  it('AC5: the developer never edits tests and returns TEST-DISPUTE / NEEDS-CONFIRMATION as blocked', () => {
    const t = text('agents/developer/mk-developer.md');
    expect(t).toMatch(/never[^.\n]*(edit|writ|chang|touch)[^.\n]*tests?/i);
    expect(t).toContain('TEST-DISPUTE');
    expect(t).toContain('NEEDS-CONFIRMATION');
    expect(t).toMatch(/blocked/);
  });

  it('AC5: the tester writes only tests and test-report.md', () => {
    const t = text('agents/tester/mk-tester.md');
    expect(t).toMatch(/only[^.\n]*test/i);
    expect(t).toContain('test-report.md');
  });

  it('AC5: both agents read spec.md, status.md and test-report.md', () => {
    for (const f of AGENTS) for (const n of ['spec.md', 'status.md', 'test-report.md']) expect(text(f), `${f}: ${n}`).toContain(n);
  });

  it('AC5: agents and their step skills name no requirements.md, plan.md, /mk-feat or gate', () => {
    for (const f of [...AGENTS, 'agents/developer/skills/mk-implement/SKILL.md', 'agents/tester/skills/mk-test/SKILL.md']) {
      const t = text(f);
      expect(t.length, `${f} missing or empty`).toBeGreaterThan(0);
      expect(t, f).not.toContain('requirements.md');
      expect(t, f).not.toContain('/mk-feat');
      expect(t, f).not.toMatch(/\bgates?\b/i);
      expect(t, f).not.toMatch(/plan\.md/);
    }
  });
});

describe.skipIf(!HAS_VIBE)('AC6: no internals of this repo in shipped vibe files', () => {
  const BAD: [string, RegExp][] = [
    ['docs/dev/', /docs\/dev\//],
    ['packages/', /packages\//],
    ['toanho1104', /toanho1104/],
    ['npm run build', /npm run build/],
    ['node packages/dev/dist/cli.js', /node packages\/dev\/dist\/cli\.js/],
    ['internal ID (D…, P…, Q…)', /\b[DPQ]\d{2,3}\b/],
    ['dated spec name', /\b\d{4}-\d{2}-\d{2}-[a-z]/],
    ['plain `npx maestrokit` (not -vibe)', /npx maestrokit(?!-vibe)/],
  ];
  it('AC6: the rules, steps and agents name none of them', () => {
    for (const f of SHIPPED) {
      const t = text(f);
      expect(t.length, `${f} missing or empty`).toBeGreaterThan(0);
      for (const [name, re] of BAD) expect(t, `${f}: ${name}`).not.toMatch(re);
    }
  });

  it('AC6: every packed file under rules/, shared/ and agents/ is clean too', async () => {
    const files = (await packList(VIBE_ROOT)).filter((f) => /^(rules|shared|agents)\/.*\.md$/.test(f));
    expect(files.length).toBeGreaterThanOrEqual(SHIPPED.length);
    for (const f of files) {
      const t = text(f);
      for (const [name, re] of BAD) expect(t, `${f}: ${name}`).not.toMatch(re);
    }
  });
});
