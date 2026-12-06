import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { execa } from 'execa';
import { glob } from 'tinyglobby';
import { describe, expect, it } from 'vitest';
import { sourceSkills } from '../helpers/content.js';
import { FLUTTER_CORE_SKILLS } from '../helpers/pubspec.js';
import { REPO_ROOT } from '../helpers/temp.js';

const read = (rel: string): Promise<string> => readFile(path.join(REPO_ROOT, ...rel.split('/')), 'utf8');

// TC31a/b and TC34a–f checked facts of the old content; removed with it (/mk-feat, gate ① Q1).
// Removed for git-required init (stack profiles removed): 'stack profile' (TC34g) — tech/**/stack.yaml is deleted.

// Vietnamese-only letters and tone-marked vowels (everything that ships is English).
const VIETNAMESE = /[àáâãèéêìíòóôõùúýÀÁÂÃÈÉÊÌÍÒÓÔÕÙÚÝĂăĐđĨĩŨũƠơƯưẠ-ỹ]/u;

describe('shipped CLI text is English', () => {
  it('AC7: no Vietnamese text anywhere in src/', async () => {
    const { glob } = await import('tinyglobby');
    const files = await glob('src/**/*.ts', { cwd: REPO_ROOT });
    expect(files.length).toBeGreaterThan(0);
    const hits: string[] = [];
    for (const rel of files) {
      (await read(rel)).split(/\r?\n/).forEach((line, i) => {
        if (VIETNAMESE.test(line)) hits.push(`${rel}:${i + 1}: ${line.trim()}`);
      });
    }
    expect(hits).toEqual([]);
  });
});

// Removed for git-required init (stack profiles removed): 'Flutter stack profile' and 'Dart stack profile' — the profiles are deleted.

describe('every profile skill ships (BR8)', () => {
  // Changed for git-required init (stack profiles removed): no stack profile is shipped any more; the stack skills stay (detect suggests them).
  it('AC8: no tech/frameworks/*/stack.yaml or tech/languages/*/stack.yaml is shipped', async () => {
    expect(await glob(['tech/frameworks/*/stack.yaml', 'tech/languages/*/stack.yaml'], { cwd: REPO_ROOT })).toEqual([]);
  });

  it.each(FLUTTER_CORE_SKILLS.map((n) => [n]))('AC8: %s is a core skill (kind core, tier 2)', async (name) => {
    const skill = (await sourceSkills()).find((s) => s.name === name);
    expect(skill, name).toBeDefined();
    expect(skill?.kind).toBe('core');
    expect(skill?.frontmatter).toMatch(/^tier:\s*2\s*$/m);
  });

  it('AC8: npm run check:skills passes', async () => {
    const r = await execa(process.execPath, ['--import', 'tsx', 'scripts/check-skill-versions.ts'], {
      cwd: REPO_ROOT,
      reject: false,
      env: { NO_COLOR: '1', CI: '1' },
    });
    expect(r.exitCode, r.stderr || r.stdout).toBe(0);
  });
});
